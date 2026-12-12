export type UserRole =
  | 'SUPER_ADMIN'
  | 'USUARIO'
  | 'ADMINISTRADOR'
  | 'ENCARGADO'
  | 'CONSULTA'
  | 'PENDIENTE';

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

export interface UserAccount {
  uid: string;
  username?: string;
  email: string;
  displayName: string;
  position?: string;
  area?: string;
  estado?: AccountStatus;
  photoURL?: string;
  role: UserRole;
  activo: boolean;
  mustChangePassword?: boolean;
  permissions?: UserPermissions;
  activationStatus?: UserActivationStatus;
  syncChecks?: UserSyncChecks;
  lastLoginAt?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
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

export function isAdminAccount(user: UserAccount | null | undefined): boolean {
  if (!user || !user.activo) return false;
  return user.role === 'SUPER_ADMIN' || user.role === 'ADMINISTRADOR';
}

export function hasUserPermission(
  user: UserAccount | null | undefined,
  perm: keyof UserPermissions,
): boolean {
  if (!user || !user.activo) return false;
  if (isAdminAccount(user)) return true;
  if (user.permissions) {
    if ((perm === 'aiAssistant' || perm === 'pendingTasks') && user.permissions[perm] === undefined) {
      return true;
    }
    return Boolean(user.permissions[perm]);
  }
  if (user.role === 'ENCARGADO') {
    return perm !== 'users' && perm !== 'backups';
  }
  if (user.role === 'CONSULTA' || user.role === 'USUARIO') {
    return (
      perm === 'dashboard' ||
      perm === 'inventoryRead' ||
      perm === 'workersRead' ||
      perm === 'historyRead' ||
      perm === 'reports' ||
      perm === 'aiAssistant' ||
      perm === 'pendingTasks'
    );
  }
  return false;
}

export interface Category {
  id: string;
  name: string;
  description?: string;
  isDefault: boolean;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Supplier {
  id: string;
  name: string;
  normalizedName: string;
  contact?: string;
  active: boolean;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Product {
  id: string;
  code: string;
  sku?: string;
  name: string;
  category: string;
  subcategory?: string;
  supplierId?: string;
  supplierName?: string;
  brand?: string;
  model?: string;
  color?: string;
  presentation?: string;
  description?: string;
  unit: string;
  integerOnly: boolean;
  stock: number;
  minStock: number;
  minStockConfigured?: boolean;
  targetStock?: number;
  avgDailyConsumption?: number;
  leadTimeDays?: number;
  location?: string;
  rackNumber?: string;
  sectorArea?: string;
  observations?: string;
  photoDataUrl?: string;
  active: boolean;
  createdBy: string;
  createdByName: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type WorkerStatus = 'ACTIVO' | 'INACTIVO';

export interface Worker {
  id: string;
  code: string;
  fullName: string;
  documentId?: string;
  position: string;
  area: string;
  department?: string;
  site?: string;
  photoDataUrl?: string;
  hireDate: string;
  status: WorkerStatus;
  observations?: string;
  totalDeliveries: number;
  totalUnitsDelivered: number;
  lastDeliveryDate?: string;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type MovementType =
  | 'INGRESO'
  | 'EGRESO'
  | 'AJUSTE'
  | 'DEVOLUCION'
  | 'DOTACION'
  | 'TRANSFERENCIA'
  | 'DOTACION_NUEVA'
  | 'REPOSICION_DESGASTE'
  | 'AJUSTE_AUTORIZADO'
  | 'ANULACION_AUTORIZADA';

export type MovementStatus = 'CONFIRMADO' | 'ANULADO';

export type ReceiptDocumentType =
  | 'FACTURA'
  | 'RECIBO'
  | 'NOTA_ENTREGA'
  | 'DOCUMENTO_RECEPCION'
  | 'OTRO_RESPALDO';

export type IntakeOperationSubtype = 'NUEVO_INGRESO' | 'REPOSICION_STOCK';
export type IntakeDraftStatus = 'BORRADOR' | 'CONFIRMADO';

export const RECEIPT_DOCUMENT_TYPE_OPTIONS: {
  value: ReceiptDocumentType;
  label: string;
}[] = [
  { value: 'FACTURA', label: 'Factura' },
  { value: 'RECIBO', label: 'Recibo' },
  { value: 'NOTA_ENTREGA', label: 'Nota de entrega' },
  { value: 'DOCUMENTO_RECEPCION', label: 'Documento de recepción' },
  { value: 'OTRO_RESPALDO', label: 'Otro respaldo autorizado' },
];

export interface Movement {
  id: string;
  movementNumber: string;
  receiptNumber?: string;
  type: MovementType;
  operationSubtype?: IntakeOperationSubtype;
  productId: string;
  productCode: string;
  productName: string;
  productUnit: string;
  productDescription?: string;
  productModel?: string;
  productColor?: string;
  quantity: number;
  previousStock: number;
  newStock: number;
  workerId?: string;
  workerCode?: string;
  workerName?: string;
  workerArea?: string;
  reason?: string;
  supplier?: string;
  invoiceRef?: string;
  documentType?: ReceiptDocumentType;
  documentNumber?: string;
  documentDate?: string;
  documentNoNumber?: boolean;
  location?: string;
  rackNumber?: string;
  sectorArea?: string;
  hasEvidence?: boolean;
  receiptPdfFilename?: string;
  operationId?: string;
  observations?: string;
  deliveryId?: string;
  actaNumber?: string;
  status: MovementStatus;
  responsibleUid: string;
  responsibleName: string;
  responsibleEmail: string;
  movementDate: string;
  createdAt?: unknown;
}

export type DeliveryType =
  | 'DOTACION_NUEVA'
  | 'REPOSICION_DESGASTE'
  | 'REPOSICION_DANO'
  | 'REPOSICION_PERDIDA'
  | 'ENTREGA_EXTRAORDINARIA'
  | 'OTRO';

export type OldPhotoStatus = 'DISPONIBLE' | 'NO_DISPONIBLE' | 'NO_APLICA';
export type PdfStatus = 'GENERADO' | 'PENDIENTE' | 'ERROR';

export interface Delivery {
  id: string;
  actaNumber: string;
  movementId: string;
  productId: string;
  productCode: string;
  productName: string;
  productCategory: string;
  productUnit: string;
  quantity: number;
  previousStock: number;
  newStock: number;
  workerId: string;
  workerCode: string;
  workerName: string;
  workerDocumentId?: string;
  workerPosition: string;
  workerArea: string;
  workerDepartment?: string;
  workerSite?: string;
  deliveryType: DeliveryType;
  productStatus?: string;
  internalDocNumber?: string;
  workerConformity?: boolean;
  verificationCode?: string;
  wearReason?: string;
  previousDeliveryId?: string;
  previousDeliveryDate?: string;
  previousDeliveryQty?: number;
  elapsedTimeLabel?: string;
  observations?: string;
  oldProductPhotoStatus: OldPhotoStatus;
  oldProductPhotoUnavailableReason?: string;
  pdfStatus: PdfStatus;
  pdfFilename: string;
  responsibleUid: string;
  responsibleName: string;
  responsibleEmail: string;
  deliveredAtIso: string;
  createdAt?: unknown;
}

export interface DeliveryEvidence {
  deliveryId: string;
  productPhotoDataUrl: string;
  receiverPhotoDataUrl: string;
  oldProductPhotoDataUrl?: string;
  uploadedByUid: string;
  createdAt?: unknown;
}

export interface IntakeEvidence {
  movementId: string;
  photoDataUrl?: string;
  productPhotoDataUrl?: string;
  documentPhotoDataUrl?: string;
  documentType?: ReceiptDocumentType;
  documentNumber?: string;
  documentDate?: string;
  uploadedByUid: string;
  createdAt?: unknown;
}

export interface IntakeDraftPayload {
  mode: 'NEW_PRODUCT' | 'EXISTING_PRODUCT';
  productId?: string;
  productSku?: string;
  productName?: string;
  category?: string;
  customCategory?: string;
  subcategory?: string;
  brand?: string;
  model?: string;
  color?: string;
  presentation?: string;
  description?: string;
  unit?: string;
  quantity?: string;
  minStock?: string;
  minStockConfigured?: boolean;
  targetStock?: string;
  avgDailyConsumption?: string;
  leadTimeDays?: string;
  location?: string;
  rackNumber?: string;
  sectorArea?: string;
  supplier?: string;
  documentType?: ReceiptDocumentType;
  documentNumber?: string;
  documentNoNumber?: boolean;
  documentDate?: string;
  entryDate?: string;
  observations?: string;
  productPhotoDataUrl?: string;
  documentPhotoDataUrl?: string;
}

export interface IntakeDraft {
  id: string;
  operationSubtype: IntakeOperationSubtype;
  status: IntakeDraftStatus;
  productId?: string;
  title: string;
  payload: IntakeDraftPayload;
  createdByUid: string;
  createdByName: string;
  updatedAtIso: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AuditLog {
  id: string;
  action: string;
  detail: string;
  targetId?: string;
  actorUid: string;
  actorEmail: string;
  actorName: string;
  createdAt?: unknown;
}

export type PendingTaskType =
  | 'ENTREGA_PRODUCTOS'
  | 'DOTACION_PERSONAL'
  | 'RECEPCION_MATERIALES'
  | 'REPOSICION_INVENTARIO'
  | 'COMPRA_PENDIENTE'
  | 'VERIFICACION_STOCK'
  | 'SOLICITUD_INTERNA'
  | 'INSPECCION'
  | 'ACTIVIDAD_ADMINISTRATIVA'
  | 'OTRO';

export type PendingTaskPriority = 'BAJA' | 'MEDIA' | 'ALTA' | 'URGENTE';
export type PendingTaskStatus =
  | 'PENDIENTE'
  | 'PROGRAMADO'
  | 'EN_PROCESO'
  | 'COMPLETADO'
  | 'VENCIDO'
  | 'CANCELADO';

export interface PendingTask {
  id: string;
  title: string;
  description?: string;
  taskType: PendingTaskType;
  responsibleUid: string;
  responsibleName: string;
  area?: string;
  scheduledDate: string;
  scheduledTime: string;
  scheduledAtIso: string;
  priority: PendingTaskPriority;
  status: PendingTaskStatus;
  productId?: string;
  productName?: string;
  productCode?: string;
  workerId?: string;
  workerName?: string;
  pendingQuantity?: number;
  observations?: string;
  reminderOffsets?: string[];
  completedAtIso?: string;
  createdBy: string;
  createdByName: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ReminderRecord {
  id: string;
  taskId: string;
  taskTitle: string;
  targetUid: string;
  targetName: string;
  offsetCode: string;
  scheduledForIso: string;
  status: 'PROGRAMADO' | 'ENVIADO' | 'FALLIDO' | 'CANCELADO';
  channel: 'IN_APP' | 'PUSH_Y_IN_APP';
  attempts: number;
  sentAtIso?: string;
  lastError?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type StockAlertType = 'STOCK_BAJO' | 'AGOTADO' | 'SIN_UMBRAL';
export type StockAlertStatus = 'ACTIVA' | 'ATENDIDA' | 'RESUELTA';

export interface StockAlert {
  id: string;
  productId: string;
  productName: string;
  productCode: string;
  supplierName?: string;
  currentStock: number;
  minStock: number;
  alertType: StockAlertType;
  status: StockAlertStatus;
  lastMovementDate?: string;
  detectedAtIso: string;
  resolvedAtIso?: string;
  notifiedUids?: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type AppNotificationType =
  | 'STOCK_BAJO'
  | 'PRODUCTO_AGOTADO'
  | 'ENTREGA_PENDIENTE'
  | 'ENTREGA_VENCIDA'
  | 'RECORDATORIO_PROXIMO'
  | 'SOLICITUD_REPOSICION'
  | 'PENDIENTE_COMPLETADO'
  | 'MOVIMIENTO_RELEVANTE';

export interface AppNotification {
  id: string;
  targetUid: string;
  type: AppNotificationType;
  title: string;
  message: string;
  severity: 'INFO' | 'WARNING' | 'URGENT';
  relatedType?: 'PRODUCT' | 'PENDING_TASK' | 'DELIVERY' | 'MOVEMENT' | 'REPORT';
  relatedId?: string;
  isRead: boolean;
  archived: boolean;
  readAtIso?: string;
  createdAtIso: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AiConfig {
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
  notifyRoles?: string[];
  updatedBy: string;
  updatedAt?: unknown;
}

export interface AiActionRef {
  kind: 'PRODUCT' | 'WORKER' | 'DELIVERY_PDF' | 'PENDING_TASK' | 'REPORTS' | 'INVENTORY';
  label: string;
  targetId?: string;
}

export type SstAiMicStatus =
  | 'INACTIVO'
  | 'ESCUCHANDO_WAKE'
  | 'ESCUCHANDO_COMANDO'
  | 'PROCESANDO'
  | 'HABLANDO'
  | 'SIN_PERMISO'
  | 'NO_COMPATIBLE'
  | 'ERROR_CONEXION';

export interface SstAiVoiceSettings {
  micEnabled: boolean;
  ttsEnabled: boolean;
  speechVolume: number;
  speechRate: number;
  voiceURI: string;
  language: 'es-BO' | 'es-ES' | 'es-419';
  wakeWordEnabled: boolean;
  realtimeTranscript: boolean;
  listeningMode: 'WAKE_WORD' | 'PUSH_TO_TALK';
  backgroundAlertsPush: boolean;
}

export interface PendingTaskDraft {
  title: string;
  description?: string;
  taskType: PendingTaskType;
  scheduledDate: string;
  scheduledTime: string;
  priority: PendingTaskPriority;
  productId?: string;
  productName?: string;
  productCode?: string;
  workerId?: string;
  workerName?: string;
  area?: string;
  pendingQuantity?: number;
  reminderOffsets: string[];
  observations?: string;
}

export interface AiChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestampIso: string;
  toolsUsed?: string[];
  actions?: AiActionRef[];
  pendingDraft?: PendingTaskDraft | null;
  draftStatus?: 'PENDING_CONFIRMATION' | 'CONFIRMED' | 'CANCELLED';
  fallbackUsed?: boolean;
}

export interface AiLogEntry {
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

export type ViewId =
  | 'dashboard'
  | 'sst_ai'
  | 'pending'
  | 'inventory'
  | 'workers'
  | 'delivery'
  | 'history'
  | 'reports'
  | 'backups'
  | 'users'
  | 'sync_center';

export type TimePeriodFilter = 'today' | '7d' | '30d' | 'month' | 'year';

export type ToastVariant = 'success' | 'warning' | 'error' | 'info';

export interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  variant: ToastVariant;
}

export const DEFAULT_CATEGORIES: { name: string; description: string }[] = [
  { name: 'Uniformes', description: 'Camisas, pantalones, overoles y vestuario corporativo' },
  { name: 'Calzado', description: 'Botas de seguridad, calzado dieléctrico y puntera reforzada' },
  { name: 'Equipos de protección personal', description: 'Arneses, chalecos, líneas de vida y EPP generales' },
  { name: 'Cascos', description: 'Cascos de seguridad industrial y accesorios de sujeción' },
  { name: 'Guantes', description: 'Guantes anticorte, dieléctricos, nitrilo y carnaza' },
  { name: 'Protección auditiva', description: 'Tapones auditivos y orejeras de copa' },
  { name: 'Protección visual', description: 'Gafas de seguridad, monogafas y caretas faciales' },
  { name: 'Herramientas', description: 'Herramientas manuales y de inspección asignadas' },
  { name: 'Equipos', description: 'Radios, detectores, linternas y equipamiento técnico' },
  { name: 'Otros', description: 'Otros insumos y dotaciones autorizadas' },
];

export const PRODUCT_UNITS: { label: string; integerOnly: boolean }[] = [
  { label: 'Unidades', integerOnly: true },
  { label: 'Pares', integerOnly: true },
  { label: 'Juegos', integerOnly: true },
  { label: 'Kits', integerOnly: true },
  { label: 'Cajas', integerOnly: true },
  { label: 'Metros', integerOnly: false },
  { label: 'Litros', integerOnly: false },
  { label: 'Kilogramos', integerOnly: false },
];

export const DELIVERY_REASON_OPTIONS: {
  value: DeliveryType;
  label: string;
  description: string;
  requiresOldItemEvidence: boolean;
}[] = [
  {
    value: 'DOTACION_NUEVA',
    label: 'Dotación nueva',
    description: 'Primera asignación o entrega oficial nueva al trabajador.',
    requiresOldItemEvidence: false,
  },
  {
    value: 'REPOSICION_DESGASTE',
    label: 'Reposición por desgaste',
    description: 'Reemplazo por deterioro normal o cumplimiento de vida útil.',
    requiresOldItemEvidence: true,
  },
  {
    value: 'REPOSICION_DANO',
    label: 'Reposición por daño',
    description: 'Reemplazo por rotura, falla accidental o daño operativo.',
    requiresOldItemEvidence: true,
  },
  {
    value: 'REPOSICION_PERDIDA',
    label: 'Reposición por pérdida',
    description: 'Reemplazo autorizado ante extravío reportado del elemento.',
    requiresOldItemEvidence: false,
  },
  {
    value: 'ENTREGA_EXTRAORDINARIA',
    label: 'Entrega extraordinaria',
    description: 'Asignación especial por tarea temporal, visita o contingencia.',
    requiresOldItemEvidence: false,
  },
  {
    value: 'OTRO',
    label: 'Otro',
    description: 'Otro motivo justificado en observaciones y respaldo interno.',
    requiresOldItemEvidence: false,
  },
];

export interface BoliviaServerTime {
  utcIso: string;
  boliviaIso: string;
  dateIso: string;
  dateDisplay: string;
  time24: string;
  timeShort: string;
  year: number;
  timezone: 'America/La_Paz';
  offset: '-04:00';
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
  level?: DiagnosticLevel;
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
  status?: DiagnosticLevel;
  statusLabel?: string;
  initializationStatus?: string;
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
  generatedAtBolivia?: string;
  backendHealthy: boolean;
  sessionConfig: {
    ttlMinutes: number;
    signingSelfTestOk: boolean;
    usingEnvSessionSecret: boolean;
    secretStatusLabel?: 'CONFIGURADO' | 'RESPALDO_TEMPORAL';
  };
  firebaseConnectivity: {
    configPresent: boolean;
    projectId: string | null;
    adminTokenAvailable: boolean;
    firestoreReadable: boolean;
    status?: DiagnosticLevel;
    detail: string;
  };
  envStatus: EnvConfigStatus;
  accounts: {
    ADMIN: AuthAccountDiagnostic;
    MELISSA: AuthAccountDiagnostic;
  };
  sstAi?: SstAiDiagnosticSummary;
  overallStatus?: 'OPERATIVO' | 'OBSERVACIONES' | 'REQUIERE_ATENCION';
  overallLabel?: string;
  overallOk: boolean;
  summary: string;
}

export interface UserSynchronizationResult {
  ok: boolean;
  failedStage?: string;
  errorMessage?: string;
  syncChecks: UserSyncChecks;
}

export interface UserRepairItemResult {
  uid: string;
  username: string;
  displayName: string;
  role: UserRole;
  estado: AccountStatus;
  activationStatus: UserActivationStatus;
  repaired: boolean;
  syncChecks: UserSyncChecks;
  detail: string;
}

export interface DiagnoseAndRepairResponse {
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
export type GlobalSyncStatus =
  | 'CONECTADO_SINCRONIZADO'
  | 'SINCRONIZANDO'
  | 'SIN_INTERNET'
  | 'CAMBIOS_PENDIENTES'
  | 'ERROR_SINCRONIZACION';

export interface CollectionSyncState {
  key: string;
  label: string;
  docCount: number;
  pendingWritesCount: number;
  fromCache: boolean;
  hasPendingWrites: boolean;
  status: 'SINCRONIZADO' | 'CACHE_LOCAL' | 'PENDIENTE' | 'SINCRONIZANDO' | 'ERROR';
  lastUpdateAtIso: string | null;
  lastServerConfirmAtIso: string | null;
  lastError: string | null;
}

export interface SyncErrorLogItem {
  id: string;
  collectionKey: string;
  collectionLabel: string;
  message: string;
  code?: string;
  atIso: string;
}

export interface ServerSyncHealthPayload {
  ok: boolean;
  appVersion: string;
  serverStartedAtIso: string;
  serverTime: BoliviaServerTime;
  firebase: {
    projectId: string | null;
    firestoreDatabaseId: string | null;
    adminTokenAvailable: boolean;
  };
  auth: {
    userCount: number;
    firestoreSyncedUsersCount: number;
    pendingSyncUsersCount: number;
    activeSessionsCount: number;
    sessionTtlMinutes: number;
    sessionTtlSource: 'ENV' | 'FIRESTORE' | 'DEFAULT';
  };
  aiConfig: {
    source: 'FIRESTORE' | 'LOCAL_CACHE' | 'DEFAULT';
    lastSyncedAtIso: string | null;
    model: string;
    enabled: boolean;
  };
  automation: {
    isRunning: boolean;
    lastCycleAtIso: string | null;
    lastStockCheckAtIso: string | null;
    lastRemindersRunAtIso: string | null;
    lastError: string | null;
  };
  push: {
    totalSubscriptions: number;
    vapidFromEnv: boolean;
  };
}

