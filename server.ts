import 'dotenv/config';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {
  authenticateUser,
  changeOwnPassword,
  claimInitialAdminAccount,
  createUserByAdmin,
  diagnoseAndRepairAllUsers,
  getAdminBootstrapStatus,
  getAdminFirestoreTokenSafe,
  getAuthRuntimeSyncStatus,
  getEnvConfigStatusCurrent,
  getFirebaseIdTokenForUser,
  getFirebaseProjectInfo,
  getSessionTtlMinutes,
  getUserBySession,
  hasServerUserPermission,
  initializeAuthSubsystem,
  listAllUsers,
  listAllUsersWithLiveVerification,
  listSecurityLogs,
  logoutSession,
  reconcileAuthProfilesByAdmin,
  recordAccessAuditEvent,
  resetUserPasswordByAdmin,
  revokeUserSessionsByAdmin,
  runAuthDiagnostics,
  syncSessionTtlFromFirestore,
  toPublicUser,
  updateSessionTtlMinutes,
  updateUserByAdmin,
  validateAuthBootstrapEnvironment,
  verifyAndMaybeRenewSessionCookie,
  waitForAuthReady,
} from './server/authService.ts';
import type { AccountStatus, ServerUserRole, StoredAuthUser, UserPermissions } from './server/authService.ts';
import {
  ALLOWED_GEMINI_MODELS,
  getAiConfig,
  getAiConfigSyncMeta,
  getUserDailyUsageCount,
  hydrateAiConfigFromFirestore,
  listAiLogs,
  updateAiConfig,
} from './server/aiConfigStore.ts';
import {
  generateDashboardDailySummary,
  getActiveUsersDirectoryForTasks,
  getSstAiDiagnosticSummary,
  isGeminiConfigured,
  runAiChatQuery,
  testGeminiConnection,
} from './server/aiService.ts';
import {
  evaluateStockAlertsAndNotify,
  getAutomationRuntimeStatus,
  processDueRemindersAndOverdueTasks,
  startAutomationScheduler,
  stopAutomationScheduler,
} from './server/automationWorker.ts';
import {
  getPushSyncStats,
  getVapidPublicKey,
  hasUserPushSubscription,
  hydratePushSubscriptionsFromFirestore,
  removeUserPushSubscription,
  saveUserPushSubscription,
} from './server/pushService.ts';

const SERVER_STARTED_AT_ISO = new Date().toISOString();
const APP_BUILD_VERSION = process.env.K_REVISION || process.env.npm_package_version || '2026.12.12';

const SESSION_COOKIE_NAME = 'sst_ds_session';
const PORT = Number(process.env.PORT || 3000);

interface AuthedRequest extends Request {
  authUser?: StoredAuthUser;
  sessionCookieRaw?: string;
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  }
  return result;
}

function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || req.socket.remoteAddress || '127.0.0.1';
}

function isHttpsRequest(req: Request): boolean {
  if (req.secure) return true;
  const proto = req.headers['x-forwarded-proto'];
  if (typeof proto === 'string' && proto.split(',')[0].trim() === 'https') return true;
  const origin = req.headers.origin;
  if (typeof origin === 'string' && origin.startsWith('https://')) return true;
  return false;
}

function writeSessionCookie(res: Response, req: Request, value: string, maxAgeSeconds: number): void {
  const isHttps = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(value)}`,
    'Path=/',
    `Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`,
    'HttpOnly',
    isHttps ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (isHttps) {
    parts.push('Secure');
    parts.push('Partitioned');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function requireCsrfGuard(req: Request, res: Response, next: NextFunction): void {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    next();
    return;
  }
  const requestedWith = req.headers['x-requested-with'];
  const contentType = req.headers['content-type'] || '';
  if (requestedWith === 'SST-DATASTOCK') {
    next();
    return;
  }
  // Also allow same-origin requests with Origin/Referer matching Host
  const origin = req.headers.origin;
  const host = req.headers.host;
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host && contentType.includes('application/json')) {
        next();
        return;
      }
    } catch {
      // fall through
    }
  }
  res.status(403).json({ error: 'Solicitud rechazada por validación CSRF.' });
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const cookies = parseCookies(req.headers.cookie);
  const rawCookie = cookies[SESSION_COOKIE_NAME];
  const { session, renewed } = verifyAndMaybeRenewSessionCookie(rawCookie);
  const user = getUserBySession(session);
  if (!user) {
    res.status(401).json({ error: 'Sesión no válida o expirada.' });
    return;
  }
  if (renewed && rawCookie) {
    writeSessionCookie(res, req, rawCookie, getSessionTtlMinutes() * 60);
  }
  req.authUser = user;
  req.sessionCookieRaw = rawCookie;
  next();
}

function requireSuperAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  requireAuth(req, res, () => {
    const role = req.authUser?.role;
    if (role !== 'SUPER_ADMIN' && role !== 'ADMINISTRADOR') {
      res.status(403).json({ error: 'Acceso denegado. Privilegios de administrador requeridos.' });
      return;
    }
    next();
  });
}

function buildBoliviaServerTime(now = new Date()) {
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

  const getPart = (type: string) => parts.find((p) => p.type === type)?.value || '00';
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
    timezone: 'America/La_Paz' as const,
    offset: '-04:00' as const,
  };
}

async function startServer(): Promise<void> {
  validateAuthBootstrapEnvironment();
  void initializeAuthSubsystem().catch((err) => {
    console.error(
      '[SST DATASTOCK] Error en inicialización de autenticación:',
      err instanceof Error ? err.message : err,
    );
  });

  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  app.get(['/api/health', '/healthz'], (_req, res) => {
    res.status(200).json({ ok: true, service: 'SST DATASTOCK', timezone: 'America/La_Paz' });
  });

  app.get('/api/time/bolivia', (_req, res) => {
    res.json(buildBoliviaServerTime());
  });

  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    next();
  });

  app.use('/api', requireCsrfGuard);

  // --- Public Auth Routes ---
  app.get('/api/auth/bootstrap-status', async (_req, res) => {
    await waitForAuthReady();
    res.json(getAdminBootstrapStatus());
  });

  app.post('/api/auth/bootstrap-admin', async (req, res) => {
    try {
      await waitForAuthReady();
      const body = (req.body || {}) as { password?: string };
      const result = await claimInitialAdminAccount({
        password: typeof body.password === 'string' ? body.password : '',
        ip: getClientIp(req),
        userAgent: String(req.headers['user-agent'] || ''),
      });
      if (result.ok === false) {
        res.status(result.status).json({ error: result.message });
        return;
      }
      const ttlSeconds = getSessionTtlMinutes() * 60;
      writeSessionCookie(res, req, result.sessionCookie, ttlSeconds);
      res.json({
        user: result.user,
        sessionTtlMinutes: getSessionTtlMinutes(),
        firebaseSynced: result.firebaseSynced,
        firebaseError: result.firebaseError,
      });
    } catch (err) {
      console.error(
        '[SST DATASTOCK] Error en /api/auth/bootstrap-admin:',
        err instanceof Error ? err.message : 'Error interno',
      );
      res.status(500).json({ error: 'No fue posible activar la cuenta de administrador.' });
    }
  });

  app.post('/api/auth/login', async (req, res) => {
    try {
      await waitForAuthReady();
      const body = (req.body || {}) as { username?: string; password?: string };
      const result = await authenticateUser({
        username: typeof body.username === 'string' ? body.username : '',
        password: typeof body.password === 'string' ? body.password : '',
        ip: getClientIp(req),
        userAgent: String(req.headers['user-agent'] || ''),
      });

      if (result.ok === false) {
        res.status(result.status).json({ error: result.message });
        return;
      }

      const ttlSeconds = getSessionTtlMinutes() * 60;
      writeSessionCookie(res, req, result.sessionCookie, ttlSeconds);
      res.json({
        user: result.user,
        sessionTtlMinutes: getSessionTtlMinutes(),
        firebaseSynced: result.firebaseSynced,
      });
    } catch (err) {
      console.error(
        '[SST DATASTOCK] Error interno en /api/auth/login:',
        err instanceof Error ? err.message : 'Error desconocido',
      );
      res.status(500).json({ error: 'No fue posible iniciar sesión. Contacte al administrador' });
    }
  });

  app.get('/api/auth/me', (req: AuthedRequest, res) => {
    const cookies = parseCookies(req.headers.cookie);
    const rawCookie = cookies[SESSION_COOKIE_NAME];
    const { session, renewed } = verifyAndMaybeRenewSessionCookie(rawCookie);
    const user = getUserBySession(session);
    if (!user) {
      res.status(401).json({ error: 'No autenticado.' });
      return;
    }
    if (renewed && rawCookie) {
      writeSessionCookie(res, req, rawCookie, getSessionTtlMinutes() * 60);
    }
    res.json({
      user: toPublicUser(user),
      sessionTtlMinutes: getSessionTtlMinutes(),
    });
  });

  app.post('/api/auth/logout', (req, res) => {
    const cookies = parseCookies(req.headers.cookie);
    logoutSession(cookies[SESSION_COOKIE_NAME], getClientIp(req));
    writeSessionCookie(res, req, '', 0);
    res.json({ ok: true });
  });

  app.post('/api/auth/change-password', requireAuth, async (req: AuthedRequest, res) => {
    const body = (req.body || {}) as { currentPassword?: string; newPassword?: string };
    const result = await changeOwnPassword({
      user: req.authUser!,
      currentPassword: typeof body.currentPassword === 'string' ? body.currentPassword : '',
      newPassword: typeof body.newPassword === 'string' ? body.newPassword : '',
      ip: getClientIp(req),
    });

    if (result.ok === false) {
      res.status(result.status).json({ error: result.message });
      return;
    }
    res.json({ user: result.user });
  });

  // --- Admin-only User Management Routes ---
  app.get('/api/admin/users', requireSuperAdmin, async (_req, res) => {
    try {
      const users = await listAllUsersWithLiveVerification();
      res.json({
        users,
        sessionTtlMinutes: getSessionTtlMinutes(),
      });
    } catch {
      res.json({
        users: listAllUsers(),
        sessionTtlMinutes: getSessionTtlMinutes(),
      });
    }
  });

  app.post('/api/admin/users/diagnose-and-repair', requireSuperAdmin, async (req: AuthedRequest, res) => {
    try {
      const result = await diagnoseAndRepairAllUsers(
        req.authUser!,
        getClientIp(req),
        getSstAiDiagnosticSummary(),
      );
      res.json(result);
    } catch (err) {
      console.error(
        '[SST DATASTOCK] Error en /api/admin/users/diagnose-and-repair:',
        err instanceof Error ? err.message : 'Error interno',
      );
      res.status(500).json({ error: 'No se pudo ejecutar el diagnóstico y reparación de usuarios.' });
    }
  });

  app.post('/api/admin/users', requireSuperAdmin, async (req: AuthedRequest, res) => {
    const body = (req.body || {}) as {
      fullName?: string;
      username?: string;
      password?: string;
      position?: string;
      area?: string;
      role?: ServerUserRole;
      estado?: AccountStatus;
      permissions?: Partial<UserPermissions>;
    };

    const result = await createUserByAdmin({
      actor: req.authUser!,
      fullName: typeof body.fullName === 'string' ? body.fullName : '',
      username: typeof body.username === 'string' ? body.username : '',
      password: typeof body.password === 'string' ? body.password : '',
      position: typeof body.position === 'string' ? body.position : '',
      area: typeof body.area === 'string' ? body.area : '',
      role: body.role || 'USUARIO',
      estado: body.estado || 'ACTIVO',
      permissions: body.permissions,
      ip: getClientIp(req),
    });

    if (result.ok === false) {
      res.status(result.status).json({ error: result.message });
      return;
    }
    res.status(201).json({ user: result.user, syncResult: result.syncResult });
  });

  app.patch('/api/admin/users/:uid', requireSuperAdmin, async (req: AuthedRequest, res) => {
    const targetUid = String(req.params.uid || '');
    const body = (req.body || {}) as {
      fullName?: string;
      position?: string;
      area?: string;
      role?: ServerUserRole;
      estado?: AccountStatus;
      permissions?: Partial<UserPermissions>;
    };

    const result = await updateUserByAdmin({
      actor: req.authUser!,
      targetUidOrId: targetUid,
      fullName: body.fullName,
      position: body.position,
      area: body.area,
      role: body.role,
      estado: body.estado,
      permissions: body.permissions,
      ip: getClientIp(req),
    });

    if (result.ok === false) {
      res.status(result.status).json({ error: result.message });
      return;
    }
    res.json({ user: result.user, syncResult: result.syncResult });
  });

  app.post(
    '/api/admin/users/:uid/reset-password',
    requireSuperAdmin,
    async (req: AuthedRequest, res) => {
      const targetUid = String(req.params.uid || '');
      const body = (req.body || {}) as { newPassword?: string; requireChange?: boolean };
      const result = await resetUserPasswordByAdmin({
        actor: req.authUser!,
        targetUidOrId: targetUid,
        newPassword: typeof body.newPassword === 'string' ? body.newPassword : '',
        requireChange: body.requireChange,
        ip: getClientIp(req),
      });

      if (result.ok === false) {
        res.status(result.status).json({ error: result.message });
        return;
      }
      res.json({ ok: true, user: result.user, syncResult: result.syncResult });
    },
  );

  app.post('/api/admin/users/:uid/revoke-sessions', requireSuperAdmin, (req: AuthedRequest, res) => {
    const targetUid = String(req.params.uid || '');
    const result = revokeUserSessionsByAdmin({
      actor: req.authUser!,
      targetUidOrId: targetUid,
      ip: getClientIp(req),
    });
    if (result.ok === false) {
      res.status(result.status).json({ error: result.message });
      return;
    }
    res.json({ ok: true, revokedCount: result.revokedCount });
  });

  app.post('/api/audit/access', requireAuth, (req: AuthedRequest, res) => {
    const body = (req.body || {}) as { event?: string; detail?: string };
    const event = typeof body.event === 'string' && body.event.trim() ? body.event.trim() : 'DOCUMENTO_CONSULTADO';
    const detail = typeof body.detail === 'string' && body.detail.trim() ? body.detail.trim() : 'Consulta de documento privado';
    recordAccessAuditEvent({
      actor: req.authUser!,
      event,
      detail,
      ip: getClientIp(req),
    });
    res.json({ ok: true });
  });

  app.get('/api/admin/security-logs', requireSuperAdmin, (_req, res) => {
    res.json({ logs: listSecurityLogs() });
  });

  app.get('/api/admin/env-diagnostics', requireSuperAdmin, (_req, res) => {
    res.json(getEnvConfigStatusCurrent());
  });

  app.get('/api/admin/auth-diagnostics', requireSuperAdmin, async (_req, res) => {
    try {
      const report = await runAuthDiagnostics(getSstAiDiagnosticSummary());
      res.json(report);
    } catch {
      res.status(500).json({ error: 'No se pudo ejecutar el diagnóstico de autenticación.' });
    }
  });

  app.post('/api/admin/auth-diagnostics/reconcile', requireSuperAdmin, async (req: AuthedRequest, res) => {
    try {
      const result = await reconcileAuthProfilesByAdmin(
        req.authUser!,
        getClientIp(req),
        getSstAiDiagnosticSummary(),
      );
      res.json({ ok: true, ...result });
    } catch {
      res.status(500).json({ error: 'No se pudo reconciliar los perfiles de autenticación.' });
    }
  });

  app.patch('/api/admin/session-config', requireSuperAdmin, async (req: AuthedRequest, res) => {
    const body = (req.body || {}) as { sessionTtlMinutes?: number };
    const mins = Number(body.sessionTtlMinutes);
    if (!Number.isFinite(mins) || mins < 5 || mins > 43200) {
      res.status(400).json({ error: 'La expiración debe estar entre 5 y 43200 minutos.' });
      return;
    }
    const updated = await updateSessionTtlMinutes(mins, req.authUser!, getClientIp(req));
    res.json({ sessionTtlMinutes: updated });
  });

  // --- Users Directory for Task Assignment ---
  app.get('/api/users/directory', requireAuth, (_req, res) => {
    res.json({ users: getActiveUsersDirectoryForTasks() });
  });

  // --- SST AI Routes (Server-Side Only, Never Expose Keys) ---
  app.get('/api/ai/config', requireAuth, async (req: AuthedRequest, res) => {
    const meta = getAiConfigSyncMeta();
    if (meta.source !== 'FIRESTORE') {
      const adminToken = await getAdminFirestoreTokenSafe().catch(() => null);
      if (adminToken) {
        await hydrateAiConfigFromFirestore(adminToken);
      }
    }
    const cfg = getAiConfig();
    const usedToday = getUserDailyUsageCount(req.authUser!.username);
    res.json({
      config: {
        ...cfg,
        geminiConfigured: isGeminiConfigured(),
        allowedModels: ALLOWED_GEMINI_MODELS,
        usedToday,
      },
    });
  });

  app.post('/api/ai/chat', requireAuth, async (req: AuthedRequest, res) => {
    const body = (req.body || {}) as {
      message?: string;
      history?: { role: 'user' | 'assistant'; text: string }[];
    };
    const result = await runAiChatQuery({
      user: req.authUser!,
      message: typeof body.message === 'string' ? body.message : '',
      history: Array.isArray(body.history) ? body.history : [],
    });
    res.json(result);
  });

  app.post('/api/ai/daily-summary', requireAuth, async (req: AuthedRequest, res) => {
    const result = await generateDashboardDailySummary({ user: req.authUser! });
    res.json(result);
  });

  // --- Admin-only SST AI Configuration & Logs ---
  app.put('/api/admin/ai-config', requireSuperAdmin, async (req: AuthedRequest, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const adminToken = await getAdminFirestoreTokenSafe();
    const updated = await updateAiConfig(
      {
        enabled: body.enabled as boolean | undefined,
        model: typeof body.model === 'string' ? body.model : undefined,
        dailyLimitPerUser:
          body.dailyLimitPerUser !== undefined ? Number(body.dailyLimitPerUser) : undefined,
        allowInventoryQueries: body.allowInventoryQueries as boolean | undefined,
        allowDeliveriesQueries: body.allowDeliveriesQueries as boolean | undefined,
        allowPendingCreation: body.allowPendingCreation as boolean | undefined,
        remindersEnabled: body.remindersEnabled as boolean | undefined,
        stockAlertsEnabled: body.stockAlertsEnabled as boolean | undefined,
        alertCheckIntervalMinutes:
          body.alertCheckIntervalMinutes !== undefined
            ? Number(body.alertCheckIntervalMinutes)
            : undefined,
        notifyRoles: Array.isArray(body.notifyRoles)
          ? body.notifyRoles.map((r) => String(r))
          : undefined,
      },
      req.authUser!.firebaseUid || req.authUser!.id,
      adminToken,
    );
    recordAccessAuditEvent({
      actor: req.authUser!,
      event: 'CONFIG_SST_AI_ACTUALIZADA',
      detail: `SST AI=${updated.enabled ? 'Activo' : 'Desactivado'}, modelo=${updated.model}, recordatorios=${updated.remindersEnabled}, alertas=${updated.stockAlertsEnabled}.`,
      ip: getClientIp(req),
    });
    res.json({
      config: {
        ...updated,
        geminiConfigured: isGeminiConfigured(),
        allowedModels: ALLOWED_GEMINI_MODELS,
      },
    });
  });

  app.post('/api/admin/ai-test-connection', requireSuperAdmin, async (req, res) => {
    const body = (req.body || {}) as { model?: string };
    const result = await testGeminiConnection(typeof body.model === 'string' ? body.model : undefined);
    res.json(result);
  });

  app.get('/api/admin/ai-logs', requireSuperAdmin, (_req, res) => {
    res.json({ logs: listAiLogs() });
  });

  // --- Automation Triggers (Stock Surveillance & Reminders) ---
  app.post('/api/automation/evaluate-stock', requireAuth, async (req: AuthedRequest, res) => {
    if (
      !hasServerUserPermission(req.authUser, 'inventoryRead') &&
      !hasServerUserPermission(req.authUser, 'delivery') &&
      !hasServerUserPermission(req.authUser, 'dashboard')
    ) {
      res.status(403).json({ error: 'Sin permisos para evaluar alertas de stock.' });
      return;
    }
    const result = await evaluateStockAlertsAndNotify();
    res.json({ ok: true, ...result });
  });

  app.post('/api/automation/run-reminders', requireAuth, async (req: AuthedRequest, res) => {
    if (!hasServerUserPermission(req.authUser, 'pendingTasks')) {
      res.status(403).json({ error: 'Sin permisos para procesar recordatorios.' });
      return;
    }
    const result = await processDueRemindersAndOverdueTasks();
    res.json({ ok: true, ...result });
  });

  // --- Web Push Routes ---
  app.get('/api/push/vapid-public-key', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.authUser!.firebaseUid || req.authUser!.id;
    res.json({
      publicKey: getVapidPublicKey(),
      subscribed: hasUserPushSubscription(uid),
    });
  });

  app.post('/api/push/subscribe', requireAuth, async (req: AuthedRequest, res) => {
    const body = (req.body || {}) as {
      subscription?: { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
    };
    const sub = body.subscription;
    if (!sub?.endpoint || !sub.keys?.p256dh || !sub.keys?.auth) {
      res.status(400).json({ error: 'Suscripción Web Push incompleta.' });
      return;
    }
    const uid = req.authUser!.firebaseUid || req.authUser!.id;
    const idToken = await getFirebaseIdTokenForUser(req.authUser!).catch(() => null);
    await saveUserPushSubscription({
      uid,
      username: req.authUser!.username,
      subscription: {
        endpoint: sub.endpoint,
        keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth },
      },
      userAgent: String(req.headers['user-agent'] || ''),
      idToken,
    });
    res.json({ ok: true, subscribed: true });
  });

  app.delete('/api/push/subscribe', requireAuth, async (req: AuthedRequest, res) => {
    const uid = req.authUser!.firebaseUid || req.authUser!.id;
    const body = (req.body || {}) as { endpoint?: string };
    const idToken = await getFirebaseIdTokenForUser(req.authUser!).catch(() => null);
    const removed = await removeUserPushSubscription(
      uid,
      typeof body.endpoint === 'string' ? body.endpoint : undefined,
      idToken,
    );
    res.json({ ok: true, removed });
  });

  // --- Sync & Persistence Server Health Telemetry ---
  const buildServerSyncHealthPayload = async (triggerHydration = false) => {
    const adminToken = await getAdminFirestoreTokenSafe().catch(() => null);
    if (adminToken && (triggerHydration || getAiConfigSyncMeta().source !== 'FIRESTORE')) {
      await hydrateAiConfigFromFirestore(adminToken);
      await syncSessionTtlFromFirestore(adminToken);
      if (triggerHydration) {
        await hydratePushSubscriptionsFromFirestore(adminToken);
      }
    }
    const fbInfo = getFirebaseProjectInfo();
    return {
      ok: true,
      appVersion: APP_BUILD_VERSION,
      serverStartedAtIso: SERVER_STARTED_AT_ISO,
      serverTime: buildBoliviaServerTime(),
      firebase: {
        projectId: fbInfo?.projectId || null,
        firestoreDatabaseId: fbInfo?.firestoreDatabaseId || null,
        adminTokenAvailable: Boolean(adminToken),
      },
      auth: getAuthRuntimeSyncStatus(),
      aiConfig: getAiConfigSyncMeta(),
      automation: getAutomationRuntimeStatus(),
      push: getPushSyncStats(),
    };
  };

  app.get('/api/sync/server-health', requireAuth, async (_req: AuthedRequest, res) => {
    try {
      const payload = await buildServerSyncHealthPayload(false);
      res.json(payload);
    } catch {
      res.status(500).json({ error: 'No se pudo consultar el estado de sincronización del servidor.' });
    }
  });

  app.post('/api/admin/sync/reconcile-server', requireSuperAdmin, async (req: AuthedRequest, res) => {
    try {
      const payload = await buildServerSyncHealthPayload(true);
      recordAccessAuditEvent({
        actor: req.authUser!,
        event: 'RECONCILIACION_SERVIDOR_FIRESTORE',
        detail: `Reconciliación manual ejecutada · aiConfig=${payload.aiConfig.source} (${payload.aiConfig.model}), adminToken=${payload.firebase.adminTokenAvailable}.`,
        ip: getClientIp(req),
      });
      res.json(payload);
    } catch {
      res.status(500).json({ error: 'No se pudo reconciliar la configuración con Firestore.' });
    }
  });

  // --- Ensure /api/* never falls through to HTML SPA fallback ---
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Endpoint de API no encontrado.' });
  });

  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (req.path.startsWith('/api')) {
      console.error(
        '[SST DATASTOCK] Error de API:',
        err instanceof Error ? err.message : 'Error interno',
      );
      res.status(500).json({ error: 'No fue posible procesar la solicitud en el servidor.' });
      return;
    }
    next(err);
  });

  // --- Frontend Serving (Vite Dev Middleware or Built dist/) ---
  const distPath = path.resolve(process.cwd(), 'dist');
  const distIndexPath = path.join(distPath, 'index.html');
  const hasBuiltDist = fs.existsSync(distIndexPath);
  const isDevMode =
    process.env.NODE_ENV === 'development' ||
    process.env.npm_lifecycle_event === 'dev' ||
    (!hasBuiltDist && process.env.NODE_ENV !== 'production');

  const httpServer = http.createServer(app);

  if (isDevMode) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (hasBuiltDist) {
    app.use(
      express.static(distPath, {
        index: 'index.html',
        setHeaders: (res, filePath) => {
          const normalized = filePath.replace(/\\/g, '/');
          if (
            normalized.endsWith('/index.html') ||
            normalized.endsWith('/sw.js') ||
            normalized.endsWith('/sw-push.js') ||
            normalized.endsWith('/registerSW.js') ||
            normalized.endsWith('/manifest.webmanifest')
          ) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          } else if (normalized.includes('/assets/')) {
            res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
          } else {
            res.setHeader('Cache-Control', 'public, max-age=3600');
          }
        },
      }),
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(distIndexPath);
    });
  } else {
    console.warn('[SST DATASTOCK] Carpeta dist/ no encontrada en modo producción.');
    app.get('*', (_req, res) => {
      res.status(503).send('SST DATASTOCK inicializando recursos estáticos...');
    });
  }

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[SST DATASTOCK] Señal ${signal} recibida, cerrando servidor...`);
    stopAutomationScheduler();
    httpServer.close(() => {
      process.exit(0);
    });
    const forceTimer = setTimeout(() => process.exit(0), 5000);
    forceTimer.unref?.();
  };
  process.once('SIGTERM', () => shutdown('SIGTERM'));
  process.once('SIGINT', () => shutdown('SIGINT'));

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`SST DATASTOCK server listening on http://0.0.0.0:${PORT}`);
    startAutomationScheduler();
  });
}

startServer().catch((err) => {
  console.error('Failed to start SST DATASTOCK server:', err);
  process.exit(1);
});
