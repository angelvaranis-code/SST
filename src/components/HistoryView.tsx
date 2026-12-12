import React, { useMemo, useState } from 'react';
import {
  Ban,
  Download,
  Eye,
  FileSpreadsheet,
  Image as ImageIcon,
  Printer,
  Search,
  X,
} from 'lucide-react';
import {
  Delivery,
  hasUserPermission,
  IntakeEvidence,
  isAdminAccount,
  Movement,
  MovementType,
  Product,
  UserAccount,
} from '../types';
import {
  annulMovement,
  getDeliveryEvidence,
  getIntakeEvidence,
  logDocumentAccessAudit,
  resolveIntakeEvidencePhotos,
} from '../services/inventoryService';
import { exportMovementsCsv, exportMovementsExcel } from '../utils/exportUtils';
import {
  formatBoliviaDateIso,
  formatDateEs,
  formatMovementTypeLabel,
  formatReceiptDocumentTypeLabel,
  formatTimeEs,
} from '../utils/imageUtils';
import {
  downloadDeliveryPdf,
  downloadIntakeReceiptPdf,
  getDeliveryPdfBytes,
} from '../utils/pdfGenerator';
import { printPdfBytesInDom } from '../utils/pdfCanvasPrint';

interface HistoryViewProps {
  user: UserAccount;
  products?: Product[];
  movements: Movement[];
  deliveries: Delivery[];
  onOpenPdfModal: (delivery: Delivery) => void;
  onOpenMovementPdf?: (
    movement: Movement,
    product?: Product | null,
    evidence?: IntakeEvidence | null,
  ) => void;
  onNotify: (title: string, description: string, variant: 'success' | 'warning' | 'error' | 'info') => void;
}

export const HistoryView: React.FC<HistoryViewProps> = ({
  user,
  products = [],
  movements,
  deliveries,
  onOpenPdfModal,
  onOpenMovementPdf,
  onNotify,
}) => {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'TODOS' | MovementType>('TODOS');
  const [areaFilter, setAreaFilter] = useState('TODAS');
  const [responsibleFilter, setResponsibleFilter] = useState('TODOS');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const [annulTarget, setAnnulTarget] = useState<Movement | null>(null);
  const [annulReason, setAnnulReason] = useState('');
  const [annulling, setAnnulling] = useState(false);

  const [intakeEvidenceModal, setIntakeEvidenceModal] = useState<{
    movement: Movement;
    product?: Product | null;
    productPhoto?: string;
    documentPhoto?: string;
  } | null>(null);

  const isAdmin = isAdminAccount(user);
  const canViewSensitiveDoc = isAdmin || hasUserPermission(user, 'workersWrite');

  const deliveryMap = useMemo(() => new Map(deliveries.map((d) => [d.id, d])), [deliveries]);
  const productMap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  const areas = useMemo(() => {
    const s = new Set<string>();
    movements.forEach((m) => {
      if (m.workerArea) s.add(m.workerArea);
    });
    return Array.from(s).sort();
  }, [movements]);

  const responsibles = useMemo(() => {
    const s = new Set<string>();
    movements.forEach((m) => {
      if (m.responsibleName) s.add(m.responsibleName);
    });
    return Array.from(s).sort();
  }, [movements]);

  const filteredMovements = useMemo(() => {
    const q = search.trim().toLowerCase();
    return movements.filter((m) => {
      if (typeFilter !== 'TODOS' && m.type !== typeFilter) return false;
      if (areaFilter !== 'TODAS' && (m.workerArea || '') !== areaFilter) return false;
      if (responsibleFilter !== 'TODOS' && m.responsibleName !== responsibleFilter) return false;

      const movDateOnly = formatBoliviaDateIso(m.movementDate);
      if (dateFrom && movDateOnly < dateFrom) return false;
      if (dateTo && movDateOnly > dateTo) return false;

      if (!q) return true;
      return (
        m.movementNumber.toLowerCase().includes(q) ||
        (m.receiptNumber || '').toLowerCase().includes(q) ||
        m.productName.toLowerCase().includes(q) ||
        m.productCode.toLowerCase().includes(q) ||
        (m.supplier || '').toLowerCase().includes(q) ||
        (m.documentNumber || '').toLowerCase().includes(q) ||
        (m.workerName || '').toLowerCase().includes(q) ||
        (m.workerCode || '').toLowerCase().includes(q) ||
        (m.actaNumber || '').toLowerCase().includes(q) ||
        m.responsibleName.toLowerCase().includes(q)
      );
    });
  }, [movements, search, typeFilter, areaFilter, responsibleFilter, dateFrom, dateTo]);

  const handleQuickPdfDownload = async (delivery: Delivery) => {
    try {
      const ev = await getDeliveryEvidence(delivery.id);
      await downloadDeliveryPdf(delivery, ev, { canViewSensitiveDoc });
      logDocumentAccessAudit(
        'PDF_ACTA_DESCARGADA',
        `Descarga de acta ${delivery.actaNumber} (${delivery.workerName}).`,
        delivery.id,
        user,
      ).catch(() => undefined);
      onNotify('PDF descargado', delivery.pdfFilename, 'success');
    } catch (err) {
      onNotify('Error al descargar PDF', err instanceof Error ? err.message : 'Error', 'error');
    }
  };

  const handleQuickPdfPrint = async (delivery: Delivery) => {
    try {
      const ev = await getDeliveryEvidence(delivery.id);
      const { bytes } = await getDeliveryPdfBytes(delivery, ev, { canViewSensitiveDoc });
      await printPdfBytesInDom(bytes);
      logDocumentAccessAudit(
        'PDF_ACTA_IMPRESA',
        `Impresión de acta ${delivery.actaNumber} (${delivery.workerName}).`,
        delivery.id,
        user,
      ).catch(() => undefined);
    } catch (err) {
      onNotify('Error al imprimir PDF', err instanceof Error ? err.message : 'Error', 'error');
    }
  };

  const handleDownloadIntakePdf = async (mov: Movement) => {
    try {
      const ev = await getIntakeEvidence(mov.id).catch(() => null);
      const prod = productMap.get(mov.productId) || null;
      const fname = await downloadIntakeReceiptPdf({
        movement: mov,
        product: prod,
        evidence: ev,
      });
      onNotify('Comprobante PDF descargado', fname, 'success');
    } catch (err) {
      onNotify('Error al generar PDF', err instanceof Error ? err.message : 'Error', 'error');
    }
  };

  const handleViewIntakePhotos = async (mov: Movement) => {
    try {
      const ev = await getIntakeEvidence(mov.id).catch(() => null);
      const resolved = resolveIntakeEvidencePhotos(ev);
      const prod = productMap.get(mov.productId) || null;
      setIntakeEvidenceModal({
        movement: mov,
        product: prod,
        productPhoto: resolved.productPhotoDataUrl,
        documentPhoto: resolved.documentPhotoDataUrl,
      });
    } catch {
      onNotify('Error al cargar respaldo', 'No se pudo consultar el respaldo fotográfico.', 'info');
    }
  };

  const handleConfirmAnnul = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!annulTarget) return;
    setAnnulling(true);
    try {
      await annulMovement(annulTarget, annulReason, user);
      onNotify(
        'Movimiento anulado con auditoría',
        `${annulTarget.movementNumber} fue anulado y se generó el contra-movimiento correspondiente.`,
        'warning',
      );
      setAnnulTarget(null);
      setAnnulReason('');
    } catch (err) {
      onNotify('Error al anular', err instanceof Error ? err.message : 'No se pudo anular', 'error');
    } finally {
      setAnnulling(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-white">
            Historial de movimientos
          </h1>
          <p className="text-sm text-[#D3D6DB] mt-0.5">
            Registro auditable e inmutable de ingresos, reposiciones, egresos, dotaciones y comprobantes PDF
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={filteredMovements.length === 0}
            onClick={() => exportMovementsCsv(filteredMovements)}
            className="inline-flex items-center gap-2 rounded-xl bg-[#454B54] border border-[#626A75] px-3.5 py-2.5 text-xs font-semibold text-white hover:border-[#C8102E] disabled:opacity-40 min-h-[42px]"
          >
            <Download className="w-4 h-4 text-[#E31B36]" />
            Exportar CSV
          </button>
          <button
            type="button"
            disabled={filteredMovements.length === 0}
            onClick={() => exportMovementsExcel(filteredMovements)}
            className="inline-flex items-center gap-2 rounded-xl bg-[#C8102E] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#A30E26] disabled:opacity-40 min-h-[42px]"
          >
            <FileSpreadsheet className="w-4 h-4" />
            Exportar Excel
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="rounded-2xl bg-[#3B4048] border border-[#626A75] p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
        <div className="lg:col-span-2 relative">
          <Search className="w-4 h-4 text-[#D3D6DB] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar movimiento, comprobante, producto, SKU, factura o acta..."
            className="w-full rounded-xl bg-[#30343B] border border-[#626A75] pl-10 pr-3 py-2.5 text-xs text-white placeholder:text-[#D3D6DB]/60 focus:outline-none focus:border-[#C8102E]"
          />
        </div>

        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value as 'TODOS' | MovementType)}
          className="rounded-xl bg-[#30343B] border border-[#626A75] px-3 py-2.5 text-xs text-white focus:outline-none focus:border-[#C8102E]"
        >
          <option value="TODOS">Todos los tipos</option>
          <option value="INGRESO">Ingreso / Reposición</option>
          <option value="EGRESO">Egreso</option>
          <option value="DOTACION">Dotación</option>
          <option value="DOTACION_NUEVA">Dotación nueva</option>
          <option value="REPOSICION_DESGASTE">Reposición por desgaste</option>
          <option value="DEVOLUCION">Devolución</option>
          <option value="TRANSFERENCIA">Transferencia</option>
          <option value="AJUSTE">Ajuste</option>
          <option value="AJUSTE_AUTORIZADO">Ajuste autorizado</option>
          <option value="ANULACION_AUTORIZADA">Anulación autorizada</option>
        </select>

        <select
          value={areaFilter}
          onChange={(e) => setAreaFilter(e.target.value)}
          className="rounded-xl bg-[#30343B] border border-[#626A75] px-3 py-2.5 text-xs text-white focus:outline-none focus:border-[#C8102E]"
        >
          <option value="TODAS">Todas las áreas</option>
          {areas.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>

        <select
          value={responsibleFilter}
          onChange={(e) => setResponsibleFilter(e.target.value)}
          className="rounded-xl bg-[#30343B] border border-[#626A75] px-3 py-2.5 text-xs text-white focus:outline-none focus:border-[#C8102E]"
        >
          <option value="TODOS">Todos los responsables</option>
          {responsibles.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>

        <div className="flex items-center gap-2">
          <input
            type="date"
            aria-label="Fecha desde"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-2.5 py-2 text-xs text-white focus:outline-none focus:border-[#C8102E]"
          />
          <input
            type="date"
            aria-label="Fecha hasta"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-2.5 py-2 text-xs text-white focus:outline-none focus:border-[#C8102E]"
          />
        </div>
      </div>

      {/* Results */}
      {filteredMovements.length === 0 ? (
        <div className="rounded-3xl bg-[#3B4048] border border-dashed border-[#626A75] p-10 text-center text-sm text-[#D3D6DB]">
          No hay movimientos que coincidan con los filtros actuales.
        </div>
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden lg:block rounded-2xl bg-[#3B4048] border border-[#626A75] overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#626A75] text-[11px] uppercase tracking-wider text-[#D3D6DB] bg-[#30343B]/60">
                  <th className="py-3.5 px-4">Movimiento / Fecha</th>
                  <th className="py-3.5 px-4">Tipo</th>
                  <th className="py-3.5 px-4">Producto</th>
                  <th className="py-3.5 px-4 text-right">Cant.</th>
                  <th className="py-3.5 px-4 text-right">Stock ant → post</th>
                  <th className="py-3.5 px-4">Trabajador / Área</th>
                  <th className="py-3.5 px-4">Responsable</th>
                  <th className="py-3.5 px-4 text-right">Documentos y acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#626A75]/60 text-xs">
                {filteredMovements.map((m) => {
                  const del = m.deliveryId ? deliveryMap.get(m.deliveryId) : undefined;
                  const prod = productMap.get(m.productId) || null;
                  const isRestock =
                    m.type === 'INGRESO' &&
                    (m.operationSubtype === 'REPOSICION_STOCK' ||
                      (m.operationSubtype !== 'NUEVO_INGRESO' && m.previousStock > 0));
                  return (
                    <tr key={m.id} className="hover:bg-[#454B54]/70 transition">
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <p className="font-mono-data font-bold text-white">
                          {m.receiptNumber || m.movementNumber}
                        </p>
                        {m.receiptNumber && m.receiptNumber !== m.movementNumber && (
                          <p className="font-mono-data text-[10px] text-[#D3D6DB]">
                            {m.movementNumber}
                          </p>
                        )}
                        <p className="text-[#D3D6DB] tabular-nums">
                          {formatDateEs(m.movementDate)} · {formatTimeEs(m.movementDate)}
                        </p>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span
                          className={`font-semibold ${
                            m.status === 'ANULADO'
                              ? 'text-[#FF5C70]'
                              : m.type === 'INGRESO' || m.type === 'DEVOLUCION'
                              ? 'text-[#E31B36]'
                              : m.type === 'REPOSICION_DESGASTE'
                              ? 'text-[#FFB84D]'
                              : 'text-white'
                          }`}
                        >
                          {m.type === 'INGRESO'
                            ? isRestock
                              ? 'Reposición de stock'
                              : 'Ingreso nuevo'
                            : formatMovementTypeLabel(m.type)}
                        </span>
                        {m.status === 'ANULADO' && (
                          <span className="block text-[10px] text-[#FF5C70] font-mono-data">
                            ANULADO
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <p className="font-semibold text-white">{m.productName}</p>
                        <p className="font-mono-data text-[#D3D6DB]">
                          {m.productCode}
                          {m.supplier ? ` · ${m.supplier}` : ''}
                        </p>
                      </td>
                      <td className="py-3.5 px-4 text-right font-bold text-white tabular-nums whitespace-nowrap">
                        {m.type === 'INGRESO' || m.type === 'DEVOLUCION'
                          ? '+'
                          : m.type === 'AJUSTE_AUTORIZADO' || m.type === 'AJUSTE'
                          ? m.newStock >= m.previousStock
                            ? '+'
                            : '-'
                          : '-'}
                        {m.quantity} {m.productUnit}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono-data text-[#D3D6DB] tabular-nums whitespace-nowrap">
                        {m.previousStock} → <strong className="text-white">{m.newStock}</strong>
                      </td>
                      <td className="py-3.5 px-4">
                        {m.workerName ? (
                          <>
                            <p className="font-semibold text-white">{m.workerName}</p>
                            <p className="text-[#D3D6DB]">
                              {m.workerCode} · {m.workerArea}
                            </p>
                          </>
                        ) : (
                          <span className="text-[#D3D6DB]">
                            {m.sectorArea || m.reason || 'Almacén'}
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <p className="text-white">{m.responsibleName}</p>
                        <p className="text-[#D3D6DB] truncate max-w-[140px]">{m.responsibleEmail}</p>
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {del ? (
                            <>
                              <button
                                type="button"
                                onClick={() => onOpenPdfModal(del)}
                                title="Ver PDF"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#C8102E] text-white text-[11px] font-bold hover:bg-[#A30E26]"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                VER PDF
                              </button>
                              <button
                                type="button"
                                onClick={() => handleQuickPdfDownload(del)}
                                title="Descargar PDF"
                                className="p-2 rounded-lg bg-[#454B54] border border-[#626A75] text-white hover:border-[#C8102E]"
                              >
                                <Download className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleQuickPdfPrint(del)}
                                title="Imprimir PDF"
                                className="p-2 rounded-lg bg-[#454B54] border border-[#626A75] text-white hover:border-white"
                              >
                                <Printer className="w-3.5 h-3.5" />
                              </button>
                            </>
                          ) : m.type === 'INGRESO' ? (
                            <>
                              {onOpenMovementPdf && (
                                <button
                                  type="button"
                                  onClick={() => onOpenMovementPdf(m, prod)}
                                  title="Ver comprobante PDF"
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#C8102E] text-white text-[11px] font-bold hover:bg-[#A30E26]"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                  VER PDF
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleDownloadIntakePdf(m)}
                                title="Descargar comprobante PDF"
                                className="p-2 rounded-lg bg-[#454B54] border border-[#626A75] text-white hover:border-[#C8102E]"
                              >
                                <Download className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleViewIntakePhotos(m)}
                                title="Ver evidencias fotográficas"
                                className="p-2 rounded-lg bg-[#454B54] border border-[#626A75] text-[#D3D6DB] hover:text-white hover:border-[#C8102E]"
                              >
                                <ImageIcon className="w-3.5 h-3.5" />
                              </button>
                            </>
                          ) : null}

                          {isAdmin &&
                            m.status === 'CONFIRMADO' &&
                            m.type !== 'ANULACION_AUTORIZADA' && (
                              <button
                                type="button"
                                onClick={() => setAnnulTarget(m)}
                                title="Anulación autorizada"
                                className="p-2 rounded-lg bg-[#454B54] border border-[#626A75] text-[#FF5C70] hover:border-[#FF5C70]"
                              >
                                <Ban className="w-3.5 h-3.5" />
                              </button>
                            )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Cards */}
          <div className="lg:hidden space-y-3">
            {filteredMovements.map((m) => {
              const del = m.deliveryId ? deliveryMap.get(m.deliveryId) : undefined;
              const prod = productMap.get(m.productId) || null;
              const isRestock =
                m.type === 'INGRESO' &&
                (m.operationSubtype === 'REPOSICION_STOCK' ||
                  (m.operationSubtype !== 'NUEVO_INGRESO' && m.previousStock > 0));
              return (
                <div
                  key={m.id}
                  className="rounded-2xl bg-[#454B54] border border-[#626A75] p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2 text-xs font-mono-data">
                    <span className="text-white font-bold">
                      {m.receiptNumber || m.movementNumber}
                    </span>
                    <span className="text-[#D3D6DB] tabular-nums">
                      {formatDateEs(m.movementDate)} · {formatTimeEs(m.movementDate)}
                    </span>
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-[#E31B36]">
                      {m.type === 'INGRESO'
                        ? isRestock
                          ? 'Reposición de stock'
                          : 'Ingreso de producto nuevo'
                        : formatMovementTypeLabel(m.type)}
                      {m.status === 'ANULADO' ? ' · ANULADO' : ''}
                    </p>
                    <h3 className="font-display text-base font-bold text-white mt-0.5">
                      {m.productName} ({m.productCode})
                    </h3>
                    <p className="text-xs text-[#D3D6DB] mt-1">
                      Cantidad:{' '}
                      <strong className="text-white tabular-nums">
                        {m.quantity} {m.productUnit}
                      </strong>{' '}
                      · Stock: <span className="tabular-nums">{m.previousStock} → {m.newStock}</span>
                    </p>
                    {m.workerName && (
                      <p className="text-xs text-[#D3D6DB] mt-0.5">
                        Receptor: <strong className="text-white">{m.workerName}</strong> ({m.workerArea})
                      </p>
                    )}
                    <p className="text-xs text-[#D3D6DB] mt-0.5">
                      Responsable: {m.responsibleName}
                    </p>
                  </div>

                  {del ? (
                    <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[#626A75]">
                      <button
                        type="button"
                        onClick={() => onOpenPdfModal(del)}
                        className="rounded-xl bg-[#C8102E] py-2 text-xs font-bold text-white flex items-center justify-center gap-1 min-h-[42px]"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        VER PDF
                      </button>
                      <button
                        type="button"
                        onClick={() => handleQuickPdfDownload(del)}
                        className="rounded-xl bg-[#3B4048] border border-[#626A75] py-2 text-xs font-bold text-white flex items-center justify-center gap-1 min-h-[42px]"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Guardar
                      </button>
                      <button
                        type="button"
                        onClick={() => handleQuickPdfPrint(del)}
                        className="rounded-xl bg-[#3B4048] border border-[#626A75] py-2 text-xs font-semibold text-white flex items-center justify-center gap-1 min-h-[42px]"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        Imprimir
                      </button>
                    </div>
                  ) : m.type === 'INGRESO' ? (
                    <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[#626A75]">
                      {onOpenMovementPdf && (
                        <button
                          type="button"
                          onClick={() => onOpenMovementPdf(m, prod)}
                          className="rounded-xl bg-[#C8102E] py-2 text-xs font-bold text-white flex items-center justify-center gap-1 min-h-[42px]"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          VER PDF
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDownloadIntakePdf(m)}
                        className="rounded-xl bg-[#3B4048] border border-[#626A75] py-2 text-xs font-bold text-white flex items-center justify-center gap-1 min-h-[42px]"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Guardar
                      </button>
                      <button
                        type="button"
                        onClick={() => handleViewIntakePhotos(m)}
                        className="rounded-xl bg-[#3B4048] border border-[#626A75] py-2 text-xs font-semibold text-white flex items-center justify-center gap-1 min-h-[42px]"
                      >
                        <ImageIcon className="w-3.5 h-3.5" />
                        Fotos
                      </button>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* Annulment Modal */}
      {annulTarget && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-3xl bg-[#3B4048] border border-[#626A75] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold text-white">Anulación autorizada</h2>
              <button
                type="button"
                onClick={() => setAnnulTarget(null)}
                className="text-[#D3D6DB] hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-[#D3D6DB] leading-relaxed">
              Vas a anular el movimiento <strong className="text-white">{annulTarget.movementNumber}</strong>.
              El registro permanecerá visible como <strong className="text-[#FF5C70]">ANULADO</strong> y se generará un contra-movimiento auditable que revierte el stock.
            </p>
            <form onSubmit={handleConfirmAnnul} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-white mb-1.5">
                  Motivo de anulación <span className="text-[#E31B36]">*</span>
                </label>
                <textarea
                  rows={2}
                  required
                  value={annulReason}
                  onChange={(e) => setAnnulReason(e.target.value)}
                  placeholder="Explica la causa de esta anulación administrativa..."
                  className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3.5 py-2 text-sm text-white"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setAnnulTarget(null)}
                  className="px-4 py-2 rounded-xl bg-[#454B54] text-xs font-semibold text-white"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={annulling}
                  className="px-4 py-2 rounded-xl bg-[#FF5C70] text-white text-xs font-bold"
                >
                  {annulling ? 'Anulando...' : 'Confirmar anulación'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Dual Photographic Evidence Inspection Modal */}
      {intakeEvidenceModal && (
        <div
          onClick={() => setIntakeEvidenceModal(null)}
          className="fixed inset-0 z-[95] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            className="max-w-4xl w-full rounded-3xl bg-[#3B4048] border border-[#626A75] overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-[#C8102E] text-white flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-mono-data font-bold">
                  {intakeEvidenceModal.movement.receiptNumber ||
                    intakeEvidenceModal.movement.movementNumber}
                </p>
                <h3 className="font-display text-base font-extrabold truncate">
                  Evidencias fotográficas · {intakeEvidenceModal.movement.productName}
                </h3>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {onOpenMovementPdf && (
                  <button
                    type="button"
                    onClick={() => {
                      const targetMov = intakeEvidenceModal.movement;
                      const targetProd = intakeEvidenceModal.product;
                      setIntakeEvidenceModal(null);
                      onOpenMovementPdf(targetMov, targetProd);
                    }}
                    className="px-3 py-1.5 rounded-xl bg-white text-[#C8102E] text-xs font-extrabold inline-flex items-center gap-1"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    VER PDF
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIntakeEvidenceModal(null)}
                  className="p-1.5 rounded-xl bg-[#30343B]/60 text-white"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="p-5 space-y-4 max-h-[80vh] overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="rounded-xl bg-[#454B54] border border-[#626A75] p-3">
                  <p className="text-[#D3D6DB]">Documento</p>
                  <p className="font-bold text-white mt-0.5">
                    {formatReceiptDocumentTypeLabel(intakeEvidenceModal.movement.documentType)}{' '}
                    {intakeEvidenceModal.movement.documentNoNumber
                      ? '(Sin numeración)'
                      : intakeEvidenceModal.movement.documentNumber ||
                        intakeEvidenceModal.movement.invoiceRef ||
                        ''}
                  </p>
                </div>
                <div className="rounded-xl bg-[#454B54] border border-[#626A75] p-3">
                  <p className="text-[#D3D6DB]">Proveedor</p>
                  <p className="font-bold text-white mt-0.5">
                    {intakeEvidenceModal.movement.supplier || 'No especificado'}
                  </p>
                </div>
                <div className="rounded-xl bg-[#454B54] border border-[#626A75] p-3">
                  <p className="text-[#D3D6DB]">Movimiento</p>
                  <p className="font-bold text-white mt-0.5 tabular-nums">
                    +{intakeEvidenceModal.movement.quantity}{' '}
                    {intakeEvidenceModal.movement.productUnit} ({intakeEvidenceModal.movement.previousStock} →{' '}
                    {intakeEvidenceModal.movement.newStock})
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="rounded-2xl bg-[#454B54] border border-[#626A75] overflow-hidden">
                  <div className="px-4 py-2.5 bg-[#30343B] border-b border-[#626A75] text-xs font-bold text-white">
                    Fotografía 01 · Producto recibido
                  </div>
                  {intakeEvidenceModal.productPhoto ? (
                    <img
                      src={intakeEvidenceModal.productPhoto}
                      alt="Producto recibido"
                      className="w-full aspect-[4/3] object-contain bg-[#30343B]"
                    />
                  ) : (
                    <div className="aspect-[4/3] flex items-center justify-center p-4 text-center text-xs text-[#D3D6DB] bg-[#30343B]">
                      Registro histórico previo sin fotografía del producto.
                    </div>
                  )}
                </div>

                <div className="rounded-2xl bg-[#454B54] border border-[#626A75] overflow-hidden">
                  <div className="px-4 py-2.5 bg-[#30343B] border-b border-[#626A75] text-xs font-bold text-white">
                    Fotografía 02 · Factura, recibo o documento de respaldo
                  </div>
                  {intakeEvidenceModal.documentPhoto ? (
                    <img
                      src={intakeEvidenceModal.documentPhoto}
                      alt="Documento de respaldo"
                      className="w-full aspect-[4/3] object-contain bg-[#30343B]"
                    />
                  ) : (
                    <div className="aspect-[4/3] flex items-center justify-center p-4 text-center text-xs text-[#D3D6DB] bg-[#30343B]">
                      Registro histórico previo sin fotografía documental.
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
