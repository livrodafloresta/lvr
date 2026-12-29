import type { PdfIr } from "./index.js";

/** Read a PDF file from disk. `pages` (1-based) limits the reading to some pages. */
export function extractFile(
  file: string,
  opts?: { pages?: number[]; onPage?: (done: number, total: number) => void }
): Promise<PdfIr>;
