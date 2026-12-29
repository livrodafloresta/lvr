// Open a PDF file with pdf.js in Node and run extract() on it.
import fs from "node:fs";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { extract } from "./extract.js";

export async function extractFile(file, opts = {}) {
  const data = new Uint8Array(fs.readFileSync(file));
  const task = pdfjs.getDocument({ data, verbosity: 0, fontExtraProperties: true, isEvalSupported: false });
  const pdf = await task.promise;
  try {
    return await extract(pdf, pdfjs, opts);
  } finally {
    await task.destroy();
  }
}
