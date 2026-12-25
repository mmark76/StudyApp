import { GlobalWorkerOptions, getDocument, PDFDataRangeTransport } from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
const RANGE_BYTES = 256 * 1024;

/** The source is never edited, rendered, sent to a provider, or read as one large array.
 * PDF.js requests byte ranges from the original Blob as needed. Its parser still uses
 * memory for indexes, requested ranges and page text, so failures must be surfaced.
 */
export async function openPdfForText(source: Blob, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const initial = new Uint8Array(await source.slice(0, Math.min(source.size, RANGE_BYTES)).arrayBuffer());
  signal?.throwIfAborted();
  let stopped = false;
  let failure: unknown;
  let loading: ReturnType<typeof getDocument>;
  class BlobRanges extends PDFDataRangeTransport {
    requestDataRange(begin: number, end: number) {
      if (stopped) return;
      void source.slice(begin, end).arrayBuffer().then(buffer => {
        if (!stopped) this.onDataRange(begin, new Uint8Array(buffer));
      }).catch(error => {
        failure = error;
        stopped = true;
        void loading.destroy().catch(() => undefined);
      });
    }
    abort() { stopped = true; }
  }
  const range = new BlobRanges(source.size, initial);
  loading = getDocument({ range, rangeChunkSize: RANGE_BYTES,
    disableStream: true, disableAutoFetch: true });
  const abort = () => { stopped = true; void loading.destroy().catch(() => undefined); };
  signal?.addEventListener("abort", abort, { once: true });
  return {
    promise: loading.promise.catch(error => { throw failure ?? error; }),
    destroy: async () => {
      stopped = true;
      signal?.removeEventListener("abort", abort);
      await loading.destroy();
    },
  };
}
