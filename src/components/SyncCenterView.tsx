import React, { useEffect, useState, useSyncExternalStore } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  CloudOff,
  Database,
  HardDrive,
  RefreshCw,
  Server,
  ShieldCheck,
  UploadCloud,
} from 'lucide-react';
import { syncManager } from '../services/syncService';
import { formatDateTimeEs } from '../utils/imageUtils';

interface SyncCenterViewProps {
  onNotify: (
    title: string,
    description: string,
    variant?: 'success' | 'warning' | 'error' | 'info',
  ) => void;
}

export const SyncCenterView: React.FC<SyncCenterViewProps> = ({ onNotify }) => {
  const snap = useSyncExternalStore(syncManager.subscribe, syncManager.getSnapshot);
  const [lastLatencyMs, setLastLatencyMs] = useState<number | null>(null);
  const [reconciling, setReconciling] = useState(false);

  useEffect(() => {
    syncManager.refreshServerHealth().catch(() => undefined);
  }, []);

  const handleVerifyAndReconcile = async () => {
    setReconciling(true);
    try {
      const res = await syncManager.verifySyncNow(true);
      setLastLatencyMs(res.latencyMs);
      if (res.reachable && res.serverHealth?.ok) {
        onNotify(
          'Reconciliación completada',
          `Firestore verificado en ${res.latencyMs} ms y estado del servidor actualizado.`,
          'success',
        );
      } else if (!res.reachable) {
        onNotify(
          'Conectividad limitada',
          res.error || 'No hubo respuesta directa del servidor de Firestore.',
          'warning',
        );
      }
    } finally {
      setReconciling(false);
    }
  };

  const statusTone = (() => {
    switch (snap.status) {
      case 'SIN_INTERNET':
        return 'bg-amber-400/15 border-amber-400/45 text-amber-200';
      case 'ERROR_SINCRONIZACION':
        return 'bg-[#FF5C70]/15 border-[#FF5C70]/50 text-[#FF5C70]';
      case 'CAMBIOS_PENDIENTES':
        return 'bg-sky-400/15 border-sky-400/45 text-sky-200';
      case 'SINCRONIZANDO':
        return 'bg-[#454B54] border-[#626A75] text-white';
      default:
        return 'bg-emerald-500/15 border-emerald-400/45 text-emerald-300';
    }
  })();

  const collectionBadge = (status: string) => {
    switch (status) {
      case 'SINCRONIZADO':
        return 'bg-emerald-500/15 border-emerald-400/45 text-emerald-300';
      case 'PENDIENTE':
        return 'bg-sky-500/15 border-sky-400/45 text-sky-300';
      case 'CACHE_LOCAL':
        return 'bg-amber-400/15 border-amber-400/45 text-amber-200';
      case 'ERROR':
        return 'bg-[#FF5C70]/15 border-[#FF5C70]/45 text-[#FF5C70]';
      default:
        return 'bg-[#454B54] border-[#626A75] text-[#D3D6DB]';
    }
  };

  const sh = snap.serverHealth;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-white tracking-tight flex items-center gap-2.5">
            <Database className="w-7 h-7 text-[#E31B36]" />
            Centro de sincronización
          </h1>
          <p className="text-sm text-[#D3D6DB] mt-0.5">
            Verificación real en vivo de persistencia local, Firestore multi-dispositivo y estado del servidor
          </p>
        </div>

        <button
          type="button"
          disabled={reconciling || snap.verifyingNow}
          onClick={handleVerifyAndReconcile}
          className="inline-flex items-center justify-center gap-2 rounded-2xl bg-[#C8102E] hover:bg-[#A30E26] disabled:opacity-60 text-white font-bold text-xs sm:text-sm px-5 py-3 transition min-h-[46px] shrink-0"
        >
          <RefreshCw
            className={`w-4 h-4 ${reconciling || snap.verifyingNow ? 'animate-spin' : ''}`}
          />
          {reconciling || snap.verifyingNow
            ? 'Verificando y reconciliando...'
            : 'Verificar y reconciliar ahora'}
        </button>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="rounded-2xl bg-[#3B4048] border border-[#626A75] p-4 space-y-2">
          <p className="text-xs text-[#D3D6DB] flex items-center gap-1.5">
            {snap.online ? (
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <CloudOff className="w-3.5 h-3.5 text-amber-300" />
            )}
            Estado global en vivo
          </p>
          <div className={`inline-flex items-center px-2.5 py-1 rounded-lg border text-xs font-bold ${statusTone}`}>
            {snap.statusLabel}
          </div>
          <p className="text-[11px] text-[#D3D6DB] leading-snug">{snap.statusDescription}</p>
        </div>

        <div className="rounded-2xl bg-[#3B4048] border border-[#626A75] p-4 space-y-1.5">
          <p className="text-xs text-[#D3D6DB] flex items-center gap-1.5">
            <HardDrive className="w-3.5 h-3.5 text-[#E31B36]" />
            Caché offline del navegador
          </p>
          <p className="font-display text-base font-bold text-white">
            {snap.persistenceMode === 'PERSISTENT_MULTI_TAB'
              ? 'IndexedDB Multi-Pestaña'
              : 'Memoria de sesión'}
          </p>
          <p className="text-[11px] font-mono-data text-[#D3D6DB] truncate">
            Proyecto: {snap.projectId}
          </p>
          <p className="text-[11px] font-mono-data text-[#D3D6DB] truncate">
            DB: {snap.firestoreDatabaseId}
          </p>
        </div>

        <div className="rounded-2xl bg-[#3B4048] border border-[#626A75] p-4 space-y-1.5">
          <p className="text-xs text-[#D3D6DB] flex items-center gap-1.5">
            <UploadCloud className="w-3.5 h-3.5 text-[#E31B36]" />
            Escrituras y confirmación
          </p>
          <p className="font-mono-data text-2xl font-bold text-white">
            {snap.syncedCollectionsCount}/{snap.activeCollectionsCount}
          </p>
          <p className="text-[11px] text-[#D3D6DB]">
            Pendientes de subida:{' '}
            <strong className="text-white font-mono-data">{snap.pendingWritesTotal}</strong>
            {lastLatencyMs !== null ? ` · Latencia: ${lastLatencyMs} ms` : ''}
          </p>
          <p className="text-[11px] text-[#D3D6DB]">
            Última confirmación:{' '}
            <span className="text-white font-mono-data">
              {snap.lastServerConfirmAtIso
                ? formatDateTimeEs(snap.lastServerConfirmAtIso)
                : 'Pendiente'}
            </span>
          </p>
        </div>

        <div className="rounded-2xl bg-[#3B4048] border border-[#626A75] p-4 space-y-1.5">
          <p className="text-xs text-[#D3D6DB] flex items-center gap-1.5">
            <Server className="w-3.5 h-3.5 text-[#E31B36]" />
            Servidor y configuración
          </p>
          <p className="font-display text-base font-bold text-white">
            {sh ? `Versión ${sh.appVersion}` : 'Consultando backend...'}
          </p>
          <p className="text-[11px] text-[#D3D6DB]">
            IA SST:{' '}
            <strong className="text-white">{sh?.aiConfig.source || '-'}</strong> (
            {sh?.aiConfig.model || '-'})
          </p>
          <p className="text-[11px] text-[#D3D6DB]">
            TTL sesión:{' '}
            <strong className="text-white font-mono-data">
              {sh ? `${sh.auth.sessionTtlMinutes} min (${sh.auth.sessionTtlSource})` : '-'}
            </strong>
          </p>
        </div>
      </div>

      {/* Server Health Panel */}
      {sh && (
        <div className="rounded-3xl bg-[#3B4048] border border-[#626A75] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#626A75] pb-3">
            <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-[#E31B36]" />
              Salud persistente del servidor (Firestore-backed)
            </h2>
            <span className="text-[11px] font-mono-data text-[#D3D6DB]">
              Hora servidor Bolivia: {sh.serverTime.dateDisplay} · {sh.serverTime.time24}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div className="rounded-2xl bg-[#30343B] border border-[#626A75] p-3.5 space-y-1">
              <p className="text-[#D3D6DB] font-semibold">Directorio de usuarios</p>
              <p className="text-white">
                Activos/hidratados: <strong className="font-mono-data">{sh.auth.userCount}</strong>
              </p>
              <p className="text-[#D3D6DB]">
                Firestore sincronizados:{' '}
                <strong className="text-white font-mono-data">
                  {sh.auth.firestoreSyncedUsersCount}
                </strong>{' '}
                · Pendientes:{' '}
                <strong
                  className={`font-mono-data ${
                    sh.auth.pendingSyncUsersCount > 0 ? 'text-amber-300' : 'text-emerald-300'
                  }`}
                >
                  {sh.auth.pendingSyncUsersCount}
                </strong>
              </p>
              <p className="text-[#D3D6DB]">
                Sesiones activas: <strong className="text-white font-mono-data">{sh.auth.activeSessionsCount}</strong>
              </p>
            </div>

            <div className="rounded-2xl bg-[#30343B] border border-[#626A75] p-3.5 space-y-1">
              <p className="text-[#D3D6DB] font-semibold">Worker automático (Recordatorios / Stock)</p>
              <p className="text-white">
                Estado:{' '}
                <strong className={sh.automation.isRunning ? 'text-emerald-300' : 'text-amber-300'}>
                  {sh.automation.isRunning ? 'ACTIVO EN SEGUNDO PLANO' : 'EN ESPERA'}
                </strong>
              </p>
              <p className="text-[#D3D6DB]">
                Último barrido recordatorios:{' '}
                <span className="text-white font-mono-data">
                  {sh.automation.lastRemindersRunAtIso
                    ? formatDateTimeEs(sh.automation.lastRemindersRunAtIso)
                    : 'Pendiente'}
                </span>
              </p>
              <p className="text-[#D3D6DB]">
                Última evaluación stock:{' '}
                <span className="text-white font-mono-data">
                  {sh.automation.lastStockCheckAtIso
                    ? formatDateTimeEs(sh.automation.lastStockCheckAtIso)
                    : 'Pendiente'}
                </span>
              </p>
              {sh.automation.lastError && (
                <p className="text-[#FF5C70] text-[11px]">{sh.automation.lastError}</p>
              )}
            </div>

            <div className="rounded-2xl bg-[#30343B] border border-[#626A75] p-3.5 space-y-1">
              <p className="text-[#D3D6DB] font-semibold">Notificaciones Push y Config IA</p>
              <p className="text-white">
                Suscripciones Push en Firestore:{' '}
                <strong className="font-mono-data">{sh.push.totalSubscriptions}</strong>
              </p>
              <p className="text-[#D3D6DB]">
                Origen llaves VAPID:{' '}
                <strong className="text-white">
                  {sh.push.vapidFromEnv ? 'Cloud Run Env' : 'Firestore / Runtime'}
                </strong>
              </p>
              <p className="text-[#D3D6DB]">
                Última lectura aiConfig:{' '}
                <span className="text-white font-mono-data">
                  {sh.aiConfig.lastSyncedAtIso
                    ? formatDateTimeEs(sh.aiConfig.lastSyncedAtIso)
                    : 'Al iniciar'}
                </span>
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Per-Collection Sync Table */}
      <div className="rounded-3xl bg-[#3B4048] border border-[#626A75] p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
            <Activity className="w-5 h-5 text-[#E31B36]" />
            Estado por colección sincronizada ({snap.collections.length})
          </h2>
          {snap.lastSnapshotsInSyncAtIso && (
            <span className="text-[11px] font-mono-data text-[#D3D6DB]">
              Snapshot global en línea: {formatDateTimeEs(snap.lastSnapshotsInSyncAtIso)}
            </span>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#626A75] text-[#D3D6DB]">
                <th className="py-2.5 pr-3 font-semibold">Colección / Módulo</th>
                <th className="py-2.5 px-3 font-semibold">Estado</th>
                <th className="py-2.5 px-3 font-semibold text-right">Registros</th>
                <th className="py-2.5 px-3 font-semibold text-right">Pendientes</th>
                <th className="py-2.5 px-3 font-semibold">Origen</th>
                <th className="py-2.5 pl-3 font-semibold">Confirmado servidor</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#626A75]/50">
              {snap.collections.map((col) => (
                <tr key={col.key} className="hover:bg-[#454B54]/40">
                  <td className="py-2.5 pr-3">
                    <p className="font-semibold text-white">{col.label}</p>
                    {col.lastError && (
                      <p className="text-[11px] text-[#FF5C70] mt-0.5">{col.lastError}</p>
                    )}
                  </td>
                  <td className="py-2.5 px-3">
                    <span
                      className={`inline-flex px-2 py-0.5 rounded border text-[10px] font-bold ${collectionBadge(
                        col.status,
                      )}`}
                    >
                      {col.status}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono-data text-white">
                    {col.docCount}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono-data text-white">
                    {col.pendingWritesCount}
                  </td>
                  <td className="py-2.5 px-3 text-[#D3D6DB]">
                    {col.fromCache ? 'Caché local' : 'Servidor'}
                  </td>
                  <td className="py-2.5 pl-3 font-mono-data text-[#D3D6DB]">
                    {col.lastServerConfirmAtIso
                      ? formatDateTimeEs(col.lastServerConfirmAtIso)
                      : 'Pendiente'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Sync Error Log */}
      <div className="rounded-3xl bg-[#3B4048] border border-[#626A75] p-5 space-y-3">
        <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
          <AlertTriangle className="w-5 h-5 text-[#E31B36]" />
          Registro de errores de sincronización ({snap.errors.length})
        </h2>

        {snap.errors.length === 0 ? (
          <p className="text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-400/30 rounded-xl px-3.5 py-2.5">
            No se registraron errores de lectura, red o permisos durante la sesión actual.
          </p>
        ) : (
          <div className="space-y-2 max-h-64 overflow-y-auto">
            {snap.errors.map((err) => (
              <div
                key={err.id}
                className="rounded-xl bg-[#30343B] border border-[#FF5C70]/40 px-3.5 py-2.5 text-xs space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-[#FF5C70]">
                    {err.collectionLabel}
                    {err.code ? ` (${err.code})` : ''}
                  </span>
                  <span className="font-mono-data text-[11px] text-[#D3D6DB]">
                    {formatDateTimeEs(err.atIso)}
                  </span>
                </div>
                <p className="text-[#D3D6DB]">{err.message}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
