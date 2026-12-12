import {
  onSnapshotsInSync,
  type DocumentSnapshot,
  type QuerySnapshot,
} from 'firebase/firestore';
import { db, firebaseRuntimeMeta, verifyFirestoreServerReachability } from '../firebase';
import type {
  CollectionSyncState,
  GlobalSyncStatus,
  ServerSyncHealthPayload,
  SyncErrorLogItem,
} from '../types';

export interface SyncStoreSnapshot {
  online: boolean;
  status: GlobalSyncStatus;
  statusLabel: string;
  statusDescription: string;
  pendingWritesTotal: number;
  activeCollectionsCount: number;
  syncedCollectionsCount: number;
  errorCollectionsCount: number;
  lastServerConfirmAtIso: string | null;
  lastSnapshotsInSyncAtIso: string | null;
  persistenceMode: 'PERSISTENT_MULTI_TAB' | 'MEMORY_FALLBACK';
  projectId: string;
  firestoreDatabaseId: string;
  collections: CollectionSyncState[];
  errors: SyncErrorLogItem[];
  serverHealth: ServerSyncHealthPayload | null;
  serverHealthCheckedAtIso: string | null;
  verifyingNow: boolean;
}

const COLLECTION_ORDER: { key: string; label: string }[] = [
  { key: 'userProfile', label: 'Perfil de sesión (users)' },
  { key: 'products', label: 'Productos e inventario' },
  { key: 'categories', label: 'Categorías' },
  { key: 'suppliers', label: 'Proveedores' },
  { key: 'workers', label: 'Trabajadores' },
  { key: 'movements', label: 'Movimientos de inventario' },
  { key: 'deliveries', label: 'Entregas y actas' },
  { key: 'intakeDrafts', label: 'Borradores de ingreso' },
  { key: 'pendingTasks', label: 'Pendientes generales' },
  { key: 'reminders', label: 'Recordatorios programados' },
  { key: 'stockAlerts', label: 'Alertas de stock' },
  { key: 'notifications', label: 'Notificaciones' },
];

class SyncTelemetryManager {
  private online = typeof navigator !== 'undefined' ? navigator.onLine : true;
  private collections = new Map<string, CollectionSyncState>();
  private errors: SyncErrorLogItem[] = [];
  private lastServerConfirmAtIso: string | null = null;
  private lastSnapshotsInSyncAtIso: string | null = null;
  private serverHealth: ServerSyncHealthPayload | null = null;
  private serverHealthCheckedAtIso: string | null = null;
  private verifyingNow = false;
  private listeners = new Set<() => void>();
  private snapshotsInSyncUnsub: (() => void) | null = null;
  private cachedSnapshot: SyncStoreSnapshot | null = null;

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.handleOnline);
      window.addEventListener('offline', this.handleOffline);
    }
  }

  private handleOnline = () => {
    this.online = true;
    this.invalidate();
    void this.verifySyncNow(false);
  };

  private handleOffline = () => {
    this.online = false;
    this.invalidate();
  };

  private invalidate() {
    this.cachedSnapshot = null;
    for (const cb of this.listeners) {
      cb();
    }
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  startSessionMonitoring(): () => void {
    this.stopSessionMonitoring();
    this.collections.clear();
    for (const item of COLLECTION_ORDER) {
      this.collections.set(item.key, {
        key: item.key,
        label: item.label,
        docCount: 0,
        pendingWritesCount: 0,
        fromCache: true,
        hasPendingWrites: false,
        status: 'SINCRONIZANDO',
        lastUpdateAtIso: null,
        lastServerConfirmAtIso: null,
        lastError: null,
      });
    }

    try {
      this.snapshotsInSyncUnsub = onSnapshotsInSync(db, () => {
        if (this.online) {
          const nowIso = new Date().toISOString();
          this.lastSnapshotsInSyncAtIso = nowIso;
          if (!this.lastServerConfirmAtIso) {
            this.lastServerConfirmAtIso = nowIso;
          }
          this.invalidate();
        }
      });
    } catch {
      this.snapshotsInSyncUnsub = null;
    }

    this.invalidate();
    return () => this.stopSessionMonitoring();
  }

  stopSessionMonitoring() {
    if (this.snapshotsInSyncUnsub) {
      try {
        this.snapshotsInSyncUnsub();
      } catch {
        // ignore unsubscribe error
      }
      this.snapshotsInSyncUnsub = null;
    }
    this.collections.clear();
    this.invalidate();
  }

  markCollectionSkipped(key: string, label: string) {
    this.collections.delete(key);
    if (!this.collections.size && label) {
      // no-op
    }
    this.invalidate();
  }

  reportQuerySnapshot(key: string, label: string, snapshot: QuerySnapshot) {
    const nowIso = new Date().toISOString();
    const pendingCount = snapshot.docs.filter((d) => d.metadata.hasPendingWrites).length;
    const fromCache = snapshot.metadata.fromCache;
    const hasPendingWrites = snapshot.metadata.hasPendingWrites || pendingCount > 0;
    const prev = this.collections.get(key);

    let status: CollectionSyncState['status'] = 'SINCRONIZADO';
    if (hasPendingWrites) {
      status = 'PENDIENTE';
    } else if (fromCache && !this.online) {
      status = 'CACHE_LOCAL';
    } else if (fromCache) {
      status = 'SINCRONIZANDO';
    }

    const serverConfirmed = !fromCache && !hasPendingWrites && this.online;
    if (serverConfirmed) {
      this.lastServerConfirmAtIso = nowIso;
    }

    this.collections.set(key, {
      key,
      label,
      docCount: snapshot.size,
      pendingWritesCount: pendingCount,
      fromCache,
      hasPendingWrites,
      status,
      lastUpdateAtIso: nowIso,
      lastServerConfirmAtIso: serverConfirmed
        ? nowIso
        : prev?.lastServerConfirmAtIso || null,
      lastError: null,
    });
    this.invalidate();
  }

  reportDocumentSnapshot(key: string, label: string, snapshot: DocumentSnapshot) {
    const nowIso = new Date().toISOString();
    const fromCache = snapshot.metadata.fromCache;
    const hasPendingWrites = snapshot.metadata.hasPendingWrites;
    const prev = this.collections.get(key);

    let status: CollectionSyncState['status'] = 'SINCRONIZADO';
    if (hasPendingWrites) {
      status = 'PENDIENTE';
    } else if (fromCache && !this.online) {
      status = 'CACHE_LOCAL';
    } else if (fromCache) {
      status = 'SINCRONIZANDO';
    }

    const serverConfirmed = !fromCache && !hasPendingWrites && this.online;
    if (serverConfirmed) {
      this.lastServerConfirmAtIso = nowIso;
    }

    this.collections.set(key, {
      key,
      label,
      docCount: snapshot.exists() ? 1 : 0,
      pendingWritesCount: hasPendingWrites ? 1 : 0,
      fromCache,
      hasPendingWrites,
      status,
      lastUpdateAtIso: nowIso,
      lastServerConfirmAtIso: serverConfirmed
        ? nowIso
        : prev?.lastServerConfirmAtIso || null,
      lastError: null,
    });
    this.invalidate();
  }

  reportCollectionError(key: string, label: string, err: unknown) {
    const nowIso = new Date().toISOString();
    const message = err instanceof Error ? err.message : String(err || 'Error de lectura');
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: string }).code || '')
        : undefined;

    const prev = this.collections.get(key);
    this.collections.set(key, {
      key,
      label,
      docCount: prev?.docCount ?? 0,
      pendingWritesCount: prev?.pendingWritesCount ?? 0,
      fromCache: prev?.fromCache ?? true,
      hasPendingWrites: prev?.hasPendingWrites ?? false,
      status: 'ERROR',
      lastUpdateAtIso: nowIso,
      lastServerConfirmAtIso: prev?.lastServerConfirmAtIso ?? null,
      lastError: message,
    });

    this.errors = [
      {
        id: `syncerr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        collectionKey: key,
        collectionLabel: label,
        message: message.slice(0, 260),
        code,
        atIso: nowIso,
      },
      ...this.errors,
    ].slice(0, 25);

    this.invalidate();
  }

  async refreshServerHealth(): Promise<ServerSyncHealthPayload | null> {
    try {
      const res = await fetch('/api/sync/server-health', {
        credentials: 'include',
        headers: { 'X-Requested-With': 'SST-DATASTOCK' },
      });
      if (!res.ok) return null;
      const json = (await res.json()) as ServerSyncHealthPayload;
      this.serverHealth = json;
      this.serverHealthCheckedAtIso = new Date().toISOString();
      this.invalidate();
      return json;
    } catch {
      return null;
    }
  }

  async verifySyncNow(triggerAdminReconcile = false): Promise<{
    reachable: boolean;
    latencyMs: number;
    error?: string;
    serverHealth: ServerSyncHealthPayload | null;
  }> {
    this.verifyingNow = true;
    this.invalidate();
    try {
      const fbProbe = await verifyFirestoreServerReachability();
      if (fbProbe.reachable) {
        this.online = true;
        this.lastServerConfirmAtIso = new Date().toISOString();
      }

      let health: ServerSyncHealthPayload | null = null;
      if (triggerAdminReconcile) {
        try {
          const res = await fetch('/api/admin/sync/reconcile-server', {
            method: 'POST',
            credentials: 'include',
            headers: {
              'Content-Type': 'application/json',
              'X-Requested-With': 'SST-DATASTOCK',
            },
            body: JSON.stringify({}),
          });
          if (res.ok) {
            health = (await res.json()) as ServerSyncHealthPayload;
            this.serverHealth = health;
            this.serverHealthCheckedAtIso = new Date().toISOString();
          }
        } catch {
          health = await this.refreshServerHealth();
        }
      } else {
        health = await this.refreshServerHealth();
      }

      return {
        reachable: fbProbe.reachable,
        latencyMs: fbProbe.latencyMs,
        error: fbProbe.error,
        serverHealth: health,
      };
    } finally {
      this.verifyingNow = false;
      this.invalidate();
    }
  }

  getSnapshot = (): SyncStoreSnapshot => {
    if (this.cachedSnapshot) return this.cachedSnapshot;

    const list = Array.from(this.collections.values());
    const pendingWritesTotal = list.reduce((sum, c) => sum + c.pendingWritesCount, 0);
    const hasAnyPending = pendingWritesTotal > 0 || list.some((c) => c.hasPendingWrites);
    const errorCount = list.filter((c) => c.status === 'ERROR').length;
    const syncedCount = list.filter((c) => c.status === 'SINCRONIZADO').length;
    const syncingCount = list.filter((c) => c.status === 'SINCRONIZANDO').length;

    let status: GlobalSyncStatus = 'CONECTADO_SINCRONIZADO';
    let statusLabel = 'CONECTADO Y SINCRONIZADO';
    let statusDescription = 'Base de datos en tiempo real verificada con el servidor.';

    if (!this.online) {
      status = 'SIN_INTERNET';
      statusLabel = 'SIN INTERNET';
      statusDescription =
        pendingWritesTotal > 0
          ? `Trabajando con caché local (${pendingWritesTotal} cambios por subir al reconectar).`
          : 'Sin conexión de red; leyendo caché local persistente.';
    } else if (errorCount > 0) {
      status = 'ERROR_SINCRONIZACION';
      statusLabel = 'ERROR DE SINCRONIZACIÓN';
      statusDescription = `${errorCount} módulo(s) reportan error de lectura o permisos en Firestore.`;
    } else if (hasAnyPending) {
      status = 'CAMBIOS_PENDIENTES';
      statusLabel = `CAMBIOS PENDIENTES (${Math.max(1, pendingWritesTotal)})`;
      statusDescription = 'Subiendo escrituras locales hacia Firestore en tiempo real.';
    } else if (this.verifyingNow || syncingCount > 0) {
      status = 'SINCRONIZANDO';
      statusLabel = 'SINCRONIZANDO DATOS';
      statusDescription = 'Verificando estado actualizado con la base de datos.';
    }

    this.cachedSnapshot = {
      online: this.online,
      status,
      statusLabel,
      statusDescription,
      pendingWritesTotal,
      activeCollectionsCount: list.length,
      syncedCollectionsCount: syncedCount,
      errorCollectionsCount: errorCount,
      lastServerConfirmAtIso: this.lastServerConfirmAtIso,
      lastSnapshotsInSyncAtIso: this.lastSnapshotsInSyncAtIso,
      persistenceMode: firebaseRuntimeMeta.persistenceMode,
      projectId: firebaseRuntimeMeta.projectId,
      firestoreDatabaseId: firebaseRuntimeMeta.firestoreDatabaseId,
      collections: list,
      errors: this.errors,
      serverHealth: this.serverHealth,
      serverHealthCheckedAtIso: this.serverHealthCheckedAtIso,
      verifyingNow: this.verifyingNow,
    };

    return this.cachedSnapshot;
  };
}

export const syncManager = new SyncTelemetryManager();
