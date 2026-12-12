import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import * as webpush from 'web-push';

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

export function saveUserPushSubscription(params: {
  uid: string;
  username: string;
  subscription: {
    endpoint: string;
    keys: { p256dh: string; auth: string };
  };
  userAgent?: string;
}): StoredPushSubscription {
  const store = ensurePushStoreLoaded();
  const now = new Date().toISOString();
  const existingIdx = store.subscriptions.findIndex(
    (s) => s.endpoint === params.subscription.endpoint,
  );

  const record: StoredPushSubscription = {
    id:
      existingIdx >= 0
        ? store.subscriptions[existingIdx].id
        : `push_${crypto.randomBytes(6).toString('hex')}`,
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
  return record;
}

export function removeUserPushSubscription(uid: string, endpoint?: string): number {
  const store = ensurePushStoreLoaded();
  const before = store.subscriptions.length;
  store.subscriptions = store.subscriptions.filter((s) => {
    if (s.uid !== uid) return true;
    if (endpoint && s.endpoint !== endpoint) return true;
    return false;
  });
  const removed = before - store.subscriptions.length;
  if (removed > 0) persistPushStore(store);
  return removed;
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
