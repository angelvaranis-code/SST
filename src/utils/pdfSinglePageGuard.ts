export const LETTER_WIDTH_MM = 215.9;
export const LETTER_HEIGHT_MM = 279.4;
export const LETTER_MARGIN_MM = 5;
export const LETTER_USABLE_WIDTH_MM = LETTER_WIDTH_MM - LETTER_MARGIN_MM * 2; // 205.9 mm
export const LETTER_USABLE_HEIGHT_MM = LETTER_HEIGHT_MM - LETTER_MARGIN_MM * 2; // 269.4 mm

export const LETTER_WIDTH_PT = 612;
export const LETTER_HEIGHT_PT = 792;
const PT_TO_MM = 25.4 / 72;

export class SinglePagePdfValidationError extends Error {
  public readonly analysis?: PdfStructuralAnalysis;

  constructor(message: string, analysis?: PdfStructuralAnalysis) {
    super(message);
    this.name = 'SinglePagePdfValidationError';
    this.analysis = analysis;
  }
}

export interface PdfStructuralAnalysis {
  validHeader: boolean;
  hasEof: boolean;
  byteLength: number;
  pagesTreeCounts: number[];
  leafPageCount: number;
  pageCount: number;
  mediaBoxPt: [number, number, number, number] | null;
  widthMm: number | null;
  heightMm: number | null;
  isLetterPortrait: boolean;
  isSinglePage: boolean;
  errors: string[];
}

/**
 * Analiza estructuralmente el archivo PDF binario generado (sin depender de DOM ni Web Workers)
 * para comprobar encabezado, EOF, árbol de páginas (/Count y objetos /Type /Page)
 * y MediaBox exacto en tamaño Carta vertical (215,9 x 279,4 mm).
 */
export function analyzePdfBytes(bytes: Uint8Array): PdfStructuralAnalysis {
  const errors: string[] = [];
  const byteLength = bytes?.byteLength ?? 0;

  if (!bytes || byteLength < 100) {
    return {
      validHeader: false,
      hasEof: false,
      byteLength,
      pagesTreeCounts: [],
      leafPageCount: 0,
      pageCount: 0,
      mediaBoxPt: null,
      widthMm: null,
      heightMm: null,
      isLetterPortrait: false,
      isSinglePage: false,
      errors: ['El archivo PDF generado está vacío o corrupto.'],
    };
  }

  const raw = new TextDecoder('latin1').decode(bytes);
  const validHeader = raw.startsWith('%PDF-');
  const hasEof = raw.includes('%%EOF');

  if (!validHeader) {
    errors.push('Encabezado %PDF- inválido.');
  }
  if (!hasEof) {
    errors.push('Marcador %%EOF ausente en el PDF.');
  }

  // Extract /Type /Pages ... /Count N
  const pagesTreeCounts: number[] = [];
  const pagesTreeRegex = /\/Type\s*\/Pages\b[\s\S]{0,240}?\/Count\s+(\d+)/g;
  let treeMatch: RegExpExecArray | null = pagesTreeRegex.exec(raw);
  while (treeMatch) {
    pagesTreeCounts.push(Number(treeMatch[1]));
    treeMatch = pagesTreeRegex.exec(raw);
  }

  // Count individual /Type /Page leaf objects (excluding /Type /Pages)
  const leafMatches = raw.match(/\/Type\s*\/Page(?![a-zA-Z0-9_])/g);
  const leafPageCount = leafMatches ? leafMatches.length : 0;

  // Fallback reverse check (/Count N before /Type /Pages)
  if (pagesTreeCounts.length === 0) {
    const revRegex = /\/Count\s+(\d+)[\s\S]{0,240}?\/Type\s*\/Pages\b/g;
    let revMatch: RegExpExecArray | null = revRegex.exec(raw);
    while (revMatch) {
      pagesTreeCounts.push(Number(revMatch[1]));
      revMatch = revRegex.exec(raw);
    }
  }

  const maxTreeCount = pagesTreeCounts.length > 0 ? Math.max(...pagesTreeCounts) : 0;
  const pageCount = Math.max(leafPageCount, maxTreeCount);

  if (leafPageCount !== 1) {
    errors.push(`Cantidad de objetos de página detectada: ${leafPageCount} (obligatorio: 1).`);
  }
  if (pagesTreeCounts.length === 0 || pagesTreeCounts.some((c) => c !== 1)) {
    errors.push(
      `Conteo /Pages /Count inválido: [${pagesTreeCounts.join(', ') || 'ninguno'}] (obligatorio: 1).`,
    );
  }

  // Extract MediaBox dimensions
  let mediaBoxPt: [number, number, number, number] | null = null;
  let widthMm: number | null = null;
  let heightMm: number | null = null;
  let isLetterPortrait = false;

  const mediaBoxMatch = raw.match(
    /\/MediaBox\s*\[\s*(-?[0-9.]+)\s+(-?[0-9.]+)\s+(-?[0-9.]+)\s+(-?[0-9.]+)\s*\]/,
  );
  if (mediaBoxMatch) {
    const x1 = Number(mediaBoxMatch[1]);
    const y1 = Number(mediaBoxMatch[2]);
    const x2 = Number(mediaBoxMatch[3]);
    const y2 = Number(mediaBoxMatch[4]);
    mediaBoxPt = [x1, y1, x2, y2];
    const wPt = Math.abs(x2 - x1);
    const hPt = Math.abs(y2 - y1);
    widthMm = Number((wPt * PT_TO_MM).toFixed(2));
    heightMm = Number((hPt * PT_TO_MM).toFixed(2));
    isLetterPortrait =
      Math.abs(widthMm - LETTER_WIDTH_MM) <= 1.2 &&
      Math.abs(heightMm - LETTER_HEIGHT_MM) <= 1.2 &&
      widthMm < heightMm;

    if (!isLetterPortrait) {
      errors.push(
        `Tamaño de papel inválido (${widthMm} × ${heightMm} mm). Obligatorio: Carta vertical (${LETTER_WIDTH_MM} × ${LETTER_HEIGHT_MM} mm).`,
      );
    }
  } else {
    errors.push('No se encontró /MediaBox en la estructura del PDF.');
  }

  const isSinglePage = pageCount === 1 && leafPageCount === 1 && errors.length === 0;

  return {
    validHeader,
    hasEof,
    byteLength,
    pagesTreeCounts,
    leafPageCount,
    pageCount,
    mediaBoxPt,
    widthMm,
    heightMm,
    isLetterPortrait,
    isSinglePage,
    errors,
  };
}

/**
 * Exige estrictamente que el PDF generado sea de EXACTAMENTE 1 página Carta vertical.
 * Bloquea el flujo lanzando SinglePagePdfValidationError si tiene 2 o más páginas.
 */
export function assertSinglePageLetterPdfBytes(
  bytes: Uint8Array,
  contextLabel = 'Comprobante PDF',
): PdfStructuralAnalysis {
  const analysis = analyzePdfBytes(bytes);
  if (!analysis.isSinglePage || !analysis.isLetterPortrait || analysis.pageCount !== 1) {
    throw new SinglePagePdfValidationError(
      `BLOQUEADO (${contextLabel}): El documento generó ${analysis.pageCount || '0'} página(s) y la regla del sistema exige exactamente 1 hoja Carta (215,9 × 279,4 mm). ${analysis.errors.join(' ')}`.trim(),
      analysis,
    );
  }
  return analysis;
}
