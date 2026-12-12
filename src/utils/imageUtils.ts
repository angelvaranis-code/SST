export async function compressImageFile(file: File, maxDim = 760, quality = 0.74): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('No se pudo leer el archivo de imagen.'));
    reader.readAsDataURL(file);
  });
  return compressDataUrl(dataUrl, maxDim, quality);
}

export async function compressDataUrl(
  sourceUrl: string,
  maxDim = 760,
  quality = 0.74,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        if (width >= height) {
          height = Math.round((height * maxDim) / width);
          width = maxDim;
        } else {
          width = Math.round((width * maxDim) / height);
          height = maxDim;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, width);
      canvas.height = Math.max(1, height);
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('No se pudo inicializar el procesador de imágenes.'));
        return;
      }
      ctx.fillStyle = '#30343B';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

      let currentQuality = quality;
      let result = canvas.toDataURL('image/jpeg', currentQuality);
      while (result.length > 265000 && currentQuality > 0.35) {
        currentQuality -= 0.08;
        result = canvas.toDataURL('image/jpeg', currentQuality);
      }
      if (result.length > 275000) {
        const smallCanvas = document.createElement('canvas');
        smallCanvas.width = Math.round(canvas.width * 0.7);
        smallCanvas.height = Math.round(canvas.height * 0.7);
        const sCtx = smallCanvas.getContext('2d');
        if (sCtx) {
          sCtx.drawImage(canvas, 0, 0, smallCanvas.width, smallCanvas.height);
          result = smallCanvas.toDataURL('image/jpeg', 0.65);
        }
      }
      resolve(result);
    };
    img.onerror = () => reject(new Error('No se pudo procesar la fotografía seleccionada.'));
    img.src = sourceUrl;
  });
}

export type StockHealthStatus = 'DISPONIBLE' | 'STOCK_BAJO' | 'AGOTADO' | 'SIN_UMBRAL';

export function getProductStatus(
  stock: number,
  minStock: number,
  minStockConfigured?: boolean,
): StockHealthStatus {
  if (stock <= 0) return 'AGOTADO';
  if (minStock <= 0 && !minStockConfigured) return 'SIN_UMBRAL';
  if (minStock > 0 && stock <= minStock) return 'STOCK_BAJO';
  return 'DISPONIBLE';
}

export function formatDateEs(isoOrDate: string | Date): string {
  const date = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(date.getTime())) return String(isoOrDate);
  return date.toLocaleDateString('es-BO', {
    timeZone: 'America/La_Paz',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

export function formatBoliviaDateIso(isoOrDate: string | Date = new Date()): string {
  const date = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(date.getTime())) return new Date().toISOString().slice(0, 10);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/La_Paz',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const getPart = (t: string) => parts.find((p) => p.type === t)?.value || '00';
  return `${getPart('year')}-${getPart('month')}-${getPart('day')}`;
}

export function formatTimeEs(isoOrDate: string | Date): string {
  const date = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('es-BO', {
    timeZone: 'America/La_Paz',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function formatDateTimeEs(isoOrDate: string | Date): string {
  return `${formatDateEs(isoOrDate)} · ${formatTimeEs(isoOrDate)}`;
}

export function computeElapsedTimeLabel(previousIso: string, currentIso: string): string {
  const prev = new Date(previousIso).getTime();
  const curr = new Date(currentIso).getTime();
  if (Number.isNaN(prev) || Number.isNaN(curr) || curr < prev) {
    return 'Reciente';
  }
  const diffMs = curr - prev;
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  if (diffDays === 0) {
    const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
    if (diffHours === 0) {
      const diffMins = Math.max(1, Math.floor(diffMs / (1000 * 60)));
      return `${diffMins} ${diffMins === 1 ? 'minuto' : 'minutos'}`;
    }
    return `${diffHours} ${diffHours === 1 ? 'hora' : 'horas'}`;
  }
  if (diffDays < 30) {
    return `${diffDays} ${diffDays === 1 ? 'día' : 'días'}`;
  }
  const months = Math.floor(diffDays / 30);
  const remDays = diffDays % 30;
  if (months < 12) {
    return remDays > 0
      ? `${months} ${months === 1 ? 'mes' : 'meses'} y ${remDays} días`
      : `${months} ${months === 1 ? 'mes' : 'meses'}`;
  }
  const years = Math.floor(months / 12);
  const remMonths = months % 12;
  return remMonths > 0
    ? `${years} ${years === 1 ? 'año' : 'años'} y ${remMonths} ${remMonths === 1 ? 'mes' : 'meses'}`
    : `${years} ${years === 1 ? 'año' : 'años'}`;
}

export function sanitizeIdSegment(input: string): string {
  return input
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
}

export function sanitizeFilenameSegment(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
}

export function normalizeCompareText(input: string | undefined): string {
  return (input || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

export function maskDocumentId(docId: string | undefined, canViewFull: boolean): string {
  if (!docId || !docId.trim()) return 'No registrado';
  if (canViewFull) return docId;
  const clean = docId.trim();
  if (clean.length <= 4) return '****';
  return `${'*'.repeat(Math.min(6, clean.length - 3))}${clean.slice(-3)} (Restringido)`;
}

export function formatMovementTypeLabel(type: string): string {
  switch (type) {
    case 'INGRESO':
      return 'Ingreso';
    case 'EGRESO':
      return 'Egreso';
    case 'AJUSTE':
      return 'Ajuste';
    case 'DEVOLUCION':
      return 'Devolución';
    case 'DOTACION':
      return 'Dotación';
    case 'TRANSFERENCIA':
      return 'Transferencia';
    case 'DOTACION_NUEVA':
      return 'Dotación nueva';
    case 'REPOSICION_DESGASTE':
      return 'Reposición por desgaste';
    case 'AJUSTE_AUTORIZADO':
      return 'Ajuste autorizado';
    case 'ANULACION_AUTORIZADA':
      return 'Anulación autorizada';
    default:
      return type;
  }
}

export function formatDeliveryReasonLabel(type: string): string {
  switch (type) {
    case 'DOTACION_NUEVA':
      return 'Dotación nueva';
    case 'REPOSICION_DESGASTE':
      return 'Reposición por desgaste';
    case 'REPOSICION_DANO':
      return 'Reposición por daño';
    case 'REPOSICION_PERDIDA':
      return 'Reposición por pérdida';
    case 'ENTREGA_EXTRAORDINARIA':
      return 'Entrega extraordinaria';
    case 'OTRO':
      return 'Otro';
    default:
      return type;
  }
}

export function formatReceiptDocumentTypeLabel(docType?: string): string {
  switch (docType) {
    case 'FACTURA':
      return 'Factura';
    case 'RECIBO':
      return 'Recibo';
    case 'NOTA_ENTREGA':
      return 'Nota de entrega';
    case 'DOCUMENTO_RECEPCION':
      return 'Documento de recepción';
    case 'OTRO_RESPALDO':
      return 'Otro respaldo autorizado';
    default:
      return docType || 'No especificado';
  }
}

export function buildReceiptPdfFilename(
  operationSubtype: 'NUEVO_INGRESO' | 'REPOSICION_STOCK' | undefined,
  receiptNumber?: string,
  movementNumber?: string,
): string {
  const raw = receiptNumber || movementNumber || '000001';
  const digitsOnly = raw.replace(/[^0-9]/g, '') || '000001';
  const prefix =
    operationSubtype === 'REPOSICION_STOCK'
      ? 'SST_DATASTOCK_REPOSICION'
      : 'SST_DATASTOCK_INGRESO';
  return `${prefix}_${digitsOnly}.pdf`;
}

export async function measureDataUrlDimensions(
  dataUrl: string,
): Promise<{ width: number; height: number } | null> {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return null;
  if (typeof Image === 'undefined') return null;
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        resolve({ width: img.naturalWidth, height: img.naturalHeight });
      } else {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

export function fitAspectBox(
  naturalW: number,
  naturalH: number,
  maxW: number,
  maxH: number,
): { w: number; h: number; offsetX: number; offsetY: number } {
  if (naturalW <= 0 || naturalH <= 0) {
    return { w: maxW, h: maxH, offsetX: 0, offsetY: 0 };
  }
  const scale = Math.min(maxW / naturalW, maxH / naturalH);
  const w = Number((naturalW * scale).toFixed(2));
  const h = Number((naturalH * scale).toFixed(2));
  const offsetX = Number(((maxW - w) / 2).toFixed(2));
  const offsetY = Number(((maxH - h) / 2).toFixed(2));
  return { w, h, offsetX, offsetY };
}

export const PENDING_TASK_TYPE_OPTIONS: { value: string; label: string }[] = [
  { value: 'ENTREGA_PRODUCTOS', label: 'Entrega de productos' },
  { value: 'DOTACION_PERSONAL', label: 'Dotación de personal' },
  { value: 'RECEPCION_MATERIALES', label: 'Recepción de materiales' },
  { value: 'REPOSICION_INVENTARIO', label: 'Reposición de inventario' },
  { value: 'COMPRA_PENDIENTE', label: 'Compra pendiente' },
  { value: 'VERIFICACION_STOCK', label: 'Verificación de stock' },
  { value: 'SOLICITUD_INTERNA', label: 'Solicitud interna' },
  { value: 'INSPECCION', label: 'Inspección' },
  { value: 'ACTIVIDAD_ADMINISTRATIVA', label: 'Actividad administrativa' },
  { value: 'OTRO', label: 'Otro' },
];

export const REMINDER_OFFSET_OPTIONS: { code: string; label: string }[] = [
  { code: '1_DIA_ANTES', label: '1 día antes' },
  { code: '12_HORAS_ANTES', label: '12 horas antes' },
  { code: '3_HORAS_ANTES', label: '3 horas antes' },
  { code: '1_HORA_ANTES', label: '1 hora antes' },
  { code: '30_MIN_ANTES', label: '30 minutos antes' },
  { code: 'A_LA_HORA', label: 'A la hora programada' },
];

export function getPendingTypeLabel(type: string): string {
  return PENDING_TASK_TYPE_OPTIONS.find((o) => o.value === type)?.label || type;
}

export function getPendingStatusLabel(status: string): string {
  switch (status) {
    case 'PENDIENTE':
      return 'Pendiente';
    case 'PROGRAMADO':
      return 'Programado';
    case 'EN_PROCESO':
      return 'En proceso';
    case 'COMPLETADO':
      return 'Completado';
    case 'VENCIDO':
      return 'Vencido';
    case 'CANCELADO':
      return 'Cancelado';
    default:
      return status;
  }
}

export function getReminderOffsetLabel(code: string): string {
  const found = REMINDER_OFFSET_OPTIONS.find((o) => o.code === code);
  if (found) return found.label;
  if (code.startsWith('CUSTOM_MIN_')) {
    const mins = Number(code.replace('CUSTOM_MIN_', ''));
    return `Personalizado (${mins} min antes)`;
  }
  if (code.startsWith('CUSTOM_AT_')) {
    return `Personalizado (${formatDateTimeEs(code.replace('CUSTOM_AT_', ''))})`;
  }
  return code;
}

export function boliviaDateAndTimeToUtcIso(dateIso: string, timeHHmm: string): string {
  const cleanDate = /^\d{4}-\d{2}-\d{2}$/.test(dateIso)
    ? dateIso
    : formatBoliviaDateIso(new Date());
  const cleanTime = /^\d{2}:\d{2}$/.test(timeHHmm) ? timeHHmm : '09:00';
  const parsed = new Date(`${cleanDate}T${cleanTime}:00-04:00`);
  return Number.isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
}

export function computeReminderScheduledUtcIso(
  scheduledAtUtcIso: string,
  offsetCode: string,
): string | null {
  const baseMs = new Date(scheduledAtUtcIso).getTime();
  if (Number.isNaN(baseMs)) return null;
  const map: Record<string, number> = {
    '1_DIA_ANTES': 24 * 60 * 60 * 1000,
    '12_HORAS_ANTES': 12 * 60 * 60 * 1000,
    '3_HORAS_ANTES': 3 * 60 * 60 * 1000,
    '1_HORA_ANTES': 60 * 60 * 1000,
    '30_MIN_ANTES': 30 * 60 * 1000,
    A_LA_HORA: 0,
  };
  if (offsetCode in map) {
    return new Date(baseMs - map[offsetCode]).toISOString();
  }
  if (offsetCode.startsWith('CUSTOM_MIN_')) {
    const mins = Number(offsetCode.replace('CUSTOM_MIN_', ''));
    if (Number.isFinite(mins) && mins >= 0) {
      return new Date(baseMs - mins * 60 * 1000).toISOString();
    }
  }
  if (offsetCode.startsWith('CUSTOM_AT_')) {
    const dt = new Date(offsetCode.replace('CUSTOM_AT_', '')).getTime();
    if (!Number.isNaN(dt)) return new Date(dt).toISOString();
  }
  return null;
}

export function calculateSuggestedReplenishment(product: {
  stock: number;
  minStock: number;
  targetStock?: number;
  avgDailyConsumption?: number;
  leadTimeDays?: number;
}): { quantity: number | null; rationale: string } {
  const stock = Number(product.stock || 0);
  if (product.targetStock && product.targetStock > stock) {
    const qty = Number((product.targetStock - stock).toFixed(2));
    return {
      quantity: qty,
      rationale: `Calculado según stock objetivo configurado (${product.targetStock}).`,
    };
  }
  if (
    product.avgDailyConsumption &&
    product.avgDailyConsumption > 0 &&
    product.leadTimeDays &&
    product.leadTimeDays > 0
  ) {
    const needed = Math.ceil(
      product.avgDailyConsumption * product.leadTimeDays + Number(product.minStock || 0) - stock,
    );
    if (needed > 0) {
      return {
        quantity: needed,
        rationale: `Calculado con consumo diario (${product.avgDailyConsumption}/día) y tiempo de reposición (${product.leadTimeDays} días).`,
      };
    }
  }
  return {
    quantity: null,
    rationale: 'No hay stock objetivo ni parámetros de reposición configurados para este producto.',
  };
}


