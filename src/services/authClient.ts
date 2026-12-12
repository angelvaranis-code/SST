import { signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { auth } from '../firebase';
import {
  AccountStatus,
  AdminAuthDiagnosticsReport,
  AiActionRef,
  AiConfig,
  AiLogEntry,
  BoliviaServerTime,
  DiagnoseAndRepairResponse,
  EnvConfigStatus,
  PendingTaskDraft,
  SecurityAuditEntry,
  UserAccount,
  UserPermissions,
  UserRole,
  UserSynchronizationResult,
} from '../types';

const CSRF_HEADER = { 'X-Requested-With': 'SST-DATASTOCK' };

function ensureSafeEmail(user: Partial<UserAccount>): string {
  const raw = typeof user.email === 'string' ? user.email.trim() : '';
  if (raw) return raw;
  const uname = (user.username || user.uid || 'usuario')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '');
  return `${uname || 'usuario'}@sst-datastock.app`;
}

function normalizeClientUser(rawUser: unknown): UserAccount | null {
  if (!rawUser || typeof rawUser !== 'object') return null;
  const u = rawUser as Partial<UserAccount>;
  if (!u.uid && !u.username) return null;
  return {
    ...(u as UserAccount),
    uid: String(u.uid || u.username || ''),
    username: u.username ? String(u.username) : undefined,
    email: ensureSafeEmail(u),
    displayName: String(u.displayName || u.username || 'Usuario'),
    role: (u.role || 'USUARIO') as UserRole,
    activo: Boolean(u.activo),
  };
}

async function apiRequest<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  headers.set('X-Requested-With', 'SST-DATASTOCK');
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  let res: Response;
  try {
    res = await fetch(url, {
      ...options,
      headers,
      credentials: 'include',
    });
  } catch {
    throw new Error('No se pudo conectar con el servidor');
  }

  const contentType = res.headers.get('content-type') || '';
  const isJson = contentType.toLowerCase().includes('application/json');
  const rawText = await res.text().catch(() => '');

  let payload: ({ error?: string } & T) | null = null;
  if (rawText) {
    try {
      payload = JSON.parse(rawText) as { error?: string } & T;
    } catch {
      payload = null;
    }
  }

  if (!res.ok) {
    if (payload && typeof payload.error === 'string' && payload.error.trim()) {
      throw new Error(payload.error);
    }
    if (res.status === 401) {
      throw new Error('Usuario o contraseña incorrectos');
    }
    if (res.status === 403) {
      throw new Error('Acceso no autorizado. Contacte al administrador');
    }
    if (res.status >= 500) {
      throw new Error('No fue posible iniciar sesión. Contacte al administrador');
    }
    throw new Error('No se pudo completar la operación solicitada.');
  }

  if (!payload || (!isJson && rawText.trim().startsWith('<'))) {
    throw new Error('No se pudo conectar con el servidor');
  }

  return payload;
}

export async function loginWithUsername(
  username: string,
  password: string,
): Promise<{ user: UserAccount; sessionTtlMinutes: number; firebaseSynced?: boolean }> {
  const data = await apiRequest<{
    user?: UserAccount;
    sessionTtlMinutes?: number;
    firebaseSynced?: boolean;
  }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });

  const normalizedUser = normalizeClientUser(data?.user);
  if (!normalizedUser) {
    throw new Error('No fue posible iniciar sesión. Contacte al administrador');
  }

  if (normalizedUser.email) {
    try {
      if (
        auth.currentUser &&
        auth.currentUser.email?.toLowerCase() !== normalizedUser.email.toLowerCase()
      ) {
        await signOut(auth).catch(() => undefined);
      }
      await signInWithEmailAndPassword(auth, normalizedUser.email, password);
    } catch (err) {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: CSRF_HEADER,
        credentials: 'include',
      }).catch(() => undefined);
      await signOut(auth).catch(() => undefined);
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/network-request-failed') {
        throw new Error('No se pudo conectar con el servidor');
      }
      throw new Error(
        'No se pudo sincronizar la sesión de base de datos para este usuario. Verifica tu contraseña o solicita al administrador restablecerla.',
      );
    }
  }

  return {
    user: normalizedUser,
    sessionTtlMinutes: Number(data?.sessionTtlMinutes || 480),
    firebaseSynced: data?.firebaseSynced,
  };
}

export async function fetchBootstrapStatus(): Promise<{
  needsAdminBootstrap: boolean;
  envAdminConfigured: boolean;
}> {
  try {
    return await apiRequest<{ needsAdminBootstrap: boolean; envAdminConfigured: boolean }>(
      '/api/auth/bootstrap-status',
      { method: 'GET' },
    );
  } catch {
    return { needsAdminBootstrap: false, envAdminConfigured: false };
  }
}

export async function claimInitialAdminClient(
  password: string,
): Promise<{ user: UserAccount; sessionTtlMinutes: number; firebaseSynced?: boolean }> {
  const data = await apiRequest<{
    user?: UserAccount;
    sessionTtlMinutes?: number;
    firebaseSynced?: boolean;
    firebaseError?: string;
  }>('/api/auth/bootstrap-admin', {
    method: 'POST',
    body: JSON.stringify({ password }),
  });

  const normalizedUser = normalizeClientUser(data?.user);
  if (!normalizedUser) {
    throw new Error('No fue posible activar la cuenta de administrador.');
  }

  if (normalizedUser.email) {
    try {
      if (
        auth.currentUser &&
        auth.currentUser.email?.toLowerCase() !== normalizedUser.email.toLowerCase()
      ) {
        await signOut(auth).catch(() => undefined);
      }
      await signInWithEmailAndPassword(auth, normalizedUser.email, password);
    } catch {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: CSRF_HEADER,
        credentials: 'include',
      }).catch(() => undefined);
      await signOut(auth).catch(() => undefined);
      throw new Error(
        data?.firebaseError ||
          'La cuenta ADMIN local se activó, pero no pudo sincronizar la sesión con Firebase Auth.',
      );
    }
  }

  return {
    user: normalizedUser,
    sessionTtlMinutes: Number(data?.sessionTtlMinutes || 480),
    firebaseSynced: data?.firebaseSynced,
  };
}

export type SessionCheckStatusResult =
  | { status: 'authenticated'; user: UserAccount; sessionTtlMinutes: number }
  | { status: 'unauthenticated' }
  | { status: 'transient_error' };

export async function fetchCurrentSessionStatus(): Promise<SessionCheckStatusResult> {
  try {
    const res = await fetch('/api/auth/me', {
      method: 'GET',
      headers: CSRF_HEADER,
      credentials: 'include',
    });
    if (res.status === 401 || res.status === 403) {
      return { status: 'unauthenticated' };
    }
    if (!res.ok) {
      return { status: 'transient_error' };
    }
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.toLowerCase().includes('application/json')) {
      return { status: 'transient_error' };
    }
    const json = (await res.json()) as { user?: unknown; sessionTtlMinutes?: number };
    const normalizedUser = normalizeClientUser(json?.user);
    if (!normalizedUser) {
      return { status: 'unauthenticated' };
    }
    return {
      status: 'authenticated',
      user: normalizedUser,
      sessionTtlMinutes: Number(json?.sessionTtlMinutes || 480),
    };
  } catch {
    return { status: 'transient_error' };
  }
}

export async function fetchCurrentSession(): Promise<{
  user: UserAccount;
  sessionTtlMinutes: number;
} | null> {
  const result = await fetchCurrentSessionStatus();
  if (result.status !== 'authenticated') return null;
  return {
    user: result.user,
    sessionTtlMinutes: result.sessionTtlMinutes,
  };
}

export async function logoutSessionClient(): Promise<void> {
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      headers: CSRF_HEADER,
      credentials: 'include',
    });
  } finally {
    await signOut(auth).catch(() => undefined);
  }
}

export async function changeOwnPasswordClient(
  currentPassword: string,
  newPassword: string,
): Promise<UserAccount> {
  const data = await apiRequest<{ user?: UserAccount }>('/api/auth/change-password', {
    method: 'POST',
    body: JSON.stringify({ currentPassword, newPassword }),
  });

  const normalizedUser = normalizeClientUser(data?.user);
  if (!normalizedUser) {
    throw new Error('No se pudo actualizar la sesión del usuario.');
  }

  try {
    if (normalizedUser.email) {
      await signInWithEmailAndPassword(auth, normalizedUser.email, newPassword);
    }
  } catch {
    // Ignore Firebase refresh errors if offline
  }

  return normalizedUser;
}

export async function fetchBoliviaServerTime(): Promise<BoliviaServerTime> {
  try {
    return await apiRequest<BoliviaServerTime>('/api/time/bolivia', { method: 'GET' });
  } catch {
    const now = new Date();
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/La_Paz',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).formatToParts(now);
    const getPart = (t: string) => parts.find((p) => p.type === t)?.value || '00';
    const year = getPart('year');
    const month = getPart('month');
    const day = getPart('day');
    const hour = getPart('hour') === '24' ? '00' : getPart('hour');
    const minute = getPart('minute');
    const second = getPart('second');
    return {
      utcIso: now.toISOString(),
      boliviaIso: `${year}-${month}-${day}T${hour}:${minute}:${second}-04:00`,
      dateIso: `${year}-${month}-${day}`,
      dateDisplay: `${day}/${month}/${year}`,
      time24: `${hour}:${minute}:${second}`,
      timeShort: `${hour}:${minute}`,
      year: Number(year),
      timezone: 'America/La_Paz',
      offset: '-04:00',
    };
  }
}

export async function logAccessAuditClient(event: string, detail: string): Promise<void> {
  await apiRequest<{ ok: boolean }>('/api/audit/access', {
    method: 'POST',
    body: JSON.stringify({ event, detail }),
  }).catch(() => undefined);
}

export async function adminFetchUsers(): Promise<{
  users: UserAccount[];
  sessionTtlMinutes: number;
}> {
  return apiRequest<{ users: UserAccount[]; sessionTtlMinutes: number }>('/api/admin/users', {
    method: 'GET',
  });
}

export async function adminCreateUser(input: {
  fullName: string;
  username: string;
  password: string;
  position: string;
  area: string;
  role: UserRole;
  estado: AccountStatus;
  permissions: UserPermissions;
}): Promise<UserAccount & { syncResult?: UserSynchronizationResult }> {
  const data = await apiRequest<{ user: UserAccount; syncResult?: UserSynchronizationResult }>(
    '/api/admin/users',
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
  return { ...data.user, syncResult: data.syncResult };
}

export async function adminUpdateUser(
  uidOrId: string,
  updates: {
    fullName?: string;
    position?: string;
    area?: string;
    role?: UserRole;
    estado?: AccountStatus;
    permissions?: UserPermissions;
  },
): Promise<UserAccount & { syncResult?: UserSynchronizationResult }> {
  const data = await apiRequest<{ user: UserAccount; syncResult?: UserSynchronizationResult }>(
    `/api/admin/users/${encodeURIComponent(uidOrId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(updates),
    },
  );
  return { ...data.user, syncResult: data.syncResult };
}

export async function adminResetUserPassword(
  uidOrId: string,
  newPassword: string,
  requireChange = true,
): Promise<{ ok: boolean; user?: UserAccount; syncResult?: UserSynchronizationResult }> {
  return apiRequest<{ ok: boolean; user?: UserAccount; syncResult?: UserSynchronizationResult }>(
    `/api/admin/users/${encodeURIComponent(uidOrId)}/reset-password`,
    {
      method: 'POST',
      body: JSON.stringify({ newPassword, requireChange }),
    },
  );
}

export async function adminRevokeUserSessions(uidOrId: string): Promise<number> {
  const data = await apiRequest<{ ok: boolean; revokedCount: number }>(
    `/api/admin/users/${encodeURIComponent(uidOrId)}/revoke-sessions`,
    { method: 'POST' },
  );
  return data.revokedCount;
}

export async function adminFetchSecurityLogs(): Promise<SecurityAuditEntry[]> {
  const data = await apiRequest<{ logs: SecurityAuditEntry[] }>('/api/admin/security-logs', {
    method: 'GET',
  });
  return data.logs;
}

export async function adminFetchEnvDiagnostics(): Promise<EnvConfigStatus> {
  return apiRequest<EnvConfigStatus>('/api/admin/env-diagnostics', {
    method: 'GET',
  });
}

export async function adminFetchAuthDiagnostics(): Promise<AdminAuthDiagnosticsReport> {
  return apiRequest<AdminAuthDiagnosticsReport>('/api/admin/auth-diagnostics', {
    method: 'GET',
  });
}

export async function adminReconcileAuthProfiles(): Promise<{
  ok: boolean;
  reconciled: boolean;
  report: AdminAuthDiagnosticsReport;
}> {
  return apiRequest('/api/admin/auth-diagnostics/reconcile', {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export async function adminDiagnoseAndRepairUsers(): Promise<DiagnoseAndRepairResponse> {
  return apiRequest<DiagnoseAndRepairResponse>('/api/admin/users/diagnose-and-repair', {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export async function adminUpdateSessionConfig(sessionTtlMinutes: number): Promise<number> {
  const data = await apiRequest<{ sessionTtlMinutes: number }>('/api/admin/session-config', {
    method: 'PATCH',
    body: JSON.stringify({ sessionTtlMinutes }),
  });
  return data.sessionTtlMinutes;
}

// --- Users Directory ---
export async function fetchUsersDirectory(): Promise<
  { uid: string; username: string; displayName: string; role: string }[]
> {
  const data = await apiRequest<{
    users: { uid: string; username: string; displayName: string; role: string }[];
  }>('/api/users/directory', { method: 'GET' });
  return data.users || [];
}

// --- SST AI Client Helpers ---
export interface ClientAiConfigView extends AiConfig {
  geminiConfigured: boolean;
  allowedModels: { id: string; label: string }[];
  usedToday?: number;
}

export async function fetchAiConfigClient(): Promise<ClientAiConfigView> {
  const data = await apiRequest<{ config: ClientAiConfigView }>('/api/ai/config', {
    method: 'GET',
  });
  return data.config;
}

export async function sendAiChatClient(params: {
  message: string;
  history: { role: 'user' | 'assistant'; text: string }[];
}): Promise<{
  replyText: string;
  toolsUsed: string[];
  actions: AiActionRef[];
  pendingDraft?: PendingTaskDraft | null;
  fallbackUsed: boolean;
}> {
  return apiRequest('/api/ai/chat', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function fetchAiDailySummaryClient(): Promise<{
  summaryText: string;
  usedAi: boolean;
  metrics: {
    pendingToday: number;
    scheduledDeliveries: number;
    lowStock: number;
    outOfStock: number;
    overduePending: number;
  };
}> {
  return apiRequest('/api/ai/daily-summary', { method: 'POST', body: JSON.stringify({}) });
}

export async function adminUpdateAiConfigClient(
  patch: Partial<AiConfig>,
): Promise<ClientAiConfigView> {
  const data = await apiRequest<{ config: ClientAiConfigView }>('/api/admin/ai-config', {
    method: 'PUT',
    body: JSON.stringify(patch),
  });
  return data.config;
}

export async function adminTestAiConnectionClient(model?: string): Promise<{
  ok: boolean;
  configured: boolean;
  model: string;
  latencyMs: number;
  statusCode?: number;
  errorCode?: string;
  errorType?: string;
  modelAvailable?: boolean;
  availableModels?: string[];
  message: string;
}> {
  return apiRequest('/api/admin/ai-test-connection', {
    method: 'POST',
    body: JSON.stringify({ model }),
  });
}

export async function adminFetchAiLogsClient(): Promise<AiLogEntry[]> {
  const data = await apiRequest<{ logs: AiLogEntry[] }>('/api/admin/ai-logs', { method: 'GET' });
  return data.logs || [];
}

// --- Automation Triggers ---
export async function triggerStockAlertEvaluation(): Promise<void> {
  await apiRequest('/api/automation/evaluate-stock', {
    method: 'POST',
    body: JSON.stringify({}),
  }).catch(() => undefined);
}

export async function triggerRemindersSweep(): Promise<void> {
  await apiRequest('/api/automation/run-reminders', {
    method: 'POST',
    body: JSON.stringify({}),
  }).catch(() => undefined);
}

// --- Web Push Client Helpers ---
export async function fetchVapidPublicKeyClient(): Promise<{
  publicKey: string;
  subscribed: boolean;
}> {
  return apiRequest('/api/push/vapid-public-key', { method: 'GET' });
}

export async function subscribeWebPushClient(subscription: PushSubscriptionJSON): Promise<void> {
  await apiRequest('/api/push/subscribe', {
    method: 'POST',
    body: JSON.stringify({ subscription }),
  });
}

export async function unsubscribeWebPushClient(endpoint?: string): Promise<void> {
  await apiRequest('/api/push/subscribe', {
    method: 'DELETE',
    body: JSON.stringify({ endpoint }),
  });
}

