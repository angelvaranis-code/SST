import { assertSinglePageLetterPdfBytes } from './pdfSinglePageGuard';

export function triggerBlobDownload(bytes: Uint8Array, filename: string): void {
  assertSinglePageLetterPdfBytes(bytes, filename);
  const safeCopy = new Uint8Array(bytes);
  const blob = new Blob([safeCopy], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
    link.remove();
  }, 5000);
}
