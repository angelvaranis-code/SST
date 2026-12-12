import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Delivery,
  DeliveryEvidence,
  IntakeEvidence,
  Movement,
  Product,
  UserAccount,
  hasUserPermission,
  isAdminAccount,
} from '../types';
import {
  getDeliveryEvidence,
  getIntakeEvidence,
  logDocumentAccessAudit,
  resolveIntakeEvidencePhotos,
} from '../services/inventoryService';
import {
  getDeliveryPdfBytes,
  getIntakeReceiptPdfBytes,
} from '../utils/pdfGenerator';
import { assertSinglePageLetterPdfBytes } from '../utils/pdfSinglePageGuard';
import {
  buildReceiptPdfFilename,
  formatDateEs,
  formatDeliveryReasonLabel,
  formatReceiptDocumentTypeLabel,
  formatTimeEs,
  maskDocumentId,
} from '../utils/imageUtils';
import { SstPdfViewerEvidenceSection, SstPdfViewerModal } from './SstPdfViewerModal';

export type PdfPreviewTarget =
  | {
      kind: 'delivery';
      delivery: Delivery;
      evidence?: DeliveryEvidence | null;
    }
  | {
      kind: 'movement';
      movement: Movement;
      product?: Product | null;
      evidence?: IntakeEvidence | null;
    };

interface PdfPreviewModalProps {
  user?: UserAccount;
  target?: PdfPreviewTarget;
  /** Backwards-compatible prop when opened from delivery callers */
  delivery?: Delivery;
  preloadedEvidence?: DeliveryEvidence | null;
  onClose: () => void;
}

export const PdfPreviewModal: React.FC<PdfPreviewModalProps> = ({
  user,
  target,
  delivery: legacyDelivery,
  preloadedEvidence,
  onClose,
}) => {
  const resolvedTarget: PdfPreviewTarget | null = useMemo(() => {
    if (target) return target;
    if (legacyDelivery) {
      return {
        kind: 'delivery',
        delivery: legacyDelivery,
        evidence: preloadedEvidence ?? null,
      };
    }
    return null;
  }, [target, legacyDelivery, preloadedEvidence]);

  const [deliveryEvidence, setDeliveryEvidence] = useState<DeliveryEvidence | null>(
    resolvedTarget?.kind === 'delivery' ? (resolvedTarget.evidence ?? null) : null,
  );
  const [intakeEvidence, setIntakeEvidence] = useState<IntakeEvidence | null>(
    resolvedTarget?.kind === 'movement' ? (resolvedTarget.evidence ?? null) : null,
  );
  const [loading, setLoading] = useState<boolean>(true);
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [filename, setFilename] = useState<string>('documento.pdf');
  const [errorText, setErrorText] = useState<string | null>(null);
  const auditRef = useRef<string | null>(null);

  const canViewSensitiveDoc = isAdminAccount(user) || hasUserPermission(user, 'workersWrite');

  const targetKey =
    resolvedTarget?.kind === 'delivery'
      ? `del:${resolvedTarget.delivery.id}`
      : resolvedTarget?.kind === 'movement'
      ? `mov:${resolvedTarget.movement.id}`
      : '';

  // Load evidence if not preloaded
  useEffect(() => {
    if (!resolvedTarget) return;
    let active = true;
    setLoading(true);
    setErrorText(null);
    setPdfBytes(null);

    const load = async () => {
      try {
        if (resolvedTarget.kind === 'delivery') {
          let ev = resolvedTarget.evidence ?? null;
          if (!ev) {
            ev = await getDeliveryEvidence(resolvedTarget.delivery.id).catch(() => null);
          }
          if (!active) return;
          setDeliveryEvidence(ev);
          const result = await getDeliveryPdfBytes(resolvedTarget.delivery, ev, {
            canViewSensitiveDoc,
          });
          assertSinglePageLetterPdfBytes(result.bytes, resolvedTarget.delivery.actaNumber);
          if (!active) return;
          setPdfBytes(result.bytes);
          setFilename(result.filename);

          if (user && auditRef.current !== targetKey) {
            auditRef.current = targetKey;
            logDocumentAccessAudit(
              'PDF_ACTA_VISTA',
              `Vista previa del acta ${resolvedTarget.delivery.actaNumber} (${resolvedTarget.delivery.workerName}).`,
              resolvedTarget.delivery.id,
              user,
            ).catch(() => undefined);
          }
        } else {
          let ev = resolvedTarget.evidence ?? null;
          if (!ev) {
            ev = await getIntakeEvidence(resolvedTarget.movement.id).catch(() => null);
          }
          if (!active) return;
          setIntakeEvidence(ev);
          const result = await getIntakeReceiptPdfBytes({
            movement: resolvedTarget.movement,
            product: resolvedTarget.product ?? null,
            evidence: ev,
          });
          assertSinglePageLetterPdfBytes(
            result.bytes,
            resolvedTarget.movement.receiptNumber || resolvedTarget.movement.movementNumber,
          );
          if (!active) return;
          setPdfBytes(result.bytes);
          setFilename(result.filename);
        }
      } catch (err) {
        if (active) {
          setErrorText(
            err instanceof Error ? err.message : 'No se pudo generar el comprobante PDF.',
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    load();
    return () => {
      active = false;
    };
  }, [canViewSensitiveDoc, resolvedTarget, targetKey, user]);

  if (!resolvedTarget) return null;

  if (resolvedTarget.kind === 'delivery') {
    const del = resolvedTarget.delivery;
    const showThirdPhoto =
      del.deliveryType === 'REPOSICION_DESGASTE' ||
      del.deliveryType === 'REPOSICION_DANO' ||
      Boolean(deliveryEvidence?.oldProductPhotoDataUrl);

    const photos: SstPdfViewerEvidenceSection['photos'] = [
      {
        title: 'Foto 1 · Producto entregado',
        dataUrl: deliveryEvidence?.productPhotoDataUrl,
        fallbackText: 'Sin fotografía registrada',
      },
      {
        title: 'Foto 2 · Persona que recibe',
        dataUrl: deliveryEvidence?.receiverPhotoDataUrl,
        fallbackText: 'Sin fotografía registrada',
      },
    ];
    if (showThirdPhoto) {
      photos.push({
        title:
          del.deliveryType === 'REPOSICION_DANO'
            ? 'Foto 3 · Producto anterior dañado'
            : 'Foto 3 · Producto anterior desgastado',
        dataUrl: deliveryEvidence?.oldProductPhotoDataUrl,
        fallbackText:
          del.oldProductPhotoStatus === 'NO_DISPONIBLE'
            ? `No disponible: ${del.oldProductPhotoUnavailableReason || 'Sin soporte'}`
            : 'Sin fotografía adjunta',
      });
    }

    const evidenceSection: SstPdfViewerEvidenceSection = {
      subtitle: 'Resumen auditable y respaldo fotográfico del acta',
      metadataRows: [
        { label: 'Trabajador receptor', value: `${del.workerName} (${del.workerCode})` },
        {
          label: 'Documento identidad',
          value: maskDocumentId(del.workerDocumentId, canViewSensitiveDoc),
        },
        { label: 'Cargo / Área', value: `${del.workerPosition} · ${del.workerArea}` },
        { label: 'Producto', value: `${del.productName} (${del.productCode})` },
        {
          label: 'Cantidad / Stock',
          value: `${del.quantity} ${del.productUnit} (${del.previousStock} → ${del.newStock})`,
        },
        { label: 'Motivo', value: formatDeliveryReasonLabel(del.deliveryType) },
      ],
      photos,
    };

    return (
      <SstPdfViewerModal
        title={`Acta de entrega — ${del.workerName}`}
        badgeText={del.actaNumber}
        subtitleText={`${formatDateEs(del.deliveredAtIso)} ${formatTimeEs(del.deliveredAtIso)}`}
        filename={filename || del.pdfFilename}
        pdfBytes={pdfBytes}
        loading={loading}
        errorText={errorText}
        enforceSinglePage
        evidenceSection={evidenceSection}
        onDownloaded={() => {
          if (user) {
            logDocumentAccessAudit(
              'PDF_ACTA_DESCARGADA',
              `Descarga de acta ${del.actaNumber} (${del.workerName}).`,
              del.id,
              user,
            ).catch(() => undefined);
          }
        }}
        onPrinted={() => {
          if (user) {
            logDocumentAccessAudit(
              'PDF_ACTA_IMPRESA',
              `Impresión de acta ${del.actaNumber} (${del.workerName}).`,
              del.id,
              user,
            ).catch(() => undefined);
          }
        }}
        onClose={onClose}
      />
    );
  }

  // Movement (Ingreso / Reposición de stock)
  const mov = resolvedTarget.movement;
  const prod = resolvedTarget.product;
  const isRestock =
    mov.operationSubtype === 'REPOSICION_STOCK' ||
    (mov.operationSubtype !== 'NUEVO_INGRESO' && mov.previousStock > 0);
  const receiptNo = mov.receiptNumber || mov.movementNumber;
  const resolvedPhotos = resolveIntakeEvidencePhotos(intakeEvidence);

  const evidenceSection: SstPdfViewerEvidenceSection = {
    subtitle: 'Respaldo fotográfico e información documental del movimiento',
    metadataRows: [
      { label: 'Nº Comprobante', value: receiptNo },
      { label: 'Producto / SKU', value: `${mov.productName} (${mov.productCode})` },
      {
        label: 'Control de stock',
        value: isRestock
          ? `${mov.previousStock} → ${mov.newStock} ${mov.productUnit} (+${mov.quantity})`
          : `Inicial: ${mov.newStock} ${mov.productUnit}`,
      },
      {
        label: 'Documento de respaldo',
        value: mov.documentType
          ? `${formatReceiptDocumentTypeLabel(mov.documentType)} · ${
              mov.documentNoNumber ? 'Sin numeración' : mov.documentNumber || mov.invoiceRef || 'N/A'
            }`
          : mov.invoiceRef || 'Registro histórico',
      },
      { label: 'Proveedor', value: mov.supplier || prod?.supplierName || 'No especificado' },
      {
        label: 'Sector / Ubicación / Rack',
        value: `${mov.sectorArea || 'Almacén'} · ${mov.location || prod?.location || 'N/A'}${
          mov.rackNumber || prod?.rackNumber ? ` · Rack ${mov.rackNumber || prod?.rackNumber}` : ''
        }`,
      },
    ],
    photos: [
      {
        title: 'Fotografía 01 · Producto recibido',
        dataUrl: resolvedPhotos.productPhotoDataUrl,
        fallbackText: 'Registro histórico previo sin fotografía del producto',
      },
      {
        title: 'Fotografía 02 · Factura, recibo o documento de respaldo',
        dataUrl: resolvedPhotos.documentPhotoDataUrl,
        fallbackText: 'Registro histórico previo sin fotografía documental',
      },
    ],
  };

  return (
    <SstPdfViewerModal
      title={`${isRestock ? 'Comprobante de reposición' : 'Comprobante de ingreso'} — ${mov.productName}`}
      badgeText={receiptNo}
      subtitleText={`${formatDateEs(mov.movementDate)} ${formatTimeEs(mov.movementDate)}`}
      filename={
        filename ||
        buildReceiptPdfFilename(
          isRestock ? 'REPOSICION_STOCK' : 'NUEVO_INGRESO',
          mov.receiptNumber,
          mov.movementNumber,
        )
      }
      pdfBytes={pdfBytes}
      loading={loading}
      errorText={errorText}
      enforceSinglePage
      evidenceSection={evidenceSection}
      onDownloaded={() => {
        if (user) {
          logDocumentAccessAudit(
            'PDF_COMPROBANTE_INGRESO_DESCARGADO',
            `Descarga de comprobante ${receiptNo} (${mov.productName}).`,
            mov.id,
            user,
          ).catch(() => undefined);
        }
      }}
      onPrinted={() => {
        if (user) {
          logDocumentAccessAudit(
            'PDF_COMPROBANTE_INGRESO_IMPRESO',
            `Impresión de comprobante ${receiptNo} (${mov.productName}).`,
            mov.id,
            user,
          ).catch(() => undefined);
        }
      }}
      onClose={onClose}
    />
  );
};
