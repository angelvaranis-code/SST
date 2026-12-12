import { jsPDF } from 'jspdf';
import {
  Delivery,
  DeliveryEvidence,
  IntakeEvidence,
  Movement,
  Product,
  Worker,
} from '../types';
import {
  buildReceiptPdfFilename,
  fitAspectBox,
  formatBoliviaDateIso,
  formatDateEs,
  formatDeliveryReasonLabel,
  formatReceiptDocumentTypeLabel,
  formatTimeEs,
  maskDocumentId,
  measureDataUrlDimensions,
  sanitizeFilenameSegment,
} from './imageUtils';
import {
  assertSinglePageLetterPdfBytes,
  LETTER_HEIGHT_MM,
  LETTER_MARGIN_MM,
  LETTER_WIDTH_MM,
  PdfStructuralAnalysis,
  SinglePagePdfValidationError,
} from './pdfSinglePageGuard';
import { triggerBlobDownload } from './pdfDownload';

export interface PdfRenderOptions {
  canViewSensitiveDoc?: boolean;
}

// MOVELPRO / SST DATASTOCK Corporate Palette (Red + Gris Marengo)
const CORP_RED: [number, number, number] = [200, 16, 46]; // #C8102E
const CORP_RED_LIGHT: [number, number, number] = [252, 241, 243];
const CORP_CHARCOAL_DARK: [number, number, number] = [48, 52, 59]; // #30343B
const CORP_GRAPHITE: [number, number, number] = [59, 64, 72]; // #3B4048
const CORP_TEXT_DARK: [number, number, number] = [24, 27, 32];
const CORP_TEXT_MUTED: [number, number, number] = [94, 102, 112];
const CORP_BORDER: [number, number, number] = [205, 210, 217];

interface SinglePageTier {
  name: 'ESTANDAR' | 'COMPACTO' | 'DENSO_LEGIBLE';
  headerH: number;
  secBarH: number;
  secBarFont: number;
  labelFont: number;
  valueFont: number;
  lineH: number;
  cellHeaderOffset: number;
  cellBodyOffset: number;
  cellPadBottom: number;
  minRowH: number;
  kpiH: number;
  kpiValueFont: number;
  sigH: number;
  secGap: number;
  minPhotoBoxH: number;
  maxPhotoBoxH: number;
}

const SINGLE_PAGE_TIERS: SinglePageTier[] = [
  {
    name: 'ESTANDAR',
    headerH: 17.0,
    secBarH: 5.0,
    secBarFont: 7.4,
    labelFont: 5.9,
    valueFont: 7.7,
    lineH: 3.25,
    cellHeaderOffset: 3.0,
    cellBodyOffset: 6.1,
    cellPadBottom: 1.3,
    minRowH: 7.8,
    kpiH: 11.2,
    kpiValueFont: 9.8,
    sigH: 17.2,
    secGap: 1.7,
    minPhotoBoxH: 36,
    maxPhotoBoxH: 76,
  },
  {
    name: 'COMPACTO',
    headerH: 15.0,
    secBarH: 4.5,
    secBarFont: 7.0,
    labelFont: 5.6,
    valueFont: 7.0,
    lineH: 2.95,
    cellHeaderOffset: 2.8,
    cellBodyOffset: 5.6,
    cellPadBottom: 1.0,
    minRowH: 7.0,
    kpiH: 10.0,
    kpiValueFont: 9.0,
    sigH: 14.8,
    secGap: 1.25,
    minPhotoBoxH: 31,
    maxPhotoBoxH: 68,
  },
  {
    name: 'DENSO_LEGIBLE',
    headerH: 13.6,
    secBarH: 4.1,
    secBarFont: 6.6,
    labelFont: 5.3,
    valueFont: 6.3,
    lineH: 2.65,
    cellHeaderOffset: 2.6,
    cellBodyOffset: 5.1,
    cellPadBottom: 0.85,
    minRowH: 6.2,
    kpiH: 9.0,
    kpiValueFont: 8.4,
    sigH: 13.2,
    secGap: 0.9,
    minPhotoBoxH: 26,
    maxPhotoBoxH: 58,
  },
];

function splitCellText(
  doc: jsPDF,
  text: string,
  maxW: number,
  fontSize: number,
  bold = false,
): string[] {
  const safe = (text || 'No registrado').replace(/\s+/g, ' ').trim() || 'No registrado';
  doc.setFont('helvetica', bold ? 'bold' : 'normal');
  doc.setFontSize(fontSize);
  return doc.splitTextToSize(safe, Math.max(8, maxW)) as string[];
}

function clampSingleLine(doc: jsPDF, text: string, maxW: number, fontSize: number): string {
  const lines = splitCellText(doc, text, maxW, fontSize, true);
  if (lines.length <= 1) return lines[0] || '';
  const first = lines[0] || '';
  return first.length > 3 ? `${first.slice(0, -3).trimEnd()}...` : `${first}...`;
}

function drawBrandHeader(
  doc: jsPDF,
  subtitle: string,
  rightLabel: string,
  rightSublabel: string,
  marginX = 14,
) {
  const pageWidth = doc.internal.pageSize.getWidth();

  doc.setFillColor(...CORP_CHARCOAL_DARK);
  doc.rect(0, 0, pageWidth, 29, 'F');

  doc.setFillColor(...CORP_RED);
  doc.rect(0, 29, pageWidth, 1.6, 'F');

  doc.setDrawColor(255, 255, 255);
  doc.setLineWidth(0.7);
  doc.roundedRect(marginX, 7, 13, 15, 2, 2, 'S');
  doc.setDrawColor(...CORP_RED);
  doc.setLineWidth(0.9);
  doc.rect(marginX + 3.5, 10.5, 6, 8, 'S');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13.5);
  doc.setTextColor(255, 255, 255);
  doc.text('SST DATASTOCK', marginX + 17, 13);
  const titleW = doc.getTextWidth('SST DATASTOCK  ');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(227, 27, 54);
  doc.text('by MOVELPRO', marginX + 17 + titleW, 13);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(211, 214, 219);
  doc.text(subtitle, marginX + 17, 20);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.2);
  doc.setTextColor(255, 255, 255);
  doc.text(rightLabel, pageWidth - marginX, 13, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(211, 214, 219);
  doc.text(rightSublabel, pageWidth - marginX, 20, { align: 'right' });
}

function drawSectionTitle(doc: jsPDF, title: string, y: number, marginX = 14): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  const w = pageWidth - marginX * 2;
  doc.setFillColor(...CORP_RED);
  doc.roundedRect(marginX, y, w, 7.2, 1.2, 1.2, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.3);
  doc.setTextColor(255, 255, 255);
  doc.text(title, marginX + 3.2, y + 4.9);
  return y + 9.8;
}

function drawKeyValGrid(
  doc: jsPDF,
  items: { label: string; value: string }[],
  startY: number,
  cols = 2,
  leftX = 14,
  customUsableW?: number,
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  const usableW = customUsableW ?? pageWidth - leftX * 2;
  const colW = usableW / cols;
  let y = startY;

  for (let i = 0; i < items.length; i += cols) {
    let rowMaxLines = 1;
    const rowCells = items.slice(i, i + cols).map((item, idx) => {
      const x = leftX + idx * colW;
      const lines = doc.splitTextToSize(item.value || 'No registrado', colW - 5.5) as string[];
      rowMaxLines = Math.max(rowMaxLines, lines.length);
      return { x, label: item.label, lines };
    });

    const rowHeight = Math.max(10.2, 4.6 + rowMaxLines * 3.9 + 1.8);
    for (const cell of rowCells) {
      doc.setDrawColor(...CORP_BORDER);
      doc.setLineWidth(0.25);
      doc.rect(cell.x, y, colW, rowHeight, 'S');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.6);
      doc.setTextColor(...CORP_TEXT_MUTED);
      doc.text(cell.label.toUpperCase(), cell.x + 2.6, y + 3.6);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(...CORP_TEXT_DARK);
      doc.text(cell.lines, cell.x + 2.6, y + 7.8);
    }
    y += rowHeight;
  }

  return y + 3.8;
}

function detectImageFormat(dataUrl: string): 'JPEG' | 'PNG' | 'WEBP' {
  if (dataUrl.startsWith('data:image/png')) return 'PNG';
  if (dataUrl.startsWith('data:image/webp')) return 'WEBP';
  return 'JPEG';
}

async function drawProportionalImageInBox(
  doc: jsPDF,
  dataUrl: string,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
): Promise<boolean> {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return false;
  try {
    doc.setFillColor(244, 246, 248);
    doc.rect(boxX, boxY, boxW, boxH, 'F');
    const dims = await measureDataUrlDimensions(dataUrl);
    const fit = dims
      ? fitAspectBox(dims.width, dims.height, boxW, boxH)
      : { w: boxW, h: boxH, offsetX: 0, offsetY: 0 };
    doc.addImage(
      dataUrl,
      detectImageFormat(dataUrl),
      boxX + fit.offsetX,
      boxY + fit.offsetY,
      fit.w,
      fit.h,
      undefined,
      'FAST',
    );
    return true;
  } catch {
    return false;
  }
}

function addPageFooters(
  doc: jsPDF,
  referenceLabel: string,
  generatedAt: string,
  verificationCode?: string,
  marginX = 14,
) {
  const pageCount = doc.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();

  for (let p = 1; p <= pageCount; p++) {
    doc.setPage(p);
    doc.setDrawColor(...CORP_BORDER);
    doc.setLineWidth(0.3);
    doc.line(marginX, pageHeight - 13, pageWidth - marginX, pageHeight - 13);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.4);
    doc.setTextColor(...CORP_CHARCOAL_DARK);
    doc.text(
      verificationCode
        ? `SST DATASTOCK by MOVELPRO · Verif: ${verificationCode}`
        : 'SST DATASTOCK by MOVELPRO · Control integral de inventario',
      marginX,
      pageHeight - 8.2,
    );

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...CORP_TEXT_MUTED);
    doc.text(
      `Ref: ${referenceLabel}  |  Generado (BO): ${generatedAt}  |  Página ${p} de ${pageCount}`,
      pageWidth - marginX,
      pageHeight - 8.2,
      { align: 'right' },
    );
  }
}

/* ============================================================================
 * SHARED SINGLE-PAGE US LETTER (215.9 x 279.4 mm, 5 mm MARGINS) HELPERS
 * ========================================================================== */

interface WeightedCellSpec {
  label: string;
  value: string;
  weight: number;
  highlight?: boolean;
}

function measureWeightedRowHeight(
  doc: jsPDF,
  cells: WeightedCellSpec[],
  totalW: number,
  tier: SinglePageTier,
): { rowH: number; prepared: (WeightedCellSpec & { w: number; lines: string[] })[] } {
  const totalWeight = cells.reduce((s, c) => s + c.weight, 0) || 1;
  let rowMaxLines = 1;
  const prepared = cells.map((cell) => {
    const w = (totalW * cell.weight) / totalWeight;
    const lines = splitCellText(doc, cell.value, w - 3.6, tier.valueFont, Boolean(cell.highlight));
    rowMaxLines = Math.max(rowMaxLines, lines.length);
    return { ...cell, w, lines };
  });

  const rowH = Math.max(
    tier.minRowH,
    tier.cellBodyOffset - 1.5 + rowMaxLines * tier.lineH + tier.cellPadBottom,
  );
  return { rowH, prepared };
}

function drawMeasuredWeightedRow(
  doc: jsPDF,
  cells: WeightedCellSpec[],
  startX: number,
  y: number,
  totalW: number,
  tier: SinglePageTier,
): number {
  const { rowH, prepared } = measureWeightedRowHeight(doc, cells, totalW, tier);
  let cursorX = startX;

  for (const c of prepared) {
    if (c.highlight) {
      doc.setFillColor(...CORP_RED_LIGHT);
      doc.setDrawColor(...CORP_RED);
      doc.setLineWidth(0.35);
      doc.rect(cursorX, y, c.w, rowH, 'FD');
    } else {
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(...CORP_BORDER);
      doc.setLineWidth(0.22);
      doc.rect(cursorX, y, c.w, rowH, 'FD');
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(tier.labelFont);
    if (c.highlight) {
      doc.setTextColor(...CORP_RED);
    } else {
      doc.setTextColor(...CORP_TEXT_MUTED);
    }
    doc.text(c.label.toUpperCase(), cursorX + 1.8, y + tier.cellHeaderOffset, {
      maxWidth: c.w - 3.4,
    });

    doc.setFont('helvetica', c.highlight ? 'bold' : 'normal');
    doc.setFontSize(tier.valueFont);
    doc.setTextColor(...CORP_TEXT_DARK);
    doc.text(c.lines, cursorX + 1.8, y + tier.cellBodyOffset, {
      lineHeightFactor: 1.08,
    });

    cursorX += c.w;
  }

  return y + rowH;
}

function drawCompactLetterHeader(
  doc: jsPDF,
  M: number,
  usableW: number,
  tier: SinglePageTier,
  documentHeading: string,
  badgeCode: string,
  subtitleLine: string,
): number {
  const h = tier.headerH;
  const bandH = h - 1.3;

  doc.setFillColor(...CORP_CHARCOAL_DARK);
  doc.rect(M, M, usableW, bandH, 'F');
  doc.setFillColor(...CORP_RED);
  doc.rect(M, M + bandH, usableW, 1.3, 'F');

  // Minimalist MOVELPRO emblem strictly inside 5mm margins
  const embY = M + 2.6;
  const embH = Math.max(8.0, bandH - 5.2);
  const embW = embH * 0.88;
  doc.setDrawColor(255, 255, 255);
  doc.setLineWidth(0.5);
  doc.roundedRect(M + 2.5, embY, embW, embH, 1.3, 1.3, 'S');
  doc.setDrawColor(...CORP_RED);
  doc.setLineWidth(0.7);
  doc.rect(M + 2.5 + embW * 0.25, embY + embH * 0.24, embW * 0.5, embH * 0.52, 'S');

  const textStartX = M + 2.5 + embW + 3.0;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(tier.name === 'DENSO_LEGIBLE' ? 10.6 : 11.6);
  doc.setTextColor(255, 255, 255);
  doc.text('SST DATASTOCK', textStartX, M + 6.4);

  const brandW = doc.getTextWidth('SST DATASTOCK  ');
  doc.setFontSize(7.4);
  doc.setTextColor(227, 27, 54);
  doc.text('by MOVELPRO', textStartX + brandW, M + 6.4);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.5);
  doc.setTextColor(211, 214, 219);
  doc.text(subtitleLine, textStartX, M + Math.min(bandH - 2.2, 11.4));

  // Right side heading + badge
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(tier.name === 'DENSO_LEGIBLE' ? 8.6 : 9.4);
  doc.setTextColor(255, 255, 255);
  doc.text(documentHeading, M + usableW - 2.5, M + 6.1, { align: 'right' });

  const badgeW = 48;
  const badgeX = M + usableW - 2.5 - badgeW;
  const badgeY = M + Math.max(7.4, bandH - 7.3);
  doc.setFillColor(...CORP_RED);
  doc.roundedRect(badgeX, badgeY, badgeW, 5.6, 0.9, 0.9, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.6);
  doc.setTextColor(255, 255, 255);
  doc.text(clampSingleLine(doc, badgeCode, badgeW - 3, 7.6), badgeX + badgeW / 2, badgeY + 4.0, {
    align: 'center',
  });

  return M + h + tier.secGap;
}

function drawCompactSectionBar(
  doc: jsPDF,
  title: string,
  marginX: number,
  y: number,
  usableW: number,
  tier: SinglePageTier,
): number {
  doc.setFillColor(...CORP_RED);
  doc.rect(marginX, y, usableW, tier.secBarH, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(tier.secBarFont);
  doc.setTextColor(255, 255, 255);
  doc.text(title, marginX + 2.2, y + tier.secBarH * 0.72);
  return y + tier.secBarH + 0.35;
}

function drawCompactFooter(
  doc: jsPDF,
  M: number,
  usableW: number,
  pageHeight: number,
  refLabel: string,
  generatedStr: string,
  extraLeftText?: string,
) {
  const lineY = pageHeight - M - 5.2;
  const textY = pageHeight - M - 1.6;
  doc.setDrawColor(...CORP_RED);
  doc.setLineWidth(0.35);
  doc.line(M, lineY, M + usableW, lineY);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.5);
  doc.setTextColor(...CORP_CHARCOAL_DARK);
  doc.text(
    extraLeftText || 'Documento generado electrónicamente por SST DATASTOCK by MOVELPRO',
    M,
    textY,
  );

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.5);
  doc.setTextColor(...CORP_TEXT_MUTED);
  doc.text(
    `Ref: ${refLabel}  |  Generado (BO): ${generatedStr}  |  Hoja 1 de 1 (Carta)`,
    M + usableW,
    textY,
    { align: 'right' },
  );
}

/* ============================================================================
 * 1. SINGLE-PAGE US LETTER RECEIPT PDF (NUEVO INGRESO / REPOSICIÓN / RECEPCIÓN)
 * ========================================================================== */

function resolveIntakePhotosForPdf(
  evidence: IntakeEvidence | null | undefined,
): { productPhoto?: string; documentPhoto?: string; hasAny: boolean } {
  if (!evidence) return { hasAny: false };
  const productPhoto = evidence.productPhotoDataUrl || evidence.photoDataUrl || undefined;
  const documentPhoto = evidence.documentPhotoDataUrl || undefined;
  return {
    productPhoto,
    documentPhoto,
    hasAny: Boolean(productPhoto || documentPhoto),
  };
}

async function renderIntakeReceiptCandidateWithTier(
  params: {
    movement: Movement;
    product?: Product | null;
    evidence?: IntakeEvidence | null;
  },
  tier: SinglePageTier,
): Promise<{ doc: jsPDF; fitsLegibly: boolean; overflowReason?: string }> {
  const { movement, product, evidence } = params;

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: [LETTER_WIDTH_MM, LETTER_HEIGHT_MM],
  });
  const M = LETTER_MARGIN_MM; // Exact 5 mm margins
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const usableW = pageWidth - M * 2; // 205.9 mm
  const footerReserveH = 6.2;
  const maxContentBottomY = pageHeight - M - footerReserveH; // 268.2 mm

  const inferredSubtype: 'NUEVO_INGRESO' | 'REPOSICION_STOCK' =
    movement.operationSubtype ||
    (movement.previousStock === 0 &&
    (movement.reason || '').toLowerCase().includes('inicial')
      ? 'NUEVO_INGRESO'
      : 'REPOSICION_STOCK');

  const isRestock = inferredSubtype === 'REPOSICION_STOCK';
  const documentHeading = isRestock
    ? 'COMPROBANTE DE REPOSICIÓN DE STOCK'
    : 'COMPROBANTE DE INGRESO DE PRODUCTOS';
  const operationLabel = isRestock ? 'Reposición de stock existente' : 'Ingreso de producto nuevo';

  const receiptNo = movement.receiptNumber || movement.movementNumber;
  const movDateStr = formatDateEs(movement.movementDate);
  const movTimeStr = formatTimeEs(movement.movementDate);
  const generatedStr = `${formatDateEs(new Date())} ${formatTimeEs(new Date())}`;

  let y = drawCompactLetterHeader(
    doc,
    M,
    usableW,
    tier,
    documentHeading,
    receiptNo,
    'SISTEMA EMPRESARIAL DE INVENTARIO Y TRAZABILIDAD · FORMATO CARTA (1 HOJA)',
  );

  // --- SECCIÓN A. INFORMACIÓN GENERAL ---
  y = drawCompactSectionBar(doc, 'A. INFORMACIÓN GENERAL', M, y, usableW, tier);
  y = drawMeasuredWeightedRow(
    doc,
    [
      { label: 'Nº único de comprobante', value: receiptNo, weight: 1.25, highlight: true },
      { label: 'Nº de movimiento', value: movement.movementNumber, weight: 1.05 },
      { label: 'Fecha del movimiento', value: movDateStr, weight: 0.85 },
      { label: 'Hora del movimiento', value: `${movTimeStr} (BO)`, weight: 0.75 },
    ],
    M,
    y,
    usableW,
    tier,
  );
  y = drawMeasuredWeightedRow(
    doc,
    [
      { label: 'Tipo de operación', value: operationLabel, weight: 1.1 },
      { label: 'Usuario responsable', value: movement.responsibleName || 'Sistema SST', weight: 1.0 },
      { label: 'Sector o área', value: movement.sectorArea || 'Almacén Central', weight: 0.85 },
      {
        label: 'Proveedor',
        value: movement.supplier || product?.supplierName || 'No especificado',
        weight: 1.15,
      },
    ],
    M,
    y,
    usableW,
    tier,
  );
  y += tier.secGap;

  // --- SECCIÓN B. INFORMACIÓN DEL PRODUCTO ---
  const skuVal = movement.productCode || product?.sku || product?.code || 'N/A';
  const prodName = movement.productName || product?.name || 'Producto sin nombre';
  const prodModel = movement.productModel || product?.model || 'N/A';
  const prodColor = movement.productColor || product?.color || 'N/A';
  const prodDesc =
    movement.productDescription || product?.description || product?.presentation || 'Sin descripción';
  const prodUnit = movement.productUnit || product?.unit || 'Unidades';
  const prodLocation = movement.location || product?.location || 'No asignada';
  const prodRack = movement.rackNumber || product?.rackNumber || 'No asignado';

  y = drawCompactSectionBar(doc, 'B. INFORMACIÓN DEL PRODUCTO', M, y, usableW, tier);
  y = drawMeasuredWeightedRow(
    doc,
    [
      { label: 'Código SKU', value: skuVal, weight: 0.82, highlight: true },
      { label: 'Nombre del producto', value: prodName, weight: 1.88 },
      { label: 'Modelo', value: prodModel, weight: 0.78 },
      { label: 'Color', value: prodColor, weight: 0.72 },
    ],
    M,
    y,
    usableW,
    tier,
  );
  y = drawMeasuredWeightedRow(
    doc,
    [
      { label: 'Descripción', value: prodDesc, weight: 1.8 },
      { label: 'Unidad', value: prodUnit, weight: 0.7 },
      {
        label: 'Cantidad ingresada',
        value: `+${movement.quantity} ${prodUnit}`,
        weight: 0.85,
        highlight: true,
      },
      { label: 'Ubicación', value: prodLocation, weight: 0.85 },
      { label: 'Rack', value: prodRack, weight: 0.6 },
    ],
    M,
    y,
    usableW,
    tier,
  );
  y += tier.secGap;

  // --- SECCIÓN C. CONTROL DE INVENTARIO ---
  y = drawCompactSectionBar(doc, 'C. CONTROL DE INVENTARIO', M, y, usableW, tier);
  const kpiCells = isRestock
    ? [
        { label: 'Stock anterior', value: `${movement.previousStock} ${prodUnit}` },
        { label: 'Cantidad repuesta (+)', value: `+${movement.quantity} ${prodUnit}`, accent: true },
        { label: 'Stock resultante', value: `${movement.newStock} ${prodUnit}`, dark: true },
      ]
    : [
        {
          label: 'Cantidad inicial registrada',
          value: `${movement.newStock} ${prodUnit}`,
          accent: true,
        },
        { label: 'Unidad de medida', value: prodUnit },
        {
          label: 'Ubicación / Rack asignado',
          value: prodRack !== 'No asignado' ? `${prodLocation} · Rack ${prodRack}` : prodLocation,
          dark: true,
        },
      ];

  const kpiGap = 2.4;
  const kpiW = (usableW - kpiGap * 2) / 3;
  const kpiH = tier.kpiH;
  kpiCells.forEach((cell, idx) => {
    const kx = M + idx * (kpiW + kpiGap);
    if (cell.accent) {
      doc.setFillColor(...CORP_RED_LIGHT);
      doc.setDrawColor(...CORP_RED);
    } else if (cell.dark) {
      doc.setFillColor(...CORP_CHARCOAL_DARK);
      doc.setDrawColor(...CORP_CHARCOAL_DARK);
    } else {
      doc.setFillColor(246, 247, 249);
      doc.setDrawColor(...CORP_BORDER);
    }
    doc.setLineWidth(0.28);
    doc.roundedRect(kx, y, kpiW, kpiH, 0.9, 0.9, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(tier.labelFont);
    if (cell.dark) doc.setTextColor(211, 214, 219);
    else if (cell.accent) doc.setTextColor(...CORP_RED);
    else doc.setTextColor(...CORP_TEXT_MUTED);
    doc.text(cell.label.toUpperCase(), kx + 2.5, y + tier.cellHeaderOffset + 0.6);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(tier.kpiValueFont);
    if (cell.dark) doc.setTextColor(255, 255, 255);
    else if (cell.accent) doc.setTextColor(...CORP_RED);
    else doc.setTextColor(...CORP_TEXT_DARK);
    doc.text(
      clampSingleLine(doc, cell.value, kpiW - 4.8, tier.kpiValueFont),
      kx + 2.5,
      y + kpiH - 2.1,
    );
  });
  y += kpiH + tier.secGap;

  // --- Pre-measure exact Section E + Section F heights BEFORE computing Section D photo height ---
  const docTypeText = movement.documentType
    ? formatReceiptDocumentTypeLabel(movement.documentType)
    : movement.invoiceRef
    ? 'Documento de ingreso'
    : 'Registro histórico sin tipo especificado';
  const docNumberText = movement.documentNoNumber
    ? 'Documento sin numeración'
    : movement.documentNumber || movement.invoiceRef || 'No registrado';
  const docSupplierText = movement.supplier || product?.supplierName || 'No especificado';
  const docDateText = movement.documentDate
    ? formatDateEs(`${movement.documentDate}T12:00:00`)
    : movDateStr;
  const obsText = movement.observations || movement.reason || 'Sin observaciones adicionales';

  const secERow1Cells: WeightedCellSpec[] = [
    { label: 'Tipo de documento', value: docTypeText, weight: 0.95 },
    { label: 'Número del documento', value: docNumberText, weight: 1.05 },
    { label: 'Proveedor o emisor', value: docSupplierText, weight: 1.2 },
    { label: 'Fecha del documento', value: docDateText, weight: 0.8 },
  ];
  const secERow2Cells: WeightedCellSpec[] = [{ label: 'Observaciones', value: obsText, weight: 1 }];

  const { rowH: secERow1H } = measureWeightedRowHeight(doc, secERow1Cells, usableW, tier);
  const { rowH: secERow2H } = measureWeightedRowHeight(doc, secERow2Cells, usableW, tier);

  const secEHeight = tier.secBarH + 0.35 + secERow1H + secERow2H + tier.secGap;
  const secFHeight = tier.secBarH + 0.35 + tier.sigH + 1.0;

  const sectionDBarAndGaps = tier.secBarH + 0.35 + tier.secGap;
  const availablePhotoBoxH =
    maxContentBottomY - y - sectionDBarAndGaps - secEHeight - secFHeight;

  if (availablePhotoBoxH < tier.minPhotoBoxH) {
    return {
      doc,
      fitsLegibly: false,
      overflowReason: `Espacio insuficiente para fotografías (${availablePhotoBoxH.toFixed(1)}mm < ${tier.minPhotoBoxH}mm).`,
    };
  }

  const boxH = Math.min(tier.maxPhotoBoxH, availablePhotoBoxH);
  const cardHdrH = 5.2;
  const imgAreaH = Math.max(18, boxH - cardHdrH - 2.0);
  const photoGap = 3.0;
  const photoCardW = (usableW - photoGap) / 2;

  // --- SECCIÓN D. EVIDENCIAS FOTOGRÁFICAS ---
  y = drawCompactSectionBar(
    doc,
    'D. EVIDENCIAS FOTOGRÁFICAS (RESPALDO DEL PRODUCTO Y DOCUMENTO)',
    M,
    y,
    usableW,
    tier,
  );

  const photos = resolveIntakePhotosForPdf(evidence);
  const photoCards: { title: string; dataUrl?: string; fallback: string }[] = [
    {
      title: 'RECUADRO 01 · FOTOGRAFÍA DEL PRODUCTO RECIBIDO',
      dataUrl: photos.productPhoto,
      fallback: 'Registro histórico previo sin fotografía del producto',
    },
    {
      title: 'RECUADRO 02 · FACTURA, RECIBO O DOCUMENTO DE RESPALDO',
      dataUrl: photos.documentPhoto,
      fallback: photos.productPhoto
        ? 'Registro histórico sin fotografía documental de factura/recibo'
        : 'Registro histórico previo sin fotografía documental',
    },
  ];

  for (let idx = 0; idx < photoCards.length; idx++) {
    const card = photoCards[idx];
    const px = M + idx * (photoCardW + photoGap);
    doc.setFillColor(250, 251, 252);
    doc.setDrawColor(...CORP_BORDER);
    doc.setLineWidth(0.28);
    doc.roundedRect(px, y, photoCardW, boxH, 1.0, 1.0, 'FD');

    doc.setFillColor(...CORP_CHARCOAL_DARK);
    doc.rect(px, y, photoCardW, cardHdrH, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(tier.labelFont + 0.3);
    doc.setTextColor(255, 255, 255);
    doc.text(card.title, px + 2.0, y + 3.6, { maxWidth: photoCardW - 4.0 });

    if (card.dataUrl && card.dataUrl.startsWith('data:image/')) {
      const ok = await drawProportionalImageInBox(
        doc,
        card.dataUrl,
        px + 1.5,
        y + cardHdrH + 1.0,
        photoCardW - 3.0,
        imgAreaH,
      );
      if (!ok) {
        doc.setFont('helvetica', 'italic');
        doc.setFontSize(7.0);
        doc.setTextColor(...CORP_TEXT_MUTED);
        doc.text('No se pudo procesar la fotografía adjunta.', px + photoCardW / 2, y + boxH / 2 + 2, {
          align: 'center',
          maxWidth: photoCardW - 8,
        });
      }
    } else {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(7.0);
      doc.setTextColor(...CORP_TEXT_MUTED);
      const fbLines = doc.splitTextToSize(card.fallback, photoCardW - 10) as string[];
      doc.text(fbLines, px + photoCardW / 2, y + boxH / 2, { align: 'center' });
    }
  }
  y += boxH + tier.secGap;

  // --- SECCIÓN E. DOCUMENTACIÓN ---
  y = drawCompactSectionBar(doc, 'E. DOCUMENTACIÓN DE RESPALDO', M, y, usableW, tier);
  y = drawMeasuredWeightedRow(doc, secERow1Cells, M, y, usableW, tier);
  y = drawMeasuredWeightedRow(doc, secERow2Cells, M, y, usableW, tier);
  y += tier.secGap;

  // --- SECCIÓN F. RESPONSABLES Y CONFORMIDAD ---
  y = drawCompactSectionBar(doc, 'F. RESPONSABLES Y CONFORMIDAD', M, y, usableW, tier);
  const sigGap = 2.8;
  const sigW = (usableW - sigGap * 2) / 3;
  const sigH = tier.sigH;

  if (y + sigH > maxContentBottomY + 0.2) {
    return {
      doc,
      fitsLegibly: false,
      overflowReason: `Sección de firmas supera el margen inferior (${(y + sigH).toFixed(1)}mm > ${maxContentBottomY.toFixed(1)}mm).`,
    };
  }

  const sigCols = [
    {
      title: 'RESPONSABLE DE RECEPCIÓN',
      sub: movement.responsibleName || 'Usuario SST',
      caption: 'Firma / Fecha',
    },
    {
      title: 'RESPONSABLE DE VERIFICACIÓN',
      sub: 'Control de Almacén / SST',
      caption: 'Firma / Sello',
    },
    {
      title: 'CONFORMIDAD Y ARCHIVO',
      sub: 'Registro auditable inmutable',
      caption: 'Visto bueno',
    },
  ];

  sigCols.forEach((sc, idx) => {
    const sx = M + idx * (sigW + sigGap);
    doc.setDrawColor(...CORP_BORDER);
    doc.setFillColor(255, 255, 255);
    doc.rect(sx, y, sigW, sigH, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(tier.labelFont + 0.1);
    doc.setTextColor(...CORP_CHARCOAL_DARK);
    doc.text(sc.title, sx + 2.0, y + 3.2);

    doc.setDrawColor(145, 152, 162);
    doc.setLineWidth(0.25);
    doc.line(sx + 2.4, y + sigH - 6.0, sx + sigW - 2.4, y + sigH - 6.0);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(tier.labelFont + 0.4);
    doc.setTextColor(...CORP_TEXT_DARK);
    doc.text(clampSingleLine(doc, sc.sub, sigW - 4.0, tier.labelFont + 0.4), sx + 2.0, y + sigH - 3.1);

    doc.setFontSize(tier.labelFont - 0.2);
    doc.setTextColor(...CORP_TEXT_MUTED);
    doc.text(sc.caption, sx + 2.0, y + sigH - 0.9);
  });

  drawCompactFooter(doc, M, usableW, pageHeight, receiptNo, generatedStr);

  return { doc, fitsLegibly: doc.getNumberOfPages() === 1 };
}

export async function buildIntakeReceiptPdfDoc(params: {
  movement: Movement;
  product?: Product | null;
  evidence?: IntakeEvidence | null;
}): Promise<jsPDF> {
  const { doc } = await buildVerifiedSinglePageIntakeReceipt(params);
  return doc;
}

export async function buildVerifiedSinglePageIntakeReceipt(params: {
  movement: Movement;
  product?: Product | null;
  evidence?: IntakeEvidence | null;
}): Promise<{ doc: jsPDF; bytes: Uint8Array; filename: string; analysis: PdfStructuralAnalysis }> {
  let lastReason = 'El contenido excede el área imprimible de una hoja Carta.';

  for (const tier of SINGLE_PAGE_TIERS) {
    const candidate = await renderIntakeReceiptCandidateWithTier(params, tier);
    if (!candidate.fitsLegibly) {
      lastReason = candidate.overflowReason || lastReason;
      continue;
    }
    const bytes = new Uint8Array(candidate.doc.output('arraybuffer'));
    try {
      const analysis = assertSinglePageLetterPdfBytes(
        bytes,
        params.movement.receiptNumber || params.movement.movementNumber,
      );
      const subtype =
        params.movement.operationSubtype ||
        (params.movement.previousStock === 0 &&
        (params.movement.reason || '').toLowerCase().includes('inicial')
          ? 'NUEVO_INGRESO'
          : 'REPOSICION_STOCK');
      const filename =
        params.movement.receiptPdfFilename ||
        buildReceiptPdfFilename(
          subtype,
          params.movement.receiptNumber,
          params.movement.movementNumber,
        );
      return { doc: candidate.doc, bytes, filename, analysis };
    } catch (err) {
      lastReason = err instanceof Error ? err.message : lastReason;
    }
  }

  throw new SinglePagePdfValidationError(
    `No se pudo ajustar el comprobante a exactamente 1 hoja Carta de forma legible. ${lastReason} Reduce textos excesivos sin eliminar evidencias ni campos obligatorios.`,
  );
}

export async function getIntakeReceiptPdfBytes(params: {
  movement: Movement;
  product?: Product | null;
  evidence?: IntakeEvidence | null;
}): Promise<{ bytes: Uint8Array; filename: string }> {
  const { bytes, filename } = await buildVerifiedSinglePageIntakeReceipt(params);
  return { bytes, filename };
}

export async function downloadIntakeReceiptPdf(params: {
  movement: Movement;
  product?: Product | null;
  evidence?: IntakeEvidence | null;
}): Promise<string> {
  const { bytes, filename } = await buildVerifiedSinglePageIntakeReceipt(params);
  assertSinglePageLetterPdfBytes(bytes, filename);
  triggerBlobDownload(bytes, filename);
  return filename;
}

/* ============================================================================
 * 2. SINGLE-PAGE US LETTER DELIVERY ACTA PDF (CORPORATE RED + GRIS MARENGO)
 * ========================================================================== */

async function renderDeliveryCandidateWithTier(
  delivery: Delivery,
  evidence: DeliveryEvidence | null,
  options: PdfRenderOptions | undefined,
  tier: SinglePageTier,
): Promise<{ doc: jsPDF; fitsLegibly: boolean; overflowReason?: string }> {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: [LETTER_WIDTH_MM, LETTER_HEIGHT_MM],
  });
  const M = LETTER_MARGIN_MM; // Exact 5 mm margins
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const usableW = pageWidth - M * 2; // 205.9 mm
  const footerReserveH = 6.2;
  const maxContentBottomY = pageHeight - M - footerReserveH; // 268.2 mm

  const dateStr = formatDateEs(delivery.deliveredAtIso);
  const timeStr = formatTimeEs(delivery.deliveredAtIso);
  const generatedStr = `${formatDateEs(new Date())} ${formatTimeEs(new Date())}`;
  const canViewSensitiveDoc = Boolean(options?.canViewSensitiveDoc);

  let y = drawCompactLetterHeader(
    doc,
    M,
    usableW,
    tier,
    'ACTA DE ENTREGA Y DOTACIÓN DE PRODUCTOS',
    delivery.actaNumber,
    `FECHA (BO): ${dateStr} · HORA: ${timeStr} · FORMATO CARTA (1 HOJA)`,
  );

  // 1. Worker Info (3 columns x 2 rows)
  y = drawCompactSectionBar(doc, '1. DATOS DEL TRABAJADOR RECEPTOR', M, y, usableW, tier);
  y = drawMeasuredWeightedRow(
    doc,
    [
      { label: 'Nombre completo', value: delivery.workerName, weight: 1.5 },
      { label: 'Código personal', value: delivery.workerCode, weight: 0.75, highlight: true },
      {
        label: 'Documento identidad',
        value: maskDocumentId(delivery.workerDocumentId, canViewSensitiveDoc),
        weight: 0.95,
      },
    ],
    M,
    y,
    usableW,
    tier,
  );
  y = drawMeasuredWeightedRow(
    doc,
    [
      { label: 'Cargo', value: delivery.workerPosition, weight: 1.1 },
      { label: 'Área', value: delivery.workerArea, weight: 1.0 },
      {
        label: 'Departamento / Sede',
        value: `${delivery.workerDepartment || 'N/A'} · ${delivery.workerSite || 'N/A'}`,
        weight: 1.1,
      },
    ],
    M,
    y,
    usableW,
    tier,
  );
  y += tier.secGap;

  // 2. Product Info (3 columns x 2 rows)
  y = drawCompactSectionBar(doc, '2. INFORMACIÓN DEL PRODUCTO ENTREGADO', M, y, usableW, tier);
  y = drawMeasuredWeightedRow(
    doc,
    [
      { label: 'Código SKU / Ítem', value: delivery.productCode, weight: 0.85, highlight: true },
      { label: 'Nombre del producto', value: delivery.productName, weight: 1.55 },
      { label: 'Categoría', value: delivery.productCategory, weight: 0.9 },
    ],
    M,
    y,
    usableW,
    tier,
  );
  y = drawMeasuredWeightedRow(
    doc,
    [
      {
        label: 'Cantidad entregada y stock',
        value: `${delivery.quantity} ${delivery.productUnit} (Stock: ${delivery.previousStock} -> ${delivery.newStock})`,
        weight: 1.5,
        highlight: true,
      },
      { label: 'Estado del producto', value: delivery.productStatus || 'Nuevo', weight: 0.85 },
      { label: 'Documento interno', value: delivery.internalDocNumber || 'No aplica', weight: 0.95 },
    ],
    M,
    y,
    usableW,
    tier,
  );
  y += tier.secGap;

  // 3. Delivery Details & Traceability
  y = drawCompactSectionBar(doc, '3. INFORMACIÓN DE LA ENTREGA Y TRAZABILIDAD', M, y, usableW, tier);
  const motivoLabel = formatDeliveryReasonLabel(delivery.deliveryType).toUpperCase();
  const prevDeliveryText = delivery.previousDeliveryDate
    ? `${formatDateEs(delivery.previousDeliveryDate)} · Cant: ${delivery.previousDeliveryQty ?? '-'} · ${delivery.elapsedTimeLabel || 'N/A'}`
    : 'Primera entrega registrada';
  const detailOrMovLabel =
    delivery.deliveryType === 'REPOSICION_DESGASTE' ||
    delivery.deliveryType === 'REPOSICION_DANO' ||
    delivery.wearReason
      ? 'Motivo / Detalle reemplazo'
      : 'Nº de movimiento';
  const detailOrMovValue =
    delivery.deliveryType === 'REPOSICION_DESGASTE' ||
    delivery.deliveryType === 'REPOSICION_DANO' ||
    delivery.wearReason
      ? delivery.wearReason || motivoLabel
      : delivery.movementId;

  y = drawMeasuredWeightedRow(
    doc,
    [
      { label: 'Motivo de entrega', value: motivoLabel, weight: 1.05, highlight: true },
      {
        label: 'Responsable de entrega',
        value: `${delivery.responsibleName} (${delivery.responsibleEmail})`,
        weight: 1.35,
      },
      {
        label: 'Código verificación',
        value: delivery.verificationCode || delivery.movementId,
        weight: 0.9,
      },
    ],
    M,
    y,
    usableW,
    tier,
  );
  y = drawMeasuredWeightedRow(
    doc,
    [
      {
        label: 'Conformidad del trabajador',
        value:
          delivery.workerConformity === false
            ? 'Pendiente de confirmación física'
            : 'Confirmada en entrega',
        weight: 0.95,
      },
      { label: 'Antecedente del producto', value: prevDeliveryText, weight: 1.25 },
      { label: detailOrMovLabel, value: detailOrMovValue, weight: 1.1 },
    ],
    M,
    y,
    usableW,
    tier,
  );

  if (delivery.observations?.trim()) {
    y = drawMeasuredWeightedRow(
      doc,
      [{ label: 'Observaciones', value: delivery.observations, weight: 1 }],
      M,
      y,
      usableW,
      tier,
    );
  }
  y += tier.secGap;

  // Pre-compute Section 5 height so Section 4 photo cards fit inside Page 1 strictly
  const deliverySigH = Math.min(22, tier.sigH + 3.5);
  const sec5Height = tier.secBarH + 0.35 + deliverySigH + 1.0;
  const sec4BarAndGap = tier.secBarH + 0.35 + tier.secGap;
  const availablePhotoBoxH = maxContentBottomY - y - sec4BarAndGap - sec5Height;

  if (availablePhotoBoxH < tier.minPhotoBoxH) {
    return {
      doc,
      fitsLegibly: false,
      overflowReason: `Espacio insuficiente para fotografías del acta (${availablePhotoBoxH.toFixed(1)}mm < ${tier.minPhotoBoxH}mm).`,
    };
  }

  const boxH = Math.min(tier.maxPhotoBoxH, availablePhotoBoxH);
  const cardHdrH = 5.2;
  const cardImgH = Math.max(18, boxH - cardHdrH - 2.0);

  const showThirdPhoto =
    delivery.deliveryType === 'REPOSICION_DESGASTE' ||
    delivery.deliveryType === 'REPOSICION_DANO' ||
    Boolean(evidence?.oldProductPhotoDataUrl);

  const photoCards: { title: string; dataUrl?: string; fallbackText?: string }[] = [
    {
      title: 'FOTO 1 — PRODUCTO ENTREGADO',
      dataUrl: evidence?.productPhotoDataUrl,
      fallbackText: 'Imagen no disponible',
    },
    {
      title: 'FOTO 2 — PERSONA QUE RECIBE',
      dataUrl: evidence?.receiverPhotoDataUrl,
      fallbackText: 'Imagen no disponible',
    },
  ];

  if (showThirdPhoto) {
    photoCards.push({
      title:
        delivery.deliveryType === 'REPOSICION_DANO'
          ? 'FOTO 3 — ANTERIOR DAÑADO'
          : 'FOTO 3 — ANTERIOR DESGASTADO',
      dataUrl: evidence?.oldProductPhotoDataUrl,
      fallbackText:
        delivery.oldProductPhotoStatus === 'NO_DISPONIBLE'
          ? `No disponible: ${delivery.oldProductPhotoUnavailableReason || 'Sin soporte físico'}`
          : 'Sin fotografía adjunta',
    });
  }

  // 4. Evidence Photos
  y = drawCompactSectionBar(doc, '4. EVIDENCIAS FOTOGRÁFICAS DE RESPALDO', M, y, usableW, tier);

  const cardGap = 3.0;
  const cols = photoCards.length === 3 ? 3 : 2;
  const cardW = (usableW - cardGap * (cols - 1)) / cols;

  for (let idx = 0; idx < photoCards.length; idx++) {
    const card = photoCards[idx];
    const x = M + idx * (cardW + cardGap);
    doc.setDrawColor(...CORP_BORDER);
    doc.setFillColor(248, 250, 251);
    doc.roundedRect(x, y, cardW, boxH, 1.0, 1.0, 'FD');

    doc.setFillColor(...CORP_CHARCOAL_DARK);
    doc.rect(x, y, cardW, cardHdrH, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(tier.labelFont + 0.2);
    doc.setTextColor(255, 255, 255);
    doc.text(card.title, x + 2.0, y + 3.6, { maxWidth: cardW - 4.0 });

    if (card.dataUrl && card.dataUrl.startsWith('data:image/')) {
      const rendered = await drawProportionalImageInBox(
        doc,
        card.dataUrl,
        x + 1.5,
        y + cardHdrH + 1.0,
        cardW - 3.0,
        cardImgH,
      );
      if (!rendered) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.0);
        doc.setTextColor(...CORP_TEXT_MUTED);
        doc.text('Error al renderizar imagen', x + cardW / 2, y + boxH / 2 + 2, {
          align: 'center',
          maxWidth: cardW - 6,
        });
      }
    } else {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(7.0);
      doc.setTextColor(...CORP_TEXT_MUTED);
      const fbLines = doc.splitTextToSize(card.fallbackText || 'No disponible', cardW - 8);
      doc.text(fbLines, x + cardW / 2, y + boxH / 2, { align: 'center' });
    }
  }

  y += boxH + tier.secGap;

  // 5. Signatures Section
  y = drawCompactSectionBar(doc, '5. CONSTANCIA Y FIRMAS DE CONFORMIDAD', M, y, usableW, tier);

  if (y + deliverySigH > maxContentBottomY + 0.2) {
    return {
      doc,
      fitsLegibly: false,
      overflowReason: `Firmas superan el margen inferior (${(y + deliverySigH).toFixed(1)}mm > ${maxContentBottomY.toFixed(1)}mm).`,
    };
  }

  const sigGap = 4.0;
  const sigW = (usableW - sigGap) / 2;

  doc.setDrawColor(...CORP_BORDER);
  doc.setFillColor(255, 255, 255);
  doc.rect(M, y, sigW, deliverySigH, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(tier.labelFont + 0.6);
  doc.setTextColor(...CORP_CHARCOAL_DARK);
  doc.text('ENTREGADO POR', M + 2.5, y + 4.0);
  doc.setDrawColor(135, 142, 150);
  doc.line(M + 2.8, y + deliverySigH - 7.4, M + sigW - 2.8, y + deliverySigH - 7.4);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(tier.labelFont + 0.4);
  doc.setTextColor(...CORP_TEXT_DARK);
  doc.text(
    clampSingleLine(doc, `Nombre: ${delivery.responsibleName}`, sigW - 5, tier.labelFont + 0.4),
    M + 2.5,
    y + deliverySigH - 4.0,
  );
  doc.setFontSize(tier.labelFont);
  doc.setTextColor(...CORP_TEXT_MUTED);
  doc.text('Cargo: Responsable de Almacén / SST  |  Firma:', M + 2.5, y + deliverySigH - 1.3);

  const rightX = M + sigW + sigGap;
  doc.setDrawColor(...CORP_BORDER);
  doc.setFillColor(255, 255, 255);
  doc.rect(rightX, y, sigW, deliverySigH, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(tier.labelFont + 0.6);
  doc.setTextColor(...CORP_CHARCOAL_DARK);
  doc.text('RECIBIDO POR', rightX + 2.5, y + 4.0);
  doc.setDrawColor(135, 142, 150);
  doc.line(rightX + 2.8, y + deliverySigH - 7.4, rightX + sigW - 2.8, y + deliverySigH - 7.4);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(tier.labelFont + 0.4);
  doc.setTextColor(...CORP_TEXT_DARK);
  doc.text(
    clampSingleLine(doc, `Nombre: ${delivery.workerName}`, sigW - 5, tier.labelFont + 0.4),
    rightX + 2.5,
    y + deliverySigH - 4.0,
  );
  doc.setFontSize(tier.labelFont);
  doc.setTextColor(...CORP_TEXT_MUTED);
  doc.text(
    clampSingleLine(doc, `Cargo: ${delivery.workerPosition}  |  Firma:`, sigW - 5, tier.labelFont),
    rightX + 2.5,
    y + deliverySigH - 1.3,
  );

  drawCompactFooter(
    doc,
    M,
    usableW,
    pageHeight,
    delivery.actaNumber,
    generatedStr,
    `SST DATASTOCK by MOVELPRO · Verif: ${delivery.verificationCode || delivery.movementId}`,
  );

  return { doc, fitsLegibly: doc.getNumberOfPages() === 1 };
}

export async function buildVerifiedSinglePageDeliveryPdf(
  delivery: Delivery,
  evidence: DeliveryEvidence | null,
  options?: PdfRenderOptions,
): Promise<{ doc: jsPDF; bytes: Uint8Array; filename: string; analysis: PdfStructuralAnalysis }> {
  let lastReason = 'El acta supera el área imprimible de una hoja Carta.';

  for (const tier of SINGLE_PAGE_TIERS) {
    const candidate = await renderDeliveryCandidateWithTier(delivery, evidence, options, tier);
    if (!candidate.fitsLegibly) {
      lastReason = candidate.overflowReason || lastReason;
      continue;
    }
    const bytes = new Uint8Array(candidate.doc.output('arraybuffer'));
    try {
      const analysis = assertSinglePageLetterPdfBytes(bytes, delivery.actaNumber);
      return {
        doc: candidate.doc,
        bytes,
        filename: delivery.pdfFilename,
        analysis,
      };
    } catch (err) {
      lastReason = err instanceof Error ? err.message : lastReason;
    }
  }

  throw new SinglePagePdfValidationError(
    `No se pudo ajustar el acta de entrega a exactamente 1 hoja Carta de forma legible. ${lastReason} Reduce textos excesivos sin eliminar evidencias ni campos obligatorios.`,
  );
}

export async function buildDeliveryPdfDoc(
  delivery: Delivery,
  evidence: DeliveryEvidence | null,
  options?: PdfRenderOptions,
): Promise<jsPDF> {
  const { doc } = await buildVerifiedSinglePageDeliveryPdf(delivery, evidence, options);
  return doc;
}

export async function getDeliveryPdfBytes(
  delivery: Delivery,
  evidence: DeliveryEvidence | null,
  options?: PdfRenderOptions,
): Promise<{ bytes: Uint8Array; filename: string }> {
  const { bytes, filename } = await buildVerifiedSinglePageDeliveryPdf(delivery, evidence, options);
  return { bytes, filename };
}

export async function downloadDeliveryPdf(
  delivery: Delivery,
  evidence: DeliveryEvidence | null,
  options?: PdfRenderOptions,
): Promise<void> {
  const { bytes, filename } = await buildVerifiedSinglePageDeliveryPdf(delivery, evidence, options);
  assertSinglePageLetterPdfBytes(bytes, filename);
  triggerBlobDownload(bytes, filename);
}

/* ============================================================================
 * 3. WORKER CONSOLIDATED DOSSIER PDF (CORPORATE RED + GRIS MARENGO)
 * ========================================================================== */

export async function downloadWorkerConsolidatedHistoryPdf(
  worker: Worker,
  deliveries: Delivery[],
  evidencesMap: Map<string, DeliveryEvidence | null>,
  generatedBy: string,
  options?: PdfRenderOptions,
): Promise<void> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'letter' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const generatedStr = `${formatDateEs(new Date())} ${formatTimeEs(new Date())}`;
  const canViewSensitiveDoc = Boolean(options?.canViewSensitiveDoc);

  const sortedDeliveries = [...deliveries].sort(
    (a, b) => new Date(b.deliveredAtIso).getTime() - new Date(a.deliveredAtIso).getTime(),
  );

  drawBrandHeader(
    doc,
    'EXPEDIENTE DIGITAL DE DOTACIONES DEL TRABAJADOR',
    worker.code,
    `Emisión (BO): ${generatedStr}`,
  );

  let y = 35;
  y = drawSectionTitle(doc, '1. FICHA DEL TRABAJADOR Y RESUMEN DE EXPEDIENTE', y);

  const photoBoxX = 14;
  const photoBoxY = y;
  const photoBoxW = 34;
  const photoBoxH = 42;

  doc.setDrawColor(...CORP_BORDER);
  doc.setFillColor(242, 244, 247);
  doc.roundedRect(photoBoxX, photoBoxY, photoBoxW, photoBoxH, 1.5, 1.5, 'FD');

  let portraitDrawn = false;
  if (worker.photoDataUrl && worker.photoDataUrl.startsWith('data:image/')) {
    portraitDrawn = await drawProportionalImageInBox(
      doc,
      worker.photoDataUrl,
      photoBoxX + 1.5,
      photoBoxY + 1.5,
      photoBoxW - 3,
      photoBoxH - 3,
    );
  }
  if (!portraitDrawn) {
    const initials = worker.fullName
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || '')
      .join('');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(18);
    doc.setTextColor(...CORP_CHARCOAL_DARK);
    doc.text(initials || 'TR', photoBoxX + photoBoxW / 2, photoBoxY + photoBoxH / 2 + 2, {
      align: 'center',
    });
  }

  const gridLeftX = photoBoxX + photoBoxW + 4;
  const gridUsableW = pageWidth - 14 - gridLeftX;
  const gridEndY = drawKeyValGrid(
    doc,
    [
      { label: 'Nombre completo', value: worker.fullName },
      { label: 'Código de personal', value: worker.code },
      {
        label: 'Documento de identidad',
        value: maskDocumentId(worker.documentId, canViewSensitiveDoc),
      },
      { label: 'Estado laboral', value: worker.status },
      { label: 'Cargo', value: worker.position },
      { label: 'Área / Departamento', value: `${worker.area} · ${worker.department || 'N/A'}` },
      { label: 'Sede operativa', value: worker.site || 'No asignada' },
      { label: 'Generado por', value: generatedBy },
    ],
    photoBoxY,
    2,
    gridLeftX,
    gridUsableW,
  );

  y = Math.max(photoBoxY + photoBoxH + 5, gridEndY);

  const totalDeliveries = sortedDeliveries.length;
  const lastDeliveryLabel =
    sortedDeliveries.length > 0 ? formatDateEs(sortedDeliveries[0].deliveredAtIso) : 'Sin entregas';
  const totalUnits = sortedDeliveries.reduce((acc, d) => acc + (Number(d.quantity) || 0), 0);
  const wearOrDamageCount = sortedDeliveries.filter(
    (d) => d.deliveryType === 'REPOSICION_DESGASTE' || d.deliveryType === 'REPOSICION_DANO',
  ).length;
  const newEndowmentsCount = sortedDeliveries.filter(
    (d) => d.deliveryType === 'DOTACION_NUEVA',
  ).length;

  const kpis = [
    { label: 'TOTAL DOTACIONES', value: String(totalDeliveries) },
    { label: 'ÚLTIMA ENTREGA', value: lastDeliveryLabel },
    { label: 'UNIDADES ENTREGADAS', value: String(totalUnits) },
    { label: 'DESGASTE / DAÑO', value: String(wearOrDamageCount) },
    { label: 'DOTACIONES NUEVAS', value: String(newEndowmentsCount) },
  ];

  const kpiGap = 2.5;
  const kpiW = (pageWidth - 28 - kpiGap * 4) / 5;
  const kpiH = 17;
  kpis.forEach((kpi, idx) => {
    const kx = 14 + idx * (kpiW + kpiGap);
    doc.setFillColor(...CORP_CHARCOAL_DARK);
    doc.setDrawColor(...CORP_GRAPHITE);
    doc.roundedRect(kx, y, kpiW, kpiH, 1.5, 1.5, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.1);
    doc.setTextColor(211, 214, 219);
    doc.text(kpi.label, kx + 2.5, y + 5, { maxWidth: kpiW - 5 });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(idx === 1 ? 8.5 : 11.5);
    doc.setTextColor(227, 27, 54);
    doc.text(kpi.value, kx + 2.5, y + 13, { maxWidth: kpiW - 5 });
  });

  y += kpiH + 7;

  const ensureSpace = (neededMm: number, continuationSubtitle: string) => {
    if (y + neededMm > pageHeight - 22) {
      doc.addPage();
      drawBrandHeader(doc, continuationSubtitle, worker.code, worker.fullName);
      y = 35;
      return true;
    }
    return false;
  };

  ensureSpace(26, 'EXPEDIENTE DIGITAL DE DOTACIONES (HISTORIAL)');
  y = drawSectionTitle(doc, '2. HISTORIAL CRONOLÓGICO DE DOTACIONES (MÁS RECIENTE PRIMERO)', y);

  const usableLetterW = pageWidth - 28; // ~187.9 mm
  const cols = [
    { label: 'Fecha / Hora', width: 25 },
    { label: 'Acta / Verif.', width: 30 },
    { label: 'Producto y SKU', width: 51 },
    { label: 'Cant.', width: 16 },
    { label: 'Motivo', width: 32 },
    { label: 'Responsable', width: usableLetterW - (25 + 30 + 51 + 16 + 32) },
  ];

  const drawTableHeader = () => {
    let cx = 14;
    doc.setFillColor(...CORP_CHARCOAL_DARK);
    doc.rect(14, y, usableLetterW, 7, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(255, 255, 255);
    cols.forEach((col) => {
      doc.text(col.label.toUpperCase(), cx + 1.8, y + 4.7);
      cx += col.width;
    });
    y += 7;
  };

  if (sortedDeliveries.length === 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(9);
    doc.setTextColor(...CORP_TEXT_MUTED);
    doc.text('Este trabajador aún no registra entregas de dotación.', 16, y + 6);
    y += 12;
  } else {
    drawTableHeader();
    for (let rIdx = 0; rIdx < sortedDeliveries.length; rIdx++) {
      const del = sortedDeliveries[rIdx];
      const cellTexts = [
        `${formatDateEs(del.deliveredAtIso)}\n${formatTimeEs(del.deliveredAtIso)}`,
        `${del.actaNumber}\n${del.verificationCode || '-'}`,
        `${del.productName}\nSKU: ${del.productCode}`,
        `${del.quantity}\n${del.productUnit}`,
        `${formatDeliveryReasonLabel(del.deliveryType)}${del.internalDocNumber ? `\nDoc: ${del.internalDocNumber}` : ''}`,
        `${del.responsibleName}`,
      ];

      const wrappedCells = cellTexts.map((txt, idx) =>
        doc.splitTextToSize(txt, cols[idx].width - 3.2),
      );
      const maxLines = Math.max(1, ...wrappedCells.map((l) => l.length));
      const rowH = Math.max(9.5, maxLines * 3.7 + 3.2);

      if (ensureSpace(rowH + 4, 'EXPEDIENTE DIGITAL DE DOTACIONES (HISTORIAL)')) {
        drawTableHeader();
      }

      if (rIdx % 2 === 1) {
        doc.setFillColor(246, 247, 249);
        doc.rect(14, y, usableLetterW, rowH, 'F');
      }
      doc.setDrawColor(...CORP_BORDER);
      doc.setLineWidth(0.2);
      doc.rect(14, y, usableLetterW, rowH, 'S');

      let cx = 14;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.4);
      doc.setTextColor(...CORP_TEXT_DARK);
      wrappedCells.forEach((lines, idx) => {
        doc.text(lines, cx + 1.6, y + 4.2);
        cx += cols[idx].width;
      });
      y += rowH;
    }
    y += 6;
  }

  const deliveriesWithPhotos = sortedDeliveries.filter((del) => {
    const ev = evidencesMap.get(del.id);
    return Boolean(
      ev?.productPhotoDataUrl || ev?.receiverPhotoDataUrl || ev?.oldProductPhotoDataUrl,
    );
  });

  if (deliveriesWithPhotos.length > 0) {
    ensureSpace(64, 'EXPEDIENTE DIGITAL · ANEXOS FOTOGRÁFICOS');
    y = drawSectionTitle(doc, '3. ANEXOS FOTOGRÁFICOS DE RESPALDO POR ENTREGA', y);

    for (const del of deliveriesWithPhotos) {
      const ev = evidencesMap.get(del.id);
      if (!ev) continue;

      const cards: { title: string; dataUrl?: string }[] = [];
      if (ev.productPhotoDataUrl) {
        cards.push({ title: 'Producto entregado', dataUrl: ev.productPhotoDataUrl });
      }
      if (ev.receiverPhotoDataUrl) {
        cards.push({ title: 'Trabajador receptor', dataUrl: ev.receiverPhotoDataUrl });
      }
      if (ev.oldProductPhotoDataUrl) {
        cards.push({ title: 'Producto anterior', dataUrl: ev.oldProductPhotoDataUrl });
      }
      if (cards.length === 0) continue;

      const blockHeaderH = 7.5;
      const imgH = 32;
      const cardBoxH = imgH + 9;
      const neededH = blockHeaderH + cardBoxH + 5;

      ensureSpace(neededH, 'EXPEDIENTE DIGITAL · ANEXOS FOTOGRÁFICOS');

      doc.setFillColor(240, 242, 245);
      doc.setDrawColor(...CORP_BORDER);
      doc.rect(14, y, usableLetterW, blockHeaderH, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.6);
      doc.setTextColor(...CORP_TEXT_DARK);
      doc.text(
        `${del.actaNumber} · ${formatDateEs(del.deliveredAtIso)} ${formatTimeEs(del.deliveredAtIso)} · ${del.productName} (${del.quantity} ${del.productUnit}) · ${formatDeliveryReasonLabel(del.deliveryType)}`,
        16.5,
        y + 5,
        { maxWidth: usableLetterW - 5 },
      );
      y += blockHeaderH + 1.5;

      const gap = 4;
      const colsCount = Math.max(cards.length, 2);
      const cw = (usableLetterW - gap * (colsCount - 1)) / colsCount;

      for (let i = 0; i < cards.length; i++) {
        const card = cards[i];
        const cx = 14 + i * (cw + gap);
        doc.setDrawColor(...CORP_BORDER);
        doc.setFillColor(250, 251, 252);
        doc.roundedRect(cx, y, cw, cardBoxH, 1.2, 1.2, 'FD');

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.8);
        doc.setTextColor(...CORP_CHARCOAL_DARK);
        doc.text(card.title.toUpperCase(), cx + 2, y + 4.3);

        if (card.dataUrl) {
          await drawProportionalImageInBox(doc, card.dataUrl, cx + 2, y + 6, cw - 4, imgH);
        }
      }

      y += cardBoxH + 5;
    }
  }

  addPageFooters(doc, `EXP-${worker.code}`, generatedStr);
  const safeName = sanitizeFilenameSegment(worker.fullName) || worker.code;
  doc.save(`SST_EXPEDIENTE_${safeName}_${formatBoliviaDateIso()}.pdf`);
}

/* ============================================================================
 * 4. SUMMARY REPORT PDF (CORPORATE RED + GRIS MARENGO)
 * ========================================================================== */

export function exportSummaryReportPdf(params: {
  periodLabel: string;
  totalProducts: number;
  totalUnits: number;
  lowStockCount: number;
  outOfStockCount: number;
  totalDeliveries: number;
  wearReplacements: number;
  totalIntakes: number;
  topProducts: { name: string; code: string; units: number }[];
  areaBreakdown: { area: string; count: number }[];
  generatedBy: string;
}): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'letter' });
  const nowStr = `${formatDateEs(new Date())} ${formatTimeEs(new Date())}`;

  drawBrandHeader(
    doc,
    'REPORTE EJECUTIVO DE INVENTARIO Y DOTACIONES',
    'SST DATASTOCK',
    `Periodo: ${params.periodLabel}`,
  );

  let y = 37;
  y = drawSectionTitle(doc, 'RESUMEN GENERAL DEL PERIODO', y);
  y = drawKeyValGrid(
    doc,
    [
      { label: 'Total de productos', value: String(params.totalProducts) },
      { label: 'Unidades en stock', value: String(params.totalUnits) },
      { label: 'Stock bajo', value: String(params.lowStockCount) },
      { label: 'Productos agotados', value: String(params.outOfStockCount) },
      { label: 'Entregas en periodo', value: String(params.totalDeliveries) },
      { label: 'Reposiciones por desgaste', value: String(params.wearReplacements) },
      { label: 'Ingresos en periodo', value: String(params.totalIntakes) },
      { label: 'Generado por', value: params.generatedBy },
    ],
    y,
    2,
  );

  y = drawSectionTitle(doc, 'PRODUCTOS MÁS ENTREGADOS', y);
  const prodRows =
    params.topProducts.length > 0
      ? params.topProducts.slice(0, 8).map((p, idx) => ({
          label: `#${idx + 1} · ${p.code}`,
          value: `${p.name} — ${p.units} unidades`,
        }))
      : [{ label: 'Sin registros', value: 'No se registraron entregas en el periodo seleccionado' }];
  y = drawKeyValGrid(doc, prodRows, y, 2);

  y = drawSectionTitle(doc, 'ENTREGAS POR ÁREA', y);
  const areaRows =
    params.areaBreakdown.length > 0
      ? params.areaBreakdown.slice(0, 8).map((a) => ({
          label: a.area,
          value: `${a.count} entregas`,
        }))
      : [{ label: 'Sin registros', value: 'No hay entregas por área en el periodo' }];
  drawKeyValGrid(doc, areaRows, y, 2);

  addPageFooters(doc, 'REPORTE-SST-DATASTOCK', nowStr);
  doc.save(`SST_DATASTOCK_REPORTE_${formatBoliviaDateIso()}.pdf`);
}
