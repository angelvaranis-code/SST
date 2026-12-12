import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Bell,
  BellOff,
  BellRing,
  CheckCheck,
  Clock,
  ExternalLink,
  PackageX,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { AppNotification } from '../types';
import { formatDateTimeEs } from '../utils/imageUtils';
import {
  archiveNotification,
  markAllNotificationsRead,
  markNotificationRead,
} from '../services/inventoryService';
import {
  fetchVapidPublicKeyClient,
  subscribeWebPushClient,
  unsubscribeWebPushClient,
} from '../services/authClient';

interface NotificationCenterProps {
  notifications: AppNotification[];
  onOpenNotificationTarget: (notif: AppNotification) => void;
  onNotify: (title: string, description: string, variant?: 'success' | 'warning' | 'error' | 'info') => void;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export const NotificationCenter: React.FC<NotificationCenterProps> = ({
  notifications,
  onOpenNotificationTarget,
  onNotify,
}) => {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<'activas' | 'archivadas'>('activas');
  const [pushSupported, setPushSupported] = useState(false);
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [permissionState, setPermissionState] = useState<NotificationPermission>('default');

  useEffect(() => {
    const supported =
      typeof window !== 'undefined' &&
      'Notification' in window &&
      'serviceWorker' in navigator &&
      'PushManager' in window;
    setPushSupported(supported);
    if (supported) {
      setPermissionState(Notification.permission);
      fetchVapidPublicKeyClient()
        .then((res) => setPushSubscribed(res.subscribed))
        .catch(() => undefined);
    }
  }, [open]);

  const activeList = notifications.filter((n) => !n.archived);
  const archivedList = notifications.filter((n) => n.archived);
  const unreadCount = activeList.filter((n) => !n.isRead).length;
  const visibleList = tab === 'activas' ? activeList : archivedList;

  const handleTogglePush = async () => {
    if (!pushSupported) {
      onNotify(
        'Push no compatible',
        'Este navegador o dispositivo no soporta notificaciones Web Push.',
        'warning',
      );
      return;
    }

    setPushBusy(true);
    try {
      const registration = await navigator.serviceWorker.ready;
      if (pushSubscribed) {
        const existingSub = await registration.pushManager.getSubscription();
        if (existingSub) {
          await unsubscribeWebPushClient(existingSub.endpoint);
          await existingSub.unsubscribe().catch(() => undefined);
        } else {
          await unsubscribeWebPushClient();
        }
        setPushSubscribed(false);
        onNotify('Notificaciones Push desactivadas', 'Se mantendrán las alertas internas en la app.', 'info');
        return;
      }

      const perm = await Notification.requestPermission();
      setPermissionState(perm);
      if (perm !== 'granted') {
        onNotify(
          'Permiso denegado',
          'Debes autorizar notificaciones en el navegador para recibir avisos en este dispositivo.',
          'warning',
        );
        return;
      }

      const { publicKey } = await fetchVapidPublicKeyClient();
      const sub = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey) as unknown as BufferSource,
      });
      await subscribeWebPushClient(sub.toJSON());
      setPushSubscribed(true);
      onNotify(
        'Notificaciones en dispositivo activadas',
        'Recibirás alertas urgentes de stock agotado y recordatorios en este equipo.',
        'success',
      );
    } catch {
      onNotify(
        'No se pudo activar Push en este entorno',
        'El centro de notificaciones interno seguirá funcionando con normalidad.',
        'warning',
      );
    } finally {
      setPushBusy(false);
    }
  };

  const getIcon = (notif: AppNotification) => {
    if (notif.type === 'PRODUCTO_AGOTADO') {
      return <PackageX className="w-4 h-4 text-[#FF5C70] shrink-0 mt-0.5" />;
    }
    if (notif.type === 'STOCK_BAJO' || notif.type === 'ENTREGA_VENCIDA') {
      return <AlertTriangle className="w-4 h-4 text-[#FFB84D] shrink-0 mt-0.5" />;
    }
    if (notif.type === 'RECORDATORIO_PROXIMO') {
      return <Clock className="w-4 h-4 text-[#E31B36] shrink-0 mt-0.5" />;
    }
    return <Bell className="w-4 h-4 text-[#D3D6DB] shrink-0 mt-0.5" />;
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label="Centro de notificaciones"
        className="relative p-2 rounded-xl bg-[#454B54] border border-[#626A75] text-white hover:border-[#E31B36] min-w-[40px] min-h-[40px] flex items-center justify-center transition"
      >
        <Bell className={`w-4 h-4 ${unreadCount > 0 ? 'text-[#E31B36]' : 'text-[#D3D6DB]'}`} />
        {unreadCount > 0 && (
          <span className="absolute -top-1.5 -right-1.5 min-w-[19px] h-[19px] px-1 rounded-full bg-[#C8102E] text-white text-[10px] font-mono-data font-bold flex items-center justify-center shadow">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      <AnimatePresence>
        {open && (
          <>
            <div
              onClick={() => setOpen(false)}
              className="fixed inset-0 z-40 bg-black/45"
            />
            <motion.div
              initial={{ opacity: 0, y: 8, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 6, scale: 0.98 }}
              transition={{ duration: 0.16 }}
              className="fixed sm:absolute right-3 sm:right-0 top-14 sm:top-12 z-50 w-[calc(100vw-24px)] sm:w-[410px] max-h-[82vh] rounded-3xl bg-[#3B4048] border border-[#626A75] shadow-[0_24px_64px_rgba(0,0,0,0.6)] flex flex-col overflow-hidden"
            >
              {/* Header */}
              <div className="p-4 border-b border-[#626A75] flex items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
                    Centro de notificaciones
                    {unreadCount > 0 && (
                      <span className="text-[11px] font-mono-data px-2 py-0.5 rounded bg-[#C8102E]/25 text-white border border-[#E31B36]/40">
                        {unreadCount} nuevas
                      </span>
                    )}
                  </h3>
                  <p className="text-[11px] text-[#D3D6DB]">
                    Alertas de stock, vencimientos y recordatorios
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Cerrar notificaciones"
                  className="p-1.5 rounded-xl text-[#D3D6DB] hover:text-white hover:bg-[#454B54]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Tabs & Push Control */}
              <div className="px-4 py-2.5 bg-[#30343B]/80 border-b border-[#626A75] flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setTab('activas')}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition ${
                      tab === 'activas'
                        ? 'bg-[#C8102E] text-white'
                        : 'text-[#D3D6DB] hover:text-white'
                    }`}
                  >
                    Activas ({activeList.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab('archivadas')}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition ${
                      tab === 'archivadas'
                        ? 'bg-[#C8102E] text-white'
                        : 'text-[#D3D6DB] hover:text-white'
                    }`}
                  >
                    Archivadas ({archivedList.length})
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      onClick={() => markAllNotificationsRead(notifications).catch(() => undefined)}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#E31B36] hover:underline px-2 py-1"
                    >
                      <CheckCheck className="w-3.5 h-3.5" />
                      Leer todas
                    </button>
                  )}
                  {pushSupported && (
                    <button
                      type="button"
                      disabled={pushBusy}
                      onClick={handleTogglePush}
                      title={
                        permissionState === 'denied'
                          ? 'Permiso bloqueado en navegador'
                          : pushSubscribed
                            ? 'Desactivar notificaciones push en este dispositivo'
                            : 'Activar notificaciones push en este dispositivo'
                      }
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition ${
                        pushSubscribed
                          ? 'bg-[#C8102E]/20 border-[#E31B36]/50 text-white'
                          : 'bg-[#454B54] border-[#626A75] text-[#D3D6DB] hover:text-white'
                      }`}
                    >
                      {pushSubscribed ? (
                        <>
                          <BellRing className="w-3.5 h-3.5 text-[#E31B36]" />
                          Push activo
                        </>
                      ) : (
                        <>
                          <BellOff className="w-3.5 h-3.5" />
                          Activar Push
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>

              {/* List */}
              <div className="flex-1 overflow-y-auto divide-y divide-[#626A75]/60">
                {visibleList.length === 0 ? (
                  <div className="p-8 text-center space-y-2">
                    <Bell className="w-8 h-8 text-[#D3D6DB]/40 mx-auto" />
                    <p className="text-xs font-semibold text-white">
                      {tab === 'activas'
                        ? 'Sin notificaciones activas'
                        : 'Sin notificaciones archivadas'}
                    </p>
                    <p className="text-[11px] text-[#D3D6DB]">
                      Las alertas de stock bajo, productos agotados y recordatorios aparecerán aquí.
                    </p>
                  </div>
                ) : (
                  visibleList.slice(0, 60).map((notif) => (
                    <div
                      key={notif.id}
                      className={`p-3.5 transition hover:bg-[#454B54]/70 ${
                        !notif.isRead && !notif.archived ? 'bg-[#454B54]/40' : ''
                      }`}
                    >
                      <div className="flex items-start gap-2.5">
                        {getIcon(notif)}
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-start justify-between gap-2">
                            <p
                              className={`text-xs font-bold leading-snug ${
                                notif.severity === 'URGENT'
                                  ? 'text-[#FF5C70]'
                                  : !notif.isRead
                                    ? 'text-white'
                                    : 'text-[#D3D6DB]'
                              }`}
                            >
                              {notif.title}
                            </p>
                            {!notif.isRead && !notif.archived && (
                              <span className="w-2 h-2 rounded-full bg-[#E31B36] shrink-0 mt-1" />
                            )}
                          </div>
                          <p className="text-[11px] text-[#D3D6DB] leading-relaxed">
                            {notif.message}
                          </p>
                          <div className="flex items-center justify-between gap-2 pt-1">
                            <span className="text-[10px] font-mono-data text-[#D3D6DB]/80">
                              {formatDateTimeEs(notif.createdAtIso)}
                            </span>
                            <div className="flex items-center gap-2">
                              {notif.relatedType && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (!notif.isRead) {
                                      markNotificationRead(notif.id).catch(() => undefined);
                                    }
                                    setOpen(false);
                                    onOpenNotificationTarget(notif);
                                  }}
                                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#E31B36] hover:underline"
                                >
                                  Abrir
                                  <ExternalLink className="w-3 h-3" />
                                </button>
                              )}
                              {!notif.archived && (
                                <button
                                  type="button"
                                  onClick={() => archiveNotification(notif.id).catch(() => undefined)}
                                  title="Archivar"
                                  className="text-[#D3D6DB] hover:text-white p-0.5"
                                >
                                  <Archive className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
};
