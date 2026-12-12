import fs from 'node:fs';
import path from 'node:path';
import {
  commitFirestoreUpsert,
  getBoliviaNowParts,
  getFirestoreDoc,
  makeServerId,
} from './firestoreRest.ts';

export interface ServerAiConfig {
  id: string;
  enabled: boolean;
  model: string;
  dailyLimitPerUser: number;
  allowInventoryQueries: boolean;
  allowDeliveriesQueries: boolean;
  allowPendingCreation: boolean;
  remindersEnabled: boolean;
  stockAlertsEnabled: boolean;
  alertCheckIntervalMinutes: number;
  notifyRoles: string[];
  updatedBy: string;
  updatedAtIso: string;
}

export interface ServerAiLogEntry {
  id: string;
  username: string;
  event: string;
  model: string;
  toolsUsed: string[];
  success: boolean;
  errorSummary?: string;
  latencyMs: number;
  createdAt: string;
}

export interface LastAiConnectionTest {
  ok: boolean;
  model: string;
  testedAtIso: string;
  latencyMs: number;
  statusCode?: number;
  errorCode?: string;
  errorType?: string;
  modelAvailable?: boolean;
  availableModels?: string[];
  message: string;
}

interface AiStoreFile {
  config: ServerAiConfig;
  usageByDateAndUser: Record<string, Record<string, number>>;
  logs: ServerAiLogEntry[];
  lastConnectionTest?: LastAiConnectionTest;
}

export const ALLOWED_GEMINI_MODELS = [
  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen (Recomendado)' },
  { id: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash Lite (Rápido)' },
] as const;

const DATA_DIR = path.resolve(process.cwd(), 'data');
const AI_STORE_PATH = path.join(DATA_DIR, 'ai-store.json');

const DEFAULT_CONFIG: ServerAiConfig = {
  id: 'default',
  enabled: true,
  model: 'gemini-4-hydrogen',
  dailyLimitPerUser: 120,
  allowInventoryQueries: true,
  allowDeliveriesQueries: true,
  allowPendingCreation: true,
  remindersEnabled: true,
  stockAlertsEnabled: true,
  alertCheckIntervalMinutes: 5,
  notifyRoles: ['SUPER_ADMIN', 'ADMINISTRADOR', 'ENCARGADO', 'USUARIO'],
  updatedBy: 'SYSTEM',
  updatedAtIso: new Date().toISOString(),
};

let cachedAiStore: AiStoreFile | null = null;
let aiConfigSource: 'FIRESTORE' | 'LOCAL_CACHE' | 'DEFAULT' = 'DEFAULT';
let lastAiConfigSyncAtIso: string | null = null;
let hydrationInFlight: Promise<boolean> | null = null;

function sanitizeModelId(model: string | undefined): string {
  const valid = ALLOWED_GEMINI_MODELS.some((m) => m.id === model);
  return valid && model ? model : 'gemini-4-hydrogen';
}

function loadAiStore(): AiStoreFile {
  if (cachedAiStore) return cachedAiStore;
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (fs.existsSync(AI_STORE_PATH)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(AI_STORE_PATH, 'utf8')) as AiStoreFile;
      const cfg = parsed.config || { ...DEFAULT_CONFIG };
      cfg.model = sanitizeModelId(cfg.model);
      if (!Array.isArray(cfg.notifyRoles) || cfg.notifyRoles.length === 0) {
        cfg.notifyRoles = [...DEFAULT_CONFIG.notifyRoles];
      }
      cachedAiStore = {
        config: { ...DEFAULT_CONFIG, ...cfg, id: 'default' },
        usageByDateAndUser: parsed.usageByDateAndUser || {},
        logs: Array.isArray(parsed.logs) ? parsed.logs.slice(0, 300) : [],
        lastConnectionTest: parsed.lastConnectionTest,
      };
      aiConfigSource = 'LOCAL_CACHE';
      return cachedAiStore;
    } catch {
      // rebuild cleanly
    }
  }
  cachedAiStore = {
    config: { ...DEFAULT_CONFIG },
    usageByDateAndUser: {},
    logs: [],
  };
  saveAiStore(cachedAiStore);
  return cachedAiStore;
}

function saveAiStore(store: AiStoreFile): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (store.logs.length > 300) {
    store.logs = store.logs.slice(0, 300);
  }
  const today = getBoliviaNowParts().dateIso;
  const keepDates = Object.keys(store.usageByDateAndUser)
    .sort()
    .slice(-14);
  const prunedUsage: Record<string, Record<string, number>> = {};
  for (const d of keepDates) {
    prunedUsage[d] = store.usageByDateAndUser[d];
  }
  if (!prunedUsage[today]) prunedUsage[today] = {};
  store.usageByDateAndUser = prunedUsage;

  const tmpPath = `${AI_STORE_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tmpPath, AI_STORE_PATH);
}

export function getAiConfig(): ServerAiConfig {
  return { ...loadAiStore().config };
}

export function getAiConfigSyncMeta(): {
  source: 'FIRESTORE' | 'LOCAL_CACHE' | 'DEFAULT';
  lastSyncedAtIso: string | null;
  model: string;
  enabled: boolean;
} {
  const cfg = getAiConfig();
  return {
    source: aiConfigSource,
    lastSyncedAtIso: lastAiConfigSyncAtIso,
    model: cfg.model,
    enabled: cfg.enabled,
  };
}

export async function hydrateAiConfigFromFirestore(adminToken: string | null): Promise<boolean> {
  if (!adminToken) return false;
  if (hydrationInFlight) return hydrationInFlight;
  hydrationInFlight = (async () => {
    try {
      const remote = await getFirestoreDoc<Record<string, unknown>>(
        'aiConfig',
        'default',
        adminToken,
      );
      if (!remote) return false;
      const store = loadAiStore();
      const merged: ServerAiConfig = {
        ...store.config,
        enabled:
          typeof remote.enabled === 'boolean' ? remote.enabled : store.config.enabled,
        model:
          typeof remote.model === 'string'
            ? sanitizeModelId(remote.model)
            : store.config.model,
        dailyLimitPerUser:
          typeof remote.dailyLimitPerUser === 'number'
            ? Math.max(1, Math.min(10000, Math.round(remote.dailyLimitPerUser)))
            : store.config.dailyLimitPerUser,
        allowInventoryQueries:
          typeof remote.allowInventoryQueries === 'boolean'
            ? remote.allowInventoryQueries
            : store.config.allowInventoryQueries,
        allowDeliveriesQueries:
          typeof remote.allowDeliveriesQueries === 'boolean'
            ? remote.allowDeliveriesQueries
            : store.config.allowDeliveriesQueries,
        allowPendingCreation:
          typeof remote.allowPendingCreation === 'boolean'
            ? remote.allowPendingCreation
            : store.config.allowPendingCreation,
        remindersEnabled:
          typeof remote.remindersEnabled === 'boolean'
            ? remote.remindersEnabled
            : store.config.remindersEnabled,
        stockAlertsEnabled:
          typeof remote.stockAlertsEnabled === 'boolean'
            ? remote.stockAlertsEnabled
            : store.config.stockAlertsEnabled,
        alertCheckIntervalMinutes:
          typeof remote.alertCheckIntervalMinutes === 'number'
            ? Math.max(1, Math.min(1440, Math.round(remote.alertCheckIntervalMinutes)))
            : store.config.alertCheckIntervalMinutes,
        notifyRoles:
          Array.isArray(remote.notifyRoles) && remote.notifyRoles.length > 0
            ? remote.notifyRoles.slice(0, 10).map((r) => String(r))
            : store.config.notifyRoles,
        updatedBy:
          typeof remote.updatedBy === 'string' && remote.updatedBy.trim()
            ? remote.updatedBy.slice(0, 128)
            : store.config.updatedBy,
        updatedAtIso:
          typeof remote.updatedAt === 'string' && remote.updatedAt.trim()
            ? remote.updatedAt
            : store.config.updatedAtIso,
      };
      store.config = merged;
      aiConfigSource = 'FIRESTORE';
      lastAiConfigSyncAtIso = new Date().toISOString();
      saveAiStore(store);
      return true;
    } catch {
      return false;
    } finally {
      hydrationInFlight = null;
    }
  })();
  return hydrationInFlight;
}

export async function updateAiConfig(
  patch: Partial<ServerAiConfig>,
  actorUid: string,
  adminToken: string | null,
): Promise<ServerAiConfig> {
  const store = loadAiStore();
  const next: ServerAiConfig = {
    ...store.config,
    enabled: patch.enabled !== undefined ? Boolean(patch.enabled) : store.config.enabled,
    model: patch.model !== undefined ? sanitizeModelId(patch.model) : store.config.model,
    dailyLimitPerUser:
      patch.dailyLimitPerUser !== undefined
        ? Math.max(1, Math.min(10000, Math.round(Number(patch.dailyLimitPerUser) || 120)))
        : store.config.dailyLimitPerUser,
    allowInventoryQueries:
      patch.allowInventoryQueries !== undefined
        ? Boolean(patch.allowInventoryQueries)
        : store.config.allowInventoryQueries,
    allowDeliveriesQueries:
      patch.allowDeliveriesQueries !== undefined
        ? Boolean(patch.allowDeliveriesQueries)
        : store.config.allowDeliveriesQueries,
    allowPendingCreation:
      patch.allowPendingCreation !== undefined
        ? Boolean(patch.allowPendingCreation)
        : store.config.allowPendingCreation,
    remindersEnabled:
      patch.remindersEnabled !== undefined
        ? Boolean(patch.remindersEnabled)
        : store.config.remindersEnabled,
    stockAlertsEnabled:
      patch.stockAlertsEnabled !== undefined
        ? Boolean(patch.stockAlertsEnabled)
        : store.config.stockAlertsEnabled,
    alertCheckIntervalMinutes:
      patch.alertCheckIntervalMinutes !== undefined
        ? Math.max(1, Math.min(1440, Math.round(Number(patch.alertCheckIntervalMinutes) || 5)))
        : store.config.alertCheckIntervalMinutes,
    notifyRoles:
      Array.isArray(patch.notifyRoles) && patch.notifyRoles.length > 0
        ? patch.notifyRoles.slice(0, 10).map((r) => String(r))
        : store.config.notifyRoles,
    updatedBy: actorUid.slice(0, 128),
    updatedAtIso: new Date().toISOString(),
  };

  store.config = next;
  saveAiStore(store);

  if (adminToken) {
    const ok = await commitFirestoreUpsert({
      collectionName: 'aiConfig',
      docId: 'default',
      idToken: adminToken,
      preserveCreatedAt: false,
      includeCreatedAtServerTime: false,
      includeUpdatedAtServerTime: true,
      data: {
        id: 'default',
        enabled: next.enabled,
        model: next.model,
        dailyLimitPerUser: next.dailyLimitPerUser,
        allowInventoryQueries: next.allowInventoryQueries,
        allowDeliveriesQueries: next.allowDeliveriesQueries,
        allowPendingCreation: next.allowPendingCreation,
        remindersEnabled: next.remindersEnabled,
        stockAlertsEnabled: next.stockAlertsEnabled,
        alertCheckIntervalMinutes: next.alertCheckIntervalMinutes,
        notifyRoles: next.notifyRoles,
        updatedBy: actorUid.slice(0, 128),
      },
    });
    if (ok) {
      aiConfigSource = 'FIRESTORE';
      lastAiConfigSyncAtIso = new Date().toISOString();
    }
  }

  return { ...next };
}

export function getUserDailyUsageCount(username: string): number {
  const store = loadAiStore();
  const today = getBoliviaNowParts().dateIso;
  return store.usageByDateAndUser[today]?.[username] || 0;
}

export function incrementUserDailyUsage(username: string): number {
  const store = loadAiStore();
  const today = getBoliviaNowParts().dateIso;
  if (!store.usageByDateAndUser[today]) {
    store.usageByDateAndUser[today] = {};
  }
  const next = (store.usageByDateAndUser[today][username] || 0) + 1;
  store.usageByDateAndUser[today][username] = next;
  saveAiStore(store);
  return next;
}

export function appendAiLog(entry: Omit<ServerAiLogEntry, 'id' | 'createdAt'>): void {
  const store = loadAiStore();
  store.logs.unshift({
    id: makeServerId('ailog'),
    createdAt: new Date().toISOString(),
    username: entry.username.slice(0, 60),
    event: entry.event.slice(0, 60),
    model: entry.model.slice(0, 80),
    toolsUsed: entry.toolsUsed.slice(0, 15),
    success: entry.success,
    errorSummary: entry.errorSummary
      ? entry.errorSummary.replace(/AIza[0-9A-Za-z_-]+/g, '[REDACTED]').slice(0, 220)
      : undefined,
    latencyMs: Math.max(0, Math.round(entry.latencyMs)),
  });
  saveAiStore(store);
}

export function listAiLogs(): ServerAiLogEntry[] {
  return loadAiStore().logs.slice(0, 150);
}

export function getLastAiConnectionTest(): LastAiConnectionTest | undefined {
  return loadAiStore().lastConnectionTest;
}

export function setLastAiConnectionTest(result: LastAiConnectionTest): void {
  const store = loadAiStore();
  store.lastConnectionTest = {
    ...result,
    message: result.message.replace(/AIza[0-9A-Za-z_-]+/g, '[REDACTED]').slice(0, 260),
  };
  saveAiStore(store);
}
