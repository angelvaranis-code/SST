import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Download,
  FileText,
  Image as ImageIcon,
  Maximize2,
  Minimize2,
  Printer,
  Scan,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import {
  disposePdfDocument,
  loadPdfJsDocument,
  printPdfBytesInDom,
  triggerBlobDownload,
} from '../utils/pdfCanvasPrint';
import {
  assertSinglePageLetterPdfBytes,
  SinglePagePdfValidationError,
} from '../utils/pdfSinglePageGuard';

export interface SstPdfViewerEvidenceSection {
  subtitle: string;
  metadataRows: { label: string; value: string }[];
  photos: {
    title: string;
    dataUrl?: string;
    fallbackText: string;
  }[];
}

interface SstPdfViewerModalProps {
  title: string;
  badgeText: string;
  subtitleText?: string;
  filename: string;
  pdfBytes: Uint8Array | null;
  loading?: boolean;
  errorText?: string | null;
  enforceSinglePage?: boolean;
  evidenceSection?: SstPdfViewerEvidenceSection;
  onDownloaded?: () => void;
  onPrinted?: () => void;
  onClose: () => void;
}

type FitMode = 'fit-width' | 'fit-page' | 'manual';

export const SstPdfViewerModal: React.FC<SstPdfViewerModalProps> = ({
  title,
  badgeText,
  subtitleText,
  filename,
  pdfBytes,
  loading = false,
  errorText = null,
  enforceSinglePage = true,
  evidenceSection,
  onDownloaded,
  onPrinted,
  onClose,
}) => {
  const [tab, setTab] = useState<'document' | 'evidences'>('document');
  const [fitMode, setFitMode] = useState<FitMode>('fit-width');
  const [manualScale, setManualScale] = useState<number>(1);
  const [computedScale, setComputedScale] = useState<number>(1);
  const [numPages, setNumPages] = useState<number>(0);
  const [structuralValid, setStructuralValid] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [rendering, setRendering] = useState<boolean>(false);
  const [printing, setPrinting] = useState<boolean>(false);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [lightboxPhoto, setLightboxPhoto] = useState<{ title: string; url: string } | null>(null);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const pagesHostRef = useRef<HTMLDivElement | null>(null);
  const pdfDocRef = useRef<PDFDocumentProxy | null>(null);
  const activeRenderTasksRef = useRef<RenderTask[]>([]);
  const [containerSize, setContainerSize] = useState<{ width: number; height: number }>({
    width: 820,
    height: 680,
  });

  // Measure viewport cleanly for Fit Width / Fit Page & Android orientation changes
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setContainerSize({ width: rect.width, height: rect.height });
      }
    };

    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    window.addEventListener('orientationchange', updateSize);
    return () => {
      ro.disconnect();
      window.removeEventListener('orientationchange', updateSize);
    };
  }, [tab, isFullscreen]);

  // Load pdfjs document whenever pdfBytes change
  useEffect(() => {
    let cancelled = false;
    activeRenderTasksRef.current.forEach((task) => {
      try {
        task.cancel();
      } catch {
        // Ignore
      }
    });
    activeRenderTasksRef.current = [];

    if (pdfDocRef.current) {
      disposePdfDocument(pdfDocRef.current);
      pdfDocRef.current = null;
    }

    if (!pdfBytes || pdfBytes.byteLength === 0) {
      setNumPages(0);
      setStructuralValid(false);
      return;
    }

    if (enforceSinglePage) {
      try {
        assertSinglePageLetterPdfBytes(pdfBytes, badgeText);
      } catch (err) {
        setNumPages(0);
        setStructuralValid(false);
        setRendering(false);
        setRenderError(
          err instanceof Error
            ? err.message
            : 'BLOQUEADO: El documento PDF no cumple la regla estricta de 1 página Carta.',
        );
        return;
      }
    }

    setRenderError(null);
    setStructuralValid(false);
    setRendering(true);

    loadPdfJsDocument(pdfBytes)
      .then((doc) => {
        if (cancelled) {
          disposePdfDocument(doc);
          return;
        }
        if (enforceSinglePage && doc.numPages !== 1) {
          disposePdfDocument(doc);
          setNumPages(0);
          setStructuralValid(false);
          setRendering(false);
          setRenderError(
            `BLOQUEADO: El documento PDF contiene ${doc.numPages} páginas y la regla obligatoria exige exactamente 1 hoja Carta. Se bloqueó su vista previa, descarga e impresión.`,
          );
          return;
        }
        pdfDocRef.current = doc;
        setNumPages(doc.numPages);
        setStructuralValid(true);
      })
      .catch((err) => {
        if (!cancelled) {
          setStructuralValid(false);
          setRenderError(
            err instanceof Error ? err.message : 'No se pudo cargar la vista previa PDF.',
          );
          setRendering(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [badgeText, enforceSinglePage, pdfBytes]);

  // Render pages to crisp <canvas> cards when doc, fitMode, manualScale, containerSize, or tab changes
  const renderAllPages = useCallback(async () => {
    const doc = pdfDocRef.current;
    const host = pagesHostRef.current;
    if (!doc || !host || tab !== 'document') return;

    activeRenderTasksRef.current.forEach((task) => {
      try {
        task.cancel();
      } catch {
        // Ignore
      }
    });
    activeRenderTasksRef.current = [];

    setRendering(true);
    setRenderError(null);

    try {
      const firstPage = await doc.getPage(1);
      const baseViewport = firstPage.getViewport({ scale: 1 });
      const availW = Math.max(240, containerSize.width - 36);
      const availH = Math.max(260, containerSize.height - 36);

      let targetScale = manualScale;
      if (fitMode === 'fit-width') {
        targetScale = Math.min(2.2, Math.max(0.42, availW / baseViewport.width));
      } else if (fitMode === 'fit-page') {
        const sW = availW / baseViewport.width;
        const sH = availH / baseViewport.height;
        targetScale = Math.min(2.2, Math.max(0.42, Math.min(sW, sH)));
      }
      setComputedScale(targetScale);

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      host.innerHTML = '';

      for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber++) {
        const page = pageNumber === 1 ? firstPage : await doc.getPage(pageNumber);
        const cssViewport = page.getViewport({ scale: targetScale });
        const pixelViewport = page.getViewport({ scale: targetScale * dpr });

        const card = document.createElement('div');
        card.className =
          'bg-white rounded-lg shadow-2xl border border-[#626A75]/60 overflow-hidden mx-auto';
        card.style.width = `${Math.floor(cssViewport.width)}px`;

        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.floor(pixelViewport.width));
        canvas.height = Math.max(1, Math.floor(pixelViewport.height));
        canvas.style.width = `${Math.floor(cssViewport.width)}px`;
        canvas.style.height = `${Math.floor(cssViewport.height)}px`;
        canvas.style.display = 'block';

        card.appendChild(canvas);
        host.appendChild(card);

        const ctx = canvas.getContext('2d');
        if (!ctx) continue;

        const renderTask = page.render({
          canvasContext: ctx,
          viewport: pixelViewport,
          canvas,
        });
        activeRenderTasksRef.current.push(renderTask);
        await renderTask.promise;
      }
      setRendering(false);
    } catch (err: unknown) {
      const name = err && typeof err === 'object' && 'name' in err ? String(err.name) : '';
      if (name !== 'RenderingCancelledException') {
        setRenderError('No se pudo renderizar el documento PDF en pantalla.');
        setRendering(false);
      }
    }
  }, [containerSize.height, containerSize.width, fitMode, manualScale, tab]);

  useEffect(() => {
    if (numPages > 0 && tab === 'document') {
      renderAllPages();
    }
  }, [numPages, tab, renderAllPages]);

  // Cleanup pdf document on unmount
  useEffect(() => {
    return () => {
      activeRenderTasksRef.current.forEach((task) => {
        try {
          task.cancel();
        } catch {
          // Ignore
        }
      });
      if (pdfDocRef.current) {
        disposePdfDocument(pdfDocRef.current);
        pdfDocRef.current = null;
      }
    };
  }, []);

  const handleZoomOut = () => {
    const next = Math.max(0.45, Number((computedScale - 0.15).toFixed(2)));
    setFitMode('manual');
    setManualScale(next);
  };

  const handleZoomIn = () => {
    const next = Math.min(2.5, Number((computedScale + 0.15).toFixed(2)));
    setFitMode('manual');
    setManualScale(next);
  };

  const handleToggleFit = () => {
    if (fitMode === 'fit-width') {
      setFitMode('fit-page');
    } else {
      setFitMode('fit-width');
    }
  };

  const singlePageVerified = Boolean(
    pdfBytes &&
      !loading &&
      !errorText &&
      !renderError &&
      (!enforceSinglePage || (structuralValid && numPages === 1)),
  );

  const handleDownload = () => {
    if (!singlePageVerified || !pdfBytes) return;
    try {
      if (enforceSinglePage) {
        assertSinglePageLetterPdfBytes(pdfBytes, badgeText);
      }
      triggerBlobDownload(pdfBytes, filename);
      onDownloaded?.();
    } catch (err) {
      setRenderError(
        err instanceof Error
          ? err.message
          : 'No se habilitó la descarga porque el PDF no cumple 1 página Carta.',
      );
    }
  };

  const handlePrint = async () => {
    if (!singlePageVerified || !pdfBytes || printing) return;
    setPrinting(true);
    try {
      if (enforceSinglePage) {
        assertSinglePageLetterPdfBytes(pdfBytes, badgeText);
      }
      await printPdfBytesInDom(pdfBytes, {
        requireSinglePage: enforceSinglePage,
        documentTitle: filename.replace(/\.pdf$/i, ''),
      });
      onPrinted?.();
    } catch (err) {
      setRenderError(
        err instanceof SinglePagePdfValidationError || err instanceof Error
          ? err.message
          : 'No se pudo imprimir el comprobante en una sola hoja Carta.',
      );
    } finally {
      setPrinting(false);
    }
  };

  const zoomPercent = Math.round(computedScale * 100);

  return (
    <div
      className={`fixed inset-0 z-[94] flex items-center justify-center bg-[#30343B]/90 backdrop-blur-sm ${
        isFullscreen ? 'p-0' : 'p-2 sm:p-5'
      }`}
    >
      <div
        className={`w-full bg-[#3B4048] border border-[#626A75] flex flex-col overflow-hidden shadow-2xl ${
          isFullscreen ? 'h-screen rounded-none border-0' : 'max-w-6xl h-[93vh] rounded-2xl'
        }`}
      >
        {/* Corporate Red Top Header Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-5 py-3.5 bg-[#C8102E] text-white border-b border-[#A30E26]">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs font-mono-data font-bold">
              <FileText className="w-4 h-4 shrink-0" />
              <span className="px-2 py-0.5 rounded bg-[#30343B]/45 border border-white/20">
                SST PDF VIEWER
              </span>
              <span>{badgeText}</span>
              {numPages > 0 && singlePageVerified && (
                <span className="text-white/85">
                  · {numPages} {numPages === 1 ? 'hoja Carta (1/1)' : 'hojas'}
                </span>
              )}
              {subtitleText && (
                <span className="hidden md:inline text-white/85">· {subtitleText}</span>
              )}
            </div>
            <h3 className="font-display text-sm sm:text-base font-extrabold text-white truncate mt-0.5">
              {title}
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handlePrint}
              disabled={!singlePageVerified || printing}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#30343B] border border-white/20 text-white text-xs font-bold hover:bg-[#454B54] disabled:opacity-50 disabled:cursor-not-allowed transition min-h-[40px]"
            >
              <Printer className="w-4 h-4" />
              {printing ? 'Preparando...' : 'IMPRIMIR'}
            </button>
            <button
              type="button"
              onClick={handleDownload}
              disabled={!singlePageVerified}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white text-[#C8102E] text-xs font-extrabold hover:bg-[#F3F4F6] disabled:opacity-50 disabled:cursor-not-allowed transition min-h-[40px]"
            >
              <Download className="w-4 h-4" />
              GUARDAR PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar visor PDF"
              className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl bg-[#30343B]/60 hover:bg-[#30343B] text-white text-xs font-bold transition min-h-[40px]"
            >
              <X className="w-4 h-4" />
              <span className="hidden sm:inline">CERRAR</span>
            </button>
          </div>
        </div>

        {/* Viewer Controls Toolbar */}
        <div className="px-4 sm:px-5 py-2.5 bg-[#454B54] border-b border-[#626A75] flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setTab('document')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition min-h-[36px] ${
                tab === 'document'
                  ? 'bg-[#C8102E] text-white'
                  : 'bg-[#3B4048] text-[#D3D6DB] hover:text-white border border-[#626A75]'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              Documento PDF
            </button>

            {evidenceSection && (
              <button
                type="button"
                onClick={() => setTab('evidences')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition min-h-[36px] ${
                  tab === 'evidences'
                    ? 'bg-[#C8102E] text-white'
                    : 'bg-[#3B4048] text-[#D3D6DB] hover:text-white border border-[#626A75]'
                }`}
              >
                <ImageIcon className="w-3.5 h-3.5" />
                Evidencias y detalle
              </button>
            )}
          </div>

          {tab === 'document' && (
            <div className="flex flex-wrap items-center gap-1.5 ml-0 sm:ml-2">
              <div className="flex items-center rounded-lg bg-[#30343B] border border-[#626A75] p-0.5">
                <button
                  type="button"
                  onClick={handleZoomOut}
                  aria-label="Alejar zoom"
                  title="Alejar zoom"
                  className="px-2.5 py-1.5 rounded text-white hover:bg-[#454B54] text-xs font-bold min-h-[32px]"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span className="px-2.5 text-xs font-mono-data font-bold text-white tabular-nums min-w-[52px] text-center">
                  {zoomPercent}%
                </span>
                <button
                  type="button"
                  onClick={handleZoomIn}
                  aria-label="Acercar zoom"
                  title="Acercar zoom"
                  className="px-2.5 py-1.5 rounded text-white hover:bg-[#454B54] text-xs font-bold min-h-[32px]"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
              </div>

              <button
                type="button"
                onClick={handleToggleFit}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border transition min-h-[34px] ${
                  fitMode !== 'manual'
                    ? 'bg-[#30343B] border-[#C8102E] text-white'
                    : 'bg-[#30343B] border-[#626A75] text-[#D3D6DB] hover:text-white'
                }`}
              >
                <Scan className="w-3.5 h-3.5 text-[#E31B36]" />
                {fitMode === 'fit-page' ? 'AJUSTAR: PÁGINA' : 'AJUSTAR'}
              </button>

              <button
                type="button"
                onClick={() => setIsFullscreen((v) => !v)}
                title={isFullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#30343B] border border-[#626A75] text-[#D3D6DB] hover:text-white text-xs font-bold min-h-[34px]"
              >
                {isFullscreen ? (
                  <Minimize2 className="w-3.5 h-3.5" />
                ) : (
                  <Maximize2 className="w-3.5 h-3.5" />
                )}
                <span className="hidden md:inline">
                  {isFullscreen ? 'Normal' : 'Pantalla completa'}
                </span>
              </button>
            </div>
          )}

          <span className="ml-auto hidden lg:inline text-[11px] font-mono-data text-[#D3D6DB] truncate max-w-xs">
            {filename}
          </span>
        </div>

        {/* Main Viewport */}
        <div
          ref={viewportRef}
          className="flex-1 overflow-auto bg-[#30343B] p-3 sm:p-5"
        >
          {loading ? (
            <div className="h-full flex flex-col items-center justify-center text-[#D3D6DB] gap-3">
              <div className="w-9 h-9 border-2 border-[#C8102E] border-t-transparent rounded-full animate-spin" />
              <p className="text-sm font-medium">Generando documento PDF oficial...</p>
            </div>
          ) : errorText || renderError ? (
            <div className="h-full flex flex-col items-center justify-center text-center max-w-md mx-auto gap-3">
              <p className="text-sm font-semibold text-[#FF5C70]">{errorText || renderError}</p>
              {!enforceSinglePage && pdfBytes && (
                <button
                  type="button"
                  onClick={handleDownload}
                  className="px-4 py-2 rounded-xl bg-[#C8102E] text-white text-xs font-bold"
                >
                  Descargar archivo PDF directamente
                </button>
              )}
            </div>
          ) : tab === 'document' ? (
            <div className="relative min-h-full flex flex-col items-center gap-4">
              {rendering && numPages === 0 && (
                <div className="py-12 text-xs text-[#D3D6DB]">Renderizando hojas PDF...</div>
              )}
              <div ref={pagesHostRef} className="flex flex-col items-center gap-5 w-full" />
            </div>
          ) : evidenceSection ? (
            <div className="max-w-4xl mx-auto space-y-5">
              <div className="rounded-2xl bg-[#454B54] border border-[#626A75] p-5 space-y-3">
                <p className="text-xs font-bold uppercase tracking-wider text-[#E31B36]">
                  {evidenceSection.subtitle}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {evidenceSection.metadataRows.map((row) => (
                    <div
                      key={row.label}
                      className="rounded-xl bg-[#3B4048] border border-[#626A75] p-3"
                    >
                      <p className="text-[11px] uppercase tracking-wide text-[#D3D6DB]">
                        {row.label}
                      </p>
                      <p className="text-sm font-bold text-white mt-0.5 break-words">{row.value}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div
                className={`grid grid-cols-1 ${
                  evidenceSection.photos.length >= 3 ? 'md:grid-cols-3' : 'md:grid-cols-2'
                } gap-4`}
              >
                {evidenceSection.photos.map((photo) => (
                  <div
                    key={photo.title}
                    className="rounded-2xl bg-[#454B54] border border-[#626A75] overflow-hidden flex flex-col"
                  >
                    <div className="px-4 py-2.5 bg-[#3B4048] border-b border-[#626A75] flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-white">{photo.title}</span>
                      {photo.dataUrl && (
                        <button
                          type="button"
                          onClick={() =>
                            setLightboxPhoto({ title: photo.title, url: photo.dataUrl! })
                          }
                          className="text-xs font-semibold text-[#D3D6DB] hover:text-white inline-flex items-center gap-1"
                        >
                          <ZoomIn className="w-3.5 h-3.5" />
                          Ampliar
                        </button>
                      )}
                    </div>
                    {photo.dataUrl ? (
                      <img
                        src={photo.dataUrl}
                        alt={photo.title}
                        onClick={() =>
                          setLightboxPhoto({ title: photo.title, url: photo.dataUrl! })
                        }
                        className="w-full aspect-[4/3] object-contain bg-[#30343B] cursor-zoom-in"
                      />
                    ) : (
                      <div className="aspect-[4/3] flex items-center justify-center p-5 text-center text-xs text-[#D3D6DB] bg-[#30343B]">
                        {photo.fallbackText}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </div>

      {lightboxPhoto && (
        <div
          onClick={() => setLightboxPhoto(null)}
          className="fixed inset-0 z-[100] bg-black/90 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="max-w-4xl w-full space-y-3" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between text-white">
              <p className="text-sm font-bold">{lightboxPhoto.title}</p>
              <button
                type="button"
                onClick={() => setLightboxPhoto(null)}
                className="p-1.5 rounded-lg bg-[#454B54] text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <img
              src={lightboxPhoto.url}
              alt={lightboxPhoto.title}
              className="w-full max-h-[82vh] object-contain rounded-2xl border border-[#626A75] bg-[#30343B]"
            />
          </div>
        </div>
      )}
    </div>
  );
};
