// A real (tiny, generated) PDF through pdf.js: catches a pdf.js update that changes the
// operator list the extraction reads.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { extractPdf, pdfKind, convert } from "../src/convert/index.js";

/** A one-page PDF from a content stream, with Helvetica (F1) and Helvetica-Bold (F2). */
function pdf(content) {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 600] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>",
  ];
  let out = "%PDF-1.4\n";
  const offsets = objects.map((o, i) => {
    const at = out.length;
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
    return at;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const at of offsets) out += `${String(at).padStart(10, "0")} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(out);
}

const text = (font, size, y, str) => `BT /${font} ${size} Tf 60 ${y} Td (${str}) Tj ET`;

test("a PDF with a title, two stanzas and a bar", async () => {
  const first = ["Eu vou cantar com alegria", "Na luz da minha casa", "Eu sigo firme no caminho", "Com amor e com firmeza"];
  const second = ["A estrela brilha na mata", "E a lua mostra o caminho", "O vento leva a semente", "Que a terra vai receber"];
  const content = [
    text("F2", 13, 540, "1. A ESTRELA"),
    ...first.map((t, i) => text("F1", 12, 510 - 15 * i, t)),
    ...second.map((t, i) => text("F1", 12, 435 - 15 * i, t)),
    "0 g 52 462 1 58 re f",
  ].join("\n");
  const ir = await extractPdf(pdfjs, pdf(content));
  assert.equal(pdfKind(ir), "text");
  const { lvr } = convert(ir, { hinarioTitle: "Teste", hinarioAuthor: "" });
  assert.equal(lvr.songs.length, 1);
  const [song] = lvr.songs;
  assert.deepEqual([song.hnumero, song.title], ["1", "A Estrela"]);
  assert.deepEqual(song.words.map((w) => w.l.map((l) => l.t)), [first, second]);
  assert.deepEqual(song.words.map((w) => w.l.map((l) => l.r)), [["1", "1", "1", "1"], [undefined, undefined, undefined, undefined]]);
});

test("a PDF without text is empty", async () => {
  assert.equal(pdfKind(await extractPdf(pdfjs, pdf(""))), "empty");
});
