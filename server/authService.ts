import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import argon2 from 'argon2';

export type ServerUserRole = 'SUPER_ADMIN' | 'USUARIO' | 'ADMINISTRADOR' | 'ENCARGADO' | 'CONSULTA';
export type AccountStatus = 'ACTIVO' | 'INACTIVO' | 'BLOQUEADO';

export interface UserPermissions {
  dashboard: boolean;
  inventoryRead: boolean;
  inventoryWrite: boolean;
  workersRead: boolean;
  workersWrite: boolean;
  delivery: boolean;
  historyRead: boolean;
  reports: boolean;
  backups: boolean;
  users: boolean;
  aiAssistant?: boolean;
  pendingTasks?: boolean;
}

export type UserActivationStatus = 'ACTIVACION_COMPLETA' | 'PENDIENTE_ACTIVACION_COMPLETA';

export interface UserSyncChecks {
  serverRegistered: boolean;
  firebaseAuthLinked: boolean;
  firebaseUidAssigned: boolean;
  passwordHashValid: boolean;
  firestoreSynced: boolean;
  roleAssigned: boolean;
  permissionsValid: boolean;
  loginEnabled: boolean;
  overallStatus: UserActivationStatus;
  lastCheckedAt: string;
  lastErrorStage?: string;
  lastErrorMessage?: string;
}

export interface StoredAuthUser {
  id: string;
  firebaseUid?: string;
  username: string;
  email: string;
  displayName: string;
  position: string;
  area: string;
  role: ServerUserRole;
  estado: AccountStatus;
  activo: boolean;
  mustChangePassword: boolean;
  permissions: UserPermissions;
  passwordSalt: string;
  passwordHash: string;
  passwordSource?: 'ENV_INITIAL' | 'BOOTSTRAP_CLAIMED' | 'USER_CHANGED' | 'FIRESTORE_RECOVERED';
  initialEnvFingerprint?: string;
  encryptedRefreshToken?: string;
  firebasePasswordOutOfSync?: boolean;
  needsFirestoreSync?: boolean;
  knownActiveEmails?: string[];
  activationStatus?: UserActivationStatus;
  lastSyncChecks?: UserSyncChecks;
  failedAttempts: number;
  lockedUntil?: number;
  createdAt: string;
  updatedAt: string;
  lastLoginAt?: string;
}

export interface PublicUserDTO {
  uid: string;
  username: string;
  email: string;
  displayName: string;
  position: string;
  area: string;
  role: ServerUserRole;
  estado: AccountStatus;
  activo: boolean;
  mustChangePassword: boolean;
  permissions: UserPermissions;
  activationStatus: UserActivationStatus;
  syncChecks: UserSyncChecks;
  createdAt: string;
  updatedAt: string;
  lastLoginAt?: string;
}

export interface SecurityAuditEntry {
  id: string;
  event: string;
  username: string;
  actorUsername?: string;
  detail: string;
  ip: string;
  success: boolean;
  createdAt: string;
}

export interface AuthSession {
  id: string;
  userId: string;
  username: string;
  createdAt: number;
  expiresAt: number;
  lastSeenAt: number;
  ip: string;
  userAgent: string;
}

interface AuthStoreState {
  sessionSecretFingerprint?: string;
  encryptionKey: string;
  sessionTtlMinutes: number;
  users: StoredAuthUser[];
  sessions: AuthSession[];
  auditLogs: SecurityAuditEntry[];
}

export type DiagnosticLevel = 'VERDE' | 'AMARILLO' | 'ROJO';

export interface EnvVarDiagnostic {
  name:
    | 'SESSION_SECRET'
    | 'SESSION_TTL_MINUTES'
    | 'ADMIN_INITIAL_PASSWORD'
    | 'MELISSA_INITIAL_PASSWORD'
    | 'REQUIRE_ENV_SECRETS';
  configured: boolean;
  valid: boolean;
  level: DiagnosticLevel;
  message: string;
}

export interface EnvConfigStatus {
  allValid: boolean;
  missingVars: string[];
  invalidVars: string[];
  strictMode: boolean;
  diagnostics: EnvVarDiagnostic[];
}

export interface AuthAccountDiagnostic {
  username: string;
  expectedRole: 'SUPER_ADMIN' | 'USUARIO';
  exists: boolean;
  status: DiagnosticLevel;
  statusLabel: string;
  initializationStatus: string;
  role: string | null;
  estado: string | null;
  activo: boolean;
  passwordHashReady: boolean;
  passwordSource: string | null;
  matchesEnvInitial: boolean | null;
  firebaseUidPresent: boolean;
  firestoreProfileExists: boolean;
  firestoreRole: string | null;
  firestoreActivo: boolean | null;
  permissionsValid: boolean;
  issues: string[];
}

export interface SstAiDiagnosticSummary {
  enabled: boolean;
  geminiConfigured: boolean;
  model: string;
  dailyLimitPerUser: number;
  lastConnectionTestOk: boolean | null;
  lastConnectionTestAt: string | null;
  lastConnectionModel: string | null;
  lastConnectionError: string | null;
  securityBlockedCount: number;
  geminiErrorCount: number;
  successfulQueriesCount: number;
  status: DiagnosticLevel;
  statusLabel: string;
  detail: string;
}

export interface AdminAuthDiagnosticsReport {
  generatedAt: string;
  generatedAtBolivia: string;
  backendHealthy: boolean;
  sessionConfig: {
    ttlMinutes: number;
    signingSelfTestOk: boolean;
    usingEnvSessionSecret: boolean;
    secretStatusLabel: 'CONFIGURADO' | 'RESPALDO_TEMPORAL';
  };
  firebaseConnectivity: {
    configPresent: boolean;
    projectId: string | null;
    adminTokenAvailable: boolean;
    firestoreReadable: boolean;
    status: DiagnosticLevel;
    detail: string;
  };
  envStatus: EnvConfigStatus;
  accounts: {
    ADMIN: AuthAccountDiagnostic;
    MELISSA: AuthAccountDiagnostic;
  };
  sstAi?: SstAiDiagnosticSummary;
  overallStatus: 'OPERATIVO' | 'OBSERVACIONES' | 'REQUIERE_ATENCION';
  overallLabel: 'SISTEMA OPERATIVO' | 'SISTEMA OPERATIVO CON OBSERVACIONES' | 'REQUIERE ATENCIÓN';
  overallOk: boolean;
  summary: string;
}

export interface UserSynchronizationResult {
  ok: boolean;
  failedStage?:
    | 'REGISTRO_SERVIDOR'
    | 'FIREBASE_AUTH'
    | 'UID_FIREBASE'
    | 'PERFIL_FIRESTORE'
    | 'VERIFICACION_FIRESTORE'
    | 'PERMISOS';
  errorMessage?: string;
  syncChecks: UserSyncChecks;
}

export interface UserRepairItemResult {
  uid: string;
  username: string;
  displayName: string;
  role: ServerUserRole;
  estado: AccountStatus;
  activationStatus: UserActivationStatus;
  repaired: boolean;
  syncChecks: UserSyncChecks;
  detail: string;
}

export interface DiagnoseAndRepairResult {
  ok: boolean;
  backupId: string;
  backupCreatedAt: string;
  backupCreatedAtBolivia: string;
  backupSha256: string;
  usersChecked: number;
  usersComplete: number;
  usersPending: number;
  usersRepaired: number;
  results: UserRepairItemResult[];
  report: AdminAuthDiagnosticsReport;
}

interface FirebaseAppletConfig {
  projectId: string;
  apiKey: string;
  firestoreDatabaseId: string;
}

export const SUPER_ADMIN_PERMISSIONS: UserPermissions = {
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

export const DEFAULT_USER_PERMISSIONS: UserPermissions = {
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

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.join(DATA_DIR, 'auth-store.json');
const FIREBASE_CONFIG_PATH = path.resolve(process.cwd(), 'firebase-applet-config.json');

const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const RATE_LIMIT_MAX_FAILURES = 5;
const RATE_LIMIT_LOCK_MS = 5 * 60 * 1000;

const ipAttempts = new Map<string, { count: number; firstAt: number; blockedUntil?: number }>();
let runtimeEphemeralSessionSecret: string | null = null;

function isPlaceholderSecret(val: string): boolean {
  const trimmed = val.trim();
  if (!trimmed) return true;
  const upper = trimmed.toUpperCase();
  return (
    upper.startsWith('MY_') ||
    upper === 'CHANGEME' ||
    upper === 'CHANGE_ME' ||
    upper === 'SECRET' ||
    upper === 'PASSWORD'
  );
}

export function getEnvConfigStatus(existingUsers?: StoredAuthUser[]): EnvConfigStatus {
  const diagnostics: EnvVarDiagnostic[] = [];
  const usersList = existingUsers || [];

  const isAccountInitialized = (uname: 'ADMIN' | 'MELISSA') => {
    const found = usersList.find((u) => normalizeUsername(u.username) === uname);
    return Boolean(found && found.passwordHash && found.passwordHash.startsWith('$argon2'));
  };

  const rawStrict = (process.env.REQUIRE_ENV_SECRETS || '').trim();
  const strictLower = rawStrict.toLowerCase();
  const strictMode = strictLower === 'true';

  const rawSessionSecret = (process.env.SESSION_SECRET || '').trim();
  if (!rawSessionSecret) {
    diagnostics.push({
      name: 'SESSION_SECRET',
      configured: false,
      valid: false,
      level: strictMode ? 'ROJO' : 'AMARILLO',
      message:
        'SESSION_SECRET no está configurada en Secretos del servidor. Mientras se define (ej. openssl rand -hex 32), las sesiones usan clave temporal en memoria.',
    });
  } else if (isPlaceholderSecret(rawSessionSecret) || rawSessionSecret.length < 16) {
    diagnostics.push({
      name: 'SESSION_SECRET',
      configured: true,
      valid: false,
      level: 'ROJO',
      message: 'SESSION_SECRET debe tener al menos 16 caracteres aleatorios y no ser un valor de ejemplo.',
    });
  } else {
    diagnostics.push({
      name: 'SESSION_SECRET',
      configured: true,
      valid: true,
      level: 'VERDE',
      message: 'Configurada permanentemente en el servidor (sin exposición pública ni guardado en disco).',
    });
  }

  const rawTtl = (process.env.SESSION_TTL_MINUTES || '').trim();
  const isDigitsOnly = /^\d+$/.test(rawTtl);
  const parsedTtl = isDigitsOnly ? Number(rawTtl) : NaN;
  if (!rawTtl) {
    diagnostics.push({
      name: 'SESSION_TTL_MINUTES',
      configured: false,
      valid: true,
      level: 'VERDE',
      message: 'TTL operativo activo: 480 minutos (valor estándar de servidor; opcional sobreescribir en Secretos).',
    });
  } else if (!Number.isInteger(parsedTtl) || parsedTtl < 5 || parsedTtl > 43200) {
    diagnostics.push({
      name: 'SESSION_TTL_MINUTES',
      configured: true,
      valid: false,
      level: 'ROJO',
      message: 'SESSION_TTL_MINUTES debe ser un entero positivo entre 5 y 43200 minutos.',
    });
  } else {
    diagnostics.push({
      name: 'SESSION_TTL_MINUTES',
      configured: true,
      valid: true,
      level: 'VERDE',
      message: `Configurada correctamente en ${parsedTtl} minutos.`,
    });
  }

  for (const envName of ['ADMIN_INITIAL_PASSWORD', 'MELISSA_INITIAL_PASSWORD'] as const) {
    const accountName = envName === 'ADMIN_INITIAL_PASSWORD' ? 'ADMIN' : 'MELISSA';
    const initialized = isAccountInitialized(accountName);
    const rawPass = process.env[envName] || '';
    if (!rawPass.trim()) {
      diagnostics.push({
        name: envName,
        configured: false,
        valid: initialized,
        level: initialized ? 'VERDE' : 'AMARILLO',
        message: initialized
          ? `Inicialización completada: la cuenta ${accountName} ya cuenta con hash Argon2id activo. Variable opcional para recuperación.`
          : `Pendiente: defina ${envName} en Settings → Secrets o inicialice ${accountName} desde el panel administrativo.`,
      });
    } else if (isPlaceholderSecret(rawPass) || rawPass.length < 6) {
      diagnostics.push({
        name: envName,
        configured: true,
        valid: false,
        level: 'ROJO',
        message: `${envName} debe tener al menos 6 caracteres válidos.`,
      });
    } else {
      diagnostics.push({
        name: envName,
        configured: true,
        valid: true,
        level: 'VERDE',
        message: 'Configurada correctamente (validada sin exposición pública).',
      });
    }
  }

  if (!rawStrict) {
    diagnostics.push({
      name: 'REQUIRE_ENV_SECRETS',
      configured: false,
      valid: true,
      level: 'VERDE',
      message: 'No definida (modo flexible activo por defecto: false).',
    });
  } else if (strictLower === 'true') {
    diagnostics.push({
      name: 'REQUIRE_ENV_SECRETS',
      configured: true,
      valid: true,
      level: 'VERDE',
      message: 'Activa en true (exige secretos válidos al arrancar el servidor).',
    });
  } else if (strictLower === 'false') {
    diagnostics.push({
      name: 'REQUIRE_ENV_SECRETS',
      configured: true,
      valid: true,
      level: 'VERDE',
      message: 'Configurada en false (modo flexible con respaldo seguro).',
    });
  } else {
    diagnostics.push({
      name: 'REQUIRE_ENV_SECRETS',
      configured: true,
      valid: false,
      level: 'ROJO',
      message: 'Valor inválido en REQUIRE_ENV_SECRETS: use exactamente "true" o "false".',
    });
  }

  const missingVars = diagnostics
    .filter((d) => d.name !== 'REQUIRE_ENV_SECRETS' && !d.configured && !d.valid)
    .map((d) => d.name);
  const invalidVars = diagnostics
    .filter((d) => d.configured && !d.valid)
    .map((d) => d.name);

  return {
    allValid: diagnostics.every((d) => d.valid),
    missingVars,
    invalidVars,
    strictMode,
    diagnostics,
  };
}

function hashEnvFingerprint(secretValue: string): string {
  return crypto.createHash('sha256').update(`sst-env-fp:${secretValue}`).digest('hex');
}

function getEffectiveSessionSecret(state: AuthStoreState): string {
  const envSecret = (process.env.SESSION_SECRET || '').trim();
  if (envSecret && !isPlaceholderSecret(envSecret) && envSecret.length >= 16) {
    const nextFp = hashEnvFingerprint(envSecret);
    if (state.sessionSecretFingerprint !== nextFp) {
      const hadPrevious = Boolean(state.sessionSecretFingerprint || state.sessions.length > 0);
      state.sessionSecretFingerprint = nextFp;
      if (hadPrevious && state.sessions.length > 0) {
        state.sessions = [];
        appendSecurityAudit(state, {
          event: 'ROTACION_SESSION_SECRET',
          username: 'SYSTEM',
          detail: 'Se detectó un nuevo SESSION_SECRET en entorno; las sesiones previas fueron invalidadas por seguridad.',
          ip: '127.0.0.1',
          success: true,
        });
      }
      persistStore(state);
    }
    return envSecret;
  }
  if (!runtimeEphemeralSessionSecret) {
    runtimeEphemeralSessionSecret = crypto.randomBytes(32).toString('hex');
  }
  return runtimeEphemeralSessionSecret;
}

function readFirebaseConfig(): FirebaseAppletConfig | null {
  try {
    if (!fs.existsSync(FIREBASE_CONFIG_PATH)) return null;
    const raw = fs.readFileSync(FIREBASE_CONFIG_PATH, 'utf8');
    return JSON.parse(raw) as FirebaseAppletConfig;
  } catch {
    return null;
  }
}

export function normalizeUsername(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9._-]/g, '');
}

export function usernameToInternalEmail(username: string): string {
  const clean = normalizeUsername(username).toLowerCase().replace(/[^a-z0-9._-]/g, '');
  return `${clean || 'usuario'}@sst-datastock.app`;
}

export async function hashPasswordArgon2id(password: string): Promise<{ salt: string; hash: string }> {
  const hash = await argon2.hash(password, {
    type: argon2.argon2id,
    memoryCost: 19456,
    timeCost: 3,
    parallelism: 1,
  });
  return { salt: 'argon2id', hash };
}

export async function verifyPasswordHash(
  password: string,
  salt: string,
  expectedHash: string,
): Promise<{ valid: boolean; needsRehash: boolean }> {
  if (!expectedHash) return { valid: false, needsRehash: false };
  if (expectedHash.startsWith('$argon2')) {
    try {
      const valid = await argon2.verify(expectedHash, password);
      return { valid, needsRehash: false };
    } catch {
      return { valid: false, needsRehash: false };
    }
  }
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expectedBuf = Buffer.from(expectedHash, 'hex');
    if (derived.length !== expectedBuf.length) return { valid: false, needsRehash: false };
    const valid = crypto.timingSafeEqual(derived, expectedBuf);
    return { valid, needsRehash: valid };
  } catch {
    return { valid: false, needsRehash: false };
  }
}

function encryptToken(plaintext: string, hexKey: string): string {
  const key = Buffer.from(hexKey, 'hex');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

function decryptToken(payload: string, hexKey: string): string | null {
  try {
    const [ivHex, tagHex, dataHex] = payload.split(':');
    if (!ivHex || !tagHex || !dataHex) return null;
    const key = Buffer.from(hexKey, 'hex');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataHex, 'hex')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(5).toString('hex')}`;
}

function sanitizePermissions(input?: Partial<UserPermissions>, role?: ServerUserRole): UserPermissions {
  if (role === 'SUPER_ADMIN' || role === 'ADMINISTRADOR') {
    return { ...SUPER_ADMIN_PERMISSIONS };
  }
  return {
    dashboard: input?.dashboard ?? true,
    inventoryRead: Boolean(input?.inventoryRead ?? true),
    inventoryWrite: Boolean(input?.inventoryWrite ?? false),
    workersRead: Boolean(input?.workersRead ?? true),
    workersWrite: Boolean(input?.workersWrite ?? false),
    delivery: Boolean(input?.delivery ?? false),
    historyRead: Boolean(input?.historyRead ?? true),
    reports: Boolean(input?.reports ?? true),
    backups: Boolean(input?.backups ?? false),
    users: Boolean(input?.users ?? false),
    aiAssistant: input?.aiAssistant ?? true,
    pendingTasks: input?.pendingTasks ?? true,
  };
}

export function hasServerUserPermission(
  user: StoredAuthUser | null | undefined,
  perm: keyof UserPermissions,
): boolean {
  if (!user || !user.activo || user.estado !== 'ACTIVO') return false;
  if (user.role === 'SUPER_ADMIN' || user.role === 'ADMINISTRADOR') return true;
  const perms = sanitizePermissions(user.permissions, user.role);
  return Boolean(perms[perm]);
}

function deduplicateUsers(users: StoredAuthUser[]): StoredAuthUser[] {
  const seen = new Set<string>();
  const clean: StoredAuthUser[] = [];
  for (const u of users) {
    const key = normalizeUsername(u.username);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    clean.push(u);
  }
  return clean;
}

async function provisionInitialUsersFromEnv(state: AuthStoreState): Promise<void> {
  const now = new Date().toISOString();
  state.users = deduplicateUsers(state.users);

  const adminPass = process.env.ADMIN_INITIAL_PASSWORD || '';
  if (adminPass && !isPlaceholderSecret(adminPass) && adminPass.length >= 6) {
    const adminFp = hashEnvFingerprint(adminPass);
    const existingAdmin = state.users.find((u) => normalizeUsername(u.username) === 'ADMIN');
    if (!existingAdmin) {
      const creds = await hashPasswordArgon2id(adminPass);
      state.users.push({
        id: 'usr_admin_principal',
        username: 'ADMIN',
        email: usernameToInternalEmail('ADMIN'),
        displayName: 'Administrador Principal',
        position: 'Administrador del Sistema',
        area: 'Seguridad y Salud en el Trabajo',
        role: 'SUPER_ADMIN',
        estado: 'ACTIVO',
        activo: true,
        mustChangePassword: false,
        permissions: { ...SUPER_ADMIN_PERMISSIONS },
        passwordSalt: creds.salt,
        passwordHash: creds.hash,
        passwordSource: 'ENV_INITIAL',
        initialEnvFingerprint: adminFp,
        needsFirestoreSync: true,
        failedAttempts: 0,
        createdAt: now,
        updatedAt: now,
      });
      appendSecurityAudit(state, {
        event: 'BOOTSTRAP_ADMIN',
        username: 'ADMIN',
        detail: 'Cuenta inicial ADMIN (SUPER_ADMIN) creada desde variable de entorno con hash Argon2id.',
        ip: '127.0.0.1',
        success: true,
      });
    } else if (
      existingAdmin.passwordSource === 'ENV_INITIAL' &&
      !existingAdmin.lastLoginAt &&
      existingAdmin.initialEnvFingerprint !== adminFp
    ) {
      const creds = await hashPasswordArgon2id(adminPass);
      existingAdmin.passwordSalt = creds.salt;
      existingAdmin.passwordHash = creds.hash;
      existingAdmin.passwordSource = 'ENV_INITIAL';
      existingAdmin.initialEnvFingerprint = adminFp;
      existingAdmin.failedAttempts = 0;
      existingAdmin.lockedUntil = undefined;
      existingAdmin.activo = true;
      existingAdmin.estado = 'ACTIVO';
      existingAdmin.role = 'SUPER_ADMIN';
      existingAdmin.permissions = { ...SUPER_ADMIN_PERMISSIONS };
      existingAdmin.needsFirestoreSync = true;
      existingAdmin.updatedAt = now;
    }
  }

  const melissaPass = process.env.MELISSA_INITIAL_PASSWORD || '';
  if (melissaPass && !isPlaceholderSecret(melissaPass) && melissaPass.length >= 6) {
    const melissaFp = hashEnvFingerprint(melissaPass);
    const existingMelissa = state.users.find((u) => normalizeUsername(u.username) === 'MELISSA');
    if (!existingMelissa) {
      const creds = await hashPasswordArgon2id(melissaPass);
      state.users.push({
        id: 'usr_melissa_usuario',
        username: 'MELISSA',
        email: usernameToInternalEmail('MELISSA'),
        displayName: 'Melissa',
        position: 'Auxiliar Operativo',
        area: 'Operaciones SST',
        role: 'USUARIO',
        estado: 'ACTIVO',
        activo: true,
        mustChangePassword: true,
        permissions: { ...DEFAULT_USER_PERMISSIONS },
        passwordSalt: creds.salt,
        passwordHash: creds.hash,
        passwordSource: 'ENV_INITIAL',
        initialEnvFingerprint: melissaFp,
        needsFirestoreSync: true,
        failedAttempts: 0,
        createdAt: now,
        updatedAt: now,
      });
      appendSecurityAudit(state, {
        event: 'BOOTSTRAP_USUARIO',
        username: 'MELISSA',
        detail: 'Cuenta inicial MELISSA (USUARIO) creada desde variable de entorno con hash Argon2id.',
        ip: '127.0.0.1',
        success: true,
      });
    } else if (
      existingMelissa.passwordSource === 'ENV_INITIAL' &&
      !existingMelissa.lastLoginAt &&
      existingMelissa.initialEnvFingerprint !== melissaFp
    ) {
      const creds = await hashPasswordArgon2id(melissaPass);
      existingMelissa.passwordSalt = creds.salt;
      existingMelissa.passwordHash = creds.hash;
      existingMelissa.passwordSource = 'ENV_INITIAL';
      existingMelissa.initialEnvFingerprint = melissaFp;
      existingMelissa.failedAttempts = 0;
      existingMelissa.lockedUntil = undefined;
      existingMelissa.needsFirestoreSync = true;
      existingMelissa.updatedAt = now;
    }
  }
}

function buildEmptyStore(): AuthStoreState {
  const envSessionTtl = Number(process.env.SESSION_TTL_MINUTES || 480);
  const sessionTtlMinutes =
    Number.isInteger(envSessionTtl) && envSessionTtl >= 5 && envSessionTtl <= 43200
      ? envSessionTtl
      : 480;

  return {
    encryptionKey: crypto.randomBytes(32).toString('hex'),
    sessionTtlMinutes,
    users: [],
    sessions: [],
    auditLogs: [],
  };
}

let cachedState: AuthStoreState | null = null;

function ensureStoreLoaded(): AuthStoreState {
  if (cachedState) return cachedState;
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (fs.existsSync(STORE_PATH)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(STORE_PATH, 'utf8')) as AuthStoreState & {
        sessionSecret?: string;
      };
      const envTtl = Number(process.env.SESSION_TTL_MINUTES || '');
      if (Number.isInteger(envTtl) && envTtl >= 5 && envTtl <= 43200) {
        parsed.sessionTtlMinutes = envTtl;
      } else if (!parsed.sessionTtlMinutes) {
        parsed.sessionTtlMinutes = 480;
      }
      if (!parsed.encryptionKey) {
        parsed.encryptionKey = crypto.randomBytes(32).toString('hex');
      }
      if (!Array.isArray(parsed.sessions)) parsed.sessions = [];
      if (!Array.isArray(parsed.auditLogs)) parsed.auditLogs = [];
      if (!Array.isArray(parsed.users)) parsed.users = [];
      parsed.users = deduplicateUsers(parsed.users);
      // Never persist signing secret to local files
      if ('sessionSecret' in parsed) {
        delete parsed.sessionSecret;
      }
      cachedState = parsed;
      return cachedState;
    } catch {
      // Rebuild safely if file is unreadable
    }
  }
  cachedState = buildEmptyStore();
  persistStore(cachedState);
  return cachedState;
}

function persistStore(state: AuthStoreState): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const now = Date.now();
  state.sessions = state.sessions.filter((s) => s.expiresAt > now);
  state.users = deduplicateUsers(state.users);
  if ('sessionSecret' in (state as unknown as Record<string, unknown>)) {
    delete (state as unknown as Record<string, unknown>).sessionSecret;
  }
  if (state.auditLogs.length > 400) {
    state.auditLogs = state.auditLogs.slice(0, 400);
  }
  const tmpPath = `${STORE_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmpPath, STORE_PATH);
}

function appendSecurityAudit(
  state: AuthStoreState,
  entry: Omit<SecurityAuditEntry, 'id' | 'createdAt'>,
): void {
  state.auditLogs.unshift({
    id: makeId('sec'),
    createdAt: new Date().toISOString(),
    ...entry,
  });
}

function areUserPermissionsValid(user: StoredAuthUser): boolean {
  const perms = sanitizePermissions(user.permissions, user.role);
  if (user.role === 'SUPER_ADMIN' || user.role === 'ADMINISTRADOR') {
    return Boolean(perms.users && perms.dashboard && perms.inventoryWrite && perms.workersWrite);
  }
  if (user.role === 'USUARIO') {
    return Boolean(!perms.users && typeof perms.dashboard === 'boolean');
  }
  return Boolean(typeof perms.dashboard === 'boolean');
}

export function buildUserSyncChecks(
  user: StoredAuthUser,
  options?: {
    firestoreVerified?: boolean;
    errorStage?: string;
    errorMessage?: string;
  },
): UserSyncChecks {
  const serverRegistered = Boolean(user.id && normalizeUsername(user.username || ''));
  const firebaseUidAssigned = Boolean(user.firebaseUid && user.firebaseUid.trim().length > 0);
  const firebaseAuthLinked = Boolean(
    !user.firebasePasswordOutOfSync &&
      firebaseUidAssigned &&
      (user.encryptedRefreshToken || user.lastSyncChecks?.firebaseAuthLinked),
  );
  const passwordHashValid = Boolean(user.passwordHash && user.passwordHash.startsWith('$argon2'));
  const firestoreSynced =
    options?.firestoreVerified !== undefined
      ? options.firestoreVerified
      : Boolean(
          firebaseUidAssigned &&
            user.needsFirestoreSync === false &&
            user.lastSyncChecks?.firestoreSynced === true,
        );
  const roleAssigned = Boolean(
    user.role &&
      ['SUPER_ADMIN', 'USUARIO', 'ADMINISTRADOR', 'ENCARGADO', 'CONSULTA'].includes(user.role),
  );
  const permissionsValid = areUserPermissionsValid(user);
  const accountActive = Boolean(user.activo && user.estado === 'ACTIVO');

  const allTechnicalReady =
    serverRegistered &&
    firebaseAuthLinked &&
    firebaseUidAssigned &&
    passwordHashValid &&
    firestoreSynced &&
    roleAssigned &&
    permissionsValid;

  const loginEnabled = Boolean(accountActive && allTechnicalReady);
  const overallStatus: UserActivationStatus =
    accountActive && allTechnicalReady
      ? 'ACTIVACION_COMPLETA'
      : 'PENDIENTE_ACTIVACION_COMPLETA';

  let lastErrorStage = options?.errorStage ?? user.lastSyncChecks?.lastErrorStage;
  let lastErrorMessage = options?.errorMessage ?? user.lastSyncChecks?.lastErrorMessage;

  if (overallStatus === 'ACTIVACION_COMPLETA') {
    lastErrorStage = undefined;
    lastErrorMessage = undefined;
  } else if (!lastErrorMessage) {
    if (!accountActive) {
      lastErrorStage = 'CUENTA_INACTIVA';
      lastErrorMessage = `Cuenta en estado ${user.estado}; acceso bloqueado hasta su activación.`;
    } else if (user.firebasePasswordOutOfSync) {
      lastErrorStage = 'FIREBASE_AUTH';
      lastErrorMessage =
        'La contraseña en Firebase Auth quedó desincronizada respecto al servidor (se re-vinculará automáticamente al iniciar sesión o restablecer contraseña).';
    } else if (!firebaseAuthLinked || !firebaseUidAssigned) {
      lastErrorStage = 'FIREBASE_AUTH';
      lastErrorMessage =
        'Falta vinculación en Firebase Auth y asignación de UID (se completará al restablecer/confirmar clave o iniciar sesión).';
    } else if (!firestoreSynced) {
      lastErrorStage = 'PERFIL_FIRESTORE';
      lastErrorMessage = 'Falta sincronización y verificación del documento users/{uid} en Firestore.';
    }
  }

  return {
    serverRegistered,
    firebaseAuthLinked,
    firebaseUidAssigned,
    passwordHashValid,
    firestoreSynced,
    roleAssigned,
    permissionsValid,
    loginEnabled,
    overallStatus,
    lastCheckedAt:
      options?.firestoreVerified !== undefined
        ? new Date().toISOString()
        : user.lastSyncChecks?.lastCheckedAt || user.updatedAt || new Date().toISOString(),
    lastErrorStage,
    lastErrorMessage,
  };
}

export function toPublicUser(user: StoredAuthUser): PublicUserDTO {
  const safeUsername = normalizeUsername(user.username || '') || 'USUARIO';
  const safeEmail =
    typeof user.email === 'string' && user.email.trim()
      ? user.email.trim()
      : usernameToInternalEmail(safeUsername);
  const syncChecks = buildUserSyncChecks(user);
  return {
    uid: user.firebaseUid || user.id,
    username: safeUsername,
    email: safeEmail,
    displayName: user.displayName || safeUsername,
    position: user.position || 'Colaborador',
    area: user.area || 'Operaciones',
    role: user.role,
    estado: user.estado,
    activo: user.activo,
    mustChangePassword: Boolean(user.mustChangePassword),
    permissions: sanitizePermissions(user.permissions, user.role),
    activationStatus: syncChecks.overallStatus,
    syncChecks,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
    lastLoginAt: user.lastLoginAt,
  };
}

export function signSessionCookie(sessionId: string): string {
  const state = ensureStoreLoaded();
  const secret = getEffectiveSessionSecret(state);
  const sig = crypto
    .createHmac('sha256', secret)
    .update(sessionId)
    .digest('hex');
  return `${sessionId}.${sig}`;
}

export interface SessionVerificationResult {
  session: AuthSession | null;
  renewed: boolean;
}

export function verifyAndMaybeRenewSessionCookie(
  cookieValue: string | undefined,
): SessionVerificationResult {
  if (!cookieValue) return { session: null, renewed: false };
  const dotIdx = cookieValue.indexOf('.');
  if (dotIdx <= 0) return { session: null, renewed: false };
  const sessionId = cookieValue.slice(0, dotIdx);
  const sig = cookieValue.slice(dotIdx + 1);
  if (!sessionId || !sig) return { session: null, renewed: false };

  const state = ensureStoreLoaded();
  const secret = getEffectiveSessionSecret(state);
  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(sessionId)
    .digest('hex');

  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return { session: null, renewed: false };
  }

  const now = Date.now();
  const session = state.sessions.find((s) => s.id === sessionId);
  if (!session || session.expiresAt <= now) {
    if (session) {
      state.sessions = state.sessions.filter((s) => s.id !== sessionId);
      persistStore(state);
    }
    return { session: null, renewed: false };
  }

  const ttlMinutes = Math.max(5, Math.min(43200, Math.round(state.sessionTtlMinutes || 480)));
  const ttlMs = ttlMinutes * 60 * 1000;
  const remainingMs = session.expiresAt - now;
  const renewThresholdMs = Math.min(15 * 60 * 1000, Math.floor(ttlMs * 0.5));
  let renewed = false;

  session.lastSeenAt = now;
  if (ttlMs - remainingMs >= renewThresholdMs) {
    session.expiresAt = now + ttlMs;
    persistStore(state);
    renewed = true;
  }

  return { session, renewed };
}

export function verifySignedSessionCookie(cookieValue: string | undefined): AuthSession | null {
  return verifyAndMaybeRenewSessionCookie(cookieValue).session;
}

export function getUserBySession(session: AuthSession | null): StoredAuthUser | null {
  if (!session) return null;
  const state = ensureStoreLoaded();
  const user = state.users.find((u) => u.id === session.userId || u.firebaseUid === session.userId);
  if (!user || !user.activo || user.estado !== 'ACTIVO') {
    return null;
  }
  return user;
}

let sessionTtlSource: 'ENV' | 'FIRESTORE' | 'DEFAULT' = (process.env.SESSION_TTL_MINUTES || '').trim()
  ? 'ENV'
  : 'DEFAULT';

export function getSessionTtlMinutes(): number {
  return ensureStoreLoaded().sessionTtlMinutes;
}

export async function syncSessionTtlFromFirestore(adminToken: string | null): Promise<number> {
  const state = ensureStoreLoaded();
  const envTtl = Number((process.env.SESSION_TTL_MINUTES || '').trim() || '');
  if (Number.isInteger(envTtl) && envTtl >= 5 && envTtl <= 43200) {
    sessionTtlSource = 'ENV';
    return state.sessionTtlMinutes;
  }
  const cfg = readFirebaseConfig();
  if (!cfg?.projectId || !cfg?.firestoreDatabaseId || !adminToken) {
    return state.sessionTtlMinutes;
  }
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/${cfg.firestoreDatabaseId}/documents/appConfig/runtime`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${adminToken}` },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return state.sessionTtlMinutes;
    const json = (await res.json()) as {
      fields?: { sessionTtlMinutes?: { integerValue?: string; doubleValue?: number } };
    };
    const rawVal =
      json.fields?.sessionTtlMinutes?.integerValue ?? json.fields?.sessionTtlMinutes?.doubleValue;
    const parsed = Number(rawVal);
    if (Number.isFinite(parsed) && parsed >= 5 && parsed <= 43200) {
      const bounded = Math.round(parsed);
      if (state.sessionTtlMinutes !== bounded) {
        state.sessionTtlMinutes = bounded;
        persistStore(state);
      }
      sessionTtlSource = 'FIRESTORE';
    }
  } catch {
    // Keep existing TTL if unreachable
  }
  return state.sessionTtlMinutes;
}

export async function updateSessionTtlMinutes(
  minutes: number,
  actor: StoredAuthUser,
  ip: string,
): Promise<number> {
  const state = ensureStoreLoaded();
  const bounded = Math.max(5, Math.min(43200, Math.round(minutes)));
  state.sessionTtlMinutes = bounded;
  appendSecurityAudit(state, {
    event: 'CONFIG_SESION_ACTUALIZADA',
    username: actor.username,
    actorUsername: actor.username,
    detail: `Tiempo de expiración de sesión configurado a ${bounded} minutos.`,
    ip,
    success: true,
  });
  persistStore(state);

  const cfg = readFirebaseConfig();
  const adminToken = await getAdminFirestoreToken(state);
  if (cfg?.projectId && cfg?.firestoreDatabaseId && adminToken) {
    const docPath = `projects/${cfg.projectId}/databases/${cfg.firestoreDatabaseId}/documents/appConfig/runtime`;
    const commitUrl = `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/${cfg.firestoreDatabaseId}/documents:commit`;
    try {
      const res = await fetch(commitUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          writes: [
            {
              update: {
                name: docPath,
                fields: {
                  id: { stringValue: 'runtime' },
                  sessionTtlMinutes: { integerValue: String(bounded) },
                  updatedBy: { stringValue: (actor.firebaseUid || actor.id).slice(0, 128) },
                },
              },
              updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
            },
          ],
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) {
        sessionTtlSource = 'FIRESTORE';
      }
    } catch {
      // Local change saved; remote sync will reconcile on next repair
    }
  }

  return bounded;
}

// --- Firebase Identity Toolkit + Firestore REST Sync ---

async function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function identityToolkitCall(
  endpoint: string,
  body: Record<string, unknown>,
  retries = 1,
): Promise<{
  ok: boolean;
  data?: Record<string, unknown>;
  errorCode?: string;
}> {
  const cfg = readFirebaseConfig();
  if (!cfg?.apiKey) return { ok: false, errorCode: 'MISSING_CONFIG' };
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const res = await fetch(
        `https://identitytoolkit.googleapis.com/v1/${endpoint}?key=${encodeURIComponent(cfg.apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(8000),
        },
      );
      const json = (await res.json()) as Record<string, unknown>;
      if (!res.ok) {
        const errObj = json.error as { message?: string } | undefined;
        const code = errObj?.message || `HTTP_${res.status}`;
        if (attempt < retries && res.status >= 500) {
          await sleepMs(350);
          continue;
        }
        return { ok: false, errorCode: code };
      }
      return { ok: true, data: json };
    } catch {
      if (attempt < retries) {
        await sleepMs(350);
        continue;
      }
      return { ok: false, errorCode: 'NETWORK_ERROR' };
    }
  }
  return { ok: false, errorCode: 'NETWORK_ERROR' };
}

async function lookupFirebaseUidByIdToken(idToken: string): Promise<string | null> {
  const res = await identityToolkitCall('accounts:lookup', { idToken }, 1);
  if (!res.ok || !res.data) return null;
  const users = res.data.users as { localId?: string }[] | undefined;
  const uid = Array.isArray(users) && users[0]?.localId ? String(users[0].localId) : '';
  return uid || null;
}

async function exchangeRefreshTokenForIdToken(
  encryptedRefreshToken: string | undefined,
  encryptionKey: string,
): Promise<{ idToken: string; refreshToken: string } | null> {
  if (!encryptedRefreshToken) return null;
  const refreshToken = decryptToken(encryptedRefreshToken, encryptionKey);
  if (!refreshToken) return null;
  const cfg = readFirebaseConfig();
  if (!cfg?.apiKey) return null;

  for (let attempt = 0; attempt <= 1; attempt += 1) {
    try {
      const res = await fetch(
        `https://securetoken.googleapis.com/v1/token?key=${encodeURIComponent(cfg.apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: `grant_type=refresh_token&refresh_token=${encodeURIComponent(refreshToken)}`,
          signal: AbortSignal.timeout(8000),
        },
      );
      if (!res.ok) {
        if (attempt === 0 && res.status >= 500) {
          await sleepMs(350);
          continue;
        }
        return null;
      }
      const data = (await res.json()) as { id_token?: string; refresh_token?: string };
      if (!data.id_token) return null;
      return {
        idToken: data.id_token,
        refreshToken: data.refresh_token || refreshToken,
      };
    } catch {
      if (attempt === 0) {
        await sleepMs(350);
        continue;
      }
      return null;
    }
  }
  return null;
}

function buildNonCollidingAuthEmail(user: StoredAuthUser, saltSuffix?: string): string {
  const clean = normalizeUsername(user.username || 'usuario')
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '')
    .slice(0, 40);
  const idTail = user.id.replace(/[^a-zA-Z0-9]/g, '').slice(-6).toLowerCase() || 'usr';
  const suffix = saltSuffix ? `.${saltSuffix}` : `.${idTail}`;
  return `${clean || 'usuario'}${suffix}@sst-datastock.app`;
}

async function ensureFirebaseAuthAccountDetailed(
  user: StoredAuthUser,
  plaintextPassword: string,
  state: AuthStoreState,
): Promise<
  | { ok: true; uid: string; idToken: string; refreshToken: string; previousFirebaseUid?: string }
  | { ok: false; errorCode: string; message: string }
> {
  // 1. Try sign-in with current internal email
  const signInRes = await identityToolkitCall('accounts:signInWithPassword', {
    email: user.email,
    password: plaintextPassword,
    returnSecureToken: true,
  });

  if (signInRes.ok && signInRes.data) {
    const uid = String(signInRes.data.localId);
    const idToken = String(signInRes.data.idToken);
    const refreshToken = String(signInRes.data.refreshToken);
    user.firebaseUid = uid;
    user.encryptedRefreshToken = encryptToken(refreshToken, state.encryptionKey);
    user.firebasePasswordOutOfSync = false;
    return { ok: true, uid, idToken, refreshToken };
  }

  // 2. If account doesn't exist yet or credential doesn't match, check signUp or refresh-token update
  if (
    signInRes.errorCode === 'EMAIL_NOT_FOUND' ||
    signInRes.errorCode === 'INVALID_LOGIN_CREDENTIALS' ||
    signInRes.errorCode === 'INVALID_PASSWORD'
  ) {
    const signUpRes = await identityToolkitCall('accounts:signUp', {
      email: user.email,
      password: plaintextPassword,
      returnSecureToken: true,
    });
    if (signUpRes.ok && signUpRes.data) {
      const uid = String(signUpRes.data.localId);
      const idToken = String(signUpRes.data.idToken);
      const refreshToken = String(signUpRes.data.refreshToken);
      user.firebaseUid = uid;
      user.encryptedRefreshToken = encryptToken(refreshToken, state.encryptionKey);
      user.firebasePasswordOutOfSync = false;
      return { ok: true, uid, idToken, refreshToken };
    }

    // 2a. Account exists with an earlier password and we have stored refreshToken -> update password
    if (signUpRes.errorCode === 'EMAIL_EXISTS' && user.encryptedRefreshToken) {
      const refreshed = await exchangeRefreshTokenForIdToken(
        user.encryptedRefreshToken,
        state.encryptionKey,
      );
      if (refreshed) {
        const updRes = await identityToolkitCall('accounts:update', {
          idToken: refreshed.idToken,
          password: plaintextPassword,
          returnSecureToken: true,
        });
        if (updRes.ok && updRes.data) {
          const uid = String(updRes.data.localId);
          const idToken = String(updRes.data.idToken);
          const refreshToken = String(updRes.data.refreshToken || refreshed.refreshToken);
          user.firebaseUid = uid;
          user.encryptedRefreshToken = encryptToken(refreshToken, state.encryptionKey);
          user.firebasePasswordOutOfSync = false;
          return { ok: true, uid, idToken, refreshToken };
        }
      }
    }

    // 2b. Non-ADMIN user with EMAIL_EXISTS collision (e.g. CREDENTIAL_TOO_OLD_LOGIN_AGAIN on admin reset):
    // Provision a clean unique internal Firebase Auth alias so UID + Firestore + login always work
    if (
      signUpRes.errorCode === 'EMAIL_EXISTS' &&
      normalizeUsername(user.username) !== 'ADMIN'
    ) {
      const previousFirebaseUid = user.firebaseUid;
      const candidates = [
        buildNonCollidingAuthEmail(user),
        buildNonCollidingAuthEmail(user, crypto.randomBytes(4).toString('hex')),
        buildNonCollidingAuthEmail(
          user,
          `${Date.now().toString(36)}.${crypto.randomBytes(3).toString('hex')}`,
        ),
      ].filter((email, idx, list) => email !== user.email && list.indexOf(email) === idx);

      for (const candidateEmail of candidates) {
        const aliasSignIn = await identityToolkitCall('accounts:signInWithPassword', {
          email: candidateEmail,
          password: plaintextPassword,
          returnSecureToken: true,
        });
        if (aliasSignIn.ok && aliasSignIn.data) {
          const uid = String(aliasSignIn.data.localId);
          const idToken = String(aliasSignIn.data.idToken);
          const refreshToken = String(aliasSignIn.data.refreshToken);
          user.email = candidateEmail;
          user.firebaseUid = uid;
          user.encryptedRefreshToken = encryptToken(refreshToken, state.encryptionKey);
          user.firebasePasswordOutOfSync = false;
          user.needsFirestoreSync = true;
          return {
            ok: true,
            uid,
            idToken,
            refreshToken,
            previousFirebaseUid:
              previousFirebaseUid && previousFirebaseUid !== uid ? previousFirebaseUid : undefined,
          };
        }
        const aliasSignUp = await identityToolkitCall('accounts:signUp', {
          email: candidateEmail,
          password: plaintextPassword,
          returnSecureToken: true,
        });
        if (aliasSignUp.ok && aliasSignUp.data) {
          const uid = String(aliasSignUp.data.localId);
          const idToken = String(aliasSignUp.data.idToken);
          const refreshToken = String(aliasSignUp.data.refreshToken);
          user.email = candidateEmail;
          user.firebaseUid = uid;
          user.encryptedRefreshToken = encryptToken(refreshToken, state.encryptionKey);
          user.firebasePasswordOutOfSync = false;
          user.needsFirestoreSync = true;
          return {
            ok: true,
            uid,
            idToken,
            refreshToken,
            previousFirebaseUid:
              previousFirebaseUid && previousFirebaseUid !== uid ? previousFirebaseUid : undefined,
          };
        }
      }
    }

    const code = signUpRes.errorCode || signInRes.errorCode || 'FIREBASE_AUTH_ERROR';
    let friendlyMsg = `No se pudo vincular la cuenta en Firebase Auth (${code}).`;
    if (code === 'TOO_MANY_ATTEMPTS_TRY_LATER') {
      friendlyMsg =
        'Firebase Auth limitó temporalmente los intentos para esta cuenta. Espera unos minutos antes de reintentar.';
    } else if (code === 'NETWORK_ERROR') {
      friendlyMsg =
        'No hay conexión estable con Firebase Auth. Verifica internet e intenta nuevamente.';
    }
    return {
      ok: false,
      errorCode: code,
      message: friendlyMsg,
    };
  }

  const code = signInRes.errorCode || 'FIREBASE_AUTH_ERROR';
  const networkMsg =
    code === 'NETWORK_ERROR'
      ? 'Sin conexión con Firebase Auth. Verifica la red e intenta nuevamente.'
      : `Error de comunicación con Firebase Auth (${code}).`;
  return {
    ok: false,
    errorCode: code,
    message: networkMsg,
  };
}

async function ensureFirebaseAuthAccount(
  user: StoredAuthUser,
  plaintextPassword: string,
  state: AuthStoreState,
): Promise<{ uid: string; idToken: string; refreshToken: string } | null> {
  const res = await ensureFirebaseAuthAccountDetailed(user, plaintextPassword, state);
  return res.ok ? { uid: res.uid, idToken: res.idToken, refreshToken: res.refreshToken } : null;
}

async function syncFirebasePasswordWithRefreshToken(
  user: StoredAuthUser,
  newPassword: string,
  state: AuthStoreState,
): Promise<boolean> {
  if (!user.encryptedRefreshToken) return false;
  const refreshed = await exchangeRefreshTokenForIdToken(
    user.encryptedRefreshToken,
    state.encryptionKey,
  );
  if (!refreshed) return false;

  const updRes = await identityToolkitCall('accounts:update', {
    idToken: refreshed.idToken,
    password: newPassword,
    returnSecureToken: true,
  });

  if (updRes.ok && updRes.data) {
    if (updRes.data.localId) user.firebaseUid = String(updRes.data.localId);
    const nextRefresh = String(updRes.data.refreshToken || refreshed.refreshToken);
    user.encryptedRefreshToken = encryptToken(nextRefresh, state.encryptionKey);
    user.firebasePasswordOutOfSync = false;
    return true;
  }
  return false;
}

function toFirestoreValue(val: unknown): Record<string, unknown> {
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (val && typeof val === 'object' && !Array.isArray(val)) {
    const fields: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        fields[k] = toFirestoreValue(v);
      }
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val ?? '') };
}

async function writeUserDocToFirestore(
  target: StoredAuthUser,
  idToken: string,
): Promise<boolean> {
  const cfg = readFirebaseConfig();
  const uid = target.firebaseUid;
  if (!cfg?.projectId || !cfg?.firestoreDatabaseId || !uid) return false;

  const docPath = `projects/${cfg.projectId}/databases/${cfg.firestoreDatabaseId}/documents/users/${uid}`;
  const commitUrl = `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/${cfg.firestoreDatabaseId}/documents:commit`;

  const sanitizedPerms = sanitizePermissions(target.permissions, target.role);
  target.permissions = sanitizedPerms;

  const fields: Record<string, unknown> = {
    uid: { stringValue: uid },
    username: { stringValue: target.username.slice(0, 60) },
    email: { stringValue: target.email.slice(0, 160) },
    displayName: { stringValue: target.displayName.slice(0, 120) },
    position: { stringValue: target.position.slice(0, 80) },
    area: { stringValue: target.area.slice(0, 80) },
    estado: { stringValue: target.estado },
    role: { stringValue: target.role },
    activo: { booleanValue: target.activo },
    mustChangePassword: { booleanValue: target.mustChangePassword },
    permissions: toFirestoreValue(sanitizedPerms),
  };

  // Check if document already exists so we preserve createdAt on update
  let exists = false;
  let existingCreatedAt: unknown = null;
  try {
    const checkRes = await fetch(`https://firestore.googleapis.com/v1/${docPath}`, {
      headers: { Authorization: `Bearer ${idToken}` },
      signal: AbortSignal.timeout(8000),
    });
    if (checkRes.ok) {
      const existingDoc = (await checkRes.json()) as { fields?: { createdAt?: unknown } };
      exists = true;
      existingCreatedAt = existingDoc.fields?.createdAt || null;
    }
  } catch {
    exists = false;
  }

  const fieldTransforms: Record<string, unknown>[] = [
    { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
  ];

  if (exists && existingCreatedAt) {
    fields.createdAt = existingCreatedAt;
  } else {
    fieldTransforms.push({ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' });
  }

  const body = {
    writes: [
      {
        update: {
          name: docPath,
          fields,
        },
        updateTransforms: fieldTransforms,
      },
    ],
  };

  for (let attempt = 0; attempt <= 1; attempt += 1) {
    try {
      const res = await fetch(commitUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) {
        target.needsFirestoreSync = false;
        return true;
      }
      if (attempt === 0 && res.status >= 500) {
        await sleepMs(350);
        continue;
      }
      const errText = await res.text().catch(() => '');
      console.warn(
        `[SST DATASTOCK] Error sincronizando perfil Firestore para ${target.username}: HTTP ${res.status} ${errText.slice(0, 180)}`,
      );
      return false;
    } catch (err) {
      if (attempt === 0) {
        await sleepMs(350);
        continue;
      }
      console.warn(
        `[SST DATASTOCK] Excepción sincronizando perfil Firestore para ${target.username}:`,
        err instanceof Error ? err.message : 'Error de red',
      );
      return false;
    }
  }
  return false;
}

async function deactivatePreviousFirestoreUserDoc(
  previousUid: string,
  adminIdToken: string,
): Promise<void> {
  const cfg = readFirebaseConfig();
  if (!cfg?.projectId || !cfg?.firestoreDatabaseId || !previousUid || !adminIdToken) return;
  const docPath = `projects/${cfg.projectId}/databases/${cfg.firestoreDatabaseId}/documents/users/${previousUid}`;
  const commitUrl = `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/${cfg.firestoreDatabaseId}/documents:commit`;
  try {
    const checkRes = await fetch(`https://firestore.googleapis.com/v1/${docPath}`, {
      headers: { Authorization: `Bearer ${adminIdToken}` },
      signal: AbortSignal.timeout(8000),
    });
    if (!checkRes.ok) return;
    const existingDoc = (await checkRes.json()) as { fields?: Record<string, unknown> };
    if (!existingDoc.fields) return;
    const updatedFields: Record<string, unknown> = {
      ...existingDoc.fields,
      activo: { booleanValue: false },
      estado: { stringValue: 'INACTIVO' },
    };
    delete updatedFields.updatedAt;
    await fetch(commitUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminIdToken}`,
      },
      body: JSON.stringify({
        writes: [
          {
            update: { name: docPath, fields: updatedFields },
            updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
          },
        ],
      }),
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    // Best-effort cleanup of superseded user doc
  }
}

function parseFirestorePermissionsMap(
  rawMap: Record<string, { booleanValue?: boolean }> | undefined,
  role: ServerUserRole,
): UserPermissions {
  if (role === 'SUPER_ADMIN' || role === 'ADMINISTRADOR') {
    return { ...SUPER_ADMIN_PERMISSIONS };
  }
  const input: Partial<UserPermissions> = {};
  if (rawMap && typeof rawMap === 'object') {
    for (const key of Object.keys(DEFAULT_USER_PERMISSIONS) as (keyof UserPermissions)[]) {
      const val = rawMap[key];
      if (val && typeof val.booleanValue === 'boolean') {
        input[key] = val.booleanValue;
      }
    }
  }
  return sanitizePermissions(input, role);
}

interface ParsedFirestoreUserDoc {
  uid: string;
  username: string;
  email: string;
  displayName: string;
  position: string;
  area: string;
  role: ServerUserRole;
  estado: AccountStatus;
  activo: boolean;
  mustChangePassword: boolean;
  permissions: UserPermissions;
  updatedAtMs: number;
}

function parseFirestoreUserDocument(docObj: {
  name?: string;
  fields?: Record<string, any>;
  updateTime?: string;
  createTime?: string;
}): ParsedFirestoreUserDoc | null {
  const fields = docObj.fields;
  if (!fields) return null;
  const docUid = docObj.name ? docObj.name.split('/').pop() || '' : '';
  const uid = String(fields.uid?.stringValue || docUid).trim();
  const email = String(fields.email?.stringValue || '').trim();
  const rawRole = String(fields.role?.stringValue || 'USUARIO').trim();
  const role: ServerUserRole = (
    ['SUPER_ADMIN', 'USUARIO', 'ADMINISTRADOR', 'ENCARGADO', 'CONSULTA'].includes(rawRole)
      ? rawRole
      : 'USUARIO'
  ) as ServerUserRole;
  const rawUsername = String(
    fields.username?.stringValue || (email ? email.split('@')[0].split('.')[0] : ''),
  ).trim();
  const username = normalizeUsername(rawUsername);
  if (!uid || !username || !email) return null;

  const rawEstado = String(fields.estado?.stringValue || '').trim();
  const activo = fields.activo?.booleanValue !== false;
  const estado: AccountStatus =
    rawEstado === 'BLOQUEADO' || rawEstado === 'INACTIVO' || rawEstado === 'ACTIVO'
      ? (rawEstado as AccountStatus)
      : activo
        ? 'ACTIVO'
        : 'INACTIVO';

  const rawTs = String(
    fields.updatedAt?.timestampValue ||
      docObj.updateTime ||
      fields.createdAt?.timestampValue ||
      docObj.createTime ||
      '',
  );
  const parsedMs = rawTs ? new Date(rawTs).getTime() : 0;

  return {
    uid,
    username,
    email,
    displayName: String(fields.displayName?.stringValue || username).trim() || username,
    position: String(fields.position?.stringValue || 'Colaborador').trim() || 'Colaborador',
    area: String(fields.area?.stringValue || 'Operaciones').trim() || 'Operaciones',
    role,
    estado,
    activo,
    mustChangePassword: Boolean(fields.mustChangePassword?.booleanValue),
    permissions: parseFirestorePermissionsMap(fields.permissions?.mapValue?.fields, role),
    updatedAtMs: Number.isFinite(parsedMs) ? parsedMs : 0,
  };
}

async function readFirestoreUserDocument(
  uid: string,
  idToken: string,
): Promise<ParsedFirestoreUserDoc | null> {
  const cfg = readFirebaseConfig();
  if (!cfg?.projectId || !cfg?.firestoreDatabaseId || !uid || !idToken) return null;
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/${cfg.firestoreDatabaseId}/documents/users/${encodeURIComponent(uid)}`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${idToken}` },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      name?: string;
      fields?: Record<string, any>;
      updateTime?: string;
      createTime?: string;
    };
    return parseFirestoreUserDocument(json);
  } catch {
    return null;
  }
}

async function fetchAllFirestoreUserDocs(adminIdToken: string): Promise<ParsedFirestoreUserDoc[]> {
  const cfg = readFirebaseConfig();
  if (!cfg?.projectId || !cfg?.firestoreDatabaseId || !adminIdToken) return [];
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/${cfg.firestoreDatabaseId}/documents:runQuery`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminIdToken}`,
      },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'users' }],
          limit: 300,
        },
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return [];
    const rows = (await res.json()) as {
      document?: {
        name?: string;
        fields?: Record<string, any>;
        updateTime?: string;
        createTime?: string;
      };
    }[];
    return (Array.isArray(rows) ? rows : [])
      .map((r) => (r?.document ? parseFirestoreUserDocument(r.document) : null))
      .filter((p): p is ParsedFirestoreUserDoc => Boolean(p))
      .sort((a, b) => {
        const activeDiff =
          Number(b.activo && b.estado === 'ACTIVO') - Number(a.activo && a.estado === 'ACTIVO');
        if (activeDiff !== 0) return activeDiff;
        return b.updatedAtMs - a.updatedAtMs;
      });
  } catch {
    return [];
  }
}

async function hydrateUsersFromFirestoreDirectory(
  state: AuthStoreState,
  adminIdToken: string,
): Promise<number> {
  const parsedList = await fetchAllFirestoreUserDocs(adminIdToken);
  if (parsedList.length === 0) return 0;

  // Group all active emails per username in descending recency order
  const activeEmailsByUsername = new Map<string, string[]>();
  const canonicalByUsername = new Map<string, ParsedFirestoreUserDoc>();
  for (const doc of parsedList) {
    if (!canonicalByUsername.has(doc.username)) {
      canonicalByUsername.set(doc.username, doc);
    }
    if (doc.activo && doc.estado === 'ACTIVO') {
      const list = activeEmailsByUsername.get(doc.username) || [];
      if (!list.includes(doc.email)) list.push(doc.email);
      activeEmailsByUsername.set(doc.username, list);
    }
  }

  const nowIso = new Date().toISOString();
  let changed = 0;

  for (const [, parsed] of canonicalByUsername) {
    const activeEmails = activeEmailsByUsername.get(parsed.username) || [];
    const existing = state.users.find(
      (u) =>
        u.firebaseUid === parsed.uid ||
        normalizeUsername(u.username) === parsed.username,
    );
    if (!existing) {
      const recoveredUser: StoredAuthUser = {
        id:
          parsed.username === 'ADMIN'
            ? 'usr_admin_principal'
            : `usr_${parsed.uid.slice(0, 12).toLowerCase()}`,
        firebaseUid: parsed.uid,
        username: parsed.username,
        email: parsed.email,
        knownActiveEmails: activeEmails,
        displayName: parsed.displayName,
        position: parsed.position,
        area: parsed.area,
        role: parsed.role,
        estado: parsed.estado,
        activo: parsed.activo,
        mustChangePassword: parsed.mustChangePassword,
        permissions: parsed.permissions,
        passwordSalt: '',
        passwordHash: '',
        passwordSource: 'FIRESTORE_RECOVERED',
        needsFirestoreSync: false,
        failedAttempts: 0,
        createdAt: nowIso,
        updatedAt: parsed.updatedAtMs ? new Date(parsed.updatedAtMs).toISOString() : nowIso,
      };
      recoveredUser.lastSyncChecks = buildUserSyncChecks(recoveredUser, {
        firestoreVerified: true,
      });
      state.users.push(recoveredUser);
      changed += 1;
    } else {
      const prevEmails = (existing.knownActiveEmails || []).join(',');
      const nextEmails = activeEmails.join(',');
      if (nextEmails && prevEmails !== nextEmails) {
        existing.knownActiveEmails = activeEmails;
        changed += 1;
      }
      if (
        parsed.activo &&
        parsed.estado === 'ACTIVO' &&
        (!existing.firebaseUid ||
          (existing.passwordSource === 'FIRESTORE_RECOVERED' && existing.firebaseUid !== parsed.uid))
      ) {
        existing.firebaseUid = parsed.uid;
        existing.email = parsed.email;
        existing.displayName = parsed.displayName;
        existing.position = parsed.position;
        existing.area = parsed.area;
        existing.role = parsed.role;
        existing.estado = parsed.estado;
        existing.activo = parsed.activo;
        existing.mustChangePassword = parsed.mustChangePassword;
        existing.permissions = parsed.permissions;
        existing.needsFirestoreSync = false;
        existing.lastSyncChecks = buildUserSyncChecks(existing, {
          firestoreVerified: true,
        });
        changed += 1;
      }
    }
  }

  if (changed > 0) {
    state.users = deduplicateUsers(state.users);
    persistStore(state);
  }
  return changed;
}

async function tryRecoverUserFromFirebaseOnLogin(
  state: AuthStoreState,
  cleanUsername: string,
  plaintextPassword: string,
): Promise<{ user: StoredAuthUser | null; networkError?: boolean }> {
  const candidateEmail = usernameToInternalEmail(cleanUsername);
  const signInRes = await identityToolkitCall('accounts:signInWithPassword', {
    email: candidateEmail,
    password: plaintextPassword,
    returnSecureToken: true,
  });
  if (!signInRes.ok || !signInRes.data) {
    return {
      user: null,
      networkError: signInRes.errorCode === 'NETWORK_ERROR',
    };
  }

  const uid = String(signInRes.data.localId || '');
  const idToken = String(signInRes.data.idToken || '');
  const refreshToken = String(signInRes.data.refreshToken || '');
  if (!uid || !idToken) return { user: null };

  const fsProfile = await readFirestoreUserDocument(uid, idToken);
  if (!fsProfile && cleanUsername !== 'ADMIN') {
    return { user: null };
  }

  const nowIso = new Date().toISOString();
  const creds = await hashPasswordArgon2id(plaintextPassword);
  const role: ServerUserRole = fsProfile?.role || (cleanUsername === 'ADMIN' ? 'SUPER_ADMIN' : 'USUARIO');
  const recovered: StoredAuthUser = {
    id: cleanUsername === 'ADMIN' ? 'usr_admin_principal' : makeId('usr'),
    firebaseUid: uid,
    username: fsProfile?.username || cleanUsername,
    email: fsProfile?.email || candidateEmail,
    displayName:
      fsProfile?.displayName ||
      (cleanUsername === 'ADMIN' ? 'Administrador Principal' : cleanUsername),
    position:
      fsProfile?.position ||
      (cleanUsername === 'ADMIN' ? 'Administrador del Sistema' : 'Colaborador'),
    area:
      fsProfile?.area ||
      (cleanUsername === 'ADMIN' ? 'Seguridad y Salud en el Trabajo' : 'Operaciones'),
    role,
    estado: fsProfile?.estado || 'ACTIVO',
    activo: fsProfile ? fsProfile.activo : true,
    mustChangePassword: fsProfile ? fsProfile.mustChangePassword : false,
    permissions: fsProfile?.permissions || sanitizePermissions(undefined, role),
    passwordSalt: creds.salt,
    passwordHash: creds.hash,
    passwordSource: cleanUsername === 'ADMIN' ? 'BOOTSTRAP_CLAIMED' : 'USER_CHANGED',
    encryptedRefreshToken: refreshToken ? encryptToken(refreshToken, state.encryptionKey) : undefined,
    firebasePasswordOutOfSync: false,
    needsFirestoreSync: !fsProfile,
    failedAttempts: 0,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  if (!fsProfile && cleanUsername === 'ADMIN') {
    await writeUserDocToFirestore(recovered, idToken);
  }
  recovered.lastSyncChecks = buildUserSyncChecks(recovered, {
    firestoreVerified: Boolean(fsProfile || !recovered.needsFirestoreSync),
  });

  state.users.push(recovered);
  if (role === 'SUPER_ADMIN' || role === 'ADMINISTRADOR') {
    await hydrateUsersFromFirestoreDirectory(state, idToken);
    await syncSessionTtlFromFirestore(idToken);
  }
  persistStore(state);
  return { user: recovered };
}

async function getAdminFirestoreToken(state: AuthStoreState): Promise<string | null> {
  const admin = state.users.find(
    (u) => (u.role === 'SUPER_ADMIN' || u.role === 'ADMINISTRADOR') && u.activo && u.estado === 'ACTIVO',
  );
  if (!admin) return null;

  if (admin.encryptedRefreshToken) {
    const refreshed = await exchangeRefreshTokenForIdToken(
      admin.encryptedRefreshToken,
      state.encryptionKey,
    );
    if (refreshed) {
      admin.encryptedRefreshToken = encryptToken(refreshed.refreshToken, state.encryptionKey);
      if (!admin.firebaseUid) {
        const lookedUp = await lookupFirebaseUidByIdToken(refreshed.idToken);
        if (lookedUp) admin.firebaseUid = lookedUp;
      }
      return refreshed.idToken;
    }
  }

  // Fallback on fresh store: sign in ADMIN using env password only if it matches the stored hash
  const adminEnvPass = process.env.ADMIN_INITIAL_PASSWORD || '';
  if (
    admin.username === 'ADMIN' &&
    adminEnvPass &&
    !isPlaceholderSecret(adminEnvPass) &&
    adminEnvPass.length >= 6
  ) {
    const check = await verifyPasswordHash(adminEnvPass, admin.passwordSalt, admin.passwordHash);
    if (check.valid) {
      const fbAuth = await ensureFirebaseAuthAccount(admin, adminEnvPass, state);
      if (fbAuth) {
        await writeUserDocToFirestore(admin, fbAuth.idToken);
        return fbAuth.idToken;
      }
    }
  }

  return null;
}

async function syncPendingUsersToFirestore(state: AuthStoreState, adminIdToken: string): Promise<void> {
  const pending = state.users.filter((u) => u.firebaseUid && u.needsFirestoreSync);
  for (const user of pending) {
    const ok = await writeUserDocToFirestore(user, adminIdToken);
    if (ok) {
      const verified = await inspectFirestoreUserDoc(user.firebaseUid, adminIdToken);
      const isOk = verified.exists && verified.role === user.role && verified.activo === user.activo;
      user.lastSyncChecks = buildUserSyncChecks(user, { firestoreVerified: isOk });
      user.activationStatus = user.lastSyncChecks.overallStatus;
    }
  }
}

async function synchronizeUserAccount(params: {
  state: AuthStoreState;
  target: StoredAuthUser;
  plaintextPassword?: string;
}): Promise<UserSynchronizationResult> {
  const { state, target, plaintextPassword } = params;
  target.permissions = sanitizePermissions(target.permissions, target.role);

  let targetIdToken: string | null = null;
  let failedStage: UserSynchronizationResult['failedStage'];
  let errorMessage: string | undefined;

  // Stage 1: Validate local server record + Argon2id hash + permissions
  if (!target.id || !target.username || !target.passwordHash?.startsWith('$argon2')) {
    failedStage = 'REGISTRO_SERVIDOR';
    errorMessage = 'El registro local o el hash Argon2id de la cuenta está incompleto.';
    const checks = buildUserSyncChecks(target, {
      firestoreVerified: false,
      errorStage: failedStage,
      errorMessage,
    });
    target.lastSyncChecks = checks;
    target.activationStatus = checks.overallStatus;
    return { ok: false, failedStage, errorMessage, syncChecks: checks };
  }

  if (!areUserPermissionsValid(target)) {
    failedStage = 'PERMISOS';
    errorMessage = 'La matriz de permisos del rol asignado presenta inconsistencias.';
    const checks = buildUserSyncChecks(target, {
      firestoreVerified: false,
      errorStage: failedStage,
      errorMessage,
    });
    target.lastSyncChecks = checks;
    target.activationStatus = checks.overallStatus;
    return { ok: false, failedStage, errorMessage, syncChecks: checks };
  }

  // Stage 2: Link/verify Firebase Auth and assign UID
  let previousFirebaseUid: string | undefined;
  if (plaintextPassword) {
    const fbRes = await ensureFirebaseAuthAccountDetailed(target, plaintextPassword, state);
    if (!fbRes.ok) {
      failedStage = 'FIREBASE_AUTH';
      errorMessage = fbRes.message;
      target.needsFirestoreSync = true;
      const checks = buildUserSyncChecks(target, {
        firestoreVerified: false,
        errorStage: failedStage,
        errorMessage,
      });
      target.lastSyncChecks = checks;
      target.activationStatus = checks.overallStatus;
      return { ok: false, failedStage, errorMessage, syncChecks: checks };
    }
    targetIdToken = fbRes.idToken;
    previousFirebaseUid = fbRes.previousFirebaseUid;
  } else if (target.encryptedRefreshToken) {
    const refreshed = await exchangeRefreshTokenForIdToken(
      target.encryptedRefreshToken,
      state.encryptionKey,
    );
    if (refreshed) {
      target.encryptedRefreshToken = encryptToken(refreshed.refreshToken, state.encryptionKey);
      targetIdToken = refreshed.idToken;
      if (!target.firebaseUid) {
        const uid = await lookupFirebaseUidByIdToken(refreshed.idToken);
        if (uid) target.firebaseUid = uid;
      }
    } else if (!target.firebaseUid) {
      failedStage = 'FIREBASE_AUTH';
      errorMessage = 'El token de vinculación Firebase expiró y requiere iniciar sesión o confirmar contraseña.';
    }
  } else {
    failedStage = 'FIREBASE_AUTH';
    errorMessage =
      'Cuenta sin credencial vinculada en Firebase Auth. Se completará automáticamente al iniciar sesión con su clave o al restablecer/confirmar la contraseña desde Administración.';
  }

  if (!target.firebaseUid && !failedStage) {
    failedStage = 'UID_FIREBASE';
    errorMessage = 'No se obtuvo UID de Firebase Auth para el usuario.';
  }

  // Stage 3: Sync profile & permissions to Firestore users/{uid}
  const adminToken =
    target.username === 'ADMIN' || target.role === 'SUPER_ADMIN' || target.role === 'ADMINISTRADOR'
      ? targetIdToken || (await getAdminFirestoreToken(state))
      : await getAdminFirestoreToken(state);

  const writeToken = adminToken || targetIdToken;
  let firestoreVerified = false;

  if (target.firebaseUid && writeToken) {
    const writeOk = await writeUserDocToFirestore(target, writeToken);
    if (!writeOk) {
      target.needsFirestoreSync = true;
      if (!failedStage) {
        failedStage = 'PERFIL_FIRESTORE';
        errorMessage = 'No se pudo escribir el perfil users/{uid} en Firestore.';
      }
    } else {
      // Stage 4: Read back and verify document exists with matching role & estado
      const fsDoc = await inspectFirestoreUserDoc(target.firebaseUid, writeToken);
      if (!fsDoc.exists) {
        target.needsFirestoreSync = true;
        if (!failedStage) {
          failedStage = 'VERIFICACION_FIRESTORE';
          errorMessage = 'El documento users/{uid} no fue encontrado tras guardar en Firestore.';
        }
      } else if (fsDoc.role !== target.role || fsDoc.activo !== target.activo) {
        target.needsFirestoreSync = true;
        if (!failedStage) {
          failedStage = 'VERIFICACION_FIRESTORE';
          errorMessage = 'El perfil Firestore difiere del rol o estado asignado en servidor.';
        }
      } else {
        target.needsFirestoreSync = false;
        firestoreVerified = true;
        if (previousFirebaseUid && adminToken) {
          await deactivatePreviousFirestoreUserDoc(previousFirebaseUid, adminToken);
        }
      }
    }
  } else if (target.firebaseUid && !writeToken) {
    target.needsFirestoreSync = true;
    if (!failedStage) {
      failedStage = 'PERFIL_FIRESTORE';
      errorMessage = 'No existe token activo de administrador para escribir y verificar users/{uid} en Firestore.';
    }
  }

  const syncChecks = buildUserSyncChecks(target, {
    firestoreVerified,
    errorStage: failedStage,
    errorMessage,
  });
  target.lastSyncChecks = syncChecks;
  target.activationStatus = syncChecks.overallStatus;

  const isFullySynced = Boolean(
    syncChecks.serverRegistered &&
      syncChecks.firebaseAuthLinked &&
      syncChecks.firebaseUidAssigned &&
      syncChecks.passwordHashValid &&
      syncChecks.firestoreSynced &&
      syncChecks.roleAssigned &&
      syncChecks.permissionsValid,
  );

  return {
    ok: isFullySynced && !failedStage,
    failedStage,
    errorMessage,
    syncChecks,
  };
}

// --- Public Auth Operations ---

export async function authenticateUser(params: {
  username: string;
  password: string;
  ip: string;
  userAgent: string;
}): Promise<
  | { ok: true; user: PublicUserDTO; sessionCookie: string; firebaseSynced: boolean }
  | { ok: false; status: number; message: string }
> {
  const state = ensureStoreLoaded();
  const cleanUsername = normalizeUsername(params.username);
  const now = Date.now();

  if (!cleanUsername || !params.password) {
    return { ok: false, status: 400, message: 'Usuario o contraseña incorrectos' };
  }

  // IP rate-limit check
  const ipKey = params.ip || 'unknown';
  const ipRecord = ipAttempts.get(ipKey);
  if (ipRecord?.blockedUntil && ipRecord.blockedUntil > now) {
    appendSecurityAudit(state, {
      event: 'LOGIN_BLOQUEADO_FUERZA_BRUTA',
      username: cleanUsername,
      detail: 'Intento bloqueado temporalmente por exceso de fallos desde la misma IP.',
      ip: ipKey,
      success: false,
    });
    persistStore(state);
    return {
      ok: false,
      status: 429,
      message: 'Demasiados intentos fallidos. Espera unos minutos antes de reintentar.',
    };
  }

  let user = state.users.find((u) => u.username === cleanUsername);
  if (!user) {
    const recoveredResult = await tryRecoverUserFromFirebaseOnLogin(
      state,
      cleanUsername,
      params.password,
    );
    if (recoveredResult.networkError) {
      return {
        ok: false,
        status: 503,
        message: 'Sin conexión estable con Firebase Auth para validar la cuenta. Verifica tu conexión a internet e intenta nuevamente.',
      };
    }
    if (recoveredResult.user) {
      user = recoveredResult.user;
    }
  }

  if (!user) {
    if (cleanUsername === 'ADMIN' || cleanUsername === 'MELISSA') {
      const requiredVar =
        cleanUsername === 'ADMIN' ? 'ADMIN_INITIAL_PASSWORD' : 'MELISSA_INITIAL_PASSWORD';
      const diag = getEnvConfigStatus().diagnostics.find((d) => d.name === requiredVar);
      if (diag && !diag.valid) {
        return {
          ok: false,
          status: 503,
          message: `Configuración pendiente: defina la variable ${requiredVar} en el administrador de secretos del entorno.`,
        };
      }
    }

    const prev = ipRecord && now - ipRecord.firstAt < RATE_LIMIT_WINDOW_MS
      ? ipRecord
      : { count: 0, firstAt: now };
    prev.count += 1;
    if (prev.count >= RATE_LIMIT_MAX_FAILURES) {
      prev.blockedUntil = now + RATE_LIMIT_LOCK_MS;
    }
    ipAttempts.set(ipKey, prev);

    appendSecurityAudit(state, {
      event: 'LOGIN_FALLIDO',
      username: cleanUsername,
      detail: 'Intento de acceso con usuario inexistente.',
      ip: ipKey,
      success: false,
    });
    persistStore(state);
    return { ok: false, status: 401, message: 'Usuario o contraseña incorrectos' };
  }

  // Account-level temporary lockout check
  if (user.lockedUntil && user.lockedUntil > now) {
    appendSecurityAudit(state, {
      event: 'LOGIN_BLOQUEADO_FUERZA_BRUTA',
      username: user.username,
      detail: 'Cuenta bloqueada temporalmente tras múltiples contraseñas incorrectas.',
      ip: ipKey,
      success: false,
    });
    persistStore(state);
    return {
      ok: false,
      status: 429,
      message: 'Demasiados intentos fallidos. Espera unos minutos antes de reintentar.',
    };
  }

  let passwordValid = false;
  let needsRehash = false;
  let networkErrorDuringVerify = false;
  if (user.passwordHash && user.passwordSalt) {
    const verification = await verifyPasswordHash(
      params.password,
      user.passwordSalt,
      user.passwordHash,
    );
    passwordValid = verification.valid;
    needsRehash = verification.needsRehash;
  } else {
    // User recovered from Firestore directory after container restart: verify live via Firebase Auth
    const emailCandidates = [
      user.email,
      ...(user.knownActiveEmails || []),
      usernameToInternalEmail(user.username),
    ].filter((em, idx, list) => Boolean(em) && list.indexOf(em) === idx);

    for (const candidateEmail of emailCandidates) {
      const fbVerify = await identityToolkitCall('accounts:signInWithPassword', {
        email: candidateEmail,
        password: params.password,
        returnSecureToken: true,
      });
      if (fbVerify.ok && fbVerify.data) {
        passwordValid = true;
        needsRehash = true;
        user.email = candidateEmail;
        if (fbVerify.data.localId) user.firebaseUid = String(fbVerify.data.localId);
        if (fbVerify.data.refreshToken) {
          user.encryptedRefreshToken = encryptToken(
            String(fbVerify.data.refreshToken),
            state.encryptionKey,
          );
        }
        user.passwordSource = 'USER_CHANGED';
        user.firebasePasswordOutOfSync = false;
        break;
      }
      if (fbVerify.errorCode === 'NETWORK_ERROR') {
        networkErrorDuringVerify = true;
      }
    }
  }

  if (!passwordValid && networkErrorDuringVerify) {
    return {
      ok: false,
      status: 503,
      message: 'Sin conexión a internet o sin respuesta de Firebase Auth. Reintenta cuando se restablezca la conectividad.',
    };
  }

  if (!passwordValid) {
    user.failedAttempts = (user.failedAttempts || 0) + 1;
    if (user.failedAttempts >= RATE_LIMIT_MAX_FAILURES) {
      user.lockedUntil = now + RATE_LIMIT_LOCK_MS;
    }

    const prev = ipRecord && now - ipRecord.firstAt < RATE_LIMIT_WINDOW_MS
      ? ipRecord
      : { count: 0, firstAt: now };
    prev.count += 1;
    if (prev.count >= RATE_LIMIT_MAX_FAILURES) {
      prev.blockedUntil = now + RATE_LIMIT_LOCK_MS;
    }
    ipAttempts.set(ipKey, prev);

    appendSecurityAudit(state, {
      event: 'LOGIN_FALLIDO',
      username: user.username,
      detail: `Contraseña incorrecta (intento ${user.failedAttempts}).`,
      ip: ipKey,
      success: false,
    });
    persistStore(state);
    return { ok: false, status: 401, message: 'Usuario o contraseña incorrectos' };
  }

  // Transparently upgrade legacy scrypt or recovered password hashes to Argon2id on login
  if (needsRehash) {
    const upgraded = await hashPasswordArgon2id(params.password);
    user.passwordSalt = upgraded.salt;
    user.passwordHash = upgraded.hash;
  }

  if (!user.activo || user.estado !== 'ACTIVO') {
    appendSecurityAudit(state, {
      event: 'LOGIN_DENEGADO_INACTIVO',
      username: user.username,
      detail: `Acceso denegado: estado de cuenta ${user.estado}.`,
      ip: ipKey,
      success: false,
    });
    persistStore(state);
    return {
      ok: false,
      status: 403,
      message: 'Acceso no autorizado. Contacte al administrador',
    };
  }

  // Reset rate limit counters on successful credential validation
  user.failedAttempts = 0;
  user.lockedUntil = undefined;
  ipAttempts.delete(ipKey);
  user.lastLoginAt = new Date(now).toISOString();

  // Complete mandatory Firebase Auth + UID + Firestore profile sync on authentication
  const syncRes = await synchronizeUserAccount({
    state,
    target: user,
    plaintextPassword: params.password,
  });

  if (!syncRes.syncChecks.firebaseAuthLinked) {
    appendSecurityAudit(state, {
      event: 'LOGIN_SYNC_ERROR',
      username: user.username,
      actorUsername: user.username,
      detail: `Credenciales locales válidas, pero falló la vinculación en Firebase Auth: ${syncRes.errorMessage || 'Error Firebase Auth'}.`,
      ip: ipKey,
      success: false,
    });
    persistStore(state);
    return {
      ok: false,
      status: 502,
      message:
        syncRes.errorMessage ||
        'No se pudo sincronizar la sesión de base de datos para este usuario. Solicita al administrador restablecerla.',
    };
  }

  if (user.username === 'ADMIN' || user.role === 'SUPER_ADMIN' || user.role === 'ADMINISTRADOR') {
    const adminToken = await getAdminFirestoreToken(state);
    if (adminToken) {
      await hydrateUsersFromFirestoreDirectory(state, adminToken);
      await syncPendingUsersToFirestore(state, adminToken);
      await syncSessionTtlFromFirestore(adminToken);
    }
  }

  // Create revocable server session
  const sessionId = crypto.randomBytes(24).toString('hex');
  const ttlMs = state.sessionTtlMinutes * 60 * 1000;
  state.sessions.push({
    id: sessionId,
    userId: user.id,
    username: user.username,
    createdAt: now,
    expiresAt: now + ttlMs,
    lastSeenAt: now,
    ip: ipKey,
    userAgent: (params.userAgent || '').slice(0, 180),
  });

  appendSecurityAudit(state, {
    event: 'LOGIN_EXITOSO',
    username: user.username,
    actorUsername: user.username,
    detail: `Inicio de sesión correcto (${user.role}) · Estado activación=${syncRes.syncChecks.overallStatus}.`,
    ip: ipKey,
    success: true,
  });

  persistStore(state);

  return {
    ok: true,
    user: toPublicUser(user),
    sessionCookie: signSessionCookie(sessionId),
    firebaseSynced: Boolean(syncRes.syncChecks.firebaseAuthLinked && syncRes.syncChecks.firestoreSynced),
  };
}

export function logoutSession(cookieValue: string | undefined, ip: string): void {
  const session = verifySignedSessionCookie(cookieValue);
  if (!session) return;
  const state = ensureStoreLoaded();
  state.sessions = state.sessions.filter((s) => s.id !== session.id);
  appendSecurityAudit(state, {
    event: 'LOGOUT',
    username: session.username,
    actorUsername: session.username,
    detail: 'Sesión cerrada y token invalidado en servidor.',
    ip,
    success: true,
  });
  persistStore(state);
}

export async function changeOwnPassword(params: {
  user: StoredAuthUser;
  currentPassword: string;
  newPassword: string;
  ip: string;
}): Promise<{ ok: true; user: PublicUserDTO } | { ok: false; status: number; message: string }> {
  const state = ensureStoreLoaded();
  const target = state.users.find((u) => u.id === params.user.id);
  if (!target) return { ok: false, status: 404, message: 'Usuario no encontrado.' };

  const currentCheck = await verifyPasswordHash(
    params.currentPassword,
    target.passwordSalt,
    target.passwordHash,
  );
  if (!currentCheck.valid) {
    return { ok: false, status: 400, message: 'La contraseña actual no es correcta.' };
  }
  if (!params.newPassword || params.newPassword.length < 6) {
    return {
      ok: false,
      status: 400,
      message: 'La nueva contraseña debe tener al menos 6 caracteres.',
    };
  }
  if (params.currentPassword === params.newPassword) {
    return {
      ok: false,
      status: 400,
      message: 'La nueva contraseña debe ser diferente a la contraseña actual.',
    };
  }

  const nextCreds = await hashPasswordArgon2id(params.newPassword);
  target.passwordSalt = nextCreds.salt;
  target.passwordHash = nextCreds.hash;
  target.passwordSource = 'USER_CHANGED';
  delete target.initialEnvFingerprint;
  target.mustChangePassword = false;
  target.updatedAt = new Date().toISOString();

  target.firebasePasswordOutOfSync = true;
  let fbUpdated = false;
  const freshLogin = await identityToolkitCall('accounts:signInWithPassword', {
    email: target.email,
    password: params.currentPassword,
    returnSecureToken: true,
  });
  if (freshLogin.ok && freshLogin.data?.idToken) {
    const updRes = await identityToolkitCall('accounts:update', {
      idToken: String(freshLogin.data.idToken),
      password: params.newPassword,
      returnSecureToken: true,
    });
    if (updRes.ok && updRes.data) {
      if (updRes.data.localId) target.firebaseUid = String(updRes.data.localId);
      const nextRefresh = String(
        updRes.data.refreshToken || freshLogin.data.refreshToken || '',
      );
      if (nextRefresh) {
        target.encryptedRefreshToken = encryptToken(nextRefresh, state.encryptionKey);
      }
      target.firebasePasswordOutOfSync = false;
      fbUpdated = true;
    }
  }
  if (!fbUpdated) {
    fbUpdated = await syncFirebasePasswordWithRefreshToken(target, params.newPassword, state);
  }
  await synchronizeUserAccount({
    state,
    target,
    plaintextPassword: fbUpdated ? undefined : params.newPassword,
  });

  appendSecurityAudit(state, {
    event: 'CAMBIO_CONTRASENA',
    username: target.username,
    actorUsername: target.username,
    detail: 'El usuario actualizó su contraseña de acceso.',
    ip: params.ip,
    success: true,
  });

  persistStore(state);
  return { ok: true, user: toPublicUser(target) };
}

// --- Admin-only User Management ---

export function listAllUsers(): PublicUserDTO[] {
  const state = ensureStoreLoaded();
  return state.users.map(toPublicUser);
}

export async function listAllUsersWithLiveVerification(): Promise<PublicUserDTO[]> {
  const state = ensureStoreLoaded();
  const adminToken = await getAdminFirestoreToken(state);
  let mutated = false;

  if (adminToken) {
    for (const user of state.users) {
      if (user.firebaseUid) {
        const fsDoc = await inspectFirestoreUserDoc(user.firebaseUid, adminToken);
        const verified = Boolean(
          fsDoc.exists && fsDoc.role === user.role && fsDoc.activo === user.activo,
        );
        user.needsFirestoreSync = !verified;
        user.lastSyncChecks = buildUserSyncChecks(user, { firestoreVerified: verified });
        user.activationStatus = user.lastSyncChecks.overallStatus;
        mutated = true;
      } else {
        user.lastSyncChecks = buildUserSyncChecks(user, { firestoreVerified: false });
        user.activationStatus = user.lastSyncChecks.overallStatus;
        mutated = true;
      }
    }
  }

  if (mutated) {
    persistStore(state);
  }
  return state.users.map(toPublicUser);
}

export function listSecurityLogs(): SecurityAuditEntry[] {
  const state = ensureStoreLoaded();
  return state.auditLogs.slice(0, 150);
}

export async function createUserByAdmin(params: {
  actor: StoredAuthUser;
  fullName: string;
  username: string;
  password: string;
  position: string;
  area: string;
  role: ServerUserRole;
  estado: AccountStatus;
  permissions?: Partial<UserPermissions>;
  ip: string;
}): Promise<
  | { ok: true; user: PublicUserDTO; syncResult: UserSynchronizationResult }
  | { ok: false; status: number; message: string }
> {
  const state = ensureStoreLoaded();
  const cleanUsername = normalizeUsername(params.username);
  if (!cleanUsername || cleanUsername.length < 3) {
    return {
      ok: false,
      status: 400,
      message: 'El nombre de usuario debe tener al menos 3 caracteres alfanuméricos.',
    };
  }
  if (!params.fullName.trim()) {
    return { ok: false, status: 400, message: 'El nombre completo es obligatorio.' };
  }
  if (!params.password || params.password.length < 6) {
    return {
      ok: false,
      status: 400,
      message: 'La contraseña temporal debe tener al menos 6 caracteres.',
    };
  }
  if (state.users.some((u) => u.username === cleanUsername)) {
    return {
      ok: false,
      status: 409,
      message: `El usuario ${cleanUsername} ya existe en el sistema.`,
    };
  }

  const now = new Date().toISOString();
  const creds = await hashPasswordArgon2id(params.password);
  const role: ServerUserRole = params.role || 'USUARIO';
  const estado: AccountStatus = params.estado || 'ACTIVO';
  const newUser: StoredAuthUser = {
    id: makeId('usr'),
    username: cleanUsername,
    email: usernameToInternalEmail(cleanUsername),
    displayName: params.fullName.trim().slice(0, 120),
    position: (params.position || 'Colaborador').trim().slice(0, 80),
    area: (params.area || 'Operaciones').trim().slice(0, 80),
    role,
    estado,
    activo: estado === 'ACTIVO',
    mustChangePassword: true,
    permissions: sanitizePermissions(params.permissions, role),
    passwordSalt: creds.salt,
    passwordHash: creds.hash,
    passwordSource: 'USER_CHANGED',
    needsFirestoreSync: true,
    activationStatus: 'PENDIENTE_ACTIVACION_COMPLETA',
    failedAttempts: 0,
    createdAt: now,
    updatedAt: now,
  };

  // Mandatory end-to-end Firebase Auth + UID + Firestore sync & verification
  const syncResult = await synchronizeUserAccount({
    state,
    target: newUser,
    plaintextPassword: params.password,
  });

  state.users.push(newUser);
  appendSecurityAudit(state, {
    event: 'USUARIO_CREADO',
    username: newUser.username,
    actorUsername: params.actor.username,
    detail: `Usuario ${newUser.username} creado con rol ${newUser.role} (${newUser.estado}) · Activación=${syncResult.syncChecks.overallStatus}${syncResult.errorMessage ? ` · ${syncResult.errorMessage}` : ''}.`,
    ip: params.ip,
    success: syncResult.ok,
  });

  persistStore(state);
  return { ok: true, user: toPublicUser(newUser), syncResult };
}

export async function updateUserByAdmin(params: {
  actor: StoredAuthUser;
  targetUidOrId: string;
  fullName?: string;
  position?: string;
  area?: string;
  role?: ServerUserRole;
  estado?: AccountStatus;
  permissions?: Partial<UserPermissions>;
  ip: string;
}): Promise<
  | { ok: true; user: PublicUserDTO; syncResult: UserSynchronizationResult }
  | { ok: false; status: number; message: string }
> {
  const state = ensureStoreLoaded();
  const target = state.users.find(
    (u) => u.id === params.targetUidOrId || u.firebaseUid === params.targetUidOrId || u.username === params.targetUidOrId,
  );
  if (!target) {
    return { ok: false, status: 404, message: 'Usuario no encontrado.' };
  }

  if (target.username === 'ADMIN') {
    if (params.estado && params.estado !== 'ACTIVO') {
      return {
        ok: false,
        status: 400,
        message: 'La cuenta principal ADMIN no puede ser bloqueada ni desactivada.',
      };
    }
    if (params.role && params.role !== 'SUPER_ADMIN') {
      return {
        ok: false,
        status: 400,
        message: 'El rol de la cuenta principal ADMIN debe permanecer como SUPER_ADMIN.',
      };
    }
  }

  if (params.fullName !== undefined && params.fullName.trim()) {
    target.displayName = params.fullName.trim().slice(0, 120);
  }
  if (params.position !== undefined) {
    target.position = params.position.trim().slice(0, 80);
  }
  if (params.area !== undefined) {
    target.area = params.area.trim().slice(0, 80);
  }
  if (params.role !== undefined) {
    target.role = params.role;
  }
  if (params.estado !== undefined) {
    target.estado = params.estado;
    target.activo = params.estado === 'ACTIVO';
  }
  if (params.permissions !== undefined || params.role !== undefined) {
    target.permissions = sanitizePermissions(params.permissions || target.permissions, target.role);
  }
  target.updatedAt = new Date().toISOString();

  // Revoke active sessions immediately if user is disabled or blocked
  if (!target.activo || target.estado !== 'ACTIVO') {
    state.sessions = state.sessions.filter((s) => s.userId !== target.id);
  }

  // Mandatory synchronization & verification after any role, permission, or activation change
  const syncResult = await synchronizeUserAccount({ state, target });

  appendSecurityAudit(state, {
    event: 'USUARIO_ACTUALIZADO',
    username: target.username,
    actorUsername: params.actor.username,
    detail: `Ficha actualizada: rol=${target.role}, estado=${target.estado}, activación=${syncResult.syncChecks.overallStatus}.`,
    ip: params.ip,
    success: true,
  });

  persistStore(state);
  return { ok: true, user: toPublicUser(target), syncResult };
}

export async function resetUserPasswordByAdmin(params: {
  actor: StoredAuthUser;
  targetUidOrId: string;
  newPassword: string;
  requireChange?: boolean;
  ip: string;
}): Promise<
  | { ok: true; user: PublicUserDTO; syncResult: UserSynchronizationResult }
  | { ok: false; status: number; message: string }
> {
  const state = ensureStoreLoaded();
  const target = state.users.find(
    (u) => u.id === params.targetUidOrId || u.firebaseUid === params.targetUidOrId || u.username === params.targetUidOrId,
  );
  if (!target) {
    return { ok: false, status: 404, message: 'Usuario no encontrado.' };
  }
  if (!params.newPassword || params.newPassword.length < 6) {
    return {
      ok: false,
      status: 400,
      message: 'La nueva contraseña debe tener al menos 6 caracteres.',
    };
  }

  const creds = await hashPasswordArgon2id(params.newPassword);
  target.passwordSalt = creds.salt;
  target.passwordHash = creds.hash;
  target.passwordSource = 'USER_CHANGED';
  delete target.initialEnvFingerprint;
  target.mustChangePassword = params.requireChange !== false;
  target.failedAttempts = 0;
  target.lockedUntil = undefined;
  target.updatedAt = new Date().toISOString();

  target.firebasePasswordOutOfSync = true;
  // Revoke existing sessions on password reset
  state.sessions = state.sessions.filter((s) => s.userId !== target.id);

  // Sync Firebase Auth password (including non-colliding alias fallback if token is too old) and verify Firestore profile
  const fbUpdated = await syncFirebasePasswordWithRefreshToken(target, params.newPassword, state);
  const syncResult = await synchronizeUserAccount({
    state,
    target,
    plaintextPassword: fbUpdated ? undefined : params.newPassword,
  });

  appendSecurityAudit(state, {
    event: 'CONTRASENA_RESTABLECIDA',
    username: target.username,
    actorUsername: params.actor.username,
    detail: `Contraseña restablecida por ${params.actor.username} · Activación=${syncResult.syncChecks.overallStatus}.`,
    ip: params.ip,
    success: syncResult.ok,
  });

  persistStore(state);
  return { ok: true, user: toPublicUser(target), syncResult };
}

export function revokeUserSessionsByAdmin(params: {
  actor: StoredAuthUser;
  targetUidOrId: string;
  ip: string;
}): { ok: true; revokedCount: number } | { ok: false; status: number; message: string } {
  const state = ensureStoreLoaded();
  const target = state.users.find(
    (u) => u.id === params.targetUidOrId || u.firebaseUid === params.targetUidOrId || u.username === params.targetUidOrId,
  );
  if (!target) {
    return { ok: false, status: 404, message: 'Usuario no encontrado.' };
  }

  const before = state.sessions.length;
  state.sessions = state.sessions.filter((s) => s.userId !== target.id);
  const revokedCount = before - state.sessions.length;

  appendSecurityAudit(state, {
    event: 'SESIONES_REVOCADAS',
    username: target.username,
    actorUsername: params.actor.username,
    detail: `Se revocaron ${revokedCount} sesiones activas de ${target.username}.`,
    ip: params.ip,
    success: true,
  });

  persistStore(state);
  return { ok: true, revokedCount };
}

export function recordAccessAuditEvent(params: {
  actor: StoredAuthUser;
  event: string;
  detail: string;
  ip: string;
}): void {
  const state = ensureStoreLoaded();
  appendSecurityAudit(state, {
    event: params.event.slice(0, 60),
    username: params.actor.username,
    actorUsername: params.actor.username,
    detail: params.detail.slice(0, 320),
    ip: params.ip,
    success: true,
  });
  persistStore(state);
}

export function getFirebaseProjectInfo(): { projectId: string; firestoreDatabaseId: string } | null {
  const cfg = readFirebaseConfig();
  if (!cfg?.projectId || !cfg?.firestoreDatabaseId) return null;
  return { projectId: cfg.projectId, firestoreDatabaseId: cfg.firestoreDatabaseId };
}

export async function getAdminFirestoreTokenSafe(): Promise<string | null> {
  const state = ensureStoreLoaded();
  const token = await getAdminFirestoreToken(state);
  if (token) {
    persistStore(state);
  }
  return token;
}

export async function getFirebaseIdTokenForUser(user: StoredAuthUser): Promise<string | null> {
  const state = ensureStoreLoaded();
  const target = state.users.find((u) => u.id === user.id || u.firebaseUid === user.firebaseUid);
  if (target?.encryptedRefreshToken) {
    const refreshed = await exchangeRefreshTokenForIdToken(
      target.encryptedRefreshToken,
      state.encryptionKey,
    );
    if (refreshed) {
      target.encryptedRefreshToken = encryptToken(refreshed.refreshToken, state.encryptionKey);
      persistStore(state);
      return refreshed.idToken;
    }
  }
  return getAdminFirestoreTokenSafe();
}

export function getActiveFirebaseUsersSummary(): {
  uid: string;
  username: string;
  displayName: string;
  role: ServerUserRole;
  permissions: UserPermissions;
}[] {
  const state = ensureStoreLoaded();
  return state.users
    .filter((u) => u.activo && u.estado === 'ACTIVO')
    .map((u) => ({
      uid: u.firebaseUid || u.id,
      username: u.username,
      displayName: u.displayName,
      role: u.role,
      permissions: sanitizePermissions(u.permissions, u.role),
    }));
}

async function reconcileInitialFirebaseProfiles(state: AuthStoreState): Promise<void> {
  const adminUser = state.users.find((u) => u.username === 'ADMIN');
  const melissaUser = state.users.find((u) => u.username === 'MELISSA');

  let adminIdToken: string | null = null;
  if (adminUser && adminUser.activo && adminUser.estado === 'ACTIVO') {
    const adminEnvPass = process.env.ADMIN_INITIAL_PASSWORD || '';
    if (
      adminEnvPass &&
      !isPlaceholderSecret(adminEnvPass) &&
      adminEnvPass.length >= 6 &&
      (await verifyPasswordHash(adminEnvPass, adminUser.passwordSalt, adminUser.passwordHash)).valid
    ) {
      const fbAuth = await ensureFirebaseAuthAccount(adminUser, adminEnvPass, state);
      if (fbAuth) {
        adminIdToken = fbAuth.idToken;
        await writeUserDocToFirestore(adminUser, adminIdToken);
      }
    } else {
      adminIdToken = await getAdminFirestoreToken(state);
    }
  }

  if (melissaUser) {
    const melissaEnvPass = process.env.MELISSA_INITIAL_PASSWORD || '';
    if (
      melissaEnvPass &&
      !isPlaceholderSecret(melissaEnvPass) &&
      melissaEnvPass.length >= 6 &&
      (await verifyPasswordHash(melissaEnvPass, melissaUser.passwordSalt, melissaUser.passwordHash))
        .valid
    ) {
      await ensureFirebaseAuthAccount(melissaUser, melissaEnvPass, state);
    }
  }

  if (adminIdToken) {
    await hydrateUsersFromFirestoreDirectory(state, adminIdToken);
    await syncPendingUsersToFirestore(state, adminIdToken);
    await syncSessionTtlFromFirestore(adminIdToken);
  }
}

export function getAuthRuntimeSyncStatus(): {
  userCount: number;
  firestoreSyncedUsersCount: number;
  pendingSyncUsersCount: number;
  activeSessionsCount: number;
  sessionTtlMinutes: number;
  sessionTtlSource: 'ENV' | 'FIRESTORE' | 'DEFAULT';
} {
  const state = ensureStoreLoaded();
  const activeNow = Date.now();
  const activeSessions = state.sessions.filter((s) => s.expiresAt > activeNow);
  const activeUsers = state.users.filter((u) => u.activo && u.estado === 'ACTIVO');
  const synced = activeUsers.filter(
    (u) => Boolean(u.firebaseUid) && u.needsFirestoreSync === false,
  ).length;
  return {
    userCount: state.users.length,
    firestoreSyncedUsersCount: synced,
    pendingSyncUsersCount: Math.max(0, activeUsers.length - synced),
    activeSessionsCount: activeSessions.length,
    sessionTtlMinutes: state.sessionTtlMinutes,
    sessionTtlSource,
  };
}

async function inspectFirestoreUserDoc(
  uid: string | undefined,
  idToken: string | null,
): Promise<{ exists: boolean; role: string | null; activo: boolean | null }> {
  if (!uid || !idToken) {
    return { exists: false, role: null, activo: null };
  }
  const cfg = readFirebaseConfig();
  if (!cfg?.projectId || !cfg?.firestoreDatabaseId) {
    return { exists: false, role: null, activo: null };
  }
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/${cfg.firestoreDatabaseId}/documents/users/${encodeURIComponent(uid)}`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${idToken}` },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      return { exists: false, role: null, activo: null };
    }
    const json = (await res.json()) as {
      fields?: {
        role?: { stringValue?: string };
        activo?: { booleanValue?: boolean };
      };
    };
    return {
      exists: true,
      role: json.fields?.role?.stringValue ?? null,
      activo: typeof json.fields?.activo?.booleanValue === 'boolean' ? json.fields.activo.booleanValue : null,
    };
  } catch {
    return { exists: false, role: null, activo: null };
  }
}

function formatBoliviaTimestamp(now = new Date()): string {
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
  const hour = getPart('hour') === '24' ? '00' : getPart('hour');
  return `${getPart('day')}/${getPart('month')}/${getPart('year')} ${hour}:${getPart('minute')}:${getPart('second')} (America/La_Paz)`;
}

export function getEnvConfigStatusCurrent(): EnvConfigStatus {
  const state = ensureStoreLoaded();
  return getEnvConfigStatus(state.users);
}

async function diagnoseAccount(
  state: AuthStoreState,
  username: 'ADMIN' | 'MELISSA',
  expectedRole: 'SUPER_ADMIN' | 'USUARIO',
  envPassword: string,
  adminIdToken: string | null,
): Promise<AuthAccountDiagnostic> {
  const user = state.users.find((u) => normalizeUsername(u.username) === username);
  const issues: string[] = [];

  if (!user) {
    issues.push(
      `La cuenta ${username} aún no existe en el almacén de autenticación. Defina ${username}_INITIAL_PASSWORD en Secretos o créela desde Administración de Usuarios.`,
    );
    return {
      username,
      expectedRole,
      exists: false,
      status: username === 'ADMIN' ? 'ROJO' : 'AMARILLO',
      statusLabel: username === 'ADMIN' ? 'ERROR CRÍTICO' : 'PENDIENTE DE INICIALIZACIÓN',
      initializationStatus: 'Pendiente de inicialización',
      role: null,
      estado: null,
      activo: false,
      passwordHashReady: false,
      passwordSource: null,
      matchesEnvInitial: null,
      firebaseUidPresent: false,
      firestoreProfileExists: false,
      firestoreRole: null,
      firestoreActivo: null,
      permissionsValid: false,
      issues,
    };
  }

  let hasCriticalIssue = false;

  const passwordHashReady = Boolean(user.passwordHash && user.passwordHash.startsWith('$argon2'));
  if (!user.passwordHash) {
    hasCriticalIssue = true;
    issues.push('No existe hash de contraseña almacenado.');
  }

  let matchesEnvInitial: boolean | null = null;
  if (envPassword && !isPlaceholderSecret(envPassword) && envPassword.length >= 6) {
    const check = await verifyPasswordHash(envPassword, user.passwordSalt, user.passwordHash);
    matchesEnvInitial = check.valid;
    if (!check.valid && user.passwordSource === 'ENV_INITIAL' && !user.lastLoginAt) {
      issues.push(`La variable de entorno inicial no coincide con el hash almacenado para ${username}.`);
    }
  }

  if (user.role !== expectedRole) {
    hasCriticalIssue = true;
    issues.push(`Rol inesperado (${user.role}), se esperaba ${expectedRole}.`);
  }
  if (!user.activo || user.estado !== 'ACTIVO') {
    hasCriticalIssue = true;
    issues.push(`Cuenta inactiva o bloqueada (${user.estado}).`);
  }

  const perms = sanitizePermissions(user.permissions, user.role);
  const permissionsValid =
    expectedRole === 'SUPER_ADMIN'
      ? Boolean(perms.users && perms.dashboard && perms.inventoryWrite && perms.workersWrite)
      : Boolean(!perms.users && user.role === 'USUARIO');
  if (!permissionsValid) {
    hasCriticalIssue = true;
    issues.push('La matriz de permisos del rol presenta inconsistencias.');
  }

  const firebaseUidPresent = Boolean(user.firebaseUid);
  const firebaseAuthLinked = Boolean(
    user.firebaseUid && (user.encryptedRefreshToken || user.lastSyncChecks?.firebaseAuthLinked),
  );
  if (!firebaseUidPresent) {
    issues.push('Falta UID de Firebase Auth y vinculación de autenticación.');
  }

  const fsDoc = await inspectFirestoreUserDoc(user.firebaseUid, adminIdToken);
  if (adminIdToken && !fsDoc.exists) {
    issues.push('El perfil de usuario aún no existe en Firestore (users/{uid}).');
  } else if (fsDoc.exists && (fsDoc.role !== user.role || fsDoc.activo !== user.activo)) {
    issues.push('El perfil de Firestore difiere del rol/estado local.');
  }

  const syncChecks = buildUserSyncChecks(user, { firestoreVerified: fsDoc.exists && fsDoc.role === user.role && fsDoc.activo === user.activo });
  user.lastSyncChecks = syncChecks;
  user.activationStatus = syncChecks.overallStatus;

  const allVerified =
    passwordHashReady &&
    !hasCriticalIssue &&
    firebaseUidPresent &&
    firebaseAuthLinked &&
    fsDoc.exists &&
    issues.length === 0;

  const status: DiagnosticLevel = hasCriticalIssue ? 'ROJO' : allVerified ? 'VERDE' : 'AMARILLO';
  const statusLabel = hasCriticalIssue
    ? 'ERROR CRÍTICO'
    : allVerified
    ? 'ACTIVACIÓN COMPLETA'
    : 'PENDIENTE DE ACTIVACIÓN COMPLETA';

  const initializationStatus = allVerified
    ? 'Activación completa'
    : 'Pendiente de activación completa';

  return {
    username,
    expectedRole,
    exists: true,
    status,
    statusLabel,
    initializationStatus,
    role: user.role,
    estado: user.estado,
    activo: user.activo,
    passwordHashReady,
    passwordSource: user.passwordSource || null,
    matchesEnvInitial,
    firebaseUidPresent,
    firestoreProfileExists: fsDoc.exists,
    firestoreRole: fsDoc.role,
    firestoreActivo: fsDoc.activo,
    permissionsValid,
    issues,
  };
}

export function finalizeDiagnosticsReport(
  report: AdminAuthDiagnosticsReport,
  sstAi?: SstAiDiagnosticSummary,
): AdminAuthDiagnosticsReport {
  const next: AdminAuthDiagnosticsReport = {
    ...report,
    sstAi,
  };

  const hasCriticalFailure =
    !next.backendHealthy ||
    !next.sessionConfig.signingSelfTestOk ||
    next.firebaseConnectivity.status === 'ROJO' ||
    next.accounts.ADMIN.status === 'ROJO' ||
    next.accounts.MELISSA.status === 'ROJO' ||
    next.envStatus.invalidVars.length > 0 ||
    (next.envStatus.strictMode && !next.envStatus.allValid) ||
    next.sstAi?.status === 'ROJO';

  const hasObservations =
    !next.sessionConfig.usingEnvSessionSecret ||
    next.firebaseConnectivity.status === 'AMARILLO' ||
    next.accounts.ADMIN.status === 'AMARILLO' ||
    next.accounts.MELISSA.status === 'AMARILLO' ||
    !next.envStatus.allValid ||
    next.sstAi?.status === 'AMARILLO';

  if (hasCriticalFailure) {
    next.overallStatus = 'REQUIERE_ATENCION';
    next.overallLabel = 'REQUIERE ATENCIÓN';
    next.overallOk = false;
    next.summary = 'Se detectaron errores críticos que impiden el funcionamiento normal; revisa el detalle.';
  } else if (hasObservations) {
    next.overallStatus = 'OBSERVACIONES';
    next.overallLabel = 'SISTEMA OPERATIVO CON OBSERVACIONES';
    next.overallOk = false;
    next.summary =
      'Los componentes principales operan correctamente, pero existen configuraciones o inicializaciones pendientes.';
  } else {
    next.overallStatus = 'OPERATIVO';
    next.overallLabel = 'SISTEMA OPERATIVO';
    next.overallOk = true;
    next.summary = 'Todos los componentes de servidor, sesiones, Firebase, ADMIN, MELISSA y SST AI están verificados.';
  }

  return next;
}

export async function runAuthDiagnostics(
  sstAi?: SstAiDiagnosticSummary,
): Promise<AdminAuthDiagnosticsReport> {
  const state = ensureStoreLoaded();
  const envStatus = getEnvConfigStatus(state.users);

  // HMAC session cookie self-test in memory
  let signingSelfTestOk = false;
  try {
    const probeId = `diag_${crypto.randomBytes(6).toString('hex')}`;
    const signed = signSessionCookie(probeId);
    const dotIdx = signed.indexOf('.');
    const sig = dotIdx > 0 ? signed.slice(dotIdx + 1) : '';
    const secret = getEffectiveSessionSecret(state);
    const expected = crypto.createHmac('sha256', secret).update(probeId).digest('hex');
    signingSelfTestOk =
      sig.length === expected.length &&
      crypto.timingSafeEqual(Buffer.from(sig, 'utf8'), Buffer.from(expected, 'utf8'));
  } catch {
    signingSelfTestOk = false;
  }

  const fbCfg = readFirebaseConfig();
  const adminToken = await getAdminFirestoreToken(state);
  let firestoreReadable = false;
  let fbStatus: DiagnosticLevel = 'ROJO';
  let fbDetail = 'Archivo firebase-applet-config.json no encontrado.';
  if (fbCfg) {
    if (!adminToken) {
      fbStatus = 'AMARILLO';
      fbDetail = 'Configuración Firebase presente, pero sin token de sincronización de administrador aún.';
    } else {
      const adminUser = state.users.find((u) => normalizeUsername(u.username) === 'ADMIN');
      const probe = await inspectFirestoreUserDoc(adminUser?.firebaseUid, adminToken);
      firestoreReadable = probe.exists;
      fbStatus = probe.exists ? 'VERDE' : 'ROJO';
      fbDetail = probe.exists
        ? 'Conexión con Firebase Auth y Firestore verificada correctamente.'
        : 'Token obtenido, pero el documento de administrador no se pudo leer en Firestore.';
    }
  }

  const adminDiag = await diagnoseAccount(
    state,
    'ADMIN',
    'SUPER_ADMIN',
    process.env.ADMIN_INITIAL_PASSWORD || '',
    adminToken,
  );
  const melissaDiag = await diagnoseAccount(
    state,
    'MELISSA',
    'USUARIO',
    process.env.MELISSA_INITIAL_PASSWORD || '',
    adminToken,
  );

  persistStore(state);

  const now = new Date();
  const rawSessionSecret = (process.env.SESSION_SECRET || '').trim();
  const usingEnvSessionSecret = Boolean(
    rawSessionSecret.length >= 16 && !isPlaceholderSecret(rawSessionSecret),
  );

  const baseReport: AdminAuthDiagnosticsReport = {
    generatedAt: now.toISOString(),
    generatedAtBolivia: formatBoliviaTimestamp(now),
    backendHealthy: true,
    sessionConfig: {
      ttlMinutes: state.sessionTtlMinutes,
      signingSelfTestOk,
      usingEnvSessionSecret,
      secretStatusLabel: usingEnvSessionSecret ? 'CONFIGURADO' : 'RESPALDO_TEMPORAL',
    },
    firebaseConnectivity: {
      configPresent: Boolean(fbCfg),
      projectId: fbCfg?.projectId || null,
      adminTokenAvailable: Boolean(adminToken),
      firestoreReadable,
      status: fbStatus,
      detail: fbDetail,
    },
    envStatus,
    accounts: {
      ADMIN: adminDiag,
      MELISSA: melissaDiag,
    },
    overallStatus: 'OPERATIVO',
    overallLabel: 'SISTEMA OPERATIVO',
    overallOk: true,
    summary: '',
  };

  return finalizeDiagnosticsReport(baseReport, sstAi);
}

function createVerifiableAuthBackup(state: AuthStoreState, actorUsername: string): {
  backupId: string;
  createdAt: string;
  createdAtBolivia: string;
  sha256: string;
} {
  const backupsDir = path.join(DATA_DIR, 'backups');
  if (!fs.existsSync(backupsDir)) {
    fs.mkdirSync(backupsDir, { recursive: true });
  }
  const now = new Date();
  const backupId = makeId('bkp_auth');
  const createdAt = now.toISOString();
  const createdAtBolivia = formatBoliviaTimestamp(now);

  const sanitizedSnapshot = {
    sessionTtlMinutes: state.sessionTtlMinutes,
    userCount: state.users.length,
    users: state.users.map((u) => ({ ...u })),
    auditLogsCount: state.auditLogs.length,
  };
  const snapshotSerialized = JSON.stringify(sanitizedSnapshot);
  const sha256 = crypto.createHash('sha256').update(snapshotSerialized).digest('hex');

  const backupDoc = {
    backupId,
    createdAt,
    createdAtBolivia,
    actorUsername,
    sha256,
    storeSnapshot: sanitizedSnapshot,
  };

  const filePath = path.join(backupsDir, `${backupId}.json`);
  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(backupDoc, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);

  return { backupId, createdAt, createdAtBolivia, sha256 };
}

export async function diagnoseAndRepairAllUsers(
  actor: StoredAuthUser,
  ip: string,
  sstAi?: SstAiDiagnosticSummary,
): Promise<DiagnoseAndRepairResult> {
  const state = ensureStoreLoaded();

  // 1. Verifiable backup BEFORE touching any user sync fields (never touches inventory or plaintext passwords)
  const backup = createVerifiableAuthBackup(state, actor.username);

  // 2. Ensure env-configured accounts exist if missing (never overwrites user-changed passwords)
  await provisionInitialUsersFromEnv(state);

  // 2b. Pull any remote users from Firestore directory and reconcile duplicate active docs safely
  const preRepairAdminToken = await getAdminFirestoreToken(state);
  if (preRepairAdminToken) {
    await hydrateUsersFromFirestoreDirectory(state, preRepairAdminToken);
  }

  // 3. Order ADMIN/SUPER_ADMIN first so adminToken is fresh before repairing dependent accounts
  const orderedUsers = [...state.users].sort((a, b) => {
    const aAdmin = a.username === 'ADMIN' || a.role === 'SUPER_ADMIN' ? 0 : 1;
    const bAdmin = b.username === 'ADMIN' || b.role === 'SUPER_ADMIN' ? 0 : 1;
    return aAdmin - bAdmin;
  });

  const results: UserRepairItemResult[] = [];
  let usersRepaired = 0;

  for (const user of orderedUsers) {
    const wasCompleteBefore =
      user.activationStatus === 'ACTIVACION_COMPLETA' &&
      user.lastSyncChecks?.firestoreSynced === true &&
      Boolean(user.firebaseUid);

    let matchingEnvPassword: string | undefined;
    if (normalizeUsername(user.username) === 'ADMIN') {
      const envPass = process.env.ADMIN_INITIAL_PASSWORD || '';
      if (envPass && !isPlaceholderSecret(envPass) && envPass.length >= 6) {
        const check = await verifyPasswordHash(envPass, user.passwordSalt, user.passwordHash);
        if (check.valid) matchingEnvPassword = envPass;
      }
    } else if (normalizeUsername(user.username) === 'MELISSA') {
      const envPass = process.env.MELISSA_INITIAL_PASSWORD || '';
      if (envPass && !isPlaceholderSecret(envPass) && envPass.length >= 6) {
        const check = await verifyPasswordHash(envPass, user.passwordSalt, user.passwordHash);
        if (check.valid) matchingEnvPassword = envPass;
      }
    }

    const syncRes = await synchronizeUserAccount({
      state,
      target: user,
      plaintextPassword: matchingEnvPassword,
    });

    const isCompleteNow = syncRes.syncChecks.overallStatus === 'ACTIVACION_COMPLETA';
    const repaired = !wasCompleteBefore && isCompleteNow;
    if (repaired) {
      usersRepaired += 1;
    }

    let detail: string;
    if (isCompleteNow) {
      detail = repaired
        ? 'Sincronización reparada y verificada en Firebase Auth y Firestore.'
        : 'Activación completa y perfil Firestore verificado.';
    } else if (!user.activo || user.estado !== 'ACTIVO') {
      detail = `Cuenta en estado ${user.estado}; inicio de sesión deshabilitado.`;
    } else {
      detail =
        syncRes.errorMessage ||
        syncRes.syncChecks.lastErrorMessage ||
        'Pendiente de activación completa.';
    }

    results.push({
      uid: user.firebaseUid || user.id,
      username: user.username,
      displayName: user.displayName,
      role: user.role,
      estado: user.estado,
      activationStatus: syncRes.syncChecks.overallStatus,
      repaired,
      syncChecks: syncRes.syncChecks,
      detail,
    });
  }

  // Safely mark stale duplicate active Firestore docs as INACTIVO (never delete canonical doc)
  const postRepairAdminToken = await getAdminFirestoreToken(state);
  let duplicateDocsDeactivated = 0;
  if (postRepairAdminToken) {
    const allRemoteDocs = await fetchAllFirestoreUserDocs(postRepairAdminToken);
    const canonicalUidByUsername = new Map<string, string>();
    for (const u of state.users) {
      if (u.firebaseUid && u.activo && u.estado === 'ACTIVO') {
        canonicalUidByUsername.set(normalizeUsername(u.username), u.firebaseUid);
      }
    }
    for (const remoteDoc of allRemoteDocs) {
      if (!remoteDoc.activo || remoteDoc.estado !== 'ACTIVO') continue;
      const canonicalUid = canonicalUidByUsername.get(remoteDoc.username);
      if (canonicalUid && canonicalUid !== remoteDoc.uid && remoteDoc.username !== 'ADMIN') {
        await deactivatePreviousFirestoreUserDoc(remoteDoc.uid, postRepairAdminToken);
        duplicateDocsDeactivated += 1;
      }
    }
    if (duplicateDocsDeactivated > 0) {
      await hydrateUsersFromFirestoreDirectory(state, postRepairAdminToken);
    }
  }

  const usersComplete = results.filter((r) => r.activationStatus === 'ACTIVACION_COMPLETA').length;
  const usersPending = results.length - usersComplete;

  appendSecurityAudit(state, {
    event: 'DIAGNOSTICO_REPARACION_USUARIOS',
    username: actor.username,
    actorUsername: actor.username,
    detail: `Auditoría y reparación ejecutada (respaldo=${backup.backupId}): ${results.length} revisados, ${usersComplete} completos, ${usersPending} pendientes, ${usersRepaired} reparados${duplicateDocsDeactivated ? `, ${duplicateDocsDeactivated} perfiles duplicados depurados` : ''}.`,
    ip,
    success: true,
  });

  persistStore(state);
  const report = await runAuthDiagnostics(sstAi);

  return {
    ok: usersPending === 0,
    backupId: backup.backupId,
    backupCreatedAt: backup.createdAt,
    backupCreatedAtBolivia: backup.createdAtBolivia,
    backupSha256: backup.sha256,
    usersChecked: results.length,
    usersComplete,
    usersPending,
    usersRepaired,
    results,
    report,
  };
}

export async function reconcileAuthProfilesByAdmin(
  actor: StoredAuthUser,
  ip: string,
  sstAi?: SstAiDiagnosticSummary,
): Promise<{ reconciled: boolean; report: AdminAuthDiagnosticsReport }> {
  const repairResult = await diagnoseAndRepairAllUsers(actor, ip, sstAi);
  return { reconciled: true, report: repairResult.report };
}

export function getAdminBootstrapStatus(): {
  needsAdminBootstrap: boolean;
  envAdminConfigured: boolean;
} {
  const state = ensureStoreLoaded();
  const adminEnvPass = process.env.ADMIN_INITIAL_PASSWORD || '';
  const envAdminConfigured = Boolean(
    adminEnvPass.trim() && !isPlaceholderSecret(adminEnvPass) && adminEnvPass.length >= 6,
  );
  const adminExists = state.users.some((u) => normalizeUsername(u.username) === 'ADMIN');
  return {
    needsAdminBootstrap: !envAdminConfigured && !adminExists,
    envAdminConfigured,
  };
}

export async function claimInitialAdminAccount(params: {
  password: string;
  ip: string;
  userAgent: string;
}): Promise<
  | {
      ok: true;
      user: PublicUserDTO;
      sessionCookie: string;
      firebaseSynced: boolean;
      firebaseError?: string;
    }
  | { ok: false; status: number; message: string }
> {
  const state = ensureStoreLoaded();
  const status = getAdminBootstrapStatus();
  if (!status.needsAdminBootstrap) {
    return {
      ok: false,
      status: 403,
      message:
        'La cuenta ADMIN ya fue inicializada o está controlada por ADMIN_INITIAL_PASSWORD en el entorno.',
    };
  }

  const pwd = typeof params.password === 'string' ? params.password : '';
  if (!pwd || pwd.length < 6 || isPlaceholderSecret(pwd)) {
    return {
      ok: false,
      status: 400,
      message: 'La contraseña inicial de administrador debe tener al menos 6 caracteres válidos.',
    };
  }

  const nowDate = new Date();
  const nowIso = nowDate.toISOString();
  const nowMs = nowDate.getTime();
  const creds = await hashPasswordArgon2id(pwd);

  const adminUser: StoredAuthUser = {
    id: 'usr_admin_principal',
    username: 'ADMIN',
    email: usernameToInternalEmail('ADMIN'),
    displayName: 'Administrador Principal',
    position: 'Administrador del Sistema',
    area: 'Seguridad y Salud en el Trabajo',
    role: 'SUPER_ADMIN',
    estado: 'ACTIVO',
    activo: true,
    mustChangePassword: false,
    permissions: { ...SUPER_ADMIN_PERMISSIONS },
    passwordSalt: creds.salt,
    passwordHash: creds.hash,
    passwordSource: 'BOOTSTRAP_CLAIMED',
    needsFirestoreSync: true,
    failedAttempts: 0,
    createdAt: nowIso,
    updatedAt: nowIso,
    lastLoginAt: nowIso,
  };

  let firebaseSynced = false;
  let firebaseError: string | undefined;

  const fbAuthDetailed = await ensureFirebaseAuthAccountDetailed(adminUser, pwd, state);
  if (!fbAuthDetailed.ok) {
    if (fbAuthDetailed.errorCode === 'EMAIL_EXISTS') {
      return {
        ok: false,
        status: 409,
        message:
          'La cuenta ADMIN ya existe en Firebase Authentication con otra contraseña. Regresa a "Iniciar sesión" e ingresa con tu usuario ADMIN y su contraseña actual.',
      };
    }
    firebaseError =
      fbAuthDetailed.message ||
      'No se pudo sincronizar la clave con Firebase Auth.';
  } else {
    firebaseSynced = await writeUserDocToFirestore(adminUser, fbAuthDetailed.idToken);
    await hydrateUsersFromFirestoreDirectory(state, fbAuthDetailed.idToken);
  }

  adminUser.lastSyncChecks = buildUserSyncChecks(adminUser, {
    firestoreVerified: firebaseSynced,
  });
  state.users.push(adminUser);

  const sessionId = crypto.randomBytes(24).toString('hex');
  const ttlMs = state.sessionTtlMinutes * 60 * 1000;
  state.sessions.push({
    id: sessionId,
    userId: adminUser.id,
    username: adminUser.username,
    createdAt: nowMs,
    expiresAt: nowMs + ttlMs,
    lastSeenAt: nowMs,
    ip: params.ip || '127.0.0.1',
    userAgent: (params.userAgent || '').slice(0, 180),
  });

  appendSecurityAudit(state, {
    event: 'BOOTSTRAP_ADMIN_INICIAL',
    username: 'ADMIN',
    actorUsername: 'ADMIN',
    detail: `Cuenta ADMIN (SUPER_ADMIN) activada mediante configuración inicial única (FirebaseSync=${firebaseSynced}).`,
    ip: params.ip || '127.0.0.1',
    success: true,
  });

  persistStore(state);

  return {
    ok: true,
    user: toPublicUser(adminUser),
    sessionCookie: signSessionCookie(sessionId),
    firebaseSynced,
    firebaseError,
  };
}

let localAuthReadyPromise: Promise<void> | null = null;

export function validateAuthBootstrapEnvironment(): void {
  const state = ensureStoreLoaded();
  const initialStatus = getEnvConfigStatus(state.users);
  if (initialStatus.strictMode && !initialStatus.allValid) {
    const missingDesc = initialStatus.missingVars.length
      ? `Faltantes: ${initialStatus.missingVars.join(', ')}. `
      : '';
    const invalidDesc = initialStatus.invalidVars.length
      ? `Inválidas: ${initialStatus.invalidVars.join(', ')}.`
      : '';
    throw new Error(
      `Configuración de entorno insegura en modo estricto. ${missingDesc}${invalidDesc} Defina estas variables en el administrador de secretos.`,
    );
  }
}

export async function waitForAuthReady(): Promise<void> {
  if (localAuthReadyPromise) {
    await localAuthReadyPromise;
  }
}

export async function initializeAuthSubsystem(): Promise<void> {
  validateAuthBootstrapEnvironment();
  const state = ensureStoreLoaded();

  const runLocal = async () => {
    await provisionInitialUsersFromEnv(state);
    persistStore(state);
    const postStatus = getEnvConfigStatus(state.users);
    if (!postStatus.allValid) {
      const pending = [...postStatus.missingVars, ...postStatus.invalidVars];
      console.warn(
        `[SST DATASTOCK] Variables pendientes de configurar en Secretos del entorno: ${pending.join(', ')}`,
      );
    }
  };

  localAuthReadyPromise = runLocal();
  await localAuthReadyPromise;

  // Reconcile remote Firebase Auth & Firestore profiles asynchronously without blocking health checks
  void reconcileInitialFirebaseProfiles(state)
    .then(() => {
      persistStore(state);
    })
    .catch(() => undefined);
}
