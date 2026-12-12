import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  History,
  PackageCheck,
  Printer,
  RefreshCw,
  Search,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import {
  BoliviaServerTime,
  DELIVERY_REASON_OPTIONS,
  Delivery,
  DeliveryEvidence,
  DeliveryType,
  hasUserPermission,
  isAdminAccount,
  OldPhotoStatus,
  Product,
  UserAccount,
  Worker,
} from '../types';
import {
  logDocumentAccessAudit,
  registerDelivery,
  updateDeliveryPdfStatus,
} from '../services/inventoryService';
import { fetchBoliviaServerTime } from '../services/authClient';
import {
  computeElapsedTimeLabel,
  formatDateEs,
  formatDateTimeEs,
  formatDeliveryReasonLabel,
  maskDocumentId,
} from '../utils/imageUtils';
import {
  downloadDeliveryPdf,
  getDeliveryPdfBytes,
} from '../utils/pdfGenerator';
import { printPdfBytesInDom } from '../utils/pdfCanvasPrint';
import { PhotoInputField } from './CameraCaptureModal';

interface DeliveryFormViewProps {
  user: UserAccount;
  products: Product[];
  workers: Worker[];
  deliveries: Delivery[];
  preselectedProductId?: string | null;
  preselectedWorkerId?: string | null;
  onCancel: () => void;
  onOpenPdfModal: (delivery: Delivery, evidence?: DeliveryEvidence | null) => void;
  onNotify: (title: string, description: string, variant: 'success' | 'warning' | 'error' | 'info') => void;
}

function makeOperationId(): string {
  const rand =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : Math.random().toString(36).slice(2, 12);
  return `op_${Date.now().toString(36)}_${rand}`;
}

export const DeliveryFormView: React.FC<DeliveryFormViewProps> = ({
  user,
  products,
  workers,
  deliveries,
  preselectedProductId,
  preselectedWorkerId,
  onCancel,
  onOpenPdfModal,
  onNotify,
}) => {
  const [productId, setProductId] = useState(preselectedProductId || '');
  const [quantity, setQuantity] = useState('1');
  const [productStatus, setProductStatus] = useState('Nuevo / Óptimo');
  const [productPhotoDataUrl, setProductPhotoDataUrl] = useState<string | undefined>();

  const [workerSearch, setWorkerSearch] = useState('');
  const [workerId, setWorkerId] = useState(preselectedWorkerId || '');
  const [receiverPhotoDataUrl, setReceiverPhotoDataUrl] = useState<string | undefined>();

  const [deliveryType, setDeliveryType] = useState<DeliveryType>('DOTACION_NUEVA');
  const [wearReason, setWearReason] = useState('');
  const [oldProductPhotoDataUrl, setOldProductPhotoDataUrl] = useState<string | undefined>();
  const [oldPhotoUnavailable, setOldPhotoUnavailable] = useState(false);
  const [oldPhotoUnavailableReason, setOldPhotoUnavailableReason] = useState('');

  const [internalDocNumber, setInternalDocNumber] = useState('');
  const [workerConformity, setWorkerConformity] = useState(true);
  const [observations, setObservations] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [boliviaTime, setBoliviaTime] = useState<BoliviaServerTime | null>(null);
  const [completedResult, setCompletedResult] = useState<{
    delivery: Delivery;
    evidence: DeliveryEvidence;
    pdfError?: string;
  } | null>(null);

  const lastNotifiedPairRef = useRef<string>('');
  const operationIdRef = useRef<string>(makeOperationId());

  const canViewSensitiveDoc = isAdminAccount(user) || hasUserPermission(user, 'workersWrite');

  useEffect(() => {
    let active = true;
    const syncTime = async () => {
      const t = await fetchBoliviaServerTime();
      if (active) setBoliviaTime(t);
    };
    syncTime();
    const timer = setInterval(syncTime, 30_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  const activeWorkers = useMemo(() => workers.filter((w) => w.status === 'ACTIVO'), [workers]);
  const selectedProduct = useMemo(
    () => products.find((p) => p.id === productId) || null,
    [products, productId],
  );
  const selectedWorker = useMemo(
    () => activeWorkers.find((w) => w.id === workerId) || null,
    [activeWorkers, workerId],
  );

  const filteredWorkers = useMemo(() => {
    const q = workerSearch.trim().toLowerCase();
    if (!q) return activeWorkers;
    return activeWorkers.filter(
      (w) =>
        w.fullName.toLowerCase().includes(q) ||
        w.code.toLowerCase().includes(q) ||
        w.area.toLowerCase().includes(q) ||
        w.position.toLowerCase().includes(q),
    );
  }, [activeWorkers, workerSearch]);

  const previousDeliveriesForPair = useMemo(() => {
    if (!productId || !workerId) return [];
    return deliveries
      .filter((d) => d.productId === productId && d.workerId === workerId)
      .sort((a, b) => b.deliveredAtIso.localeCompare(a.deliveredAtIso));
  }, [deliveries, productId, workerId]);

  const latestPreviousDelivery = previousDeliveriesForPair[0] || null;
  const elapsedSinceLast = latestPreviousDelivery
    ? computeElapsedTimeLabel(
        latestPreviousDelivery.deliveredAtIso,
        boliviaTime?.utcIso || new Date().toISOString(),
      )
    : null;

  useEffect(() => {
    if (productId && workerId && latestPreviousDelivery) {
      const pairKey = `${productId}:${workerId}:${latestPreviousDelivery.id}`;
      if (lastNotifiedPairRef.current !== pairKey) {
        lastNotifiedPairRef.current = pairKey;
        onNotify(
          'Se detectó una entrega anterior a este trabajador.',
          `${latestPreviousDelivery.productName} · Última entrega el ${formatDateEs(
            latestPreviousDelivery.deliveredAtIso,
          )} (${elapsedSinceLast}).`,
          'info',
        );
      }
    }
  }, [productId, workerId, latestPreviousDelivery, elapsedSinceLast, onNotify]);

  const selectedReasonMeta = useMemo(
    () =>
      DELIVERY_REASON_OPTIONS.find((r) => r.value === deliveryType) || DELIVERY_REASON_OPTIONS[0],
    [deliveryType],
  );

  const qtyNum = Number(quantity || 0);
  const stockAfter = selectedProduct
    ? Number((selectedProduct.stock - (Number.isNaN(qtyNum) ? 0 : qtyNum)).toFixed(2))
    : 0;

  const canConfirm = useMemo(() => {
    if (!selectedProduct || !selectedWorker) return false;
    if (qtyNum <= 0 || Number.isNaN(qtyNum)) return false;
    if (selectedProduct.integerOnly && !Number.isInteger(qtyNum)) return false;
    if (selectedProduct.stock < qtyNum) return false;
    if (!productPhotoDataUrl || !receiverPhotoDataUrl) return false;
    if (
      selectedReasonMeta.requiresOldItemEvidence &&
      oldPhotoUnavailable &&
      !oldPhotoUnavailableReason.trim()
    ) {
      return false;
    }
    return true;
  }, [
    selectedProduct,
    selectedWorker,
    qtyNum,
    productPhotoDataUrl,
    receiverPhotoDataUrl,
    selectedReasonMeta,
    oldPhotoUnavailable,
    oldPhotoUnavailableReason,
  ]);

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    if (!selectedProduct) {
      onNotify('Selecciona un producto', 'Debes elegir el producto a entregar.', 'warning');
      return;
    }
    if (selectedProduct.stock <= 0) {
      onNotify('Este producto está agotado.', `${selectedProduct.name} tiene stock 0.`, 'error');
      return;
    }
    if (qtyNum <= 0 || selectedProduct.stock < qtyNum) {
      onNotify(
        'Stock insuficiente.',
        `Disponible: ${selectedProduct.stock} ${selectedProduct.unit}.`,
        'error',
      );
      return;
    }
    if (selectedProduct.integerOnly && !Number.isInteger(qtyNum)) {
      onNotify(
        'Cantidad no válida',
        `El producto se controla por ${selectedProduct.unit} enteras.`,
        'error',
      );
      return;
    }
    if (!selectedWorker) {
      onNotify('Selecciona un trabajador', 'Debes seleccionar quién recibe la dotación.', 'warning');
      return;
    }
    if (!productPhotoDataUrl) {
      onNotify(
        'La fotografía del producto es obligatoria.',
        'Captura o adjunta una foto del producto que se entrega.',
        'error',
      );
      return;
    }
    if (!receiverPhotoDataUrl) {
      onNotify(
        'La fotografía de quien recibe es obligatoria.',
        'Toma una fotografía de evidencia de recepción en este momento.',
        'error',
      );
      return;
    }

    const oldStatus: OldPhotoStatus =
      !selectedReasonMeta.requiresOldItemEvidence && !oldProductPhotoDataUrl
        ? 'NO_APLICA'
        : oldProductPhotoDataUrl
        ? 'DISPONIBLE'
        : oldPhotoUnavailable
        ? 'NO_DISPONIBLE'
        : 'NO_APLICA';

    setSubmitting(true);
    try {
      const res = await registerDelivery(
        {
          operationId: operationIdRef.current,
          productId: selectedProduct.id,
          workerId: selectedWorker.id,
          quantity: qtyNum,
          deliveryType,
          productStatus,
          internalDocNumber,
          workerConformity,
          productPhotoDataUrl,
          receiverPhotoDataUrl,
          wearReason: wearReason.trim() || undefined,
          oldProductPhotoDataUrl: !oldPhotoUnavailable ? oldProductPhotoDataUrl : undefined,
          oldProductPhotoStatus: oldStatus,
          oldProductPhotoUnavailableReason: oldPhotoUnavailable
            ? oldPhotoUnavailableReason
            : undefined,
          observations,
          previousDelivery: latestPreviousDelivery,
        },
        user,
      );

      onNotify(
        'Entrega registrada correctamente.',
        `Stock descontado (${res.delivery.previousStock} → ${res.delivery.newStock}). Acta ${res.delivery.actaNumber}.`,
        'success',
      );

      let pdfErr: string | undefined;
      try {
        await getDeliveryPdfBytes(res.delivery, res.evidence, {
          canViewSensitiveDoc,
        });
        onNotify('Acta PDF generada.', res.delivery.pdfFilename, 'success');
      } catch (err) {
        pdfErr = err instanceof Error ? err.message : 'Error generando el PDF';
        await updateDeliveryPdfStatus(res.delivery.id, 'ERROR').catch(() => undefined);
      }

      setCompletedResult({
        delivery: res.delivery,
        evidence: res.evidence,
        pdfError: pdfErr,
      });
    } catch (err) {
      onNotify(
        'No se pudo confirmar la entrega',
        err instanceof Error ? err.message : 'Error de transacción en el servidor',
        'error',
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (completedResult) {
    const { delivery, evidence, pdfError } = completedResult;
    return (
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="rounded-3xl bg-[#3B4048] border border-[#C8102E]/60 p-6 sm:p-8 text-center space-y-5 shadow-xl">
          <div className="w-16 h-16 rounded-2xl bg-[#C8102E]/20 border border-[#C8102E]/60 flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-9 h-9 text-[#E31B36]" />
          </div>
          <div>
            <p className="text-xs font-mono-data font-bold text-[#E31B36]">
              {delivery.actaNumber} · VERIFICACIÓN {delivery.verificationCode || 'OK'}
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-white mt-1">
              Entrega registrada y documentada
            </h1>
            <p className="text-sm text-[#D3D6DB] mt-2">
              Se entregaron{' '}
              <strong className="text-white tabular-nums">
                {delivery.quantity} {delivery.productUnit}
              </strong>{' '}
              de <strong className="text-white">{delivery.productName}</strong> ({delivery.productCode}) a{' '}
              <strong className="text-white">{delivery.workerName}</strong>. Stock restante:{' '}
              <strong className="text-[#E31B36] tabular-nums">{delivery.newStock}</strong>.
            </p>
          </div>

          {pdfError && (
            <div className="rounded-xl bg-[#FF5C70]/15 border border-[#FF5C70]/40 p-3 text-xs text-[#FF5C70]">
              El inventario ya fue descontado correctamente, pero el PDF tuvo un problema: {pdfError}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => onOpenPdfModal(delivery, evidence)}
              className="inline-flex items-center gap-2 rounded-xl bg-[#454B54] border border-[#626A75] px-4 py-3 text-xs font-semibold text-white hover:border-[#E31B36] min-h-[44px]"
            >
              <Eye className="w-4 h-4 text-[#E31B36]" />
              Vista previa PDF
            </button>
            <button
              type="button"
              onClick={async () => {
                await downloadDeliveryPdf(delivery, evidence, { canViewSensitiveDoc });
                logDocumentAccessAudit(
                  'PDF_ACTA_DESCARGADA',
                  `Descarga inmediata de acta ${delivery.actaNumber} (${delivery.workerName}).`,
                  delivery.id,
                  user,
                ).catch(() => undefined);
              }}
              className="inline-flex items-center gap-2 rounded-xl bg-[#C8102E] hover:bg-[#A30E26] px-5 py-3 text-xs font-bold text-white min-h-[44px] transition"
            >
              <Download className="w-4 h-4" />
              Descargar PDF
            </button>
            <button
              type="button"
              onClick={async () => {
                const { bytes } = await getDeliveryPdfBytes(delivery, evidence, { canViewSensitiveDoc });
                await printPdfBytesInDom(bytes);
                logDocumentAccessAudit(
                  'PDF_ACTA_IMPRESA',
                  `Impresión inmediata de acta ${delivery.actaNumber} (${delivery.workerName}).`,
                  delivery.id,
                  user,
                ).catch(() => undefined);
              }}
              className="inline-flex items-center gap-2 rounded-xl bg-[#454B54] border border-[#626A75] px-4 py-3 text-xs font-semibold text-white hover:border-white min-h-[44px]"
            >
              <Printer className="w-4 h-4" />
              Imprimir PDF
            </button>
          </div>

          <div className="pt-4 border-t border-[#626A75] flex flex-wrap items-center justify-center gap-4">
            <button
              type="button"
              onClick={() => {
                operationIdRef.current = makeOperationId();
                setCompletedResult(null);
                setProductPhotoDataUrl(undefined);
                setReceiverPhotoDataUrl(undefined);
                setOldProductPhotoDataUrl(undefined);
                setInternalDocNumber('');
                setObservations('');
                setWearReason('');
              }}
              className="text-xs font-semibold text-[#E31B36] hover:underline"
            >
              Registrar otra entrega
            </button>
            <button
              type="button"
              onClick={onCancel}
              className="text-xs font-semibold text-[#D3D6DB] hover:text-white"
            >
              Volver al panel principal
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleConfirm} className="max-w-5xl mx-auto space-y-6 pb-8">
      {/* Top Title */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#D3D6DB] hover:text-white mb-2"
          >
            <ArrowLeft className="w-4 h-4" />
            Volver
          </button>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-white">
            Registrar entrega de producto
          </h1>
          <p className="text-sm text-[#D3D6DB] mt-0.5">
            Evidencia fotográfica obligatoria, control histórico automático y acta PDF instantánea
          </p>
        </div>

        <div className="rounded-2xl bg-[#3B4048] border border-[#626A75] px-4 py-2.5 text-xs flex items-center gap-2.5">
          <Clock className="w-4 h-4 text-[#E31B36]" />
          <div>
            <p className="text-[10px] text-[#D3D6DB] uppercase">Hora oficial servidor · Bolivia</p>
            <p className="font-mono-data font-bold text-white tabular-nums">
              {boliviaTime ? `${boliviaTime.dateDisplay} ${boliviaTime.timeShort} (UTC-4)` : formatDateTimeEs(new Date())}
            </p>
          </div>
        </div>
      </div>

      {/* SECCIÓN 1 — PRODUCTO */}
      <section className="rounded-3xl bg-[#3B4048] border border-[#626A75] p-5 sm:p-6 space-y-5">
        <div className="flex items-center gap-2.5 border-b border-[#626A75] pb-3">
          <PackageCheck className="w-5 h-5 text-[#E31B36]" />
          <h2 className="font-display text-base sm:text-lg font-bold text-white">
            Sección 1 — Producto a entregar
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
          <div className="md:col-span-5">
            <label className="block text-xs font-semibold text-white mb-1.5">
              Producto <span className="text-[#E31B36]">*</span>
            </label>
            <select
              required
              value={productId}
              onChange={(e) => setProductId(e.target.value)}
              className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3.5 py-3 text-sm text-white focus:outline-none focus:border-[#E31B36]"
            >
              <option value="">Selecciona un producto...</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.sku || p.code} — {p.name} (Stock: {p.stock} {p.unit})
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs font-semibold text-white mb-1.5">SKU</label>
            <div className="rounded-xl bg-[#30343B] border border-[#626A75] px-3.5 py-3 text-sm font-mono-data text-[#E31B36] truncate">
              {selectedProduct ? selectedProduct.sku || selectedProduct.code : '---'}
            </div>
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs font-semibold text-white mb-1.5">Stock disponible</label>
            <div
              className={`rounded-xl bg-[#30343B] border border-[#626A75] px-3.5 py-3 text-sm font-bold tabular-nums ${
                !selectedProduct
                  ? 'text-[#D3D6DB]'
                  : selectedProduct.stock <= 0
                  ? 'text-[#FF5C70]'
                  : selectedProduct.stock <= selectedProduct.minStock
                  ? 'text-[#FFB84D]'
                  : 'text-white'
              }`}
            >
              {selectedProduct ? `${selectedProduct.stock} ${selectedProduct.unit}` : '---'}
            </div>
          </div>

          <div className="md:col-span-3 grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-semibold text-white mb-1.5">
                Cantidad <span className="text-[#E31B36]">*</span>
              </label>
              <input
                type="number"
                required
                min={selectedProduct?.integerOnly ? 1 : 0.1}
                step={selectedProduct?.integerOnly ? 1 : 0.1}
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3 py-3 text-sm font-bold text-white tabular-nums focus:outline-none focus:border-[#E31B36]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-white mb-1.5">Estado ítem</label>
              <select
                value={productStatus}
                onChange={(e) => setProductStatus(e.target.value)}
                className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-2.5 py-3 text-xs text-white focus:outline-none focus:border-[#E31B36]"
              >
                <option value="Nuevo / Óptimo">Nuevo / Óptimo</option>
                <option value="Nuevo sellado">Nuevo sellado</option>
                <option value="Reacondicionado">Reacondicionado</option>
                <option value="Verificado OK">Verificado OK</option>
              </select>
            </div>
          </div>
        </div>

        {selectedProduct && (
          <div className="rounded-2xl bg-[#30343B] border border-[#626A75] p-3.5 flex items-center gap-3.5">
            {selectedProduct.photoDataUrl && (
              <img
                src={selectedProduct.photoDataUrl}
                alt={selectedProduct.name}
                className="w-14 h-14 rounded-xl object-cover border border-[#626A75] shrink-0"
              />
            )}
            <div className="text-xs min-w-0">
              <p className="font-bold text-white truncate">{selectedProduct.name}</p>
              <p className="text-[#D3D6DB]">
                {selectedProduct.category}
                {selectedProduct.supplierName ? ` · Proveedor: ${selectedProduct.supplierName}` : ''}
                {selectedProduct.brand ? ` · Marca: ${selectedProduct.brand}` : ''}
                {selectedProduct.model ? ` · Modelo: ${selectedProduct.model}` : ''}
              </p>
            </div>
          </div>
        )}

        {selectedProduct && selectedProduct.stock <= 0 && (
          <div className="rounded-xl bg-[#FF5C70]/15 border border-[#FF5C70]/40 p-3 text-xs text-[#FF5C70] flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            Este producto está agotado. Registra un ingreso antes de realizar entregas.
          </div>
        )}

        {selectedProduct && qtyNum > selectedProduct.stock && selectedProduct.stock > 0 && (
          <div className="rounded-xl bg-[#FF5C70]/15 border border-[#FF5C70]/40 p-3 text-xs text-[#FF5C70] flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            Stock insuficiente: solo hay {selectedProduct.stock} {selectedProduct.unit} disponibles.
          </div>
        )}

        <PhotoInputField
          label="Fotografía del producto entregado"
          required
          helperText="Campo obligatorio: captura o adjunta la imagen del producto físico que se está entregando."
          value={productPhotoDataUrl}
          defaultFacing="environment"
          onChange={setProductPhotoDataUrl}
        />
      </section>

      {/* SECCIÓN 2 — PERSONA QUE RECIBE */}
      <section className="rounded-3xl bg-[#3B4048] border border-[#626A75] p-5 sm:p-6 space-y-5">
        <div className="flex items-center gap-2.5 border-b border-[#626A75] pb-3">
          <UserCheck className="w-5 h-5 text-[#E31B36]" />
          <h2 className="font-display text-base sm:text-lg font-bold text-white">
            Sección 2 — Persona que recibe
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
          <div className="md:col-span-5 relative">
            <label className="block text-xs font-semibold text-white mb-1.5">
              Buscar trabajador
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-[#D3D6DB] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={workerSearch}
                onChange={(e) => setWorkerSearch(e.target.value)}
                placeholder="Filtrar por nombre, código o área..."
                className="w-full rounded-xl bg-[#30343B] border border-[#626A75] pl-10 pr-4 py-3 text-sm text-white focus:outline-none focus:border-[#E31B36]"
              />
            </div>
          </div>

          <div className="md:col-span-7">
            <label className="block text-xs font-semibold text-white mb-1.5">
              Seleccionar personal <span className="text-[#E31B36]">*</span>
            </label>
            <select
              required
              value={workerId}
              onChange={(e) => setWorkerId(e.target.value)}
              className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-3.5 py-3 text-sm text-white focus:outline-none focus:border-[#E31B36]"
            >
              <option value="">Selecciona un trabajador activo...</option>
              {filteredWorkers.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.code} — {w.fullName} ({w.position} · {w.area})
                </option>
              ))}
            </select>
          </div>
        </div>

        {selectedWorker && (
          <div className="rounded-2xl bg-[#30343B] border border-[#626A75] p-4 flex flex-col sm:flex-row items-start sm:items-center gap-4">
            {selectedWorker.photoDataUrl && (
              <img
                src={selectedWorker.photoDataUrl}
                alt={selectedWorker.fullName}
                className="w-16 h-16 rounded-2xl object-cover border border-[#626A75] shrink-0"
              />
            )}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-2 flex-1 w-full text-xs">
              <div>
                <span className="text-[#D3D6DB]">Nombre:</span>{' '}
                <strong className="text-white">{selectedWorker.fullName}</strong>
              </div>
              <div>
                <span className="text-[#D3D6DB]">Código:</span>{' '}
                <strong className="font-mono-data text-[#E31B36]">{selectedWorker.code}</strong>
              </div>
              <div>
                <span className="text-[#D3D6DB]">Documento:</span>{' '}
                <strong className="text-white">
                  {maskDocumentId(selectedWorker.documentId, canViewSensitiveDoc)}
                </strong>
              </div>
              <div>
                <span className="text-[#D3D6DB]">Cargo:</span>{' '}
                <strong className="text-white">{selectedWorker.position}</strong>
              </div>
              <div>
                <span className="text-[#D3D6DB]">Área:</span>{' '}
                <strong className="text-white">{selectedWorker.area}</strong>
              </div>
              {selectedWorker.site && (
                <div>
                  <span className="text-[#D3D6DB]">Sucursal / Sede:</span>{' '}
                  <strong className="text-white">{selectedWorker.site}</strong>
                </div>
              )}
            </div>
          </div>
        )}

        <PhotoInputField
          label="Fotografía de quien recibe (evidencia de recepción)"
          required
          helperText="Obligatorio: toma una fotografía actual del trabajador recibiendo el producto."
          value={receiverPhotoDataUrl}
          defaultFacing="user"
          onChange={setReceiverPhotoDataUrl}
        />
      </section>

      {/* SECCIÓN 3 — MOTIVO DE ENTREGA (6 Opciones Oficiales) */}
      <section className="rounded-3xl bg-[#3B4048] border border-[#626A75] p-5 sm:p-6 space-y-5">
        <div className="flex items-center gap-2.5 border-b border-[#626A75] pb-3">
          <RefreshCw className="w-5 h-5 text-[#E31B36]" />
          <h2 className="font-display text-base sm:text-lg font-bold text-white">
            Sección 3 — Motivo de entrega
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {DELIVERY_REASON_OPTIONS.map((opt) => {
            const selected = deliveryType === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => setDeliveryType(opt.value)}
                className={`text-left rounded-2xl p-4 border transition ${
                  selected
                    ? 'bg-[#C8102E]/20 border-[#C8102E]'
                    : 'bg-[#30343B] border-[#626A75] hover:border-[#D3D6DB]'
                }`}
              >
                <p
                  className={`font-display text-sm font-extrabold ${
                    selected ? 'text-[#E31B36]' : 'text-white'
                  }`}
                >
                  {opt.label}
                </p>
                <p className="text-[11px] text-[#D3D6DB] mt-1 leading-snug">{opt.description}</p>
              </button>
            );
          })}
        </div>

        {(selectedReasonMeta.requiresOldItemEvidence ||
          deliveryType === 'REPOSICION_PERDIDA' ||
          deliveryType === 'ENTREGA_EXTRAORDINARIA' ||
          deliveryType === 'OTRO') && (
          <div className="rounded-2xl bg-[#30343B] border border-[#C8102E]/50 p-5 space-y-4">
            {latestPreviousDelivery && (
              <div className="rounded-xl bg-[#3B4048] border border-[#626A75] p-3.5 text-xs space-y-1">
                <p className="font-semibold text-[#E31B36]">
                  Última entrega registrada del mismo producto:
                </p>
                <p className="text-white">
                  Fecha: <strong>{formatDateEs(latestPreviousDelivery.deliveredAtIso)}</strong> ·
                  Cantidad anterior:{' '}
                  <strong>
                    {latestPreviousDelivery.quantity} {latestPreviousDelivery.productUnit}
                  </strong>{' '}
                  · Tiempo transcurrido: <strong className="text-[#E31B36]">{elapsedSinceLast}</strong>
                </p>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-white mb-1.5">
                {selectedReasonMeta.requiresOldItemEvidence
                  ? 'Descripción del desgaste o daño'
                  : 'Justificación / detalle del motivo'}
              </label>
              <input
                type="text"
                value={wearReason}
                onChange={(e) => setWearReason(e.target.value)}
                placeholder={
                  selectedReasonMeta.requiresOldItemEvidence
                    ? 'Ej. Desgaste severo de suela o rotura tras uso operativo'
                    : 'Ej. Motivo detallado de la asignación...'
                }
                className="w-full rounded-xl bg-[#3B4048] border border-[#626A75] px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#E31B36]"
              />
            </div>

            {selectedReasonMeta.requiresOldItemEvidence && (
              <div className="space-y-3">
                <label className="inline-flex items-center gap-2.5 text-xs font-medium text-[#D3D6DB] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={oldPhotoUnavailable}
                    onChange={(e) => {
                      setOldPhotoUnavailable(e.target.checked);
                      if (e.target.checked) setOldProductPhotoDataUrl(undefined);
                    }}
                    className="rounded border-[#626A75] accent-[#C8102E] w-4 h-4"
                  />
                  Fotografía del producto anterior no disponible
                </label>

                {oldPhotoUnavailable ? (
                  <div>
                    <label className="block text-xs font-semibold text-white mb-1.5">
                      Motivo por el que no está disponible la foto anterior{' '}
                      <span className="text-[#E31B36]">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={oldPhotoUnavailableReason}
                      onChange={(e) => setOldPhotoUnavailableReason(e.target.value)}
                      placeholder="Ej. Producto extraviado o retenido en campo remoto"
                      className="w-full rounded-xl bg-[#3B4048] border border-[#626A75] px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#E31B36]"
                    />
                  </div>
                ) : (
                  <PhotoInputField
                    label="Fotografía del producto anterior desgastado / dañado"
                    helperText="Registra el estado físico del elemento que se está reemplazando."
                    value={oldProductPhotoDataUrl}
                    defaultFacing="environment"
                    onChange={setOldProductPhotoDataUrl}
                  />
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {/* SECCIÓN 4 — CONTROL HISTÓRICO */}
      <section className="rounded-3xl bg-[#3B4048] border border-[#626A75] p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-2.5 border-b border-[#626A75] pb-3">
          <History className="w-5 h-5 text-[#E31B36]" />
          <h2 className="font-display text-base sm:text-lg font-bold text-white">
            Sección 4 — Control histórico automático
          </h2>
        </div>

        {!selectedProduct || !selectedWorker ? (
          <p className="text-sm text-[#D3D6DB]">
            Selecciona un producto y un trabajador para verificar automáticamente entregas anteriores.
          </p>
        ) : latestPreviousDelivery ? (
          <div className="rounded-2xl bg-[#454B54] border border-[#FFB84D]/55 p-4 space-y-2">
            <p className="text-xs font-mono-data font-bold text-[#FFB84D] uppercase">
              Historial de este producto
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div>
                <span className="text-[#D3D6DB]">Trabajador:</span>{' '}
                <strong className="text-white block mt-0.5">{selectedWorker.fullName}</strong>
              </div>
              <div>
                <span className="text-[#D3D6DB]">Producto:</span>{' '}
                <strong className="text-white block mt-0.5">{selectedProduct.name}</strong>
              </div>
              <div>
                <span className="text-[#D3D6DB]">Última entrega:</span>{' '}
                <strong className="text-white block mt-0.5">
                  {formatDateEs(latestPreviousDelivery.deliveredAtIso)}
                </strong>
              </div>
              <div>
                <span className="text-[#D3D6DB]">Tiempo transcurrido:</span>{' '}
                <strong className="text-[#FFB84D] block mt-0.5">{elapsedSinceLast}</strong>
              </div>
            </div>
            <p className="text-xs text-[#D3D6DB] pt-1">
              Motivo anterior:{' '}
              <strong className="text-white">
                {formatDeliveryReasonLabel(latestPreviousDelivery.deliveryType)}
              </strong>{' '}
              · Cantidad anterior:{' '}
              <strong className="text-white tabular-nums">
                {latestPreviousDelivery.quantity} {latestPreviousDelivery.productUnit}
              </strong>{' '}
              · Total histórico de entregas de este ítem:{' '}
              <strong className="text-white tabular-nums">{previousDeliveriesForPair.length}</strong>
            </p>
          </div>
        ) : (
          <div className="rounded-2xl bg-[#30343B] border border-[#626A75] p-4 text-sm text-[#D3D6DB]">
            No se encontraron entregas anteriores de este producto a esta persona.
          </div>
        )}
      </section>

      {/* SECCIÓN 5 — DOCUMENTO INTERNO, OBSERVACIONES Y CONFORMIDAD */}
      <section className="rounded-3xl bg-[#3B4048] border border-[#626A75] p-5 sm:p-6 space-y-4">
        <h2 className="font-display text-base sm:text-lg font-bold text-white">
          Sección 5 — Respaldo interno, observaciones y conformidad
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-white mb-1.5">
              Número de documento interno (opcional)
            </label>
            <input
              type="text"
              value={internalDocNumber}
              onChange={(e) => setInternalDocNumber(e.target.value)}
              placeholder="Ej. VALE-ALM-2026-041"
              className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-4 py-2.5 text-sm text-white focus:outline-none focus:border-[#E31B36]"
            />
          </div>

          <div className="flex items-end">
            <label className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-4 py-2.5 flex items-center gap-3 text-xs text-white cursor-pointer">
              <input
                type="checkbox"
                checked={workerConformity}
                onChange={(e) => setWorkerConformity(e.target.checked)}
                className="w-4 h-4 accent-[#C8102E] rounded shrink-0"
              />
              <span>
                Conformidad del trabajador: declara recibir el ítem en buen estado y conforme
              </span>
            </label>
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-white mb-1.5">Observaciones</label>
          <textarea
            rows={3}
            value={observations}
            onChange={(e) => setObservations(e.target.value)}
            placeholder="Ej. Se realiza reposición de botas por desgaste de la suela. Se verifica el producto anterior."
            className="w-full rounded-xl bg-[#30343B] border border-[#626A75] px-4 py-3 text-sm text-white focus:outline-none focus:border-[#E31B36]"
          />
        </div>
      </section>

      {/* SECCIÓN 6 — RESPONSABLE */}
      <section className="rounded-3xl bg-[#3B4048] border border-[#626A75] p-5 sm:p-6 space-y-3">
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="w-5 h-5 text-[#E31B36]" />
          <h2 className="font-display text-base sm:text-lg font-bold text-white">
            Sección 6 — Responsable del registro
          </h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-2xl bg-[#30343B] border border-[#626A75] p-4 text-xs">
          <div>
            <span className="text-[#D3D6DB]">Usuario autenticado:</span>
            <p className="text-sm font-bold text-white mt-0.5">{user.displayName}</p>
          </div>
          <div>
            <span className="text-[#D3D6DB]">Usuario / Rol:</span>
            <p className="text-sm font-semibold text-white mt-0.5 truncate">
              {user.username || user.email} · {user.role}
            </p>
          </div>
          <div>
            <span className="text-[#D3D6DB]">Fecha y hora oficial (Bolivia):</span>
            <p className="text-sm font-mono-data text-[#E31B36] mt-0.5">
              {boliviaTime ? `${boliviaTime.dateDisplay} · ${boliviaTime.timeShort}` : formatDateTimeEs(new Date())}
            </p>
          </div>
        </div>
      </section>

      {/* SECCIÓN 7 — RESUMEN Y CONFIRMACIÓN */}
      <section className="rounded-3xl bg-[#454B54] border border-[#C8102E]/60 p-5 sm:p-6 space-y-5 shadow-lg">
        <h2 className="font-display text-lg font-bold text-white">
          Sección 7 — Resumen de entrega
        </h2>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4 text-xs">
          <div>
            <span className="text-[#D3D6DB]">Producto</span>
            <p className="text-sm font-bold text-white mt-0.5">
              {selectedProduct?.name || 'Sin seleccionar'}
            </p>
          </div>
          <div>
            <span className="text-[#D3D6DB]">SKU / Cantidad</span>
            <p className="text-sm font-mono-data font-bold text-[#E31B36] mt-0.5 tabular-nums">
              {selectedProduct
                ? `${selectedProduct.sku || selectedProduct.code} · ${qtyNum} ${selectedProduct.unit}`
                : '---'}
            </p>
          </div>
          <div>
            <span className="text-[#D3D6DB]">Stock actual → posterior</span>
            <p className="text-sm font-bold text-white mt-0.5 tabular-nums">
              {selectedProduct ? `${selectedProduct.stock} → ${stockAfter}` : '---'}
            </p>
          </div>
          <div>
            <span className="text-[#D3D6DB]">Motivo</span>
            <p className="text-sm font-bold text-white mt-0.5">
              {formatDeliveryReasonLabel(deliveryType)}
            </p>
          </div>
          <div>
            <span className="text-[#D3D6DB]">Trabajador</span>
            <p className="text-sm font-bold text-white mt-0.5">
              {selectedWorker?.fullName || 'Sin seleccionar'}
            </p>
          </div>
          <div>
            <span className="text-[#D3D6DB]">Cargo y área</span>
            <p className="text-sm font-semibold text-white mt-0.5">
              {selectedWorker ? `${selectedWorker.position} · ${selectedWorker.area}` : '---'}
            </p>
          </div>
          <div>
            <span className="text-[#D3D6DB]">Evidencias fotográficas</span>
            <p className="text-sm font-semibold text-white mt-0.5 flex items-center gap-1.5">
              <Camera className="w-3.5 h-3.5 text-[#E31B36]" />
              {[productPhotoDataUrl, receiverPhotoDataUrl, oldProductPhotoDataUrl].filter(Boolean).length}{' '}
              adjuntas
            </p>
          </div>
          <div>
            <span className="text-[#D3D6DB]">Conformidad / Doc</span>
            <p className="text-sm font-semibold text-white mt-0.5 truncate">
              {workerConformity ? 'Conforme' : 'Pendiente'}
              {internalDocNumber ? ` · ${internalDocNumber}` : ''}
            </p>
          </div>
        </div>

        <div className="pt-2 flex flex-col sm:flex-row items-center justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="w-full sm:w-auto px-5 py-3.5 rounded-2xl bg-[#3B4048] border border-[#626A75] text-sm font-semibold text-white min-h-[48px]"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={submitting || !canConfirm}
            className="w-full sm:w-auto px-8 py-3.5 rounded-2xl bg-[#C8102E] hover:bg-[#A30E26] text-white text-sm font-extrabold tracking-wide disabled:opacity-45 transition min-h-[50px] shadow-lg"
          >
            {submitting ? 'PROCESANDO ENTREGA Y ACTA PDF...' : 'CONFIRMAR ENTREGA'}
          </button>
        </div>
      </section>
    </form>
  );
};
