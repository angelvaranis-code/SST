import {
  getActiveFirebaseUsersSummary,
  getAdminFirestoreTokenSafe,
  hasServerUserPermission,
} from './authService.ts';
import { getAiConfig, hydrateAiConfigFromFirestore } from './aiConfigStore.ts';
import {
  commitFirestoreUpsert,
  getBoliviaNowParts,
  listFirestoreCollection,
  makeServerId,
} from './firestoreRest.ts';
import { hydratePushSubscriptionsFromFirestore, sendWebPushToUser } from './pushService.ts';

interface ProductDoc {
  id: string;
  code: string;
  sku?: string;
  name: string;
  supplierName?: string;
  unit: string;
  stock: number;
  minStock: number;
  minStockConfigured?: boolean;
  active?: boolean;
}

interface MovementDoc {
  id: string;
  productId: string;
  movementDate?: string;
}

interface StockAlertDoc {
  id: string;
  productId: string;
  productName: string;
  productCode: string;
  supplierName?: string;
  currentStock: number;
  minStock: number;
  alertType: 'STOCK_BAJO' | 'AGOTADO' | 'SIN_UMBRAL';
  status: 'ACTIVA' | 'ATENDIDA' | 'RESUELTA';
  lastMovementDate?: string;
  detectedAtIso: string;
  resolvedAtIso?: string;
  notifiedUids?: string[];
}

interface PendingTaskDoc {
  id: string;
  title: string;
  taskType: string;
  responsibleUid: string;
  responsibleName: string;
  area?: string;
  scheduledDate: string;
  scheduledTime: string;
  scheduledAtIso: string;
  priority: string;
  status: 'PENDIENTE' | 'PROGRAMADO' | 'EN_PROCESO' | 'COMPLETADO' | 'VENCIDO' | 'CANCELADO';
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
}

interface ReminderDoc {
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
}

let isWorkerRunning = false;
let lastStockCheckAtMs = 0;
let lastAutomationCycleAtIso: string | null = null;
let lastAutomationError: string | null = null;
let lastRemindersRunAtIso: string | null = null;
let pushHydratedFromFirestore = false;

export function getAutomationRuntimeStatus(): {
  isRunning: boolean;
  lastCycleAtIso: string | null;
  lastStockCheckAtIso: string | null;
  lastRemindersRunAtIso: string | null;
  lastError: string | null;
} {
  return {
    isRunning: isWorkerRunning,
    lastCycleAtIso: lastAutomationCycleAtIso,
    lastStockCheckAtIso: lastStockCheckAtMs ? new Date(lastStockCheckAtMs).toISOString() : null,
    lastRemindersRunAtIso,
    lastError: lastAutomationError,
  };
}

function formatOffsetHuman(offsetCode: string): string {
  switch (offsetCode) {
    case '1_DIA_ANTES':
      return 'Falta 1 día';
    case '12_HORAS_ANTES':
      return 'Faltan 12 horas';
    case '3_HORAS_ANTES':
      return 'Faltan 3 horas';
    case '1_HORA_ANTES':
      return 'Falta 1 hora';
    case '30_MIN_ANTES':
      return 'Faltan 30 minutos';
    case 'A_LA_HORA':
      return 'Es la hora programada';
    default:
      return 'Recordatorio programado';
  }
}

function pickAlertRecipients(notifyRoles: string[]): { uid: string; username: string }[] {
  const users = getActiveFirebaseUsersSummary();
  const roleSet = new Set(notifyRoles);
  const matching = users.filter((u) => {
    const canSee =
      u.role === 'SUPER_ADMIN' ||
      u.role === 'ADMINISTRADOR' ||
      Boolean(u.permissions.inventoryRead) ||
      Boolean(u.permissions.dashboard);
    return canSee && (roleSet.size === 0 || roleSet.has(u.role));
  });
  if (matching.length > 0) {
    return matching.map((u) => ({ uid: u.uid, username: u.username }));
  }
  return users
    .filter((u) => u.role === 'SUPER_ADMIN' || u.role === 'ADMINISTRADOR')
    .map((u) => ({ uid: u.uid, username: u.username }));
}

export async function evaluateStockAlertsAndNotify(params?: {
  token?: string | null;
  force?: boolean;
}): Promise<{
  evaluated: number;
  lowCount: number;
  outCount: number;
  unconfiguredCount: number;
  notificationsSent: number;
  shortageAlertsSent: number;
}> {
  const cfg = getAiConfig();
  if (!cfg.stockAlertsEnabled && !params?.force) {
    return {
      evaluated: 0,
      lowCount: 0,
      outCount: 0,
      unconfiguredCount: 0,
      notificationsSent: 0,
      shortageAlertsSent: 0,
    };
  }

  const token = params?.token || (await getAdminFirestoreTokenSafe());
  if (!token) {
    return {
      evaluated: 0,
      lowCount: 0,
      outCount: 0,
      unconfiguredCount: 0,
      notificationsSent: 0,
      shortageAlertsSent: 0,
    };
  }

  const [products, existingAlerts, movements, pendingTasks] = await Promise.all([
    listFirestoreCollection<ProductDoc>('products', token, 500),
    listFirestoreCollection<StockAlertDoc>('stockAlerts', token, 500),
    listFirestoreCollection<MovementDoc>('movements', token, 500),
    listFirestoreCollection<PendingTaskDoc>('pendingTasks', token, 500),
  ]);

  const alertByProductId = new Map<string, StockAlertDoc>();
  for (const al of existingAlerts) {
    alertByProductId.set(al.productId || al.id, al);
  }
  const productById = new Map<string, ProductDoc>();
  for (const p of products) {
    productById.set(p.id, p);
  }

  const lastMovByProduct = new Map<string, string>();
  for (const m of movements) {
    if (!m.productId || !m.movementDate) continue;
    const prev = lastMovByProduct.get(m.productId);
    if (!prev || m.movementDate > prev) {
      lastMovByProduct.set(m.productId, m.movementDate);
    }
  }

  const recipients = pickAlertRecipients(cfg.notifyRoles);
  const nowParts = getBoliviaNowParts();
  let lowCount = 0;
  let outCount = 0;
  let unconfiguredCount = 0;
  let notificationsSent = 0;

  for (const prod of products) {
    if (prod.active === false) continue;

    const stock = Number(prod.stock || 0);
    const minStock = Number(prod.minStock || 0);
    const hasThreshold = minStock > 0 || Boolean(prod.minStockConfigured);
    const prevAlert = alertByProductId.get(prod.id);

    let desiredAlertType: 'AGOTADO' | 'STOCK_BAJO' | 'SIN_UMBRAL' | null = null;
    if (stock <= 0) {
      desiredAlertType = 'AGOTADO';
      outCount += 1;
    } else if (!hasThreshold) {
      desiredAlertType = 'SIN_UMBRAL';
      unconfiguredCount += 1;
    } else if (stock <= minStock) {
      desiredAlertType = 'STOCK_BAJO';
      lowCount += 1;
    }

    const lastMovDate = lastMovByProduct.get(prod.id);

    if (!desiredAlertType) {
      if (prevAlert && prevAlert.status !== 'RESUELTA') {
        await commitFirestoreUpsert({
          collectionName: 'stockAlerts',
          docId: prod.id,
          idToken: token,
          preserveCreatedAt: true,
          data: {
            id: prod.id,
            productId: prod.id,
            productName: prod.name.slice(0, 120),
            productCode: (prod.sku || prod.code).slice(0, 40),
            supplierName: prod.supplierName ? prod.supplierName.slice(0, 120) : undefined,
            currentStock: stock,
            minStock,
            alertType: prevAlert.alertType,
            status: 'RESUELTA',
            lastMovementDate: lastMovDate,
            detectedAtIso: prevAlert.detectedAtIso || nowParts.utcIso,
            resolvedAtIso: nowParts.utcIso,
            notifiedUids: [],
          },
        });
      }
      continue;
    }

    const wasResolved = !prevAlert || prevAlert.status === 'RESUELTA';
    const escalated =
      Boolean(prevAlert) &&
      prevAlert?.status !== 'RESUELTA' &&
      ((prevAlert?.alertType === 'STOCK_BAJO' && desiredAlertType === 'AGOTADO') ||
        (prevAlert?.alertType === 'SIN_UMBRAL' &&
          (desiredAlertType === 'STOCK_BAJO' || desiredAlertType === 'AGOTADO')));

    const shouldNotify =
      desiredAlertType !== 'SIN_UMBRAL' && (wasResolved || escalated);

    const existingNotified = wasResolved || escalated ? [] : prevAlert?.notifiedUids || [];
    const nextNotifiedSet = new Set(existingNotified);

    if (shouldNotify) {
      const isUrgent = desiredAlertType === 'AGOTADO';
      const title = isUrgent
        ? `Producto agotado: ${prod.name}`
        : `Stock bajo: ${prod.name}`;
      const message = isUrgent
        ? `PRODUCTO AGOTADO: ${prod.name} (${prod.sku || prod.code}) llegó a 0 ${prod.unit}. Requiere reposición inmediata.`
        : `STOCK BAJO: ${prod.name} (${prod.sku || prod.code}) tiene solamente ${stock} ${prod.unit} disponibles (mínimo ${minStock} ${prod.unit}).`;

      for (const rec of recipients) {
        if (nextNotifiedSet.has(rec.uid)) continue;
        nextNotifiedSet.add(rec.uid);

        const notifId = makeServerId('ntf');
        const created = await commitFirestoreUpsert({
          collectionName: 'notifications',
          docId: notifId,
          idToken: token,
          data: {
            id: notifId,
            targetUid: rec.uid,
            type: isUrgent ? 'PRODUCTO_AGOTADO' : 'STOCK_BAJO',
            title: title.slice(0, 160),
            message: message.slice(0, 500),
            severity: isUrgent ? 'URGENT' : 'WARNING',
            relatedType: 'PRODUCT',
            relatedId: prod.id,
            isRead: false,
            archived: false,
            createdAtIso: nowParts.utcIso,
          },
        });
        if (created) notificationsSent += 1;

        await sendWebPushToUser(rec.uid, {
          title,
          body: message,
          url: `/?view=inventory&productId=${encodeURIComponent(prod.id)}`,
          tag: `stock_${desiredAlertType}_${prod.id}`,
          severity: isUrgent ? 'URGENT' : 'WARNING',
        });
      }
    }

    const alertChanged =
      !prevAlert ||
      prevAlert.status === 'RESUELTA' ||
      prevAlert.alertType !== desiredAlertType ||
      prevAlert.currentStock !== stock ||
      prevAlert.minStock !== minStock;

    if (alertChanged) {
      await commitFirestoreUpsert({
        collectionName: 'stockAlerts',
        docId: prod.id,
        idToken: token,
        preserveCreatedAt: Boolean(prevAlert),
        data: {
          id: prod.id,
          productId: prod.id,
          productName: prod.name.slice(0, 120),
          productCode: (prod.sku || prod.code).slice(0, 40),
          supplierName: prod.supplierName ? prod.supplierName.slice(0, 120) : undefined,
          currentStock: stock,
          minStock,
          alertType: desiredAlertType,
          status: wasResolved || escalated ? 'ACTIVA' : prevAlert?.status || 'ACTIVA',
          lastMovementDate: lastMovDate,
          detectedAtIso: wasResolved ? nowParts.utcIso : prevAlert?.detectedAtIso || nowParts.utcIso,
          notifiedUids: Array.from(nextNotifiedSet).slice(0, 50),
        },
      });
    }
  }

  // Check scheduled deliveries whose required quantities exceed current available stock
  let shortageAlertsSent = 0;
  const activeDeliveryTasks = pendingTasks.filter(
    (t) =>
      (t.status === 'PENDIENTE' || t.status === 'PROGRAMADO' || t.status === 'EN_PROCESO' || t.status === 'VENCIDO') &&
      (t.taskType === 'ENTREGA_PRODUCTOS' || t.taskType === 'DOTACION_PERSONAL') &&
      Boolean(t.productId) &&
      Number(t.pendingQuantity || 0) > 0,
  );

  const totalScheduledByProduct = new Map<string, number>();
  for (const t of activeDeliveryTasks) {
    if (!t.productId) continue;
    totalScheduledByProduct.set(
      t.productId,
      (totalScheduledByProduct.get(t.productId) || 0) + Number(t.pendingQuantity || 0),
    );
  }

  for (const task of activeDeliveryTasks) {
    if (!task.productId) continue;
    const prod = productById.get(task.productId);
    if (!prod || prod.active === false) continue;

    const currentStock = Number(prod.stock || 0);
    const taskQty = Number(task.pendingQuantity || 0);
    const totalCommitted = totalScheduledByProduct.get(task.productId) || taskQty;
    if (currentStock >= taskQty && currentStock >= totalCommitted) continue;

    const taskShortage = currentStock < taskQty;
    const title = taskShortage
      ? `Stock insuficiente para entrega: ${prod.name}`
      : `Demanda programada supera stock: ${prod.name}`;
    const message = taskShortage
      ? `La entrega programada "${task.title}" (${task.scheduledDate} ${task.scheduledTime}) requiere ${taskQty} ${prod.unit}, pero solo hay ${currentStock} ${prod.unit} disponibles.`
      : `Las entregas programadas activas de ${prod.name} suman ${totalCommitted} ${prod.unit} y superan el stock actual (${currentStock} ${prod.unit}).`;

    const targets = new Map<string, string>();
    if (task.responsibleUid) targets.set(task.responsibleUid, task.responsibleName || 'Responsable');
    for (const r of recipients) targets.set(r.uid, r.username);

    for (const [targetUid] of targets) {
      const notifId = `ntf_short_${task.id}_${targetUid.slice(0, 8)}_${currentStock}_${totalCommitted}`.slice(
        0,
        128,
      );
      const created = await commitFirestoreUpsert({
        collectionName: 'notifications',
        docId: notifId,
        idToken: token,
        preserveCreatedAt: true,
        data: {
          id: notifId,
          targetUid,
          type: 'ENTREGA_PENDIENTE',
          title: title.slice(0, 160),
          message: message.slice(0, 500),
          severity: 'URGENT',
          relatedType: 'PENDING_TASK',
          relatedId: task.id,
          isRead: false,
          archived: false,
          createdAtIso: nowParts.utcIso,
        },
      });
      if (created) {
        shortageAlertsSent += 1;
        await sendWebPushToUser(targetUid, {
          title,
          body: message,
          url: `/?view=pending&taskId=${encodeURIComponent(task.id)}`,
          tag: `shortage_${task.id}`,
          severity: 'URGENT',
        });
      }
    }
  }

  lastStockCheckAtMs = Date.now();
  return {
    evaluated: products.filter((p) => p.active !== false).length,
    lowCount,
    outCount,
    unconfiguredCount,
    notificationsSent,
    shortageAlertsSent,
  };
}

export async function processDueRemindersAndOverdueTasks(params?: {
  token?: string | null;
  force?: boolean;
}): Promise<{
  overdueMarked: number;
  remindersDispatched: number;
  remindersFailed: number;
}> {
  const cfg = getAiConfig();
  if (!cfg.remindersEnabled && !params?.force) {
    return { overdueMarked: 0, remindersDispatched: 0, remindersFailed: 0 };
  }

  const token = params?.token || (await getAdminFirestoreTokenSafe());
  if (!token) {
    return { overdueMarked: 0, remindersDispatched: 0, remindersFailed: 0 };
  }

  const [tasks, reminders] = await Promise.all([
    listFirestoreCollection<PendingTaskDoc>('pendingTasks', token, 500),
    listFirestoreCollection<ReminderDoc>('reminders', token, 500),
  ]);

  const nowParts = getBoliviaNowParts();
  const nowMs = nowParts.nowMs;
  const taskById = new Map<string, PendingTaskDoc>();
  for (const t of tasks) {
    taskById.set(t.id, t);
  }

  let overdueMarked = 0;
  let remindersDispatched = 0;
  let remindersFailed = 0;

  // 1. Mark overdue active tasks as VENCIDO and notify responsible user idempotently
  for (const task of tasks) {
    if (task.status !== 'PENDIENTE' && task.status !== 'PROGRAMADO' && task.status !== 'EN_PROCESO') continue;
    const dueMs = new Date(task.scheduledAtIso).getTime();
    if (Number.isNaN(dueMs) || dueMs > nowMs) continue;

    const updated = await commitFirestoreUpsert({
      collectionName: 'pendingTasks',
      docId: task.id,
      idToken: token,
      preserveCreatedAt: true,
      data: {
        ...task,
        status: 'VENCIDO',
      },
    });
    if (!updated) continue;
    overdueMarked += 1;
    task.status = 'VENCIDO';

    const notifId = `ntf_overdue_${task.id}`.slice(0, 128);
    const title = `Pendiente vencido: ${task.title}`;
    const message = `Programado para ${task.scheduledDate} ${task.scheduledTime} (${task.responsibleName}).`;

    await commitFirestoreUpsert({
      collectionName: 'notifications',
      docId: notifId,
      idToken: token,
      preserveCreatedAt: true,
      data: {
        id: notifId,
        targetUid: task.responsibleUid,
        type: 'ENTREGA_VENCIDA',
        title: title.slice(0, 160),
        message: message.slice(0, 500),
        severity: 'URGENT',
        relatedType: 'PENDING_TASK',
        relatedId: task.id,
        isRead: false,
        archived: false,
        createdAtIso: nowParts.utcIso,
      },
    });

    await sendWebPushToUser(task.responsibleUid, {
      title,
      body: message,
      url: `/?view=pending&taskId=${encodeURIComponent(task.id)}`,
      tag: `overdue_${task.id}`,
      severity: 'URGENT',
    });
  }

  // 2. Dispatch scheduled reminders whose scheduledForIso <= nowMs
  for (const rem of reminders) {
    const canRetry = rem.status === 'FALLIDO' && (rem.attempts || 0) < 3;
    if (rem.status !== 'PROGRAMADO' && !canRetry) continue;

    const linkedTask = taskById.get(rem.taskId);
    if (
      linkedTask &&
      (linkedTask.status === 'COMPLETADO' || linkedTask.status === 'CANCELADO')
    ) {
      await commitFirestoreUpsert({
        collectionName: 'reminders',
        docId: rem.id,
        idToken: token,
        preserveCreatedAt: true,
        data: {
          ...rem,
          status: 'CANCELADO',
        },
      });
      continue;
    }

    const triggerMs = new Date(rem.scheduledForIso).getTime();
    if (Number.isNaN(triggerMs) || triggerMs > nowMs) continue;

    const notifId = `ntf_rem_${rem.id}`.slice(0, 128);
    const title = `Recordatorio: ${rem.taskTitle}`;
    const prefix = formatOffsetHuman(rem.offsetCode);
    const scheduleDesc = linkedTask
      ? `${linkedTask.scheduledDate} ${linkedTask.scheduledTime}`
      : 'horario programado';
    const message = `${prefix} · ${rem.taskTitle} (${scheduleDesc}).`;

    try {
      const okNotif = await commitFirestoreUpsert({
        collectionName: 'notifications',
        docId: notifId,
        idToken: token,
        preserveCreatedAt: true,
        data: {
          id: notifId,
          targetUid: rem.targetUid,
          type: 'RECORDATORIO_PROXIMO',
          title: title.slice(0, 160),
          message: message.slice(0, 500),
          severity:
            rem.offsetCode === 'A_LA_HORA' || rem.offsetCode === '30_MIN_ANTES'
              ? 'URGENT'
              : 'WARNING',
          relatedType: 'PENDING_TASK',
          relatedId: rem.taskId,
          isRead: false,
          archived: false,
          createdAtIso: nowParts.utcIso,
        },
      });

      await sendWebPushToUser(rem.targetUid, {
        title,
        body: message,
        url: `/?view=pending&taskId=${encodeURIComponent(rem.taskId)}`,
        tag: `rem_${rem.id}`,
        severity: 'WARNING',
      });

      if (okNotif) {
        await commitFirestoreUpsert({
          collectionName: 'reminders',
          docId: rem.id,
          idToken: token,
          preserveCreatedAt: true,
          data: {
            ...rem,
            status: 'ENVIADO',
            attempts: (rem.attempts || 0) + 1,
            sentAtIso: nowParts.utcIso,
          },
        });
        remindersDispatched += 1;
      } else {
        throw new Error('No se pudo persistir la notificación del recordatorio.');
      }
    } catch (err) {
      const nextAttempts = (rem.attempts || 0) + 1;
      await commitFirestoreUpsert({
        collectionName: 'reminders',
        docId: rem.id,
        idToken: token,
        preserveCreatedAt: true,
        data: {
          ...rem,
          status: nextAttempts >= 3 ? 'FALLIDO' : 'PROGRAMADO',
          attempts: nextAttempts,
          lastError: err instanceof Error ? err.message.slice(0, 220) : 'Error de envío',
        },
      });
      remindersFailed += 1;
    }
  }

  lastRemindersRunAtIso = new Date().toISOString();
  return { overdueMarked, remindersDispatched, remindersFailed };
}

export async function runAutomationCycle(): Promise<void> {
  if (isWorkerRunning) return;
  isWorkerRunning = true;
  try {
    const token = await getAdminFirestoreTokenSafe();
    if (!token) return;

    await hydrateAiConfigFromFirestore(token);
    if (!pushHydratedFromFirestore) {
      await hydratePushSubscriptionsFromFirestore(token);
      pushHydratedFromFirestore = true;
    }

    const cfg = getAiConfig();
    if (cfg.remindersEnabled) {
      await processDueRemindersAndOverdueTasks({ token });
    }

    const intervalMs = Math.max(1, cfg.alertCheckIntervalMinutes) * 60 * 1000;
    if (cfg.stockAlertsEnabled && Date.now() - lastStockCheckAtMs >= intervalMs) {
      await evaluateStockAlertsAndNotify({ token });
    }
    lastAutomationCycleAtIso = new Date().toISOString();
    lastAutomationError = null;
  } catch (err) {
    lastAutomationError = err instanceof Error ? err.message : String(err);
    console.warn('[SST DATASTOCK] Error en ciclo automático:', lastAutomationError);
  } finally {
    isWorkerRunning = false;
  }
}

let startupTimer: ReturnType<typeof setTimeout> | null = null;
let schedulerTimer: ReturnType<typeof setInterval> | null = null;

export function startAutomationScheduler(): void {
  if (schedulerTimer) return;
  // Initial delayed run 8s after boot, then every 60s
  startupTimer = setTimeout(() => {
    startupTimer = null;
    runAutomationCycle().catch(() => undefined);
  }, 8000);
  startupTimer.unref?.();
  schedulerTimer = setInterval(() => {
    runAutomationCycle().catch(() => undefined);
  }, 60_000);
  schedulerTimer.unref?.();
}

export function stopAutomationScheduler(): void {
  if (startupTimer) {
    clearTimeout(startupTimer);
    startupTimer = null;
  }
  if (schedulerTimer) {
    clearInterval(schedulerTimer);
    schedulerTimer = null;
  }
}

export function canUserTriggerAutomation(user: Parameters<typeof hasServerUserPermission>[0]): boolean {
  return Boolean(user && user.activo && user.estado === 'ACTIVO');
}
