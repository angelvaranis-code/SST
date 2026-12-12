import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);

let firestoreInstance: Firestore;
let persistenceMode: 'PERSISTENT_MULTI_TAB' | 'MEMORY_FALLBACK' = 'MEMORY_FALLBACK';

try {
  firestoreInstance = initializeFirestore(
    app,
    {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
    },
    firebaseConfig.firestoreDatabaseId,
  );
  persistenceMode = 'PERSISTENT_MULTI_TAB';
} catch {
  firestoreInstance = getFirestore(app, firebaseConfig.firestoreDatabaseId);
  persistenceMode = 'MEMORY_FALLBACK';
}

export const db = firestoreInstance;
export const auth = getAuth(app);

export const firebaseRuntimeMeta = {
  projectId: firebaseConfig.projectId,
  firestoreDatabaseId: firebaseConfig.firestoreDatabaseId,
  persistenceMode,
};

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider?.providerId ?? null,
          email: provider?.email ?? null,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function verifyFirestoreServerReachability(): Promise<{
  reachable: boolean;
  latencyMs: number;
  error?: string;
}> {
  const start = performance.now();
  try {
    await getDocFromServer(doc(db, 'aiConfig', 'default'));
    return { reachable: true, latencyMs: Math.round(performance.now() - start) };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    // permission-denied / not-found still proves live roundtrip to Firestore server
    if (msg.includes('permission-denied') || msg.includes('not-found')) {
      return { reachable: true, latencyMs: Math.round(performance.now() - start) };
    }
    return {
      reachable: false,
      latencyMs: Math.round(performance.now() - start),
      error: msg,
    };
  }
}

let connectionTested = false;

export async function testFirestoreConnection(): Promise<void> {
  if (connectionTested) return;
  connectionTested = true;
  const res = await verifyFirestoreServerReachability();
  if (!res.reachable && res.error) {
    console.warn('Firestore en modo cache/offline:', res.error);
  }
}
