/**
 * pdf.js for the page, loaded on demand (a chunk and a worker of their own).
 *
 * The legacy build on purpose: the modern one calls
 * `Promise.try`, `Map.prototype.getOrInsertComputed` and `Math.sumPrecise` without a
 * fallback, which Safari and older Chromes do not have.
 */

import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import workerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

/**
 * Where pdf.js finds its image decoders (JBIG2, JPEG 2000) by file name: the build
 * copies them next to the bundle (vite.config.js). In dev pdf.js goes without them.
 */
export const wasmUrl = import.meta.env.DEV ? undefined : new URL("pdfjs/", import.meta.url).href;

export default pdfjs;
