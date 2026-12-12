import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import * as webpush from 'web-push';
import { getFirebaseProjectInfo } from './authService.ts';
import { commitFirestoreUpsert, listFirestoreCollection } from './firestoreRest.ts';

export interface StoredPushSubscription {
  id: string;
  uid: string;
  username: string;
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
  userAgent?: string;
  createdAt: string;
  updatedAt: string;
}

interface PushStoreData {
  vapidPublicKey: string;
  vapidPrivateKey: string;
  subscriptions: StoredPushSubscription[];
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const PUSH_STORE_PATH = path.join(DATA_DIR, 'push-store.json');

let cachedPushStore: PushStoreData | null = null;
let vapidConfigured = false;

function ensurePushStoreLoaded(): PushStoreData {
  if (cachedPushStore) return cachedPushStore;
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }

  const envPub = (process.env.VAPID_PUBLIC_KEY || '').trim();
  const envPriv = (process.env.VAPID_PRIVATE_KEY || '').trim();

  if (fs.existsSync(PUSH_STORE_PATH)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(PUSH_STORE_PATH, 'utf8')) as PushStoreData;
      if (envPub && envPriv) {
        parsed.vapidPublicKey = envPub;
        parsed.vapidPrivateKey = envPriv;
      }
      if (!parsed.vapidPublicKey || !parsed.vapidPrivateKey) {
        const keys = webpush.generateVAPIDKeys();
        parsed.vapidPublicKey = keys.publicKey;
        parsed.vapidPrivateKey = keys.privateKey;
      }
      if (!Array.isArray(parsed.subscriptions)) {
        parsed.subscriptions = [];
      }
      cachedPushStore = parsed;
      persistPushStore(parsed);
      configureVapid(parsed);
      return cachedPushStore;
    } catch {
      // rebuild safely
    }
  }

  const keys = envPub && envPriv ? { publicKey: envPub, privateKey: envPriv } : webpush.generateVAPIDKeys();
  const store: PushStoreData = {
    vapidPublicKey: keys.publicKey,
    vapidPrivateKey: keys.privateKey,
    subscriptions: [],
  };
  cachedPushStore = store;
  persistPushStore(store);
  configureVapid(store);
  return store;
}

function configureVapid(store: PushStoreData): void {
  if (vapidConfigured) return;
  try {
    webpush.setVapidDetails(
      'mailto:soporte@movelpro.sst-datastock.local',
      store.vapidPublicKey,
      store.vapidPrivateKey,
    );
    vapidConfigured = true;
  } catch {
    vapidConfigured = false;
  }
}

function persistPushStore(store: PushStoreData): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpPath = `${PUSH_STORE_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tmpPath, PUSH_STORE_PATH);
}

export function getVapidPublicKey(): string {
  return ensurePushStoreLoaded().vapidPublicKey;
}

export async function saveUserPushSubscription(params: {
  uid: string;
  username: string;
  subscription: {
    endpoint: string;
    keys: { p256dh: string; auth: string };
  };
  userAgent?: string;
  idToken?: string | null;
}): Promise<StoredPushSubscription> {
  const store = ensurePushStoreLoaded();
  const now = new Date().toISOString();
  const existingIdx = store.subscriptions.findIndex(
    (s) => s.endpoint === params.subscription.endpoint,
  );

  const stableHash = crypto
    .createHash('sha256')
    .update(`${params.uid}:${params.subscription.endpoint}`)
    .digest('hex')
    .slice(0, 16);

  const record: StoredPushSubscription = {
    id:
      existingIdx >= 0
        ? store.subscriptions[existingIdx].id
        : `push_${stableHash}`,
    uid: params.uid,
    username: params.username,
    endpoint: params.subscription.endpoint,
    keys: {
      p256dh: params.subscription.keys.p256dh,
      auth: params.subscription.keys.auth,
    },
    userAgent: (params.userAgent || '').slice(0, 180),
    createdAt: existingIdx >= 0 ? store.subscriptions[existingIdx].createdAt : now,
    updatedAt: now,
  };

  if (existingIdx >= 0) {
    store.subscriptions[existingIdx] = record;
  } else {
    store.subscriptions.push(record);
  }
  persistPushStore(store);

  if (params.idToken) {
    await commitFirestoreUpsert({
      collectionName: 'pushSubscriptions',
      docId: record.id,
      idToken: params.idToken,
      preserveCreatedAt: existingIdx >= 0,
      data: {
        id: record.id,
        uid: record.uid,
        username: record.username.slice(0, 60),
        endpoint: record.endpoint.slice(0, 1000),
        p256dh: record.keys.p256dh.slice(0, 300),
        auth: record.keys.auth.slice(0, 200),
        userAgent: (record.userAgent || '').slice(0, 200),
      },
    }).catch(() => false);
  }

  return record;
}

export async function removeUserPushSubscription(
  uid: string,
  endpoint?: string,
  idToken?: string | null,
): Promise<number> {
  const store = ensurePushStoreLoaded();
  const toDelete = store.subscriptions.filter((s) => {
    if (s.uid !== uid) return false;
    if (endpoint && s.endpoint !== endpoint) return false;
    return true;
  });
  const before = store.subscriptions.length;
  store.subscriptions = store.subscriptions.filter((s) => !toDelete.some((d) => d.id === s.id));
  const removed = before - store.subscriptions.length;
  if (removed > 0) persistPushStore(store);

  const cfg = getFirebaseProjectInfo();
  if (idToken && cfg && toDelete.length > 0) {
    for (const sub of toDelete) {
      const delUrl = `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/${cfg.firestoreDatabaseId}/documents/pushSubscriptions/${encodeURIComponent(sub.id)}`;
      await fetch(delUrl, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${idToken}` },
        signal: AbortSignal.timeout(8000),
      }).catch(() => undefined);
    }
  }

  return removed;
}

export async function hydratePushSubscriptionsFromFirestore(adminToken: string | null): Promise<number> {
  if (!adminToken) return 0;
  try {
    const docs = await listFirestoreCollection<{
      id: string;
      uid: string;
      username: string;
      endpoint: string;
      p256dh: string;
      auth: string;
      userAgent?: string;
      createdAt?: string;
      updatedAt?: string;
    }>('pushSubscriptions', adminToken, 300);
    if (!docs || docs.length === 0) return 0;

    const store = ensurePushStoreLoaded();
    let mergedCount = 0;
    for (const doc of docs) {
      if (!doc.id || !doc.uid || !doc.endpoint || !doc.p256dh || !doc.auth) continue;
      const idx = store.subscriptions.findIndex(
        (s) => s.endpoint === doc.endpoint || s.id === doc.id,
      );
      const next: StoredPushSubscription = {
        id: doc.id,
        uid: doc.uid,
        username: doc.username || 'USUARIO',
        endpoint: doc.endpoint,
        keys: { p256dh: doc.p256dh, auth: doc.auth },
        userAgent: doc.userAgent || '',
        createdAt: doc.createdAt || new Date().toISOString(),
        updatedAt: doc.updatedAt || new Date().toISOString(),
      };
      if (idx >= 0) {
        store.subscriptions[idx] = next;
      } else {
        store.subscriptions.push(next);
        mergedCount += 1;
      }
    }
    persistPushStore(store);
    return mergedCount;
  } catch {
    return 0;
  }
}

export function getPushSyncStats(): { totalSubscriptions: number; vapidFromEnv: boolean } {
  const store = ensurePushStoreLoaded();
  const envPub = (process.env.VAPID_PUBLIC_KEY || '').trim();
  const envPriv = (process.env.VAPID_PRIVATE_KEY || '').trim();
  return {
    totalSubscriptions: store.subscriptions.length,
    vapidFromEnv: Boolean(envPub && envPriv),
  };
}

export function hasUserPushSubscription(uid: string): boolean {
  const store = ensurePushStoreLoaded();
  return store.subscriptions.some((s) => s.uid === uid);
}

export async function sendWebPushToUser(
  uid: string,
  payload: {
    title: string;
    body: string;
    url?: string;
    tag?: string;
    severity?: 'INFO' | 'WARNING' | 'URGENT';
  },
): Promise<{ sent: number; failed: number }> {
  const store = ensurePushStoreLoaded();
  configureVapid(store);
  const targets = store.subscriptions.filter((s) => s.uid === uid);
  if (targets.length === 0) return { sent: 0, failed: 0 };

  let sent = 0;
  let failed = 0;
  const expiredEndpoints = new Set<string>();

  for (const sub of targets) {
    try {
      await webpush.sendNotification(
        {
          endpoint: sub.endpoint,
          keys: sub.keys,
        },
        JSON.stringify({
          title: payload.title,
          body: payload.body,
          url: payload.url || '/',
          tag: payload.tag || 'sst-datastock',
          severity: payload.severity || 'INFO',
        }),
        { TTL: 60 * 60 * 6 },
      );
      sent += 1;
    } catch (err: unknown) {
      failed += 1;
      const statusCode = (err as { statusCode?: number })?.statusCode;
      if (statusCode === 404 || statusCode === 410) {
        expiredEndpoints.add(sub.endpoint);
      }
    }
  }

  if (expiredEndpoints.size > 0) {
    store.subscriptions = store.subscriptions.filter((s) => !expiredEndpoints.has(s.endpoint));
    persistPushStore(store);
  }

  return { sent, failed };
}
