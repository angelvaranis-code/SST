import React, { useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  BarChart3,
  Boxes,
  CalendarClock,
  Database,
  History,
  Home,
  KeyRound,
  LogOut,
  Menu,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Sparkles,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { AppNotification, hasUserPermission, isAdminAccount, UserAccount, ViewId } from '../types';
import { BrandLogo } from './BrandLogo';
import { PWAInstallButton, OfflineBanner } from './PWAInstallButton';
import { NotificationCenter } from './NotificationCenter';
import { SyncStatusBadge } from './SyncStatusBadge';

interface LayoutProps {
  user: UserAccount;
  activeView: ViewId;
  pendingUsersCount: number;
  pendingTasksBadgeCount: number;
  notifications: AppNotification[];
  onNavigate: (view: ViewId) => void;
  onOpenSearch: () => void;
  onOpenNotificationTarget: (notif: AppNotification) => void;
  onNotify: (title: string, description: string, variant?: 'success' | 'warning' | 'error' | 'info') => void;
  onQuickAction: (action: 'new_product' | 'intake' | 'delivery' | 'new_worker') => void;
  onOpenChangePassword: () => void;
  onSignOut: () => Promise<void>;
  children: React.ReactNode;
}

export const Layout: React.FC<LayoutProps> = ({
  user,
  activeView,
  pendingUsersCount,
  pendingTasksBadgeCount,
  notifications,
  onNavigate,
  onOpenSearch,
  onOpenNotificationTarget,
  onNotify,
  onQuickAction,
  onOpenChangePassword,
  onSignOut,
  children,
}) => {
  const [fabOpen, setFabOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const isAdmin = isAdminAccount(user);
  const canInvWrite = hasUserPermission(user, 'inventoryWrite');
  const canWorkersWrite = hasUserPermission(user, 'workersWrite');
  const canDeliver = hasUserPermission(user, 'delivery');
  const canOperateAny = canInvWrite || canWorkersWrite || canDeliver;

  const navItems: { id: ViewId; label: string; icon: React.ReactNode; show?: boolean; badge?: number }[] = [
    { id: 'dashboard', label: 'Inicio', icon: <Home className="w-4 h-4" />, show: hasUserPermission(user, 'dashboard') },
    { id: 'sst_ai', label: 'SST AI', icon: <Sparkles className="w-4 h-4" />, show: hasUserPermission(user, 'aiAssistant') },
    {
      id: 'pending',
      label: 'Pendientes',
      icon: <CalendarClock className="w-4 h-4" />,
      show: hasUserPermission(user, 'pendingTasks'),
      badge: pendingTasksBadgeCount > 0 ? pendingTasksBadgeCount : undefined,
    },
    { id: 'inventory', label: 'Inventario', icon: <Boxes className="w-4 h-4" />, show: hasUserPermission(user, 'inventoryRead') },
    { id: 'workers', label: 'Personal y dotaciones', icon: <Users className="w-4 h-4" />, show: hasUserPermission(user, 'workersRead') },
    {
      id: 'delivery',
      label: 'Registrar entrega',
      icon: <ArrowUpRight className="w-4 h-4" />,
      show: canDeliver,
    },
    { id: 'history', label: 'Historial', icon: <History className="w-4 h-4" />, show: hasUserPermission(user, 'historyRead') },
    { id: 'reports', label: 'Reportes', icon: <BarChart3 className="w-4 h-4" />, show: hasUserPermission(user, 'reports') },
    { id: 'backups', label: 'Respaldos', icon: <Database className="w-4 h-4" />, show: hasUserPermission(user, 'backups') },
    {
      id: 'users',
      label: 'ADMINISTRACIÓN DE USUARIOS',
      icon: <Shield className="w-4 h-4" />,
      show: isAdmin,
      badge: pendingUsersCount > 0 ? pendingUsersCount : undefined,
    },
    {
      id: 'sync_center',
      label: 'Centro de sincronización',
      icon: <RefreshCw className="w-4 h-4" />,
      show: isAdmin,
    },
  ];

  const handleQuickSelect = (action: 'new_product' | 'intake' | 'delivery' | 'new_worker') => {
    setFabOpen(false);
    onQuickAction(action);
  };

  return (
    <div className="min-h-screen bg-[#30343B] text-white flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-[264px] lg:fixed lg:inset-y-0 lg:left-0 bg-[#3B4048] border-r border-[#626A75] z-30">
        <div className="p-5 border-b border-[#626A75]">
          <BrandLogo size="md" showSubtitle />
        </div>

        <nav className="flex-1 p-4 space-y-1.5 overflow-y-auto">
          {navItems
            .filter((item) => item.show)
            .map((item) => {
              const active = activeView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition whitespace-nowrap ${
                    active
                      ? 'bg-[#C8102E] text-white font-bold shadow-md'
                      : 'text-[#D3D6DB] hover:text-white hover:bg-[#454B54]'
                  }`}
                >
                  <span className="flex items-center gap-3 min-w-0">
                    {item.icon}
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.badge !== undefined && (
                    <span
                      className={`text-[11px] font-mono-data font-bold px-1.5 py-0.5 rounded ${
                        active ? 'bg-white text-[#C8102E]' : 'bg-[#C8102E] text-white'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
        </nav>

        <div className="p-4 border-t border-[#626A75] space-y-3">
          <PWAInstallButton />

          <div className="flex items-center gap-3 pt-1">
            {user.photoURL ? (
              <img
                src={user.photoURL}
                alt={user.displayName}
                referrerPolicy="no-referrer"
                className="w-9 h-9 rounded-xl object-cover border border-[#626A75] shrink-0"
              />
            ) : (
              <div className="w-9 h-9 rounded-xl bg-[#454B54] border border-[#626A75] flex items-center justify-center text-xs font-bold shrink-0">
                {user.displayName.slice(0, 2).toUpperCase()}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-white truncate">
                {user.username ? `${user.username} · ${user.displayName}` : user.displayName}
              </p>
              <p className="text-[11px] text-[#E31B36] font-mono-data truncate">{user.role}</p>
            </div>
            <button
              type="button"
              onClick={onOpenChangePassword}
              title="Cambiar contraseña"
              aria-label="Cambiar contraseña"
              className="p-2 rounded-xl text-[#D3D6DB] hover:text-white hover:bg-[#454B54] transition shrink-0"
            >
              <KeyRound className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onSignOut}
              title="Cerrar sesión"
              aria-label="Cerrar sesión"
              className="p-2 rounded-xl text-[#D3D6DB] hover:text-[#FF5C70] hover:bg-[#454B54] transition shrink-0"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 lg:pl-[264px] flex flex-col min-h-screen">
        {/* Top Bar (Compact on mobile <= 52px, clean 3-zone on desktop) */}
        <header className="sticky top-0 z-20 h-[52px] lg:h-16 bg-[#30343B]/95 backdrop-blur-md border-b border-[#626A75] px-4 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 lg:hidden">
            <BrandLogo size="sm" />
          </div>

          <div className="hidden lg:flex items-center gap-3 text-xs text-[#D3D6DB]">
            <span className="font-semibold text-white">
              SST DATASTOCK <span className="text-[#E31B36] font-bold">by MOVELPRO</span>
            </span>
            <span aria-hidden="true">·</span>
            <span>Control total de tu inventario. Evidencia en cada entrega y recepción.</span>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onOpenSearch}
              className="inline-flex items-center gap-2 rounded-xl bg-[#3B4048] border border-[#626A75] px-3 py-1.5 text-xs text-[#D3D6DB] hover:text-white hover:border-[#E31B36] transition min-h-[38px]"
            >
              <Search className="w-4 h-4 text-[#E31B36]" />
              <span className="hidden sm:inline">Buscar producto, personal o acta...</span>
            </button>

            <SyncStatusBadge
              user={user}
              onOpenSyncCenter={() => onNavigate('sync_center')}
              onNotify={onNotify}
            />

            <NotificationCenter
              notifications={notifications}
              onOpenNotificationTarget={onOpenNotificationTarget}
              onNotify={onNotify}
            />

            <div className="hidden sm:block lg:hidden">
              <PWAInstallButton compact />
            </div>

            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Abrir menú"
              className="lg:hidden p-2 rounded-xl bg-[#3B4048] border border-[#626A75] text-white min-w-[40px] min-h-[40px] flex items-center justify-center"
            >
              <Menu className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Viewport Content */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 pb-24 lg:pb-12 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Mobile Fixed Bottom Navigation */}
      {(() => {
        const mobileTabs = (
          [
            { id: 'dashboard', label: 'INICIO', icon: Home, show: hasUserPermission(user, 'dashboard') },
            { id: 'sst_ai', label: 'SST AI', icon: Sparkles, show: hasUserPermission(user, 'aiAssistant') },
            { id: 'pending', label: 'PENDIENTES', icon: CalendarClock, show: hasUserPermission(user, 'pendingTasks') },
            { id: 'inventory', label: 'STOCK', icon: Boxes, show: hasUserPermission(user, 'inventoryRead') },
            { id: 'workers', label: 'PERSONAL', icon: Users, show: hasUserPermission(user, 'workersRead') },
          ] as const
        ).filter((t) => t.show);

        if (mobileTabs.length === 0) return null;

        return (
          <nav
            style={{ gridTemplateColumns: `repeat(${mobileTabs.length}, minmax(0, 1fr))` }}
            className="lg:hidden fixed bottom-0 left-0 right-0 z-30 h-[60px] pb-safe bg-[#3B4048]/95 backdrop-blur-md border-t border-[#626A75] grid items-center"
          >
            {mobileTabs.map((tab) => {
              const Icon = tab.icon;
              const active = activeView === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onNavigate(tab.id)}
                  className={`h-full flex flex-col items-center justify-center gap-0.5 min-h-[44px] transition ${
                    active ? 'text-[#E31B36]' : 'text-[#D3D6DB]'
                  }`}
                >
                  <Icon className="w-5 h-5" />
                  <span className="text-[10px] font-bold tracking-tight">{tab.label}</span>
                </button>
              );
            })}
          </nav>
        );
      })()}

      {/* Mobile Slide-Over Drawer for Secondary Modules */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex justify-end"
          >
            <motion.div
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ duration: 0.2 }}
              onClick={(e) => e.stopPropagation()}
              className="w-72 bg-[#3B4048] border-l border-[#626A75] h-full p-5 flex flex-col justify-between overflow-y-auto"
            >
              <div className="space-y-4">
                <div className="flex items-center justify-between pb-3 border-b border-[#626A75]">
                  <BrandLogo size="sm" showSubtitle />
                  <button
                    type="button"
                    onClick={() => setMobileMenuOpen(false)}
                    className="text-[#D3D6DB] hover:text-white p-1"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="space-y-1.5">
                  {navItems
                    .filter((item) => item.show)
                    .map((item) => {
                      const active = activeView === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            onNavigate(item.id);
                            setMobileMenuOpen(false);
                          }}
                          className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium ${
                            active
                              ? 'bg-[#C8102E] text-white font-bold'
                              : 'text-[#D3D6DB] hover:text-white hover:bg-[#454B54]'
                          }`}
                        >
                          <span className="flex items-center gap-3">
                            {item.icon}
                            <span>{item.label}</span>
                          </span>
                          {item.badge !== undefined && (
                            <span
                              className={`text-[11px] font-bold px-1.5 py-0.5 rounded ${
                                active ? 'bg-white text-[#C8102E]' : 'bg-[#C8102E] text-white'
                              }`}
                            >
                              {item.badge}
                            </span>
                          )}
                        </button>
                      );
                    })}
                </div>
              </div>

              <div className="pt-4 border-t border-[#626A75] space-y-3">
                <PWAInstallButton />
                <div className="text-xs">
                  <p className="font-bold text-white truncate">{user.username || user.displayName}</p>
                  <p className="text-[#E31B36] font-mono-data">{user.role}</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenChangePassword();
                  }}
                  className="w-full py-2.5 rounded-xl bg-[#454B54] border border-[#626A75] text-xs font-semibold text-white hover:border-[#E31B36] flex items-center justify-center gap-2"
                >
                  <KeyRound className="w-4 h-4 text-[#E31B36]" />
                  Cambiar contraseña
                </button>
                <button
                  type="button"
                  onClick={onSignOut}
                  className="w-full py-2.5 rounded-xl bg-[#454B54] border border-[#626A75] text-xs font-semibold text-[#FF5C70] flex items-center justify-center gap-2"
                >
                  <LogOut className="w-4 h-4" />
                  Cerrar sesión
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Corporate Red Floating Quick-Action Button (+) */}
      {canOperateAny && activeView !== 'delivery' && (
        <>
          <AnimatePresence>
            {fabOpen && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setFabOpen(false)}
                className="fixed inset-0 z-40 bg-black/55 backdrop-blur-[2px]"
              />
            )}
          </AnimatePresence>

          <div className="fixed bottom-20 right-4 lg:bottom-8 lg:right-8 z-40 flex flex-col items-end gap-3">
            <AnimatePresence>
              {fabOpen && (
                <motion.div
                  initial={{ opacity: 0, y: 14, scale: 0.94 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 10, scale: 0.94 }}
                  transition={{ duration: 0.18 }}
                  className="flex flex-col items-end gap-2.5 mb-1"
                >
                  {canInvWrite && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleQuickSelect('new_product')}
                        className="flex items-center gap-3 rounded-2xl bg-[#3B4048] border border-[#626A75] hover:border-[#E31B36] px-4 py-3 text-sm font-semibold text-white shadow-xl whitespace-nowrap min-h-[46px]"
                      >
                        <Plus className="w-4 h-4 text-[#E31B36]" />
                        <span>+ CREAR ÍTEM</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleQuickSelect('intake')}
                        className="flex items-center gap-3 rounded-2xl bg-[#3B4048] border border-[#626A75] hover:border-[#E31B36] px-4 py-3 text-sm font-semibold text-white shadow-xl whitespace-nowrap min-h-[46px]"
                      >
                        <ArrowDownLeft className="w-4 h-4 text-[#E31B36]" />
                        <span>↓ Ingresar stock</span>
                      </button>
                    </>
                  )}
                  {canDeliver && (
                    <button
                      type="button"
                      onClick={() => handleQuickSelect('delivery')}
                      className="flex items-center gap-3 rounded-2xl bg-[#C8102E] hover:bg-[#A30E26] px-4 py-3 text-sm font-bold text-white shadow-xl whitespace-nowrap min-h-[46px]"
                    >
                      <ArrowUpRight className="w-4 h-4" />
                      <span>↑ Registrar entrega</span>
                    </button>
                  )}
                  {canWorkersWrite && (
                    <button
                      type="button"
                      onClick={() => handleQuickSelect('new_worker')}
                      className="flex items-center gap-3 rounded-2xl bg-[#3B4048] border border-[#626A75] hover:border-[#E31B36] px-4 py-3 text-sm font-semibold text-white shadow-xl whitespace-nowrap min-h-[46px]"
                    >
                      <UserPlus className="w-4 h-4 text-[#E31B36]" />
                      <span>+ Registrar personal</span>
                    </button>
                  )}
                </motion.div>
              )}
            </AnimatePresence>

            <motion.button
              type="button"
              whileTap={{ scale: 0.94 }}
              onClick={() => setFabOpen((o) => !o)}
              aria-label="Acciones rápidas"
              className="w-14 h-14 rounded-full bg-[#C8102E] hover:bg-[#A30E26] text-white shadow-[0_8px_28px_rgba(200,16,46,0.45)] flex items-center justify-center transition"
            >
              <motion.span
                animate={{ rotate: fabOpen ? 45 : 0 }}
                transition={{ duration: 0.18 }}
                className="flex items-center justify-center"
              >
                <Plus className="w-7 h-7 stroke-[2.5]" />
              </motion.span>
            </motion.button>
          </div>
        </>
      )}

      <OfflineBanner />
    </div>
  );
};
