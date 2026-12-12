import React, { useEffect, useState } from 'react';
import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import {
  Activity,
  Bot,
  CheckCircle2,
  Clock,
  Edit3,
  KeyRound,
  Lock,
  Plus,
  RefreshCw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { db } from '../firebase';
import {
  AccountStatus,
  AdminAuthDiagnosticsReport,
  AiConfig,
  AiLogEntry,
  AuditLog,
  DiagnoseAndRepairResponse,
  DiagnosticLevel,
  EnvConfigStatus,
  isAdminAccount,
  SecurityAuditEntry,
  UserAccount,
  UserPermissions,
  UserRole,
  UserSynchronizationResult,
} from '../types';
import {
  adminCreateUser,
  adminDiagnoseAndRepairUsers,
  adminFetchAiLogsClient,
  adminFetchAuthDiagnostics,
  adminFetchEnvDiagnostics,
  adminFetchSecurityLogs,
  adminFetchUsers,
  adminReconcileAuthProfiles,
  adminResetUserPassword,
  adminRevokeUserSessions,
  adminTestAiConnectionClient,
  adminUpdateAiConfigClient,
  adminUpdateSessionConfig,
  adminUpdateUser,
  ClientAiConfigView,
  fetchAiConfigClient,
} from '../services/authClient';
import { formatDateTimeEs } from '../utils/imageUtils';

interface UsersSecurityViewProps {
  currentUser: UserAccount;
  onNotify: (title: string, description: string, variant: 'success' | 'warning' | 'error' | 'info') => void;
}

const DEFAULT_NEW_USER_PERMISSIONS: UserPermissions = {
  dashboard: true,
  inventoryRead: true,
  inventoryWrite: false,
  workersRead: true,
  workersWrite: false,
  delivery: false,
  historyRead: true,
  reports: true,
  backups: false,
  users: false,
  aiAssistant: true,
  pendingTasks: true,
};

const ALL_TRUE_PERMISSIONS: UserPermissions = {
  dashboard: true,
  inventoryRead: true,
  inventoryWrite: true,
  workersRead: true,
  workersWrite: true,
  delivery: true,
  historyRead: true,
  reports: true,
  backups: true,
  users: true,
  aiAssistant: true,
  pendingTasks: true,
};

const PERMISSION_LABELS: { key: keyof UserPermissions; label: string }[] = [
  { key: 'dashboard', label: 'Inicio y panel principal' },
  { key: 'aiAssistant', label: 'SST AI (Asistente inteligente)' },
  { key: 'pendingTasks', label: 'Pendientes y recordatorios' },
  { key: 'inventoryRead', label: 'Consultar inventario' },
  { key: 'inventoryWrite', label: 'Crear/editar productos e ingresos' },
  { key: 'workersRead', label: 'Consultar personal y dotaciones' },
  { key: 'workersWrite', label: 'Registrar y editar personal' },
  { key: 'delivery', label: 'Registrar entregas y actas' },
  { key: 'historyRead', label: 'Consultar historial de movimientos' },
  { key: 'reports', label: 'Ver reportes y exportar' },
  { key: 'backups', label: 'Generar respaldos del sistema' },
  { key: 'users', label: 'Administración de usuarios' },
];

export const UsersSecurityView: React.FC<UsersSecurityViewProps> = ({
  currentUser,
  onNotify,
}) => {
  const [usersList, setUsersList] = useState<UserAccount[]>([]);
  const [securityLogs, setSecurityLogs] = useState<SecurityAuditEntry[]>([]);
  const [firestoreAuditLogs, setFirestoreAuditLogs] = useState<AuditLog[]>([]);
  const [envStatus, setEnvStatus] = useState<EnvConfigStatus | null>(null);
  const [authDiagnostics, setAuthDiagnostics] = useState<AdminAuthDiagnosticsReport | null>(null);
  const [runningAuthDiag, setRunningAuthDiag] = useState(false);
  const [reconcilingAuth, setReconcilingAuth] = useState(false);
  const [sessionTtlMinutes, setSessionTtlMinutes] = useState<number>(480);
  const [loading, setLoading] = useState(true);

  const [aiConfig, setAiConfig] = useState<ClientAiConfigView | null>(null);
  const [aiLogs, setAiLogs] = useState<AiLogEntry[]>([]);
  const [savingAi, setSavingAi] = useState(false);
  const [testingAi, setTestingAi] = useState(false);
  const [aiTestResult, setAiTestResult] = useState<{
    ok: boolean;
    model?: string;
    message: string;
    latencyMs: number;
    errorCode?: string;
    statusCode?: number;
    availableModels?: string[];
  } | null>(null);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createModalInitialValues, setCreateModalInitialValues] = useState<{
    fullName?: string;
    username?: string;
    position?: string;
    area?: string;
    role?: UserRole;
    estado?: AccountStatus;
  } | null>(null);
  const [editingUser, setEditingUser] = useState<UserAccount | null>(null);
  const [resetTarget, setResetTarget] = useState<UserAccount | null>(null);
  const [savingConfig, setSavingConfig] = useState(false);
  const [selectedSyncUsername, setSelectedSyncUsername] = useState<string>('');
  const [repairingUsers, setRepairingUsers] = useState(false);
  const [repairReport, setRepairReport] = useState<DiagnoseAndRepairResponse | null>(null);

  const getLevelBadgeClass = (level?: DiagnosticLevel) => {
    if (level === 'ROJO') return 'bg-[#FF5C70]/15 text-[#FF5C70] border-[#FF5C70]/40';
    if (level === 'AMARILLO') return 'bg-[#FFB84D]/15 text-[#FFB84D] border-[#FFB84D]/40';
    return 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40';
  };

  const getLevelTextClass = (level?: DiagnosticLevel) => {
    if (level === 'ROJO') return 'text-[#FF5C70]';
    if (level === 'AMARILLO') return 'text-[#FFB84D]';
    return 'text-emerald-400';
  };

  const isAdmin = isAdminAccount(currentUser);

  const loadAdminData = async () => {
    if (!isAdmin) return;
    setLoading(true);
    try {
      const [usersRes, logsRes, envRes, authDiagRes, aiCfgRes, aiLogsRes] = await Promise.all([
        adminFetchUsers(),
        adminFetchSecurityLogs(),
        adminFetchEnvDiagnostics().catch(() => null),
        adminFetchAuthDiagnostics().catch(() => null),
        fetchAiConfigClient().catch(() => null),
        adminFetchAiLogsClient().catch(() => []),
      ]);
      setUsersList(usersRes.users);
      setSelectedSyncUsername((prev) => {
        if (prev && usersRes.users.some((u) => (u.username || u.uid) === prev)) return prev;
        const pendingUser = usersRes.users.find(
          (u) => u.activationStatus !== 'ACTIVACION_COMPLETA',
        );
        return (
          pendingUser?.username ||
          usersRes.users[0]?.username ||
          usersRes.users[0]?.uid ||
          ''
        );
      });
      setSessionTtlMinutes(usersRes.sessionTtlMinutes);
      setSecurityLogs(logsRes);
      if (envRes) setEnvStatus(envRes);
      if (authDiagRes) setAuthDiagnostics(authDiagRes);
      if (aiCfgRes) setAiConfig(aiCfgRes);
      setAiLogs(aiLogsRes);
    } catch (err) {
      onNotify(
        'Error al cargar usuarios',
        err instanceof Error ? err.message : 'No se pudo obtener la lista de usuarios.',
        'error',
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!isAdmin) return;
    loadAdminData();

    const unsubAudit = onSnapshot(
      query(collection(db, 'auditLogs'), orderBy('createdAt', 'desc'), limit(80)),
      (snap) => {
        setFirestoreAuditLogs(snap.docs.map((d) => d.data() as AuditLog));
      },
      () => undefined,
    );

    return () => unsubAudit();
  }, [isAdmin]);

  if (!isAdmin) {
    return (
      <div className="rounded-3xl bg-[#3B4048] border border-[#626A75] p-10 text-center space-y-3">
        <ShieldAlert className="w-10 h-10 text-[#FF5C70] mx-auto" />
        <h2 className="font-display text-lg font-bold text-white">
          Acceso denegado
        </h2>
        <p className="text-sm text-[#D3D6DB]">
          El módulo ADMINISTRACIÓN DE USUARIOS está reservado exclusivamente al administrador del sistema.
        </p>
      </div>
    );
  }

  const handleSaveSessionTtl = async (newMinutes: number) => {
    setSavingConfig(true);
    try {
      const saved = await adminUpdateSessionConfig(newMinutes);
      setSessionTtlMinutes(saved);
      onNotify(
        'Expiración de sesión actualizada',
        `Las nuevas sesiones expirarán tras ${saved} minutos.`,
        'success',
      );
      loadAdminData();
    } catch (err) {
      onNotify(
        'Error al actualizar configuración',
        err instanceof Error ? err.message : 'Error',
        'error',
      );
    } finally {
      setSavingConfig(false);
    }
  };

  const handleSaveAiConfig = async (patch: Partial<AiConfig>) => {
    if (!aiConfig) return;
    setSavingAi(true);
    try {
      const updated = await adminUpdateAiConfigClient(patch);
      setAiConfig(updated);
      onNotify(
        'Configuración SST AI guardada',
        'Los parámetros de inteligencia artificial y alertas automáticas se actualizaron.',
        'success',
      );
      const diag = await adminFetchAuthDiagnostics().catch(() => null);
      if (diag) setAuthDiagnostics(diag);
    } catch (err) {
      onNotify(
        'Error al guardar configuración SST AI',
        err instanceof Error ? err.message : 'No se pudo actualizar SST AI',
        'error',
      );
    } finally {
      setSavingAi(false);
    }
  };

  const handleTestAiConnection = async () => {
    setTestingAi(true);
    setAiTestResult(null);
    try {
      const res = await adminTestAiConnectionClient(aiConfig?.model);
      setAiTestResult({
        ok: res.ok,
        model: res.model,
        message: res.message,
        latencyMs: res.latencyMs,
        errorCode: res.errorCode,
        statusCode: res.statusCode,
        availableModels: res.availableModels,
      });
      onNotify(
        res.ok ? 'Conexión SST AI exitosa' : 'Prueba de conexión SST AI',
        res.message,
        res.ok ? 'success' : 'warning',
      );
      const [refreshedLogs, refreshedDiag] = await Promise.all([
        adminFetchAiLogsClient().catch(() => []),
        adminFetchAuthDiagnostics().catch(() => null),
      ]);
      setAiLogs(refreshedLogs);
      if (refreshedDiag) setAuthDiagnostics(refreshedDiag);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error probando conexión Gemini';
      setAiTestResult({ ok: false, model: aiConfig?.model, message: msg, latencyMs: 0 });
      onNotify('Error al probar conexión SST AI', msg, 'error');
    } finally {
      setTestingAi(false);
    }
  };

  const handleToggleNotifyRole = (roleName: string) => {
    if (!aiConfig) return;
    const current = aiConfig.notifyRoles || ['SUPER_ADMIN', 'ADMINISTRADOR'];
    const exists = current.includes(roleName);
    const next = exists ? current.filter((r) => r !== roleName) : [...current, roleName];
    if (next.length === 0) return;
    handleSaveAiConfig({ notifyRoles: next });
  };

  const handleRevokeSessions = async (target: UserAccount) => {
    try {
      const count = await adminRevokeUserSessions(target.username || target.uid);
      onNotify(
        'Sesiones revocadas',
        `Se cerraron ${count} sesiones activas de ${target.username || target.displayName}.`,
        'warning',
      );
      loadAdminData();
    } catch (err) {
      onNotify('Error al revocar sesiones', err instanceof Error ? err.message : 'Error', 'error');
    }
  };

  const handleRunAuthDiagnostics = async () => {
    setRunningAuthDiag(true);
    try {
      const report = await adminFetchAuthDiagnostics();
      setAuthDiagnostics(report);
      setEnvStatus(report.envStatus);
      onNotify(
        report.overallOk ? 'Diagnóstico de autenticación OK' : 'Diagnóstico completado con avisos',
        report.summary,
        report.overallOk ? 'success' : 'warning',
      );
    } catch (err) {
      onNotify(
        'Error al ejecutar diagnóstico',
        err instanceof Error ? err.message : 'No se pudo verificar el estado de autenticación.',
        'error',
      );
    } finally {
      setRunningAuthDiag(false);
    }
  };

  const handleReconcileAuthProfiles = async () => {
    setReconcilingAuth(true);
    try {
      const res = await adminReconcileAuthProfiles();
      setAuthDiagnostics(res.report);
      setEnvStatus(res.report.envStatus);
      onNotify(
        'Sincronización completada',
        res.report.summary,
        res.report.overallOk ? 'success' : 'info',
      );
      loadAdminData();
    } catch (err) {
      onNotify(
        'Error al sincronizar perfiles',
        err instanceof Error ? err.message : 'No se pudo completar la sincronización.',
        'error',
      );
    } finally {
      setReconcilingAuth(false);
    }
  };

  const handleDiagnoseAndRepairUsers = async () => {
    setRepairingUsers(true);
    try {
      const res = await adminDiagnoseAndRepairUsers();
      setRepairReport(res);
      setAuthDiagnostics(res.report);
      setEnvStatus(res.report.envStatus);
      onNotify(
        res.usersPending === 0
          ? 'Sincronización completa verificada'
          : 'Diagnóstico y reparación ejecutados',
        `Respaldo ${res.backupId} generado. ${res.usersComplete}/${res.usersChecked} usuarios con activación completa (${res.usersRepaired} reparados, ${res.usersPending} pendientes).`,
        res.usersPending === 0 ? 'success' : 'warning',
      );
      await loadAdminData();
    } catch (err) {
      onNotify(
        'Error al diagnosticar y reparar',
        err instanceof Error ? err.message : 'No se pudo ejecutar la reparación de sincronización.',
        'error',
      );
    } finally {
      setRepairingUsers(false);
    }
  };

  const selectedSyncUser =
    usersList.find((u) => (u.username || u.uid) === selectedSyncUsername) || usersList[0] || null;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-white">
            ADMINISTRACIÓN DE USUARIOS
          </h1>
          <p className="text-sm text-[#D3D6DB] mt-0.5">
            Gestiona cuentas de acceso, roles, permisos por módulo, contraseñas, SST AI y auditoría de seguridad
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setCreateModalInitialValues(null);
            setShowCreateModal(true);
          }}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#C8102E] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#A30E26] transition min-h-[44px]"
        >
          <UserPlus className="w-4 h-4" />
          CREAR USUARIO
        </button>
      </div>

      {/* Role & Session Overview */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="rounded-2xl bg-[#3B4048] border border-[#626A75] p-4 space-y-1">
          <p className="text-xs font-mono-data font-bold text-[#E31B36]">SUPER_ADMIN</p>
          <p className="text-xs text-[#D3D6DB]">
            Control absoluto del sistema: administración de usuarios, permisos, SST AI, inventario, entregas, respaldos y auditoría.
          </p>
        </div>

        <div className="rounded-2xl bg-[#3B4048] border border-[#626A75] p-4 space-y-1">
          <p className="text-xs font-mono-data font-bold text-white">USUARIO</p>
          <p className="text-xs text-[#D3D6DB]">
            Acceso granular configurado por el administrador. Sin acceso a administración de usuarios ni configuraciones críticas.
          </p>
        </div>

        <div className="rounded-2xl bg-[#3B4048] border border-[#626A75] p-4 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-white flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-[#E31B36]" />
              Expiración de sesión
            </span>
            <select
              disabled={savingConfig}
              value={sessionTtlMinutes}
              onChange={(e) => handleSaveSessionTtl(Number(e.target.value))}
              className="rounded-xl bg-[#454B54] border border-[#626A75] px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#E31B36]"
            >
              <option value={30}>30 minutos</option>
              <option value={60}>1 hora</option>
              <option value={240}>4 horas</option>
              <option value={480}>8 horas (Estándar)</option>
              <option value={1440}>24 horas</option>
            </select>
          </div>
          <p className="text-[11px] text-[#D3D6DB]">
            Controlado en servidor con cookie HttpOnly firmada.
          </p>
        </div>
      </div>

      {/* Admin-only Security Environment Diagnostics (never displays values) */}
      {envStatus && (
        <section className="rounded-2xl bg-[#3B4048] border border-[#626A75] p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-bold text-white">
                Variables de entorno de seguridad (solo diagnóstico)
              </h2>
              <p className="text-xs text-[#D3D6DB]">
                Configura los secretos permanentes en Configuración → Secretos del entorno. Los valores nunca se muestran.
              </p>
            </div>
            <span
              className={`px-3 py-1 rounded-xl text-xs font-bold border ${
                envStatus.invalidVars.length > 0
                  ? 'bg-[#FF5C70]/15 text-[#FF5C70] border-[#FF5C70]/40'
                  : envStatus.allValid
                  ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40'
                  : 'bg-[#FFB84D]/15 text-[#FFB84D] border-[#FFB84D]/40'
              }`}
            >
              {envStatus.invalidVars.length > 0
                ? 'Variables con formato inválido'
                : envStatus.allValid
                ? 'Configuración verificada'
                : 'Secretos pendientes en entorno'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3">
            {envStatus.diagnostics.map((d) => {
              const level: DiagnosticLevel =
                d.level || (d.valid ? 'VERDE' : 'AMARILLO');
              return (
                <div
                  key={d.name}
                  className="rounded-xl bg-[#454B54] border border-[#626A75] p-3.5 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono-data text-xs font-bold text-white break-all">{d.name}</span>
                    <span className={`text-[11px] font-bold shrink-0 ${getLevelTextClass(level)}`}>
                      {level === 'ROJO'
                        ? 'Inválida'
                        : d.valid
                        ? d.configured
                          ? 'Configurada'
                          : 'Verificada'
                        : 'Pendiente'}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#D3D6DB] leading-snug">{d.message}</p>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Admin-only Auth Diagnostic Tool */}
      <section className="rounded-2xl bg-[#3B4048] border border-[#626A75] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base sm:text-lg font-bold text-white flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-[#E31B36]" />
              Herramienta de diagnóstico de autenticación
            </h2>
            <p className="text-xs text-[#D3D6DB]">
              Verifica backend, firma HMAC de sesión, conectividad Firebase/Firestore, cuentas ADMIN/MELISSA y motor SST AI (sin exponer secretos).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={runningAuthDiag}
              onClick={handleRunAuthDiagnostics}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#454B54] border border-[#626A75] hover:border-[#E31B36] px-3.5 py-2 text-xs font-bold text-white disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#E31B36] ${runningAuthDiag ? 'animate-spin' : ''}`} />
              {runningAuthDiag ? 'Analizando...' : 'Ejecutar diagnóstico'}
            </button>
            <button
              type="button"
              disabled={reconcilingAuth}
              onClick={handleReconcileAuthProfiles}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#C8102E] text-white px-3.5 py-2 text-xs font-bold hover:bg-[#A30E26] disabled:opacity-50"
            >
              <Shield className="w-3.5 h-3.5" />
              {reconcilingAuth ? 'Sincronizando...' : 'Sincronizar perfiles'}
            </button>
          </div>
        </div>

        {authDiagnostics && (
          <div className="space-y-4">
            <div
              className={`rounded-xl border px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-2 ${
                authDiagnostics.overallStatus === 'REQUIERE_ATENCION'
                  ? 'bg-[#FF5C70]/10 border-[#FF5C70]/40 text-[#FF5C70]'
                  : authDiagnostics.overallStatus === 'OPERATIVO' || authDiagnostics.overallOk
                  ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-400'
                  : 'bg-[#FFB84D]/10 border-[#FFB84D]/40 text-[#FFB84D]'
              }`}
            >
              <span>
                <strong className="uppercase mr-1.5">
                  {authDiagnostics.overallLabel ||
                    (authDiagnostics.overallOk ? 'SISTEMA OPERATIVO' : 'SISTEMA OPERATIVO CON OBSERVACIONES')}
                  :
                </strong>
                {authDiagnostics.summary}
              </span>
              <span className="font-mono-data text-[11px] opacity-85">
                {authDiagnostics.generatedAtBolivia || formatDateTimeEs(authDiagnostics.generatedAt)}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="rounded-xl bg-[#454B54] border border-[#626A75] p-4 space-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-bold text-white">Servidor y sesiones HttpOnly</p>
                  <span
                    className={`px-2 py-0.5 rounded-lg text-[10px] font-bold border ${getLevelBadgeClass(
                      !authDiagnostics.backendHealthy || !authDiagnostics.sessionConfig.signingSelfTestOk
                        ? 'ROJO'
                        : authDiagnostics.sessionConfig.usingEnvSessionSecret
                        ? 'VERDE'
                        : 'AMARILLO',
                    )}`}
                  >
                    {!authDiagnostics.backendHealthy || !authDiagnostics.sessionConfig.signingSelfTestOk
                      ? 'ERROR'
                      : authDiagnostics.sessionConfig.usingEnvSessionSecret
                      ? 'VERDE'
                      : 'OBSERVACIÓN'}
                  </span>
                </div>
                <p className="text-[#D3D6DB]">
                  API Backend: <strong className="text-emerald-400">{authDiagnostics.backendHealthy ? 'ACTIVO' : 'ERROR'}</strong> · Firma HMAC:{' '}
                  <strong className={authDiagnostics.sessionConfig.signingSelfTestOk ? 'text-emerald-400' : 'text-[#FF5C70]'}>
                    {authDiagnostics.sessionConfig.signingSelfTestOk ? 'VÁLIDA' : 'FALLO'}
                  </strong>
                </p>
                <p className="text-[#D3D6DB]">
                  TTL activo: <strong className="text-white">{authDiagnostics.sessionConfig.ttlMinutes} min</strong> · Secreto de entorno:{' '}
                  <strong className={authDiagnostics.sessionConfig.usingEnvSessionSecret ? 'text-emerald-400' : 'text-[#FFB84D]'}>
                    {authDiagnostics.sessionConfig.usingEnvSessionSecret
                      ? 'CONFIGURADO'
                      : 'RESPALDO TEMPORAL EN MEMORIA'}
                  </strong>
                </p>
                {!authDiagnostics.sessionConfig.usingEnvSessionSecret && (
                  <p className="text-[11px] text-[#FFB84D]">
                    Define SESSION_SECRET en Settings → Secrets para mantener sesiones firmadas entre reinicios sin respaldo efímero.
                  </p>
                )}
              </div>

              <div className="rounded-xl bg-[#454B54] border border-[#626A75] p-4 space-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-bold text-white">Firebase Auth y Firestore</p>
                  <span
                    className={`px-2 py-0.5 rounded-lg text-[10px] font-bold border ${getLevelBadgeClass(
                      authDiagnostics.firebaseConnectivity.status ||
                        (authDiagnostics.firebaseConnectivity.firestoreReadable ? 'VERDE' : 'AMARILLO'),
                    )}`}
                  >
                    {authDiagnostics.firebaseConnectivity.firestoreReadable ? 'CONECTADO' : 'PENDIENTE'}
                  </span>
                </div>
                <p className="text-[#D3D6DB]">
                  Proyecto: <strong className="font-mono-data text-white">{authDiagnostics.firebaseConnectivity.projectId || 'N/D'}</strong> · Lectura Firestore:{' '}
                  <strong className={authDiagnostics.firebaseConnectivity.firestoreReadable ? 'text-emerald-400' : 'text-[#FFB84D]'}>
                    {authDiagnostics.firebaseConnectivity.firestoreReadable ? 'CONECTADO' : 'PENDIENTE'}
                  </strong>
                </p>
                <p className="text-[11px] text-[#D3D6DB]">{authDiagnostics.firebaseConnectivity.detail}</p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {[authDiagnostics.accounts.ADMIN, authDiagnostics.accounts.MELISSA].map((acc) => {
                const level: DiagnosticLevel =
                  acc.status || (acc.exists && acc.issues.length === 0 ? 'VERDE' : 'AMARILLO');
                return (
                  <div
                    key={acc.username}
                    className="rounded-xl bg-[#454B54] border border-[#626A75] p-4 space-y-2 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono-data text-sm font-bold text-[#E31B36]">
                        {acc.username} ({acc.expectedRole})
                      </span>
                      <span
                        className={`px-2.5 py-0.5 rounded-lg text-[11px] font-bold border ${getLevelBadgeClass(level)}`}
                      >
                        {acc.statusLabel || (level === 'VERDE' ? 'VERIFICADA' : 'CON OBSERVACIONES')}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-y-1 text-[11px] text-[#D3D6DB]">
                      <span>Existe en servidor: <strong className="text-white">{acc.exists ? 'Sí' : 'No'}</strong></span>
                      <span>Estado: <strong className="text-white">{acc.estado || 'PENDIENTE'}</strong></span>
                      <span>Rol activo: <strong className="text-white">{acc.role || 'N/D'}</strong></span>
                      <span>Hash Argon2id: <strong className="text-white">{acc.passwordHashReady ? 'OK' : 'Pendiente'}</strong></span>
                      <span>UID Firebase: <strong className="text-white">{acc.firebaseUidPresent ? 'Sincronizado' : 'Pendiente'}</strong></span>
                      <span>Perfil Firestore: <strong className="text-white">{acc.firestoreProfileExists ? 'Sincronizado' : 'Pendiente'}</strong></span>
                      <span>Permisos rol: <strong className="text-white">{acc.permissionsValid ? 'Correctos' : 'Pendiente'}</strong></span>
                      <span>
                        Inicialización:{' '}
                        <strong className="text-white">
                          {acc.initializationStatus || (acc.exists ? 'Inicialización completada' : 'Pendiente')}
                        </strong>
                      </span>
                    </div>
                    {acc.issues.length > 0 && (
                      <ul className="pt-1 space-y-1 text-[11px] text-[#FFB84D] list-disc list-inside">
                        {acc.issues.map((issue, idx) => (
                          <li key={idx}>{issue}</li>
                        ))}
                      </ul>
                    )}
                    {!acc.exists && acc.username === 'MELISSA' && (
                      <div className="pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setCreateModalInitialValues({
                              fullName: 'Melissa',
                              username: 'MELISSA',
                              position: 'Auxiliar Operativo',
                              area: 'Operaciones SST',
                              role: 'USUARIO',
                              estado: 'ACTIVO',
                            });
                            setShowCreateModal(true);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-[#C8102E] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#A30E26]"
                        >
                          <UserPlus className="w-3.5 h-3.5" />
                          Inicializar MELISSA
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {authDiagnostics.sstAi && (
              <div className="rounded-xl bg-[#454B54] border border-[#626A75] p-4 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-[#E31B36]" />
                    <span className="font-bold text-white">SST AI y Motor Gemini</span>
                  </div>
                  <span
                    className={`px-2.5 py-0.5 rounded-lg text-[11px] font-bold border ${getLevelBadgeClass(
                      authDiagnostics.sstAi.status,
                    )}`}
                  >
                    {authDiagnostics.sstAi.statusLabel}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] text-[#D3D6DB]">
                  <span>
                    Modelo activo:{' '}
                    <strong className="font-mono-data text-white">{authDiagnostics.sstAi.model}</strong>
                  </span>
                  <span>
                    GEMINI_API_KEY:{' '}
                    <strong className={authDiagnostics.sstAi.geminiConfigured ? 'text-emerald-400' : 'text-[#FF5C70]'}>
                      {authDiagnostics.sstAi.geminiConfigured ? 'CONFIGURADA' : 'FALTANTE'}
                    </strong>
                  </span>
                  <span>
                    Última prueba:{' '}
                    <strong className="text-white">
                      {authDiagnostics.sstAi.lastConnectionTestOk === null
                        ? 'Sin ejecutar'
                        : authDiagnostics.sstAi.lastConnectionTestOk
                        ? 'EXITOSA'
                        : 'CON FALLO'}
                    </strong>
                  </span>
                  <span>
                    Consultas / Bloqueos / Fallos:{' '}
                    <strong className="font-mono-data text-white">
                      {authDiagnostics.sstAi.successfulQueriesCount} / {authDiagnostics.sstAi.securityBlockedCount} / {authDiagnostics.sstAi.geminiErrorCount}
                    </strong>
                  </span>
                </div>
                <p className="text-[11px] text-[#D3D6DB]">{authDiagnostics.sstAi.detail}</p>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Admin-only: CONFIGURACIÓN SST AI */}
      {aiConfig && (
        <section className="rounded-2xl bg-[#3B4048] border border-[#E31B36]/40 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#C8102E]/15 border border-[#E31B36]/40 flex items-center justify-center">
                <Sparkles className="w-5 h-5 text-[#E31B36]" />
              </div>
              <div>
                <h2 className="font-display text-base sm:text-lg font-extrabold text-white">
                  CONFIGURACIÓN SST AI
                </h2>
                <p className="text-xs text-[#D3D6DB]">
                  Control exclusivo de administrador para el asistente de MOVELPRO, recordatorios y alertas automáticas
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`px-3 py-1 rounded-xl text-[11px] font-bold border ${
                  aiConfig.geminiConfigured
                    ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40'
                    : 'bg-[#FFB84D]/15 text-[#FFB84D] border-[#FFB84D]/40'
                }`}
              >
                {aiConfig.geminiConfigured
                  ? 'Motor IA configurado en servidor'
                  : 'GEMINI_API_KEY pendiente en Secretos'}
              </span>

              <button
                type="button"
                disabled={testingAi}
                onClick={handleTestAiConnection}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#454B54] border border-[#626A75] hover:border-[#E31B36] px-3.5 py-2 text-xs font-bold text-white disabled:opacity-50"
              >
                <Activity className="w-3.5 h-3.5 text-[#E31B36]" />
                {testingAi ? 'Probando conexión...' : 'Probar conexión Gemini'}
              </button>
            </div>
          </div>

          {aiTestResult && (
            <div
              className={`rounded-xl border px-4 py-3 text-xs space-y-1 ${
                aiTestResult.ok
                  ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-400'
                  : 'bg-[#FF5C70]/10 border-[#FF5C70]/40 text-[#FF5C70]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span>
                  <strong className="uppercase mr-1.5">
                    {aiTestResult.ok ? 'OK:' : `${aiTestResult.errorCode || 'ERROR'}:`}
                  </strong>
                  {aiTestResult.message}
                </span>
                {aiTestResult.latencyMs > 0 && (
                  <span className="font-mono-data shrink-0">{aiTestResult.latencyMs} ms</span>
                )}
              </div>
              {(aiTestResult.model || aiTestResult.statusCode || (aiTestResult.availableModels && aiTestResult.availableModels.length > 0)) && (
                <p className="text-[11px] opacity-85 font-mono-data">
                  Modelo probado: {aiTestResult.model || aiConfig.model}
                  {aiTestResult.statusCode ? ` · HTTP ${aiTestResult.statusCode}` : ''}
                  {aiTestResult.availableModels && aiTestResult.availableModels.length > 0
                    ? ` · Disponibles: ${aiTestResult.availableModels.slice(0, 6).join(', ')}`
                    : ''}
                </p>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="rounded-xl bg-[#454B54] border border-[#626A75] p-3.5 space-y-2">
              <label className="flex items-center justify-between gap-2 text-xs font-bold text-white cursor-pointer">
                <span className="flex items-center gap-1.5">
                  <Bot className="w-4 h-4 text-[#E31B36]" />
                  Asistente SST AI activo
                </span>
                <input
                  type="checkbox"
                  disabled={savingAi}
                  checked={aiConfig.enabled}
                  onChange={(e) => handleSaveAiConfig({ enabled: e.target.checked })}
                  className="w-4 h-4 accent-[#C8102E]"
                />
              </label>
              <p className="text-[11px] text-[#D3D6DB]">
                Habilita las consultas en lenguaje natural para usuarios autorizados.
              </p>
            </div>

            <div className="rounded-xl bg-[#454B54] border border-[#626A75] p-3.5 space-y-1.5">
              <label className="block text-[11px] font-semibold uppercase text-[#D3D6DB]">
                Modelo Gemini en servidor
              </label>
              <select
                disabled={savingAi}
                value={aiConfig.model}
                onChange={(e) => handleSaveAiConfig({ model: e.target.value })}
                className="w-full rounded-xl bg-[#3B4048] border border-[#626A75] px-3 py-2 text-xs text-white focus:outline-none focus:border-[#E31B36]"
              >
                {aiConfig.allowedModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="rounded-xl bg-[#454B54] border border-[#626A75] p-3.5 space-y-1.5">
              <label className="block text-[11px] font-semibold uppercase text-[#D3D6DB]">
                Límite diario por usuario
              </label>
              <select
                disabled={savingAi}
                value={aiConfig.dailyLimitPerUser}
                onChange={(e) => handleSaveAiConfig({ dailyLimitPerUser: Number(e.target.value) })}
                className="w-full rounded-xl bg-[#3B4048] border border-[#626A75] px-3 py-2 text-xs text-white focus:outline-none focus:border-[#E31B36]"
              >
                <option value={25}>25 consultas / día</option>
                <option value={50}>50 consultas / día</option>
                <option value={100}>100 consultas / día</option>
                <option value={250}>250 consultas / día</option>
                <option value={500}>500 consultas / día</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-xl bg-[#454B54] border border-[#626A75] p-4 space-y-2.5">
              <p className="text-xs font-bold text-[#E31B36]">Permisos operativos de SST AI</p>
              <label className="flex items-center gap-2.5 text-xs text-white cursor-pointer">
                <input
                  type="checkbox"
                  disabled={savingAi}
                  checked={aiConfig.allowInventoryQueries}
                  onChange={(e) => handleSaveAiConfig({ allowInventoryQueries: e.target.checked })}
                  className="w-4 h-4 accent-[#C8102E]"
                />
                <span>Permitir consultas de inventario, SKU y stock bajo</span>
              </label>
              <label className="flex items-center gap-2.5 text-xs text-white cursor-pointer">
                <input
                  type="checkbox"
                  disabled={savingAi}
                  checked={aiConfig.allowDeliveriesQueries}
                  onChange={(e) => handleSaveAiConfig({ allowDeliveriesQueries: e.target.checked })}
                  className="w-4 h-4 accent-[#C8102E]"
                />
                <span>Permitir consultas de entregas, dotaciones y trabajadores</span>
              </label>
              <label className="flex items-center gap-2.5 text-xs text-white cursor-pointer">
                <input
                  type="checkbox"
                  disabled={savingAi}
                  checked={aiConfig.allowPendingCreation}
                  onChange={(e) => handleSaveAiConfig({ allowPendingCreation: e.target.checked })}
                  className="w-4 h-4 accent-[#C8102E]"
                />
                <span>Permitir preparación de borradores de pendientes</span>
              </label>
            </div>

            <div className="rounded-xl bg-[#454B54] border border-[#626A75] p-4 space-y-2.5">
              <p className="text-xs font-bold text-[#E31B36]">Automatización de recordatorios y alertas</p>
              <label className="flex items-center gap-2.5 text-xs text-white cursor-pointer">
                <input
                  type="checkbox"
                  disabled={savingAi}
                  checked={aiConfig.remindersEnabled}
                  onChange={(e) => handleSaveAiConfig({ remindersEnabled: e.target.checked })}
                  className="w-4 h-4 accent-[#C8102E]"
                />
                <span>Enviar recordatorios automáticos de pendientes</span>
              </label>
              <label className="flex items-center gap-2.5 text-xs text-white cursor-pointer">
                <input
                  type="checkbox"
                  disabled={savingAi}
                  checked={aiConfig.stockAlertsEnabled}
                  onChange={(e) => handleSaveAiConfig({ stockAlertsEnabled: e.target.checked })}
                  className="w-4 h-4 accent-[#C8102E]"
                />
                <span>Vigilancia automática de stock bajo y agotados</span>
              </label>
              <div className="pt-1 flex flex-wrap items-center gap-3 text-[11px] text-[#D3D6DB]">
                <span>Roles notificados:</span>
                {['SUPER_ADMIN', 'ADMINISTRADOR', 'ENCARGADO', 'USUARIO'].map((roleOpt) => {
                  const active = (aiConfig.notifyRoles || ['SUPER_ADMIN', 'ADMINISTRADOR']).includes(roleOpt);
                  return (
                    <label key={roleOpt} className="inline-flex items-center gap-1.5 text-white cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={savingAi}
                        checked={active}
                        onChange={() => handleToggleNotifyRole(roleOpt)}
                        className="w-3.5 h-3.5 accent-[#C8102E]"
                      />
                      <span className="font-mono-data">{roleOpt}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          </div>

          {aiLogs.length > 0 && (
            <div className="rounded-xl bg-[#454B54] border border-[#626A75] p-4 space-y-2">
              <p className="text-xs font-bold text-white">Bitácora de consultas y eventos SST AI ({aiLogs.length})</p>
              <div className="max-h-44 overflow-y-auto divide-y divide-[#626A75] text-[11px]">
                {aiLogs.slice(0, 20).map((entry) => (
                  <div key={entry.id} className="py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                    <div className="min-w-0">
                      <span
                        className={`font-mono-data font-bold mr-2 ${
                          entry.success ? 'text-emerald-400' : 'text-[#FF5C70]'
                        }`}
                      >
                        {entry.event}
                      </span>
                      <span className="text-white font-semibold mr-2">[{entry.username}]</span>
                      <span className="text-[#D3D6DB]">
                        {entry.model}
                        {entry.toolsUsed.length > 0 ? ` · tools: ${entry.toolsUsed.join(', ')}` : ''}
                        {entry.errorSummary ? ` · ${entry.errorSummary}` : ''}
                      </span>
                    </div>
                    <span className="font-mono-data text-[#D3D6DB] shrink-0">
                      {formatDateTimeEs(entry.createdAt)} · {entry.latencyMs}ms
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Users List */}
      <section className="rounded-2xl bg-[#3B4048] border border-[#626A75] p-5 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Shield className="w-5 h-5 text-[#E31B36]" />
            <h2 className="font-display text-lg font-bold text-white">
              Usuarios registrados ({usersList.length})
            </h2>
          </div>
          <button
            type="button"
            onClick={loadAdminData}
            className="text-xs text-[#D3D6DB] hover:text-white inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Actualizar
          </button>
        </div>

        <div className="divide-y divide-[#626A75]">
          {usersList.map((u) => {
            const isPrimaryAdmin = u.username === 'ADMIN';
            const isAccountActive = (u.estado || (u.activo ? 'ACTIVO' : 'INACTIVO')) === 'ACTIVO' && u.activo;
            const isActivationComplete =
              isAccountActive &&
              (u.activationStatus === 'ACTIVACION_COMPLETA' ||
                u.syncChecks?.overallStatus === 'ACTIVACION_COMPLETA');

            const statusColor = !isAccountActive
              ? u.estado === 'BLOQUEADO'
                ? 'bg-[#FF5C70]/15 text-[#FF5C70] border-[#FF5C70]/40'
                : 'bg-[#FFB84D]/15 text-[#FFB84D] border-[#FFB84D]/40'
              : isActivationComplete
              ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40'
              : 'bg-[#FFB84D]/15 text-[#FFB84D] border-[#FFB84D]/40';

            const statusLabel = !isAccountActive
              ? u.estado || 'INACTIVO'
              : isActivationComplete
              ? 'ACTIVACIÓN COMPLETA'
              : 'PENDIENTE DE ACTIVACIÓN COMPLETA';

            const enabledPermsCount = u.permissions
              ? Object.values(u.permissions).filter(Boolean).length
              : 0;

            return (
              <div
                key={u.uid || u.username}
                className="py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                <div className="flex items-start gap-3.5 min-w-0">
                  <div className="w-11 h-11 rounded-xl bg-[#454B54] border border-[#626A75] flex items-center justify-center text-xs font-bold text-[#E31B36] shrink-0">
                    {(u.username || u.displayName).slice(0, 2).toUpperCase()}
                  </div>
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono-data text-sm font-bold text-[#E31B36]">
                        {u.username || u.email}
                      </span>
                      <span className="text-sm font-bold text-white">{u.displayName}</span>
                      {isPrimaryAdmin && (
                        <span className="text-[11px] font-mono-data text-[#E31B36]">
                          · Administrador Principal
                        </span>
                      )}
                      {u.mustChangePassword && (
                        <span className="text-[11px] text-[#FFB84D]">
                          · Cambio de contraseña pendiente
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#D3D6DB]">
                      {u.position || 'Colaborador'} · {u.area || 'Operaciones'} · Rol:{' '}
                      <strong className="text-white">{u.role}</strong> · Permisos activos:{' '}
                      <strong className="text-white">{enabledPermsCount}</strong>
                      {u.syncChecks?.firebaseUidAssigned && (
                        <>
                          {' '}· UID Firebase:{' '}
                          <span className="font-mono-data text-white">{u.uid.slice(0, 10)}…</span>
                        </>
                      )}
                    </p>
                    {u.lastLoginAt && (
                      <p className="text-[11px] text-[#D3D6DB]">
                        Último acceso: {formatDateTimeEs(u.lastLoginAt)}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <span
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${statusColor}`}
                  >
                    {statusLabel}
                  </span>

                  <button
                    type="button"
                    onClick={() => setEditingUser(u)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#454B54] border border-[#626A75] text-xs font-semibold text-white hover:border-[#E31B36] min-h-[38px]"
                  >
                    <Edit3 className="w-3.5 h-3.5 text-[#E31B36]" />
                    EDITAR USUARIO
                  </button>

                  <button
                    type="button"
                    onClick={() => setResetTarget(u)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#454B54] border border-[#626A75] text-xs font-semibold text-white hover:border-[#FFB84D] min-h-[38px]"
                  >
                    <KeyRound className="w-3.5 h-3.5 text-[#FFB84D]" />
                    Contraseña
                  </button>

                  {!isPrimaryAdmin && (
                    <button
                      type="button"
                      onClick={() => handleRevokeSessions(u)}
                      title="Revocar sesiones activas"
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#454B54] border border-[#626A75] text-xs font-semibold text-[#FF5C70] hover:border-[#FF5C70] min-h-[38px]"
                    >
                      <Lock className="w-3.5 h-3.5" />
                      Revocar sesión
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* User Sync State & Repair Section */}
      <section className="rounded-2xl bg-[#3B4048] border border-[#626A75] p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base sm:text-lg font-extrabold text-white flex items-center gap-2">
              <UserCheck className="w-5 h-5 text-[#E31B36]" />
              ESTADO DE SINCRONIZACIÓN DEL USUARIO
            </h2>
            <p className="text-xs text-[#D3D6DB]">
              Verificación real por cuenta en servidor, Firebase Authentication, UID, hash Argon2id, Firestore y permisos de acceso.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {usersList.length > 0 && (
              <select
                value={selectedSyncUser?.username || selectedSyncUser?.uid || ''}
                onChange={(e) => setSelectedSyncUsername(e.target.value)}
                aria-label="Seleccionar usuario para verificar sincronización"
                className="rounded-xl bg-[#454B54] border border-[#626A75] px-3 py-2 text-xs font-bold text-white focus:outline-none focus:border-[#E31B36] min-h-[40px]"
              >
                {usersList.map((u) => {
                  const isOk = u.activationStatus === 'ACTIVACION_COMPLETA';
                  return (
                    <option key={u.uid || u.username} value={u.username || u.uid}>
                      {u.username || u.displayName} · {isOk ? 'ACTIVACIÓN COMPLETA' : 'PENDIENTE'}
                    </option>
                  );
                })}
              </select>
            )}

            <button
              type="button"
              disabled={repairingUsers}
              onClick={handleDiagnoseAndRepairUsers}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#C8102E] px-4 py-2 text-xs font-extrabold text-white hover:bg-[#A30E26] disabled:opacity-50 min-h-[40px]"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${repairingUsers ? 'animate-spin' : ''}`} />
              {repairingUsers ? 'DIAGNOSTICANDO...' : 'DIAGNOSTICAR Y REPARAR SINCRONIZACIÓN'}
            </button>
          </div>
        </div>

        {selectedSyncUser && (() => {
          const checks = selectedSyncUser.syncChecks;
          const isComplete =
            selectedSyncUser.activationStatus === 'ACTIVACION_COMPLETA' ||
            checks?.overallStatus === 'ACTIVACION_COMPLETA';
          const accountBlocked =
            !selectedSyncUser.activo || selectedSyncUser.estado !== 'ACTIVO';

          const rows: {
            label: string;
            value: string;
            ok: boolean;
            critical?: boolean;
          }[] = [
            {
              label: 'Registro en servidor',
              value: checks?.serverRegistered ?? true ? 'CORRECTO' : 'ERROR',
              ok: checks?.serverRegistered ?? true,
              critical: !(checks?.serverRegistered ?? true),
            },
            {
              label: 'Firebase Authentication',
              value: checks?.firebaseAuthLinked ? 'VINCULADO' : 'PENDIENTE',
              ok: Boolean(checks?.firebaseAuthLinked),
            },
            {
              label: 'UID Firebase',
              value: checks?.firebaseUidAssigned
                ? `ASIGNADO (${selectedSyncUser.uid})`
                : 'PENDIENTE',
              ok: Boolean(checks?.firebaseUidAssigned),
            },
            {
              label: 'Hash de contraseña',
              value: checks?.passwordHashValid ? 'VALIDADO' : 'PENDIENTE',
              ok: Boolean(checks?.passwordHashValid),
            },
            {
              label: 'Perfil Firestore',
              value: checks?.firestoreSynced ? 'SINCRONIZADO' : 'PENDIENTE',
              ok: Boolean(checks?.firestoreSynced),
            },
            {
              label: 'Rol',
              value: checks?.roleAssigned
                ? `ASIGNADO (${selectedSyncUser.role})`
                : 'PENDIENTE',
              ok: Boolean(checks?.roleAssigned),
            },
            {
              label: 'Permisos',
              value: checks?.permissionsValid ? 'VALIDADOS' : 'PENDIENTE',
              ok: Boolean(checks?.permissionsValid),
            },
            {
              label: 'Inicio de sesión',
              value: checks?.loginEnabled
                ? 'HABILITADO'
                : accountBlocked
                ? 'BLOQUEADO'
                : 'PENDIENTE',
              ok: Boolean(checks?.loginEnabled),
              critical: accountBlocked,
            },
            {
              label: 'Estado general',
              value: isComplete
                ? 'ACTIVACIÓN COMPLETA'
                : 'PENDIENTE DE ACTIVACIÓN COMPLETA',
              ok: isComplete,
            },
          ];

          return (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {rows.map((row) => (
                  <div
                    key={row.label}
                    className="rounded-xl bg-[#454B54] border border-[#626A75] px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
                  >
                    <span className="text-[#D3D6DB] font-medium">{row.label}</span>
                    <span
                      className={`font-mono-data font-bold text-right truncate max-w-[60%] ${
                        row.ok
                          ? 'text-emerald-400'
                          : row.critical
                          ? 'text-[#FF5C70]'
                          : 'text-[#FFB84D]'
                      }`}
                      title={row.value}
                    >
                      {row.value}
                    </span>
                  </div>
                ))}
              </div>

              {!isComplete && checks?.lastErrorMessage && (
                <div className="rounded-xl bg-[#FFB84D]/10 border border-[#FFB84D]/40 px-4 py-3 text-xs text-[#FFB84D] flex flex-wrap items-center justify-between gap-3">
                  <span>
                    <strong className="uppercase mr-1.5">
                      {checks.lastErrorStage || 'OBSERVACIÓN'}:
                    </strong>
                    {checks.lastErrorMessage}
                  </span>
                  {!checks.firebaseAuthLinked && !accountBlocked && (
                    <button
                      type="button"
                      onClick={() => setResetTarget(selectedSyncUser)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#C8102E] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#A30E26] shrink-0"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      Confirmar o restablecer clave ahora
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })()}

        {repairReport && (
          <div className="rounded-xl bg-[#454B54] border border-[#626A75] p-4 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-white">
                Resultado de auditoría y reparación automática ({repairReport.usersComplete}/{repairReport.usersChecked} completos)
              </span>
              <span className="font-mono-data text-[11px] text-emerald-400">
                Respaldo: {repairReport.backupId} · SHA-256: {repairReport.backupSha256.slice(0, 12)}…
              </span>
            </div>
            <div className="divide-y divide-[#626A75]">
              {repairReport.results.map((item) => (
                <div
                  key={item.username}
                  className="py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1"
                >
                  <div>
                    <span className="font-mono-data font-bold text-[#E31B36] mr-2">
                      {item.username}
                    </span>
                    <span className="text-white mr-2">({item.role})</span>
                    <span className="text-[#D3D6DB]">{item.detail}</span>
                  </div>
                  <span
                    className={`font-mono-data font-bold shrink-0 ${
                      item.activationStatus === 'ACTIVACION_COMPLETA'
                        ? 'text-emerald-400'
                        : 'text-[#FFB84D]'
                    }`}
                  >
                    {item.repaired
                      ? 'REPARADO · ACTIVACIÓN COMPLETA'
                      : item.activationStatus === 'ACTIVACION_COMPLETA'
                      ? 'ACTIVACIÓN COMPLETA'
                      : 'PENDIENTE DE ACTIVACIÓN COMPLETA'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Security Access Logs */}
      <section className="rounded-2xl bg-[#3B4048] border border-[#626A75] p-5 space-y-4">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-5 h-5 text-[#E31B36]" />
          <h2 className="font-display text-lg font-bold text-white">
            Registro de accesos y seguridad
          </h2>
        </div>

        <div className="divide-y divide-[#626A75] max-h-80 overflow-y-auto text-xs">
          {securityLogs.map((log) => (
            <div
              key={log.id}
              className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
            >
              <div>
                <span
                  className={`font-mono-data font-bold mr-2 ${
                    log.success ? 'text-emerald-400' : 'text-[#FF5C70]'
                  }`}
                >
                  {log.event}
                </span>
                <span className="text-white font-semibold mr-2">[{log.username}]</span>
                <span className="text-[#D3D6DB]">{log.detail}</span>
              </div>
              <div className="text-[#D3D6DB] font-mono-data shrink-0">
                {formatDateTimeEs(log.createdAt)} · {log.ip}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Operational Firestore Audit Logs */}
      {firestoreAuditLogs.length > 0 && (
        <section className="rounded-2xl bg-[#3B4048] border border-[#626A75] p-5 space-y-4">
          <div className="flex items-center gap-2">
            <UserCheck className="w-5 h-5 text-[#E31B36]" />
            <h2 className="font-display text-lg font-bold text-white">
              Bitácora operativa de inventario
            </h2>
          </div>

          <div className="divide-y divide-[#626A75] max-h-72 overflow-y-auto text-xs">
            {firestoreAuditLogs.map((log) => (
              <div
                key={log.id}
                className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div>
                  <span className="font-mono-data font-bold text-[#E31B36] mr-2">{log.action}</span>
                  <span className="text-white">{log.detail}</span>
                </div>
                <div className="text-[#D3D6DB] shrink-0">
                  {log.actorName} ({log.actorEmail})
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Create User Modal */}
      {showCreateModal && (
        <CreateUserModal
          initialValues={createModalInitialValues || undefined}
          onClose={() => {
            setShowCreateModal(false);
            setCreateModalInitialValues(null);
          }}
          onCreated={(created) => {
            const complete = created.activationStatus === 'ACTIVACION_COMPLETA';
            onNotify(
              complete ? 'Usuario activado completamente' : 'Usuario creado con activación pendiente',
              complete
                ? `${created.username} (${created.role}) quedó vinculado en Firebase Auth, Firestore y listo para iniciar sesión.`
                : created.syncResult?.errorMessage ||
                  `${created.username} registrado en servidor, pendiente de sincronización completa.`,
              complete ? 'success' : 'warning',
            );
            setSelectedSyncUsername(created.username || created.uid);
            setShowCreateModal(false);
            setCreateModalInitialValues(null);
            loadAdminData();
          }}
          onError={(err) => onNotify('No se pudo crear el usuario', err, 'error')}
        />
      )}

      {/* Edit User Modal */}
      {editingUser && (
        <EditUserModal
          user={editingUser}
          onClose={() => setEditingUser(null)}
          onSaved={(updated) => {
            const complete = updated.activationStatus === 'ACTIVACION_COMPLETA';
            const blocked = updated.estado !== 'ACTIVO' || !updated.activo;
            onNotify(
              blocked
                ? 'Usuario actualizado'
                : complete
                ? 'Usuario actualizado y sincronizado'
                : 'Usuario actualizado (activación pendiente)',
              blocked
                ? `${updated.username || updated.displayName} quedó en estado ${updated.estado}.`
                : complete
                ? `${updated.username || updated.displayName} sincronizado con Firestore y con activación completa.`
                : updated.syncResult?.errorMessage ||
                  `${updated.username || updated.displayName} quedó pendiente de activación completa.`,
              blocked || complete ? 'success' : 'warning',
            );
            setEditingUser(null);
            loadAdminData();
          }}
          onError={(err) => onNotify('Error al editar usuario', err, 'error')}
        />
      )}

      {/* Reset Password Modal */}
      {resetTarget && (
        <ResetPasswordModal
          user={resetTarget}
          onClose={() => setResetTarget(null)}
          onReset={(res) => {
            const complete = res.user?.activationStatus === 'ACTIVACION_COMPLETA';
            onNotify(
              complete ? 'Contraseña restablecida y cuenta activada' : 'Contraseña restablecida',
              complete
                ? `La nueva contraseña para ${resetTarget.username || resetTarget.displayName} está activa y su cuenta Firebase/Firestore quedó sincronizada.`
                : res.syncResult?.errorMessage ||
                  `La nueva contraseña temporal para ${resetTarget.username || resetTarget.displayName} quedó guardada.`,
              complete ? 'success' : 'warning',
            );
            setResetTarget(null);
            loadAdminData();
          }}
          onError={(err) => onNotify('Error al restablecer contraseña', err, 'error')}
        />
      )}
    </div>
  );
};

/* --- Modals --- */

const CreateUserModal: React.FC<{
  initialValues?: {
    fullName?: string;
    username?: string;
    position?: string;
    area?: string;
    role?: UserRole;
    estado?: AccountStatus;
  };
  onClose: () => void;
  onCreated: (user: UserAccount & { syncResult?: UserSynchronizationResult }) => void;
  onError: (msg: string) => void;
}> = ({ initialValues, onClose, onCreated, onError }) => {
  const [fullName, setFullName] = useState(initialValues?.fullName || '');
  const [username, setUsername] = useState(initialValues?.username || '');
  const [password, setPassword] = useState('');
  const [position, setPosition] = useState(initialValues?.position || '');
  const [area, setArea] = useState(initialValues?.area || '');
  const [role, setRole] = useState<UserRole>(initialValues?.role || 'USUARIO');
  const [estado, setEstado] = useState<AccountStatus>(initialValues?.estado || 'ACTIVO');
  const [permissions, setPermissions] = useState<UserPermissions>(() =>
    initialValues?.role === 'SUPER_ADMIN'
      ? { ...ALL_TRUE_PERMISSIONS }
      : { ...DEFAULT_NEW_USER_PERMISSIONS },
  );
  const [saving, setSaving] = useState(false);

  const handleRoleChange = (nextRole: UserRole) => {
    setRole(nextRole);
    if (nextRole === 'SUPER_ADMIN') {
      setPermissions({ ...ALL_TRUE_PERMISSIONS });
    } else {
      setPermissions({ ...DEFAULT_NEW_USER_PERMISSIONS });
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const created = await adminCreateUser({
        fullName,
        username,
        password,
        position,
        area,
        role,
        estado,
        permissions,
      });
      onCreated(created);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'No se pudo crear el usuario');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-5">
      <div className="w-full max-w-2xl max-h-[92vh] rounded-3xl bg-[#3B4048] border border-[#626A75] flex flex-col overflow-hidden shadow-2xl">
        <div className="px-6 py-4 border-b border-[#626A75] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Plus className="w-5 h-5 text-[#E31B36]" />
            <h2 className="font-display text-lg font-bold text-white">CREAR USUARIO</h2>
          </div>
          <button type="button" onClick={onClose} className="text-[#D3D6DB] hover:text-white p-1">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-white mb-1.5">
                Nombre completo <span className="text-[#FF5C70]">*</span>
              </label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Ej. Carlos Ramírez"
                className="w-full rounded-xl bg-[#454B54] border border-[#626A75] px-3.5 py-2.5 text-sm text-white placeholder:text-[#D3D6DB]/60 focus:outline-none focus:border-[#E31B36]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-white mb-1.5">
                Usuario de acceso <span className="text-[#FF5C70]">*</span>
              </label>
              <input
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value.toUpperCase())}
                placeholder="Ej. CARLOS"
                className="w-full rounded-xl bg-[#454B54] border border-[#626A75] px-3.5 py-2.5 text-sm font-mono-data text-white placeholder:text-[#D3D6DB]/60 focus:outline-none focus:border-[#E31B36]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-white mb-1.5">
                Contraseña temporal <span className="text-[#FF5C70]">*</span>
              </label>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Mínimo 6 caracteres"
                className="w-full rounded-xl bg-[#454B54] border border-[#626A75] px-3.5 py-2.5 text-sm text-white placeholder:text-[#D3D6DB]/60 focus:outline-none focus:border-[#E31B36]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-white mb-1.5">Cargo</label>
              <input
                type="text"
                value={position}
                onChange={(e) => setPosition(e.target.value)}
                placeholder="Ej. Coordinador SST"
                className="w-full rounded-xl bg-[#454B54] border border-[#626A75] px-3.5 py-2.5 text-sm text-white placeholder:text-[#D3D6DB]/60 focus:outline-none focus:border-[#E31B36]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-white mb-1.5">Área</label>
              <input
                type="text"
                value={area}
                onChange={(e) => setArea(e.target.value)}
                placeholder="Ej. Almacén Central"
                className="w-full rounded-xl bg-[#454B54] border border-[#626A75] px-3.5 py-2.5 text-sm text-white placeholder:text-[#D3D6DB]/60 focus:outline-none focus:border-[#E31B36]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-white mb-1.5">Rol</label>
              <select
                value={role}
                onChange={(e) => handleRoleChange(e.target.value as UserRole)}
                className="w-full rounded-xl bg-[#454B54] border border-[#626A75] px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#E31B36]"
              >
                <option value="USUARIO">USUARIO</option>
                <option value="SUPER_ADMIN">SUPER_ADMIN</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-white mb-1.5">Estado</label>
              <select
                value={estado}
                onChange={(e) => setEstado(e.target.value as AccountStatus)}
                className="w-full rounded-xl bg-[#454B54] border border-[#626A75] px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#E31B36]"
              >
                <option value="ACTIVO">ACTIVO</option>
                <option value="INACTIVO">INACTIVO</option>
                <option value="BLOQUEADO">BLOQUEADO</option>
              </select>
            </div>
          </div>

          <div className="rounded-2xl bg-[#454B54] border border-[#626A75] p-4 space-y-3">
            <p className="text-xs font-bold text-[#E31B36]">Permisos individuales por módulo</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {PERMISSION_LABELS.map((item) => (
                <label
                  key={item.key}
                  className="flex items-center gap-2.5 text-xs text-white cursor-pointer"
                >
                  <input
                    type="checkbox"
                    disabled={role === 'SUPER_ADMIN'}
                    checked={Boolean(permissions[item.key])}
                    onChange={(e) =>
                      setPermissions((prev) => ({ ...prev, [item.key]: e.target.checked }))
                    }
                    className="w-4 h-4 accent-[#C8102E] rounded"
                  />
                  <span>{item.label}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="pt-3 flex items-center justify-end gap-3 border-t border-[#626A75]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl bg-[#454B54] border border-[#626A75] text-xs font-semibold text-white min-h-[42px]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 rounded-xl bg-[#C8102E] text-white text-xs font-bold hover:bg-[#A30E26] disabled:opacity-60 min-h-[42px]"
            >
              {saving ? 'CREANDO...' : 'CREAR USUARIO'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

const EditUserModal: React.FC<{
  user: UserAccount;
  onClose: () => void;
  onSaved: (user: UserAccount & { syncResult?: UserSynchronizationResult }) => void;
  onError: (msg: string) => void;
}> = ({ user, onClose, onSaved, onError }) => {
  const isPrimaryAdmin = user.username === 'ADMIN';
  const [fullName, setFullName] = useState(user.displayName);
  const [position, setPosition] = useState(user.position || '');
  const [area, setArea] = useState(user.area || '');
  const [role, setRole] = useState<UserRole>(user.role);
  const [estado, setEstado] = useState<AccountStatus>(
    user.estado || (user.activo ? 'ACTIVO' : 'INACTIVO'),
  );
  const [permissions, setPermissions] = useState<UserPermissions>(() => ({
    ...DEFAULT_NEW_USER_PERMISSIONS,
    ...(user.permissions || {}),
    aiAssistant: user.permissions?.aiAssistant ?? true,
    pendingTasks: user.permissions?.pendingTasks ?? true,
  }));
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const updated = await adminUpdateUser(user.username || user.uid, {
        fullName,
        position,
        area,
        role,
        estado,
        permissions: role === 'SUPER_ADMIN' ? ALL_TRUE_PERMISSIONS : permissions,
      });
      onSaved(updated);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'No se pudo actualizar el usuario');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-5">
      <div className="w-full max-w-2xl max-h-[92vh] rounded-3xl bg-[#3B4048] border border-[#626A75] flex flex-col overflow-hidden shadow-2xl">
        <div className="px-6 py-4 border-b border-[#626A75] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5 text-[#E31B36]" />
            <h2 className="font-display text-lg font-bold text-white">
              EDITAR USUARIO · {user.username || user.displayName}
            </h2>
          </div>
          <button type="button" onClick={onClose} className="text-[#D3D6DB] hover:text-white p-1">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-4">
          <div>
            <label className="block text-xs font-semibold text-white mb-1.5">Nombre completo</label>
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full rounded-xl bg-[#454B54] border border-[#626A75] px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#E31B36]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-white mb-1.5">Cargo</label>
              <input
                type="text"
                value={position}
                onChange={(e) => setPosition(e.target.value)}
                className="w-full rounded-xl bg-[#454B54] border border-[#626A75] px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#E31B36]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-white mb-1.5">Área</label>
              <input
                type="text"
                value={area}
                onChange={(e) => setArea(e.target.value)}
                className="w-full rounded-xl bg-[#454B54] border border-[#626A75] px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#E31B36]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-white mb-1.5">Rol</label>
              <select
                disabled={isPrimaryAdmin}
                value={role}
                onChange={(e) => {
                  const next = e.target.value as UserRole;
                  setRole(next);
                  if (next === 'SUPER_ADMIN') setPermissions({ ...ALL_TRUE_PERMISSIONS });
                }}
                className="w-full rounded-xl bg-[#454B54] border border-[#626A75] px-3.5 py-2.5 text-sm text-white disabled:opacity-50"
              >
                <option value="USUARIO">USUARIO</option>
                <option value="SUPER_ADMIN">SUPER_ADMIN</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-white mb-1.5">Estado</label>
              <select
                disabled={isPrimaryAdmin}
                value={estado}
                onChange={(e) => setEstado(e.target.value as AccountStatus)}
                className="w-full rounded-xl bg-[#454B54] border border-[#626A75] px-3.5 py-2.5 text-sm text-white disabled:opacity-50"
              >
                <option value="ACTIVO">ACTIVO</option>
                <option value="INACTIVO">INACTIVO</option>
                <option value="BLOQUEADO">BLOQUEADO</option>
              </select>
            </div>
          </div>

          <div className="rounded-2xl bg-[#454B54] border border-[#626A75] p-4 space-y-3">
            <p className="text-xs font-bold text-[#E31B36]">Permisos activos</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {PERMISSION_LABELS.map((item) => (
                <label
                  key={item.key}
                  className="flex items-center gap-2.5 text-xs text-white cursor-pointer"
                >
                  <input
                    type="checkbox"
                    disabled={isPrimaryAdmin || role === 'SUPER_ADMIN'}
                    checked={Boolean(permissions[item.key])}
                    onChange={(e) =>
                      setPermissions((prev) => ({ ...prev, [item.key]: e.target.checked }))
                    }
                    className="w-4 h-4 accent-[#C8102E] rounded"
                  />
                  <span>{item.label}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="pt-3 flex items-center justify-end gap-3 border-t border-[#626A75]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl bg-[#454B54] border border-[#626A75] text-xs font-semibold text-white min-h-[42px]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 rounded-xl bg-[#C8102E] text-white text-xs font-bold hover:bg-[#A30E26] disabled:opacity-60 min-h-[42px]"
            >
              {saving ? 'Guardando...' : 'Guardar cambios'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

const ResetPasswordModal: React.FC<{
  user: UserAccount;
  onClose: () => void;
  onReset: (res: { ok: boolean; user?: UserAccount; syncResult?: UserSynchronizationResult }) => void;
  onError: (msg: string) => void;
}> = ({ user, onClose, onReset, onError }) => {
  const [newPassword, setNewPassword] = useState('');
  const [requireChange, setRequireChange] = useState(true);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await adminResetUserPassword(user.username || user.uid, newPassword, requireChange);
      onReset(res);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error al restablecer');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-md rounded-3xl bg-[#3B4048] border border-[#626A75] p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-bold text-white">
            Restablecer contraseña · {user.username || user.displayName}
          </h2>
          <button type="button" onClick={onClose} className="text-[#D3D6DB] hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-white mb-1.5">
              Nueva contraseña (mínimo 6 caracteres)
            </label>
            <input
              type="password"
              required
              minLength={6}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full rounded-xl bg-[#454B54] border border-[#626A75] px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#E31B36]"
            />
          </div>
          <label className="flex items-center gap-2 text-xs text-[#D3D6DB] cursor-pointer">
            <input
              type="checkbox"
              checked={requireChange}
              onChange={(e) => setRequireChange(e.target.checked)}
              className="w-4 h-4 accent-[#C8102E]"
            />
            Solicitar cambio al iniciar sesión
          </label>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-[#454B54] border border-[#626A75] text-xs font-semibold text-white"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-xl bg-[#C8102E] hover:bg-[#A30E26] text-white text-xs font-bold"
            >
              {saving ? 'Aplicando...' : 'Restablecer'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
