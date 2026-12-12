import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CloudOff,
  Database,
  RefreshCw,
  UploadCloud,
} from 'lucide-react';
import { syncManager } from '../services/syncService';
import { isAdminAccount, UserAccount } from '../types';
import { formatDateTimeEs } from '../utils/imageUtils';

interface SyncStatusBadgeProps {
  user: UserAccount;
  onOpenSyncCenter?: () => void;
  onNotify?: (
    title: string,
    description: string,
    variant?: 'success' | 'warning' | 'error' | 'info',
  ) => void;
}

export const SyncStatusBadge: React.FC<SyncStatusBadgeProps> = ({
  user,
  onOpenSyncCenter,
  onNotify,
}) => {
  const snap = useSyncExternalStore(syncManager.subscribe, syncManager.getSnapshot);
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const isAdmin = isAdminAccount(user);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  const visual = (() => {
    switch (snap.status) {
      case 'SIN_INTERNET':
        return {
          dotClass: 'bg-amber-400',
          borderClass: 'border-amber-400/50 text-amber-200',
          icon: <CloudOff className="w-3.5 h-3.5 text-amber-300 shrink-0" />,
          shortLabel: 'Sin internet',
        };
      case 'ERROR_SINCRONIZACION':
        return {
          dotClass: 'bg-[#FF5C70]',
          borderClass: 'border-[#FF5C70]/60 text-[#FF5C70]',
          icon: <AlertTriangle className="w-3.5 h-3.5 text-[#FF5C70] shrink-0" />,
          shortLabel: 'Error sync',
        };
      case 'CAMBIOS_PENDIENTES':
        return {
          dotClass: 'bg-sky-400 animate-pulse',
          borderClass: 'border-sky-400/50 text-sky-200',
          icon: <UploadCloud className="w-3.5 h-3.5 text-sky-300 shrink-0" />,
          shortLabel: `Pendientes (${Math.max(1, snap.pendingWritesTotal)})`,
        };
      case 'SINCRONIZANDO':
        return {
          dotClass: 'bg-sky-400 animate-pulse',
          borderClass: 'border-[#626A75] text-[#D3D6DB]',
          icon: <RefreshCw className="w-3.5 h-3.5 text-sky-300 animate-spin shrink-0" />,
          shortLabel: 'Sincronizando',
        };
      default:
        return {
          dotClass: 'bg-emerald-400',
          borderClass: 'border-[#626A75] text-white',
          icon: <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />,
          shortLabel: 'Sincronizado',
        };
    }
  })();

  const handleManualVerify = async () => {
    const res = await syncManager.verifySyncNow(isAdmin);
    if (res.reachable) {
      onNotify?.(
        'Sincronización verificada',
        `Conexión confirmada con Firestore en ${res.latencyMs} ms.`,
        'success',
      );
    } else {
      onNotify?.(
        'Sin respuesta directa del servidor',
        res.error || 'Trabajando con caché local persistente hasta restablecer conexión.',
        'warning',
      );
    }
  };

  return (
    <div ref={wrapperRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title={`${snap.statusLabel} — ${snap.statusDescription}`}
        aria-label={`Estado de sincronización: ${snap.statusLabel}`}
        className={`inline-flex items-center gap-2 rounded-xl bg-[#3B4048] border ${visual.borderClass} px-2.5 sm:px-3 py-1.5 text-xs font-semibold hover:border-[#E31B36] transition min-h-[38px]`}
      >
        <span className={`w-2 h-2 rounded-full ${visual.dotClass} shrink-0`} />
        {visual.icon}
        <span className="hidden md:inline whitespace-nowrap">{visual.shortLabel}</span>
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-2xl bg-[#3B4048] border border-[#626A75] shadow-2xl p-4 z-50 space-y-3 text-left">
          <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-[#626A75]">
            <div className="min-w-0">
              <p className="text-xs font-bold text-white flex items-center gap-1.5">
                {visual.icon}
                <span>{snap.statusLabel}</span>
              </p>
              <p className="text-[11px] text-[#D3D6DB] mt-0.5 leading-snug">
                {snap.statusDescription}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 text-[11px]">
            <div className="rounded-xl bg-[#30343B] border border-[#626A75]/70 p-2.5">
              <p className="text-[#D3D6DB]">Caché local</p>
              <p className="font-semibold text-white mt-0.5">
                {snap.persistenceMode === 'PERSISTENT_MULTI_TAB'
                  ? 'Persistente multi-pestaña'
                  : 'Memoria activa'}
              </p>
            </div>
            <div className="rounded-xl bg-[#30343B] border border-[#626A75]/70 p-2.5">
              <p className="text-[#D3D6DB]">Módulos activos</p>
              <p className="font-mono-data font-bold text-white mt-0.5">
                {snap.syncedCollectionsCount}/{snap.activeCollectionsCount} confirmados
              </p>
            </div>
            <div className="rounded-xl bg-[#30343B] border border-[#626A75]/70 p-2.5 col-span-2">
              <p className="text-[#D3D6DB]">Última confirmación del servidor</p>
              <p className="font-mono-data font-semibold text-white mt-0.5">
                {snap.lastServerConfirmAtIso
                  ? formatDateTimeEs(snap.lastServerConfirmAtIso)
                  : 'Esperando confirmación en vivo...'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              disabled={snap.verifyingNow}
              onClick={handleManualVerify}
              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#454B54] border border-[#626A75] hover:border-[#E31B36] px-3 py-2 text-xs font-semibold text-white disabled:opacity-60"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 text-[#E31B36] ${snap.verifyingNow ? 'animate-spin' : ''}`}
              />
              {snap.verifyingNow ? 'Verificando...' : 'Verificar ahora'}
            </button>

            {isAdmin && onOpenSyncCenter && (
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onOpenSyncCenter();
                }}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#C8102E] hover:bg-[#A30E26] px-3 py-2 text-xs font-bold text-white"
              >
                <Database className="w-3.5 h-3.5" />
                Centro sync
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
