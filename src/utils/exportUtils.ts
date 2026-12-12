import * as XLSX from 'xlsx';
import {
  AiConfig,
  AppNotification,
  AuditLog,
  Category,
  Delivery,
  DeliveryEvidence,
  IntakeEvidence,
  Movement,
  PendingTask,
  Product,
  ReminderRecord,
  StockAlert,
  Supplier,
  Worker,
} from '../types';
import {
  formatBoliviaDateIso,
  formatDateEs,
  formatDeliveryReasonLabel,
  formatMovementTypeLabel,
  formatTimeEs,
  maskDocumentId,
} from './imageUtils';

export function exportMovementsCsv(movements: Movement[]): void {
  const headers = [
    'Nº Movimiento',
    'Fecha',
    'Hora',
    'Tipo',
    'SKU / Código Producto',
    'Producto',
    'Unidad',
    'Cantidad',
    'Stock Anterior',
    'Stock Posterior',
    'Trabajador',
    'Código Trabajador',
    'Área',
    'Proveedor / Documento',
    'Motivo / Referencia',
    'Responsable',
    'Acta PDF',
    'Estado',
  ];

  const rows = movements.map((m) => [
    m.movementNumber,
    formatDateEs(m.movementDate),
    formatTimeEs(m.movementDate),
    formatMovementTypeLabel(m.type),
    m.productCode,
    m.productName,
    m.productUnit,
    String(m.quantity),
    String(m.previousStock),
    String(m.newStock),
    m.workerName || '',
    m.workerCode || '',
    m.workerArea || '',
    [m.supplier, m.invoiceRef].filter(Boolean).join(' · '),
    m.reason || m.observations || '',
    m.responsibleName,
    m.actaNumber || '',
    m.status,
  ]);

  const escapeCsv = (val: string) => `"${String(val).replace(/"/g, '""')}"`;
  const csvContent =
    '\uFEFF' + [headers.map(escapeCsv).join(','), ...rows.map((r) => r.map(escapeCsv).join(','))].join('\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `SST_DATASTOCK_HISTORIAL_${formatBoliviaDateIso()}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function exportMovementsExcel(movements: Movement[]): void {
  const data = movements.map((m) => ({
    'Nº Movimiento': m.movementNumber,
    Fecha: formatDateEs(m.movementDate),
    Hora: formatTimeEs(m.movementDate),
    Tipo: formatMovementTypeLabel(m.type),
    'SKU / Código Producto': m.productCode,
    Producto: m.productName,
    Unidad: m.productUnit,
    Cantidad: m.quantity,
    'Stock Anterior': m.previousStock,
    'Stock Posterior': m.newStock,
    Trabajador: m.workerName || '-',
    'Código Trabajador': m.workerCode || '-',
    Área: m.workerArea || '-',
    Proveedor: m.supplier || '-',
    'Documento Respaldo': m.invoiceRef || '-',
    Motivo: m.reason || m.observations || '-',
    Responsable: m.responsibleName,
    'Acta PDF': m.actaNumber || '-',
    Estado: m.status,
  }));

  const ws = XLSX.utils.json_to_sheet(data);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Movimientos');
  XLSX.writeFile(wb, `SST_DATASTOCK_HISTORIAL_${formatBoliviaDateIso()}.xlsx`);
}

export function exportReportExcel(params: {
  products: Product[];
  deliveries: Delivery[];
  workers: Worker[];
  movements: Movement[];
  canViewSensitiveDoc?: boolean;
}): void {
  const wb = XLSX.utils.book_new();
  const canViewDoc = Boolean(params.canViewSensitiveDoc);

  const invRows = params.products.map((p) => ({
    SKU: p.sku || p.code,
    Producto: p.name,
    Categoría: p.category,
    Subcategoría: p.subcategory || '',
    Proveedor: p.supplierName || '',
    Marca: p.brand || '',
    Modelo: p.model || '',
    Color: p.color || '',
    Presentación: p.presentation || '',
    Unidad: p.unit,
    'Stock Actual': p.stock,
    'Stock Mínimo': p.minStock,
    Estado: p.stock <= 0 ? 'AGOTADO' : p.stock <= p.minStock ? 'STOCK BAJO' : 'DISPONIBLE',
    Ubicación: p.location || '',
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(invRows), 'Inventario');

  const delRows = params.deliveries.map((d) => ({
    Acta: d.actaNumber,
    Fecha: formatDateEs(d.deliveredAtIso),
    Hora: formatTimeEs(d.deliveredAtIso),
    Trabajador: d.workerName,
    'Código Personal': d.workerCode,
    Cargo: d.workerPosition,
    Área: d.workerArea,
    Producto: d.productName,
    SKU: d.productCode,
    Cantidad: d.quantity,
    Unidad: d.productUnit,
    Motivo: formatDeliveryReasonLabel(d.deliveryType),
    'Estado Ítem': d.productStatus || 'Nuevo / Óptimo',
    'Documento Interno': d.internalDocNumber || '-',
    Responsable: d.responsibleName,
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(delRows), 'Entregas');

  const workerRows = params.workers.map((w) => ({
    Código: w.code,
    Nombre: w.fullName,
    Documento: maskDocumentId(w.documentId, canViewDoc),
    Cargo: w.position,
    Área: w.area,
    Departamento: w.department || '',
    Sede: w.site || '',
    Estado: w.status,
    'Total Entregas': w.totalDeliveries,
    'Total Unidades': w.totalUnitsDelivered,
    'Última Dotación': w.lastDeliveryDate ? formatDateEs(w.lastDeliveryDate) : 'Sin entregas',
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(workerRows), 'Personal');

  XLSX.writeFile(wb, `SST_DATASTOCK_REPORTE_COMPLETO_${formatBoliviaDateIso()}.xlsx`);
}

export interface FullBackupPayload {
  system: 'SST DATASTOCK';
  schemaVersion: 1 | 2;
  exportedAt: string;
  exportedBy: string;
  summary: {
    categories: number;
    suppliers?: number;
    products: number;
    workers: number;
    movements: number;
    deliveries: number;
    deliveryEvidences: number;
    intakeEvidences: number;
    auditLogs: number;
    pendingTasks?: number;
    reminders?: number;
    stockAlerts?: number;
    notifications?: number;
    aiConfig?: number;
  };
  data: {
    categories: Category[];
    suppliers?: Supplier[];
    products: Product[];
    workers: Worker[];
    movements: Movement[];
    deliveries: Delivery[];
    deliveryEvidences: DeliveryEvidence[];
    intakeEvidences: IntakeEvidence[];
    auditLogs: AuditLog[];
    pendingTasks?: PendingTask[];
    reminders?: ReminderRecord[];
    stockAlerts?: StockAlert[];
    notifications?: AppNotification[];
    aiConfig?: AiConfig[];
  };
}

export function downloadFullBackupJson(payload: FullBackupPayload): void {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `SST_DATASTOCK_RESPALDO_${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export function validateBackupPayload(raw: unknown): { valid: boolean; error?: string; payload?: FullBackupPayload } {
  if (!raw || typeof raw !== 'object') {
    return { valid: false, error: 'El archivo no contiene un objeto JSON válido.' };
  }
  const obj = raw as Record<string, unknown>;
  if (
    obj.system !== 'SST DATASTOCK' ||
    (obj.schemaVersion !== 1 && obj.schemaVersion !== 2) ||
    !obj.data ||
    typeof obj.data !== 'object'
  ) {
    return { valid: false, error: 'El archivo no corresponde al formato oficial de respaldo de SST DATASTOCK.' };
  }
  const data = obj.data as Record<string, unknown>;
  const requiredArrays = ['categories', 'products', 'workers', 'movements', 'deliveries', 'deliveryEvidences'];
  for (const key of requiredArrays) {
    if (!Array.isArray(data[key])) {
      return { valid: false, error: `Falta la colección obligatoria "${key}" en el respaldo.` };
    }
  }
  return { valid: true, payload: obj as unknown as FullBackupPayload };
}
