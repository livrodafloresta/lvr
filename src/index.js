/**
 * The converter in a browser: PDF bytes -> IR -> { lvr, report }. pdf.js is handed in by
 * the page (it loads pdf.js and its worker on demand), so this module stays free of
 * bundler specifics and runs in Node too. The PDF is read from memory and never leaves
 * the device.
 *
 * Extraction is the slow part (one operator list per page); convert() takes a few
 * milliseconds, so the review form re-runs it with each answer.
 */

import { extract } from "./extract.js";
import { convert } from "./convert.js";

export { convert };

/**
 * Read a PDF into the IR. `onPage(done, total)` reports progress.
 * `wasmUrl`: where pdf.js finds its image decoders (only scans need them).
 */
export async function extractPdf(pdfjs, data, { onPage, wasmUrl } = {}) {
  const task = pdfjs.getDocument({
    data: data instanceof Uint8Array ? data : new Uint8Array(data),
    fontExtraProperties: true,
    isEvalSupported: false,
    verbosity: 0,
    ...(wasmUrl ? { wasmUrl } : {}),
  });
  const pdf = await task.promise;
  try {
    return await extract(pdf, pdfjs, { onPage });
  } finally {
    await task.destroy();
  }
}

/**
 * What kind of PDF this is, before any conversion: "text" (a text layer to work with),
 * "scan" (pages that are pictures: no text to read without OCR) or "empty".
 */
export function pdfKind(ir) {
  const pages = ir.pages.filter((p) => p.glyphCount > 0 || p.images.length);
  if (!pages.length) return "empty";
  const pictured = pages.filter((p) => {
    const area = p.width * p.height;
    const covered = p.images.some((im) => (im.x1 - im.x0) * (im.y1 - im.y0) >= 0.5 * area);
    return p.glyphCount < 20 && covered;
  });
  return pictured.length >= 0.5 * pages.length ? "scan" : "text";
}
