import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  assertSinglePageLetterPdfBytes,
  SinglePagePdfValidationError,
} from './pdfSinglePageGuard';

let workerConfigured = false;

export function ensurePdfJsWorker() {
  if (!workerConfigured) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
    workerConfigured = true;
  }
}

export function disposePdfDocument(doc: pdfjsLib.PDFDocumentProxy | null | undefined): void {
  if (!doc) return;
  const disposable = doc as unknown as {
    destroy?: () => Promise<void> | void;
    cleanup?: () => Promise<void> | void;
  };
  if (typeof disposable.destroy === 'function') {
    Promise.resolve(disposable.destroy()).catch(() => undefined);
  } else if (typeof disposable.cleanup === 'function') {
    Promise.resolve(disposable.cleanup()).catch(() => undefined);
  }
}

export async function loadPdfJsDocument(bytes: Uint8Array) {
  ensurePdfJsWorker();
  // Pass a copy so pdf.js worker transfer doesn't detach the caller's Uint8Array buffer
  const copy = new Uint8Array(bytes);
  const loadingTask = pdfjsLib.getDocument({ data: copy });
  return loadingTask.promise;
}

import { triggerBlobDownload } from './pdfDownload';

export { triggerBlobDownload };

/**
 * Renders the verified single-page US Letter PDF via pdfjs-dist into a 300-DPI
 * exact 215.9 x 279.4 mm in-DOM print sheet and triggers window.print() cleanly,
 * blocking any PDF that exceeds 1 page or deviates from Letter portrait format.
 */
export async function printPdfBytesInDom(
  bytes: Uint8Array,
  options?: { requireSinglePage?: boolean; documentTitle?: string },
): Promise<void> {
  const requireSinglePage = options?.requireSinglePage ?? true;

  if (requireSinglePage) {
    assertSinglePageLetterPdfBytes(bytes, options?.documentTitle || 'Impresión PDF');
  }

  const pdfDoc = await loadPdfJsDocument(bytes);
  const pageDataUrls: string[] = [];

  try {
    if (requireSinglePage && pdfDoc.numPages !== 1) {
      throw new SinglePagePdfValidationError(
        `BLOQUEADO: No se puede imprimir un comprobante de ${pdfDoc.numPages} páginas. Debe tener exactamente 1 hoja Carta.`,
      );
    }

    const totalPages = requireSinglePage ? 1 : pdfDoc.numPages;
    for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
      const page = await pdfDoc.getPage(pageNum);
      const baseViewport = page.getViewport({ scale: 1 });
      if (requireSinglePage && baseViewport.width > baseViewport.height) {
        throw new SinglePagePdfValidationError(
          'BLOQUEADO: La orientación del comprobante no es Carta vertical.',
        );
      }

      const viewport = page.getViewport({ scale: 3.0 });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport, canvas }).promise;
      pageDataUrls.push(canvas.toDataURL('image/png'));
    }
  } finally {
    disposePdfDocument(pdfDoc);
  }

  if (pageDataUrls.length === 0 || (requireSinglePage && pageDataUrls.length !== 1)) {
    throw new SinglePagePdfValidationError(
      'No se pudo preparar exactamente 1 hoja Carta válida para impresión.',
    );
  }

  const existing = document.getElementById('sst-pdf-print-portal');
  if (existing) existing.remove();

  const portal = document.createElement('div');
  portal.id = 'sst-pdf-print-portal';
  if (requireSinglePage || pageDataUrls.length === 1) {
    portal.className = 'sst-pdf-single-page';
  }
  portal.setAttribute('aria-hidden', 'true');

  pageDataUrls.forEach((src, index) => {
    const pageWrap = document.createElement('div');
    pageWrap.className = 'sst-pdf-print-page';
    const img = document.createElement('img');
    img.src = src;
    img.alt = `Comprobante Carta Página ${index + 1}`;
    pageWrap.appendChild(img);
    portal.appendChild(pageWrap);
  });

  document.body.appendChild(portal);

  const isSingle = requireSinglePage || pageDataUrls.length === 1;
  if (isSingle) {
    document.documentElement.classList.add('sst-printing-single-letter');
  }

  const prevTitle = document.title;
  if (options?.documentTitle) {
    document.title = options.documentTitle;
  }

  await new Promise<void>((resolve) => {
    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      window.removeEventListener('afterprint', cleanup);
      document.documentElement.classList.remove('sst-printing-single-letter');
      document.title = prevTitle;
      portal.remove();
      resolve();
    };

    window.addEventListener('afterprint', cleanup, { once: true });

    requestAnimationFrame(() => {
      setTimeout(() => {
        window.print();
        setTimeout(cleanup, 1200);
      }, 150);
    });
  });
}
