import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  Calendar,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Download,
  Edit3,
  Eye,
  FileDown,
  FileText,
  FolderOpen,
  Plus,
  Printer,
  Search,
  UserCheck,
  UserMinus,
  Users,
  X,
} from 'lucide-react';
import {
  DELIVERY_REASON_OPTIONS,
  Delivery,
  DeliveryEvidence,
  DeliveryType,
  hasUserPermission,
  isAdminAccount,
  UserAccount,
  Worker,
  WorkerStatus,
} from '../types';
import {
  createWorker,
  extractFirestoreTimestampMs,
  fetchNextWorkerCodeSeq,
  getDeliveryEvidence,
  logDocumentAccessAudit,
  updateWorker,
} from '../services/inventoryService';
import {
  formatBoliviaDateIso,
  formatDateEs,
  formatDeliveryReasonLabel,
  formatTimeEs,
  maskDocumentId,
} from '../utils/imageUtils';
import { buildAutoWorkerCode, computeMaxExistingWorkerSeq } from '../utils/workerCode';
import {
  downloadDeliveryPdf,
  downloadWorkerConsolidatedHistoryPdf,
  getDeliveryPdfBytes,
} from '../utils/pdfGenerator';
import { printPdfBytesInDom } from '../utils/pdfCanvasPrint';
import { PhotoInputField } from './CameraCaptureModal';

interface WorkersViewProps {
  user: UserAccount;
  workers: Worker[];
  deliveries: Delivery[];
  openNewModalSignal: number;
  highlightedWorkerId?: string | null;
  onClearHighlightedWorker?: () => void;
  onStartDeliveryForWorker: (workerId: string) => void;
  onOpenPdfModal: (delivery: Delivery) => void;
  onNotify: (title: string, description: string, variant: 'success' | 'warning' | 'error' | 'info') => void;
}

const QUICK_PAGE_SIZE = 15;

export const WorkersView: React.FC<WorkersViewProps> = ({
  user,
  workers,
  deliveries,
  openNewModalSignal,
  highlightedWorkerId,
  onClearHighlightedWorker,
  onStartDeliveryForWorker,
  onOpenPdfModal,
  onNotify,
}) => {
  const [activeTab, setActiveTab] = useState<'quick_deliveries' | 'directory'>('quick_deliveries');

  // Quick Delivery List Filters
  const [qSearch, setQSearch] = useState('');
  const [qDateFrom, setQDateFrom] = useState('');
  const [qDateTo, setQDateTo] = useState('');
  const [qWorkerId, setQWorkerId] = useState('TODOS');
  const [qArea, setQArea] = useState('TODAS');
  const [qSite, setQSite] = useState('TODAS');
  const [qType, setQType] = useState<'TODOS' | DeliveryType>('TODOS');
  const [qPage, setQPage] = useState(1);

  // Worker Directory Filters
  const [search, setSearch] = useState('');
  const [areaFilter, setAreaFilter] = useState('TODAS');
  const [statusFilter, setStatusFilter] = useState<'TODOS' | WorkerStatus>('TODOS');

  // Dossier & Modals
  const [selectedWorkerId, setSelectedWorkerId] = useState<string | null>(null);
  const [detailDelivery, setDetailDelivery] = useState<Delivery | null>(null);
  const [showWorkerModal, setShowWorkerModal] = useState(false);
  const [editingWorker, setEditingWorker] = useState<Worker | null>(null);
  const [exportingConsolidated, setExportingConsolidated] = useState(false);

  // Dossier Filters
  const [timelineTypeFilter, setTimelineTypeFilter] = useState<'TODOS' | DeliveryType>('TODOS');
  const [timelineSearch, setTimelineSearch] = useState('');

  useEffect(() => {
    if (openNewModalSignal > 0) {
      setEditingWorker(null);
      setShowWorkerModal(true);
    }
  }, [openNewModalSignal]);

  useEffect(() => {
    if (highlightedWorkerId && workers.some((w) => w.id === highlightedWorkerId)) {
      setSelectedWorkerId(highlightedWorkerId);
      setDetailDelivery(null);
      onClearHighlightedWorker?.();
    }
  }, [highlightedWorkerId, workers]);

  const canOperate = hasUserPermission(user, 'workersWrite');
  const canDeliver = hasUserPermission(user, 'delivery');
  const canViewSensitiveDoc = isAdminAccount(user) || canOperate;

  const areas = useMemo(() => {
    const set = new Set<string>();
    workers.forEach((w) => w.area && set.add(w.area));
    deliveries.forEach((d) => d.workerArea && set.add(d.workerArea));
    return Array.from(set).sort();
  }, [workers, deliveries]);

  const sites = useMemo(() => {
    const set = new Set<string>();
    workers.forEach((w) => w.site && set.add(w.site));
    deliveries.forEach((d) => d.workerSite && set.add(d.workerSite));
    return Array.from(set).sort();
  }, [workers, deliveries]);

  // Quick Delivery Feed (Recent First)
  const sortedDeliveries = useMemo(
    () => [...deliveries].sort((a, b) => b.deliveredAtIso.localeCompare(a.deliveredAtIso)),
    [deliveries],
  );

  const filteredQuickDeliveries = useMemo(() => {
    const q = qSearch.trim().toLowerCase();
    return sortedDeliveries.filter((d) => {
      if (qWorkerId !== 'TODOS' && d.workerId !== qWorkerId) return false;
      if (qArea !== 'TODAS' && d.workerArea !== qArea) return false;
      if (qSite !== 'TODAS' && (d.workerSite || '') !== qSite) return false;
      if (qType !== 'TODOS' && d.deliveryType !== qType) return false;
      const dBo = formatBoliviaDateIso(d.deliveredAtIso);
      if (qDateFrom && dBo < qDateFrom) return false;
      if (qDateTo && dBo > qDateTo) return false;
      if (!q) return true;
      return (
        d.workerName.toLowerCase().includes(q) ||
        d.workerCode.toLowerCase().includes(q) ||
        d.productName.toLowerCase().includes(q) ||
        d.productCode.toLowerCase().includes(q) ||
        d.actaNumber.toLowerCase().includes(q)
      );
    });
  }, [sortedDeliveries, qSearch, qDateFrom, qDateTo, qWorkerId, qArea, qSite, qType]);

  const totalQuickPages = Math.max(1, Math.ceil(filteredQuickDeliveries.length / QUICK_PAGE_SIZE));
  const pagedQuickDeliveries = useMemo(() => {
    const safePage = Math.min(qPage, totalQuickPages);
    const start = (safePage - 1) * QUICK_PAGE_SIZE;
    return filteredQuickDeliveries.slice(start, start + QUICK_PAGE_SIZE);
  }, [filteredQuickDeliveries, qPage, totalQuickPages]);

  useEffect(() => {
    setQPage(1);
  }, [qSearch, qDateFrom, qDateTo, qWorkerId, qArea, qSite, qType]);

  const filteredWorkers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return workers.filter((w) => {
      if (areaFilter !== 'TODAS' && w.area !== areaFilter) return false;
      if (statusFilter !== 'TODOS' && w.status !== statusFilter) return false;
      if (!q) return true;
      return (
        w.fullName.toLowerCase().includes(q) ||
        w.code.toLowerCase().includes(q) ||
        w.position.toLowerCase().includes(q) ||
        w.area.toLowerCase().includes(q) ||
        (w.site || '').toLowerCase().includes(q) ||
        (canViewSensitiveDoc && (w.documentId || '').toLowerCase().includes(q))
      );
    });
  }, [workers, search, areaFilter, statusFilter, canViewSensitiveDoc]);

  const selectedWorker = useMemo(
    () => workers.find((w) => w.id === selectedWorkerId) || null,
    [workers, selectedWorkerId],
  );

  const openWorkerDossier = (workerId: string) => {
    const w = workers.find((x) => x.id === workerId);
    setSelectedWorkerId(workerId);
    setDetailDelivery(null);
    if (w) {
      logDocumentAccessAudit(
        'EXPEDIENTE_CONSULTADO',
        `Consulta de expediente digital de ${w.fullName} (${w.code}).`,
        w.id,
        user,
      ).catch(() => undefined);
    }
  };

  const allWorkerDeliveries = useMemo(() => {
    if (!selectedWorker) return [];
    return deliveries
      .filter((d) => d.workerId === selectedWorker.id)
      .sort((a, b) => b.deliveredAtIso.localeCompare(a.deliveredAtIso));
  }, [selectedWorker, deliveries]);

  const workerKpis = useMemo(() => {
    const totalCount = allWorkerDeliveries.length;
    const totalUnits = allWorkerDeliveries.reduce((acc, d) => acc + Number(d.quantity || 0), 0);
    const lastDate = allWorkerDeliveries[0]?.deliveredAtIso || selectedWorker?.lastDeliveryDate;
    const wearCount = allWorkerDeliveries.filter(
      (d) => d.deliveryType === 'REPOSICION_DESGASTE' || d.deliveryType === 'REPOSICION_DANO',
    ).length;
    const newCount = allWorkerDeliveries.filter((d) => d.deliveryType === 'DOTACION_NUEVA').length;
    return {
      totalCount,
      totalUnits: Number(totalUnits.toFixed(2)),
      lastDate,
      wearCount,
      newCount,
    };
  }, [allWorkerDeliveries, selectedWorker]);

  const filteredWorkerDeliveries = useMemo(() => {
    const q = timelineSearch.trim().toLowerCase();
    return allWorkerDeliveries
      .filter((d) => timelineTypeFilter === 'TODOS' || d.deliveryType === timelineTypeFilter)
      .filter((d) => {
        if (!q) return true;
        return (
          d.productName.toLowerCase().includes(q) ||
          d.productCode.toLowerCase().includes(q) ||
          d.actaNumber.toLowerCase().includes(q) ||
          formatDeliveryReasonLabel(d.deliveryType).toLowerCase().includes(q)
        );
      });
  }, [allWorkerDeliveries, timelineTypeFilter, timelineSearch]);

  const handleQuickDownload = async (delivery: Delivery) => {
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
      onNotify(
        'Error al descargar PDF',
        err instanceof Error ? err.message : 'Intenta nuevamente',
        'error',
      );
    }
  };

  const handleQuickPrint = async (delivery: Delivery) => {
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
      onNotify(
        'Error al imprimir PDF',
        err instanceof Error ? err.message : 'Intenta nuevamente',
        'error',
      );
    }
  };

  const handleDownloadConsolidatedHistory = async () => {
    if (!selectedWorker) return;
    setExportingConsolidated(true);
    try {
      const evidencesMap = new Map<string, DeliveryEvidence | null>();
      await Promise.all(
        allWorkerDeliveries.map(async (del) => {
          try {
            const ev = await getDeliveryEvidence(del.id);
            evidencesMap.set(del.id, ev);
          } catch {
            evidencesMap.set(del.id, null);
          }
        }),
      );

      await downloadWorkerConsolidatedHistoryPdf(
        selectedWorker,
        allWorkerDeliveries,
        evidencesMap,
        user.displayName,
        { canViewSensitiveDoc },
      );

      logDocumentAccessAudit(
        'EXPEDIENTE_PDF_DESCARGADO',
        `Descarga de expediente completo PDF de ${selectedWorker.fullName} (${selectedWorker.code}, ${allWorkerDeliveries.length} entregas).`,
        selectedWorker.id,
        user,
      ).catch(() => undefined);

      onNotify(
        'Expediente PDF descargado',
        `Historial consolidado de ${selectedWorker.fullName} generado con anexos fotográficos.`,
        'success',
      );
    } catch (err) {
      onNotify(
        'Error al generar expediente completo',
        err instanceof Error ? err.message : 'Intenta nuevamente',
        'error',
      );
    } finally {
      setExportingConsolidated(false);
    }
  };

  /* --- INDIVIDUAL DIGITAL WORKER DOSSIER (3 SECTIONS) --- */
  if (selectedWorker) {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setSelectedWorkerId(null)}
            className="inline-flex items-center gap-2 text-sm font-semibold text-[#D3D6DB] hover:text-white transition min-h-[40px]"
          >
            <ArrowLeft className="w-4 h-4" />
            Volver a Personal y dotaciones
          </button>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={exportingConsolidated}
              onClick={handleDownloadConsolidatedHistory}
              className="inline-flex items-center gap-2 rounded-xl bg-[#454B54] border border-[#C8102E] px-4 py-2 text-xs font-bold text-white hover:bg-[#C8102E] disabled:opacity-50 transition min-h-[40px]"
            >
              <FileDown className="w-4 h-4" />
              {exportingConsolidated ? 'Generando expediente...' : 'DESCARGAR HISTORIAL COMPLETO'}
            </button>

            {canOperate && (
              <button
                type="button"
                onClick={() => {
                  setEditingWorker(selectedWorker);
                  setShowWorkerModal(true);
                }}
                className="inline-flex items-center gap-2 rounded-xl bg-[#454B54] border border-[#626A75] px-4 py-2 text-xs font-semibold text-white hover:border-[#E31B36] min-h-[40px]"
              >
                <Edit3 className="w-4 h-4" />
                Editar ficha
              </button>
            )}

            {canDeliver && selectedWorker.status === 'ACTIVO' && (
              <button
                type="button"
                onClick={() => onStartDeliveryForWorker(selectedWorker.id)}
                className="inline-flex items-center gap-2 rounded-xl bg-[#C8102E] hover:bg-[#A30E26] px-4 py-2 text-xs font-bold text-white min-h-[40px] transition"
              >
                <ArrowUpRight className="w-4 h-4" />
                Entregar dotación
              </button>
            )}
          </div>
        </div>

        {/* SECCIÓN SUPERIOR DEL EXPEDIENTE: Datos + 5 KPIs */}
        <section className="rounded-3xl bg-[#3B4048] border border-[#626A75] p-6 space-y-6">
          <div className="flex flex-col md:flex-row gap-5 items-start md:items-center justify-between">
            <div className="flex items-center gap-4 sm:gap-5">
              <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl bg-[#30343B] border border-[#626A75] overflow-hidden flex items-center justify-center shrink-0">
                {selectedWorker.photoDataUrl ? (
                  <img
                    src={selectedWorker.photoDataUrl}
                    alt={selectedWorker.fullName}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <Users className="w-9 h-9 text-[#D3D6DB]" />
                )}
              </div>

              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2 text-xs font-mono-data">
                  <span className="text-[#E31B36] font-bold">{selectedWorker.code}</span>
                  <span className="text-[#D3D6DB]">·</span>
                  <span
                    className={
                      selectedWorker.status === 'ACTIVO'
                        ? 'text-white font-semibold'
                        : 'text-[#FF5C70] font-semibold'
                    }
                  >
                    {selectedWorker.status}
                  </span>
                </div>
                <h1 className="font-display text-2xl font-extrabold text-white">
                  {selectedWorker.fullName}
                </h1>
                <p className="text-sm text-[#D3D6DB]">
                  {selectedWorker.position} · {selectedWorker.area}
                  {selectedWorker.department ? ` · ${selectedWorker.department}` : ''}
                  {selectedWorker.site ? ` · Sucursal: ${selectedWorker.site}` : ''}
                </p>
                <p className="text-xs text-[#D3D6DB]">
                  Doc: <strong className="text-white">{maskDocumentId(selectedWorker.documentId, canViewSensitiveDoc)}</strong>
                  {' · '}
                  Ingreso: {formatDateEs(selectedWorker.hireDate)}
                </p>
              </div>
            </div>
          </div>

          {/* 5 Mandatory KPIs */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 pt-4 border-t border-[#626A75]">
            <div className="rounded-2xl bg-[#454B54] border border-[#626A75] p-3.5">
              <p className="text-[11px] text-[#D3D6DB]">Total de dotaciones recibidas</p>
              <p className="font-display text-2xl font-extrabold text-white tabular-nums mt-1">
                {workerKpis.totalCount}
              </p>
            </div>
            <div className="rounded-2xl bg-[#454B54] border border-[#626A75] p-3.5">
              <p className="text-[11px] text-[#D3D6DB]">Fecha de última entrega</p>
              <p className="text-sm font-mono-data font-bold text-white tabular-nums mt-2">
                {workerKpis.lastDate ? formatDateEs(workerKpis.lastDate) : 'Sin registro'}
              </p>
            </div>
            <div className="rounded-2xl bg-[#454B54] border border-[#626A75] p-3.5">
              <p className="text-[11px] text-[#D3D6DB]">Cantidad de productos entregados</p>
              <p className="font-display text-2xl font-extrabold text-[#E31B36] tabular-nums mt-1">
                {workerKpis.totalUnits}
              </p>
            </div>
            <div className="rounded-2xl bg-[#454B54] border border-[#626A75] p-3.5">
              <p className="text-[11px] text-[#D3D6DB]">Dotaciones por desgaste</p>
              <p className="font-display text-2xl font-extrabold text-[#FFB84D] tabular-nums mt-1">
                {workerKpis.wearCount}
              </p>
            </div>
            <div className="col-span-2 sm:col-span-1 rounded-2xl bg-[#454B54] border border-[#626A75] p-3.5">
              <p className="text-[11px] text-[#D3D6DB]">Dotaciones nuevas</p>
              <p className="font-display text-2xl font-extrabold text-white tabular-nums mt-1">
                {workerKpis.newCount}
              </p>
            </div>
          </div>
        </section>

        {/* SECCIÓN CENTRAL DEL EXPEDIENTE: Tabla cronológica + PDFs */}
        <section className="rounded-3xl bg-[#3B4048] border border-[#626A75] p-6 space-y-5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-bold text-white">
                Expediente cronológico de dotaciones
              </h2>
              <p className="text-xs text-[#D3D6DB]">
                Historial inmutable con motivo, SKU, evidencias fotográficas y actas PDF
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={timelineSearch}
                onChange={(e) => setTimelineSearch(e.target.value)}
                placeholder="Filtrar producto, SKU o acta..."
                className="rounded-xl bg-[#30343B] border border-[#626A75] px-3 py-2 text-xs text-white focus:outline-none focus:border-[#E31B36]"
              />
              <select
                value={timelineTypeFilter}
                onChange={(e) => setTimelineTypeFilter(e.target.value as 'TODOS' | DeliveryType)}
                className="rounded-xl bg-[#30343B] border border-[#626A75] px-3 py-2 text-xs text-white focus:outline-none focus:border-[#E31B36]"
              >
                <option value="TODOS">Todos los motivos</option>
                {DELIVERY_REASON_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {filteredWorkerDeliveries.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#626A75] p-8 text-center text-sm text-[#D3D6DB]">
              Este trabajador no registra entregas con los filtros seleccionados.
            </div>
          ) : (
            <div className="rounded-2xl bg-[#30343B] border border-[#626A75] overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#626A75] text-[11px] uppercase tracking-wider text-[#D3D6DB]">
                    <th className="py-3.5 px-4">FECHA</th>
                    <th className="py-3.5 px-4">HORA</th>
                    <th className="py-3.5 px-4">PRODUCTO</th>
                    <th className="py-3.5 px-4">SKU</th>
                    <th className="py-3.5 px-4 text-right">CANTIDAD</th>
                    <th className="py-3.5 px-4">MOTIVO</th>
                    <th className="py-3.5 px-4 text-right">PDF / ACCIONES</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#626A75]/60">
                  {filteredWorkerDeliveries.map((del) => (
                    <tr key={del.id} className="hover:bg-[#3B4048] transition">
                      <td className="py-3.5 px-4 font-mono-data text-white tabular-nums whitespace-nowrap">
                        {formatDateEs(del.deliveredAtIso)}
                      </td>
                      <td className="py-3.5 px-4 font-mono-data text-[#D3D6DB] tabular-nums whitespace-nowrap">
                        {formatTimeEs(del.deliveredAtIso)}
                      </td>
                      <td className="py-3.5 px-4">
                        <p className="font-semibold text-white">{del.productName}</p>
                        <p className="text-[11px] text-[#D3D6DB]">{del.actaNumber}</p>
                      </td>
                      <td className="py-3.5 px-4 font-mono-data font-bold text-[#E31B36] whitespace-nowrap">
                        {del.productCode}
                      </td>
                      <td className="py-3.5 px-4 text-right font-bold text-white tabular-nums whitespace-nowrap">
                        {del.quantity} {del.productUnit}
                      </td>
                      <td className="py-3.5 px-4">
                        <span
                          className={`font-semibold ${
                            del.deliveryType === 'REPOSICION_DESGASTE' ||
                            del.deliveryType === 'REPOSICION_DANO'
                              ? 'text-[#FFB84D]'
                              : 'text-white'
                          }`}
                        >
                          {formatDeliveryReasonLabel(del.deliveryType)}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setDetailDelivery(del)}
                            className="px-2.5 py-1.5 rounded-lg bg-[#454B54] border border-[#626A75] text-white hover:border-[#E31B36]"
                          >
                            Detalle
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenPdfModal(del)}
                            title="Vista previa PDF"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#454B54] border border-[#626A75] text-white hover:border-[#E31B36]"
                          >
                            <Eye className="w-3.5 h-3.5 text-[#E31B36]" />
                            VISTA PREVIA PDF
                          </button>
                          <button
                            type="button"
                            onClick={() => handleQuickDownload(del)}
                            title="Descargar PDF"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#C8102E] hover:bg-[#A30E26] text-white font-bold transition"
                          >
                            <Download className="w-3.5 h-3.5" />
                            DESCARGAR PDF
                          </button>
                          <button
                            type="button"
                            onClick={() => handleQuickPrint(del)}
                            title="Imprimir PDF"
                            className="p-1.5 rounded-lg bg-[#454B54] border border-[#626A75] text-white hover:border-white"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {detailDelivery && (
          <DeliveryDetailModal
            delivery={detailDelivery}
            canViewSensitiveDoc={canViewSensitiveDoc}
            onClose={() => setDetailDelivery(null)}
            onOpenPdfModal={() => {
              onOpenPdfModal(detailDelivery);
              setDetailDelivery(null);
            }}
            onDownloadPdf={() => handleQuickDownload(detailDelivery)}
          />
        )}

        {showWorkerModal && (
          <WorkerFormModal
            user={user}
            workers={workers}
            existing={editingWorker}
            onClose={() => {
              setShowWorkerModal(false);
              setEditingWorker(null);
            }}
            onSaved={(msg) => {
              onNotify(msg, 'Ficha del trabajador actualizada.', 'success');
              setShowWorkerModal(false);
              setEditingWorker(null);
            }}
            onError={(err) => onNotify('Error al guardar trabajador', err, 'error')}
          />
        )}
      </div>
    );
  }

  /* --- MAIN VIEW: PERSONAL Y DOTACIONES (Quick Delivery List + Directory) --- */
  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-white">
            Personal y dotaciones
          </h1>
          <p className="text-sm text-[#D3D6DB] mt-0.5">
            Vista rápida de entregas recientes, directorio de trabajadores y expedientes digitales completos
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {canOperate && (
            <button
              type="button"
              onClick={() => {
                setEditingWorker(null);
                setShowWorkerModal(true);
              }}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#C8102E] hover:bg-[#A30E26] px-4 py-2.5 text-xs font-bold text-white transition min-h-[44px]"
            >
              <Plus className="w-4 h-4" />
              Registrar personal
            </button>
          )}
        </div>
      </div>

      {/* Mode Switcher Tabs */}
      <div className="flex flex-wrap items-center gap-2 p-1.5 rounded-2xl bg-[#3B4048] border border-[#626A75] w-fit">
        <button
          type="button"
          onClick={() => setActiveTab('quick_deliveries')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition ${
            activeTab === 'quick_deliveries'
              ? 'bg-[#C8102E] text-white'
              : 'text-[#D3D6DB] hover:text-white'
          }`}
        >
          <ClipboardList className="w-4 h-4" />
          Vista rápida de entregas ({filteredQuickDeliveries.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('directory')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition ${
            activeTab === 'directory'
              ? 'bg-[#C8102E] text-white'
              : 'text-[#D3D6DB] hover:text-white'
          }`}
        >
          <Users className="w-4 h-4" />
          Directorio y expedientes ({workers.length})
        </button>
      </div>

      {activeTab === 'quick_deliveries' ? (
        <div className="space-y-4">
          {/* Filters for Quick Deliveries */}
          <div className="rounded-2xl bg-[#3B4048] border border-[#626A75] p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
            <div className="lg:col-span-2 relative">
              <Search className="w-4 h-4 text-[#D3D6DB] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={qSearch}
                onChange={(e) => setQSearch(e.target.value)}
                placeholder="Buscar trabajador, producto, SKU o acta..."
                className="w-full rounded-xl bg-[#30343B] border border-[#626A75] pl-10 pr-3 py-2.5 text-xs text-white focus:outline-none focus:border-[#E31B36]"
              />
            </div>

            <select
              value={qWorkerId}
              onChange={(e) => setQWorkerId(e.target.value)}
              className="rounded-xl bg-[#30343B] border border-[#626A75] px-3 py-2.5 text-xs text-white focus:outline-none focus:border-[#E31B36]"
            >
              <option value="TODOS">Todos los trabajadores</option>
              {workers.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.fullName}
                </option>
              ))}
            </select>

            <select
              value={qArea}
              onChange={(e) => setQArea(e.target.value)}
              className="rounded-xl bg-[#30343B] border border-[#626A75] px-3 py-2.5 text-xs text-white focus:outline-none focus:border-[#E31B36]"
            >
              <option value="TODAS">Todas las áreas</option>
              {areas.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>

            <select
              value={qType}
              onChange={(e) => setQType(e.target.value as 'TODOS' | DeliveryType)}
              className="rounded-xl bg-[#30343B] border border-[#626A75] px-3 py-2.5 text-xs text-white focus:outline-none focus:border-[#E31B36]"
            >
              <option value="TODOS">Todos los motivos</option>
              {DELIVERY_REASON_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>

            <select
              value={qSite}
              onChange={(e) => setQSite(e.target.value)}
              className="rounded-xl bg-[#30343B] border border-[#626A75] px-3 py-2.5 text-xs text-white focus:outline-none focus:border-[#E31B36]"
            >
              <option value="TODAS">Todas las sucursales</option>
              {sites.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>

            <div className="sm:col-span-2 lg:col-span-3 flex items-center gap-2">
              <span className="text-[11px] text-[#D3D6DB] whitespace-nowrap">Fecha entrega:</span>
              <input
                type="date"
                aria-label="Fecha desde"
                value={qDateFrom}
                onChange={(e) => setQDateFrom(e.target.value)}
                className="rounded-xl bg-[#30343B] border border-[#626A75] px-2.5 py-2 text-xs text-white"
              />
              <span className="text-[#D3D6DB] text-xs">→</span>
              <input
                type="date"
                aria-label="Fecha hasta"
                value={qDateTo}
                onChange={(e) => setQDateTo(e.target.value)}
                className="rounded-xl bg-[#30343B] border border-[#626A75] px-2.5 py-2 text-xs text-white"
              />
            </div>
          </div>

          {/* Quick Delivery Table */}
          {filteredQuickDeliveries.length === 0 ? (
            <div className="rounded-3xl bg-[#3B4048] border border-dashed border-[#626A75] p-10 text-center space-y-2">
              <ClipboardList className="w-10 h-10 text-[#D3D6DB] mx-auto" />
              <h3 className="font-display text-lg font-bold text-white">Sin entregas registradas</h3>
              <p className="text-xs text-[#D3D6DB]">
                No hay entregas de dotación que coincidan con los filtros seleccionados.
              </p>
            </div>
          ) : (
            <div className="rounded-2xl bg-[#3B4048] border border-[#626A75] overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#626A75] text-[11px] uppercase tracking-wider text-[#D3D6DB] bg-[#30343B]">
                      <th className="py-3.5 px-4">FECHA</th>
                      <th className="py-3.5 px-4">HORA</th>
                      <th className="py-3.5 px-4">TRABAJADOR</th>
                      <th className="py-3.5 px-4">PRODUCTO ENTREGADO</th>
                      <th className="py-3.5 px-4 text-right">CANTIDAD</th>
                      <th className="py-3.5 px-4 text-right">VER DETALLE</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#626A75]/60">
                    {pagedQuickDeliveries.map((del) => (
                      <tr key={del.id} className="hover:bg-[#454B54]/70 transition">
                        <td className="py-3.5 px-4 font-mono-data text-white tabular-nums whitespace-nowrap">
                          {formatDateEs(del.deliveredAtIso)}
                        </td>
                        <td className="py-3.5 px-4 font-mono-data text-[#D3D6DB] tabular-nums whitespace-nowrap">
                          {formatTimeEs(del.deliveredAtIso)}
                        </td>
                        <td className="py-3.5 px-4">
                          <button
                            type="button"
                            onClick={() => openWorkerDossier(del.workerId)}
                            className="text-left group"
                          >
                            <p className="font-bold text-white group-hover:text-[#E31B36] transition">
                              {del.workerName}
                            </p>
                            <p className="text-[11px] text-[#D3D6DB]">
                              {del.workerCode} · {del.workerArea}
                              {del.workerSite ? ` · ${del.workerSite}` : ''}
                            </p>
                          </button>
                        </td>
                        <td className="py-3.5 px-4">
                          <p className="font-semibold text-white">{del.productName}</p>
                          <p className="text-[11px] font-mono-data text-[#E31B36]">
                            {del.productCode} ·{' '}
                            <span className="text-[#D3D6DB]">
                              {formatDeliveryReasonLabel(del.deliveryType)}
                            </span>
                          </p>
                        </td>
                        <td className="py-3.5 px-4 text-right font-bold text-white tabular-nums whitespace-nowrap">
                          {del.quantity} {del.productUnit}
                        </td>
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setDetailDelivery(del)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#454B54] border border-[#626A75] text-white font-semibold hover:border-[#E31B36]"
                            >
                              <Eye className="w-3.5 h-3.5 text-[#E31B36]" />
                              Ver detalle
                            </button>
                            <button
                              type="button"
                              onClick={() => openWorkerDossier(del.workerId)}
                              title="Abrir expediente completo"
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#C8102E] hover:bg-[#A30E26] text-white font-bold transition"
                            >
                              <FolderOpen className="w-3.5 h-3.5" />
                              Expediente
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Pagination */}
              {totalQuickPages > 1 && (
                <div className="px-4 py-3 border-t border-[#626A75] flex items-center justify-between text-xs text-[#D3D6DB]">
                  <span>
                    Página {qPage} de {totalQuickPages} · {filteredQuickDeliveries.length} entregas
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={qPage <= 1}
                      onClick={() => setQPage((p) => Math.max(1, p - 1))}
                      className="p-1.5 rounded-lg bg-[#454B54] border border-[#626A75] text-white disabled:opacity-40"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={qPage >= totalQuickPages}
                      onClick={() => setQPage((p) => Math.min(totalQuickPages, p + 1))}
                      className="p-1.5 rounded-lg bg-[#454B54] border border-[#626A75] text-white disabled:opacity-40"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-5">
          {/* Worker Directory Filters */}
          <div className="rounded-2xl bg-[#3B4048] border border-[#626A75] p-4 grid grid-cols-1 md:grid-cols-12 gap-3">
            <div className="md:col-span-6 relative">
              <Search className="w-4 h-4 text-[#D3D6DB] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar trabajador por nombre, código, cargo o área..."
                className="w-full rounded-xl bg-[#30343B] border border-[#626A75] pl-10 pr-4 py-2.5 text-sm text-white placeholder:text-[#D3D6DB]/65 focus:outline-none focus:border-[#E31B36]"
              />
            </div>

            <div className="md:col-span-3">
              <select
                value={areaFilter}
                onChange={(e) => setAreaFilter(e.target.value)}
                className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#E31B36]"
              >
                <option value="TODAS">Todas las áreas</option>
                {areas.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-3 flex items-center gap-1 p-1 rounded-xl bg-[#30343B] border border-[#626A75]">
              {(
                [
                  { id: 'TODOS', label: 'Todos' },
                  { id: 'ACTIVO', label: 'Activos' },
                  { id: 'INACTIVO', label: 'Inactivos' },
                ] as const
              ).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setStatusFilter(s.id)}
                  className={`flex-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition ${
                    statusFilter === s.id
                      ? 'bg-[#C8102E] text-white'
                      : 'text-[#D3D6DB] hover:text-white'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          {/* Workers Grid */}
          {filteredWorkers.length === 0 ? (
            <div className="rounded-3xl bg-[#3B4048] border border-dashed border-[#626A75] p-10 text-center space-y-3">
              <Users className="w-10 h-10 text-[#D3D6DB] mx-auto" />
              <h3 className="font-display text-lg font-bold text-white">No hay trabajadores registrados</h3>
              <p className="text-sm text-[#D3D6DB] max-w-md mx-auto">
                Registra al personal con su código único, cargo y área para comenzar a emitir entregas trazables.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {filteredWorkers.map((worker) => (
                <div
                  key={worker.id}
                  className="rounded-2xl bg-[#454B54] border border-[#626A75] p-5 flex flex-col justify-between gap-4 hover:border-[#E31B36]/70 transition"
                >
                  <div className="flex items-start gap-4">
                    <div className="w-16 h-16 rounded-2xl bg-[#30343B] border border-[#626A75] overflow-hidden flex items-center justify-center shrink-0">
                      {worker.photoDataUrl ? (
                        <img
                          src={worker.photoDataUrl}
                          alt={worker.fullName}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Users className="w-7 h-7 text-[#D3D6DB]" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2 text-xs font-mono-data">
                        <span className="text-[#E31B36] font-bold">{worker.code}</span>
                        <span
                          className={`inline-flex items-center gap-1 font-semibold ${
                            worker.status === 'ACTIVO' ? 'text-white' : 'text-[#FF5C70]'
                          }`}
                        >
                          {worker.status === 'ACTIVO' ? (
                            <UserCheck className="w-3.5 h-3.5" />
                          ) : (
                            <UserMinus className="w-3.5 h-3.5" />
                          )}
                          {worker.status}
                        </span>
                      </div>
                      <h3 className="font-display text-base font-bold text-white truncate mt-1">
                        {worker.fullName}
                      </h3>
                      <p className="text-xs text-[#D3D6DB] truncate">
                        {worker.position} · {worker.area}
                      </p>
                      {worker.site && (
                        <p className="text-[11px] text-[#D3D6DB] truncate mt-0.5">{worker.site}</p>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 pt-3 border-t border-[#626A75] text-center">
                    <div>
                      <p className="text-[11px] text-[#D3D6DB]">Entregas</p>
                      <p className="text-sm font-bold text-white tabular-nums">{worker.totalDeliveries}</p>
                    </div>
                    <div>
                      <p className="text-[11px] text-[#D3D6DB]">Unidades</p>
                      <p className="text-sm font-bold text-[#E31B36] tabular-nums">
                        {worker.totalUnitsDelivered}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-[#D3D6DB]">Última</p>
                      <p className="text-xs font-mono-data text-white tabular-nums mt-0.5">
                        {worker.lastDeliveryDate ? formatDateEs(worker.lastDeliveryDate) : '-'}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openWorkerDossier(worker.id)}
                      className="flex-1 rounded-xl bg-[#3B4048] border border-[#626A75] py-2.5 px-3 text-xs font-semibold text-white hover:border-[#E31B36] flex items-center justify-center gap-1.5 min-h-[42px]"
                    >
                      <FileText className="w-3.5 h-3.5 text-[#E31B36]" />
                      Abrir expediente completo
                    </button>
                    {canDeliver && worker.status === 'ACTIVO' && (
                      <button
                        type="button"
                        onClick={() => onStartDeliveryForWorker(worker.id)}
                        className="rounded-xl bg-[#C8102E] hover:bg-[#A30E26] py-2.5 px-3.5 text-xs font-bold text-white flex items-center justify-center gap-1 min-h-[42px] transition"
                      >
                        <ArrowUpRight className="w-3.5 h-3.5" />
                        Entregar
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {detailDelivery && (
        <DeliveryDetailModal
          delivery={detailDelivery}
          canViewSensitiveDoc={canViewSensitiveDoc}
          onClose={() => setDetailDelivery(null)}
          onOpenDossier={() => {
            const wId = detailDelivery.workerId;
            setDetailDelivery(null);
            openWorkerDossier(wId);
          }}
          onOpenPdfModal={() => {
            const d = detailDelivery;
            setDetailDelivery(null);
            onOpenPdfModal(d);
          }}
          onDownloadPdf={() => handleQuickDownload(detailDelivery)}
        />
      )}

      {showWorkerModal && (
        <WorkerFormModal
          user={user}
          workers={workers}
          existing={editingWorker}
          onClose={() => {
            setShowWorkerModal(false);
            setEditingWorker(null);
          }}
          onSaved={(msg) => {
            onNotify(msg, 'Información de personal guardada correctamente.', 'success');
            setShowWorkerModal(false);
            setEditingWorker(null);
          }}
          onError={(err) => onNotify('No se pudo guardar el trabajador', err, 'error')}
        />
      )}
    </div>
  );
};

/* --- Delivery Detail Quick Modal --- */
const DeliveryDetailModal: React.FC<{
  delivery: Delivery;
  canViewSensitiveDoc: boolean;
  onClose: () => void;
  onOpenDossier?: () => void;
  onOpenPdfModal: () => void;
  onDownloadPdf: () => void;
}> = ({
  delivery,
  canViewSensitiveDoc,
  onClose,
  onOpenDossier,
  onOpenPdfModal,
  onDownloadPdf,
}) => {
  const [evidence, setEvidence] = useState<DeliveryEvidence | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    getDeliveryEvidence(delivery.id)
      .then((ev) => {
        if (active) setEvidence(ev);
      })
      .catch(() => {
        if (active) setEvidence(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [delivery.id]);

  return (
    <div className="fixed inset-0 z-[88] flex items-center justify-center bg-black/80 backdrop-blur-sm p-3 sm:p-5">
      <div className="w-full max-w-3xl max-h-[92vh] rounded-3xl bg-[#3B4048] border border-[#626A75] flex flex-col overflow-hidden shadow-2xl">
        <div className="px-6 py-4 border-b border-[#626A75] bg-[#30343B] flex items-center justify-between gap-3">
          <div>
            <p className="font-mono-data text-xs font-bold text-[#E31B36]">
              {delivery.actaNumber} · {formatDateEs(delivery.deliveredAtIso)} {formatTimeEs(delivery.deliveredAtIso)}
            </p>
            <h2 className="font-display text-lg font-bold text-white">
              Detalle de entrega — {delivery.workerName}
            </h2>
          </div>
          <button type="button" onClick={onClose} className="text-[#D3D6DB] hover:text-white p-1.5">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-5 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-2xl bg-[#30343B] border border-[#626A75] p-4">
            <div>
              <p className="text-[#D3D6DB]">Trabajador</p>
              <p className="text-sm font-bold text-white mt-0.5">{delivery.workerName}</p>
              <p className="text-[#D3D6DB] mt-0.5">
                {delivery.workerCode} · Doc: {maskDocumentId(delivery.workerDocumentId, canViewSensitiveDoc)}
              </p>
              <p className="text-[#D3D6DB]">
                {delivery.workerPosition} · {delivery.workerArea}
              </p>
            </div>
            <div>
              <p className="text-[#D3D6DB]">Producto entregado</p>
              <p className="text-sm font-bold text-white mt-0.5">{delivery.productName}</p>
              <p className="font-mono-data text-[#E31B36] mt-0.5">
                {delivery.productCode} · {delivery.quantity} {delivery.productUnit}
              </p>
              <p className="text-[#D3D6DB]">
                Motivo: <strong className="text-white">{formatDeliveryReasonLabel(delivery.deliveryType)}</strong>
              </p>
            </div>
            <div>
              <p className="text-[#D3D6DB]">Estado ítem / Documento interno</p>
              <p className="text-white font-semibold mt-0.5">
                {delivery.productStatus || 'Nuevo / Óptimo'}
                {delivery.internalDocNumber ? ` · ${delivery.internalDocNumber}` : ''}
              </p>
            </div>
            <div>
              <p className="text-[#D3D6DB]">Responsable</p>
              <p className="text-white font-semibold mt-0.5">{delivery.responsibleName}</p>
            </div>
          </div>

          {delivery.observations && (
            <div className="rounded-xl bg-[#30343B] border border-[#626A75] p-3.5 text-[#D3D6DB]">
              <strong className="text-white">Observaciones:</strong> {delivery.observations}
            </div>
          )}

          {loading ? (
            <p className="text-center text-[#D3D6DB] py-6">Cargando fotografías de respaldo...</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {evidence?.productPhotoDataUrl && (
                <div className="rounded-xl bg-[#30343B] border border-[#626A75] overflow-hidden">
                  <p className="px-3 py-2 font-semibold text-white border-b border-[#626A75]">
                    Producto entregado
                  </p>
                  <img
                    src={evidence.productPhotoDataUrl}
                    alt="Producto entregado"
                    className="w-full h-40 object-contain bg-black"
                  />
                </div>
              )}
              {evidence?.receiverPhotoDataUrl && (
                <div className="rounded-xl bg-[#30343B] border border-[#626A75] overflow-hidden">
                  <p className="px-3 py-2 font-semibold text-white border-b border-[#626A75]">
                    Persona que recibe
                  </p>
                  <img
                    src={evidence.receiverPhotoDataUrl}
                    alt="Persona que recibe"
                    className="w-full h-40 object-contain bg-black"
                  />
                </div>
              )}
              {evidence?.oldProductPhotoDataUrl && (
                <div className="rounded-xl bg-[#30343B] border border-[#626A75] overflow-hidden">
                  <p className="px-3 py-2 font-semibold text-white border-b border-[#626A75]">
                    Producto anterior
                  </p>
                  <img
                    src={evidence.oldProductPhotoDataUrl}
                    alt="Producto anterior"
                    className="w-full h-40 object-contain bg-black"
                  />
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-3 border-t border-[#626A75]">
            {onOpenDossier && (
              <button
                type="button"
                onClick={onOpenDossier}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#454B54] border border-[#C8102E] text-xs font-bold text-white hover:bg-[#C8102E]"
              >
                <FolderOpen className="w-4 h-4" />
                Abrir expediente completo
              </button>
            )}
            <button
              type="button"
              onClick={onOpenPdfModal}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#454B54] border border-[#626A75] text-xs font-semibold text-white hover:border-[#E31B36]"
            >
              <Eye className="w-4 h-4 text-[#E31B36]" />
              VISTA PREVIA PDF
            </button>
            <button
              type="button"
              onClick={onDownloadPdf}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#C8102E] hover:bg-[#A30E26] text-white text-xs font-bold transition"
            >
              <Download className="w-4 h-4" />
              DESCARGAR PDF
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

/* --- Worker Form Modal --- */
interface WorkerFormModalProps {
  user: UserAccount;
  workers: Worker[];
  existing: Worker | null;
  onClose: () => void;
  onSaved: (msg: string) => void;
  onError: (err: string) => void;
}

const WorkerFormModal: React.FC<WorkerFormModalProps> = ({
  user,
  workers,
  existing,
  onClose,
  onSaved,
  onError,
}) => {
  const [fullName, setFullName] = useState(existing?.fullName || '');
  const [documentId, setDocumentId] = useState(existing?.documentId || '');
  const [position, setPosition] = useState(existing?.position || '');
  const [area, setArea] = useState(existing?.area || '');
  const [hireDate, setHireDate] = useState(existing?.hireDate || formatBoliviaDateIso());
  const [status, setStatus] = useState<WorkerStatus>(existing?.status || 'ACTIVO');
  const [observations, setObservations] = useState(existing?.observations || '');
  const [photoDataUrl, setPhotoDataUrl] = useState<string | undefined>(existing?.photoDataUrl);
  const [initialUpdatedAtMs] = useState<number | null>(() =>
    extractFirestoreTimestampMs(existing?.updatedAt),
  );
  const [nextSeq, setNextSeq] = useState<number>(() => computeMaxExistingWorkerSeq(workers) + 1);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (existing) return;
    let active = true;
    fetchNextWorkerCodeSeq(workers)
      .then((seq) => {
        if (active) setNextSeq(seq);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [existing, workers]);

  const displayCode = existing
    ? existing.code
    : buildAutoWorkerCode(fullName, nextSeq);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (existing) {
        await updateWorker(
          existing.id,
          {
            fullName,
            documentId,
            position,
            area,
            photoDataUrl,
            hireDate,
            status,
            observations,
            expectedUpdatedAtMs: initialUpdatedAtMs,
          },
          user,
        );
        onSaved('Trabajador actualizado correctamente.');
      } else {
        const created = await createWorker(
          {
            fullName,
            documentId,
            position,
            area,
            photoDataUrl,
            hireDate,
            status,
            observations,
            minSeqHint: computeMaxExistingWorkerSeq(workers),
          },
          user,
        );
        onSaved(`Trabajador registrado con código ${created.code}.`);
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error al guardar trabajador');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[85] flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-5">
      <div className="w-full max-w-2xl max-h-[92vh] rounded-3xl bg-[#3B4048] border border-[#626A75] flex flex-col overflow-hidden shadow-2xl">
        <div className="px-6 py-4 border-b border-[#626A75] flex items-center justify-between">
          <h2 className="font-display text-lg font-bold text-white">
            {existing ? `Editar trabajador · ${existing.code}` : 'Registrar personal'}
          </h2>
          <button type="button" onClick={onClose} className="text-[#D3D6DB] hover:text-white p-1.5">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-white mb-1.5">
                Código único automático
              </label>
              <div className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3.5 py-2.5 flex items-center justify-between gap-2">
                <span className="font-mono-data text-sm font-extrabold text-[#E31B36]">
                  {displayCode}
                </span>
                <span className="text-[11px] text-[#D3D6DB]">
                  {existing ? 'Inmutable' : 'Automático'}
                </span>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-white mb-1.5">
                Documento de identificación
              </label>
              <input
                type="text"
                value={documentId}
                onChange={(e) => setDocumentId(e.target.value)}
                placeholder="Cédula / CI / DNI"
                className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#E31B36]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-white mb-1.5">
              Nombre completo <span className="text-[#E31B36]">*</span>
            </label>
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Ej. Ángel Varanis"
              className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#E31B36]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-white mb-1.5">
                Cargo <span className="text-[#E31B36]">*</span>
              </label>
              <input
                type="text"
                required
                value={position}
                onChange={(e) => setPosition(e.target.value)}
                placeholder="Ej. Operario"
                className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#E31B36]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-white mb-1.5">
                Área <span className="text-[#E31B36]">*</span>
              </label>
              <input
                type="text"
                required
                value={area}
                onChange={(e) => setArea(e.target.value)}
                placeholder="Ej. Producción"
                className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#E31B36]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-white mb-1.5">
                Fecha de ingreso <span className="text-[#E31B36]">*</span>
              </label>
              <div className="relative">
                <Calendar className="w-4 h-4 text-[#D3D6DB] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="date"
                  required
                  value={hireDate}
                  onChange={(e) => setHireDate(e.target.value)}
                  className="w-full rounded-xl bg-[#30343B] border border-[#626A75] pl-9 pr-3 py-2.5 text-sm text-white focus:outline-none focus:border-[#E31B36]"
                />
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-white mb-1.5">Estado laboral</label>
            <div className="grid grid-cols-2 gap-3">
              {(['ACTIVO', 'INACTIVO'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatus(st)}
                  className={`py-2.5 rounded-xl border text-xs font-bold transition ${
                    status === st
                      ? st === 'ACTIVO'
                        ? 'bg-[#C8102E] border-[#C8102E] text-white'
                        : 'bg-[#FF5C70] border-[#FF5C70] text-white'
                      : 'bg-[#30343B] border-[#626A75] text-[#D3D6DB]'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
            {existing && status === 'INACTIVO' && (
              <p className="text-[11px] text-[#FFB84D] mt-1.5">
                Al marcar como INACTIVO se conserva todo su historial de dotaciones y actas PDF.
              </p>
            )}
          </div>

          <PhotoInputField
            label="Fotografía de perfil (opcional)"
            defaultFacing="user"
            value={photoDataUrl}
            onChange={setPhotoDataUrl}
          />

          <div>
            <label className="block text-xs font-semibold text-white mb-1.5">Observaciones</label>
            <textarea
              rows={2}
              value={observations}
              onChange={(e) => setObservations(e.target.value)}
              placeholder="Talla de calzado, talla de uniforme o anotaciones relevantes..."
              className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3.5 py-2 text-sm text-white focus:outline-none focus:border-[#E31B36]"
            />
          </div>

          <div className="pt-3 flex items-center justify-end gap-3 border-t border-[#626A75]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl bg-[#454B54] border border-[#626A75] text-sm font-semibold text-white min-h-[44px]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 rounded-xl bg-[#C8102E] hover:bg-[#A30E26] text-white text-sm font-bold disabled:opacity-60 min-h-[44px] transition"
            >
              {saving ? 'Guardando...' : existing ? 'Guardar cambios' : 'Registrar personal'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
