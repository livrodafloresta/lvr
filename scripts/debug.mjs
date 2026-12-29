// Show regions, line roles and hino starts for a PDF.
//   node scripts/debug.mjs file.pdf [pages]
import { extractFile } from "../src/convert/node.js";
import { convert } from "../src/convert/convert.js";
const [file, pagesArg] = process.argv.slice(2);
let only = null;
if (pagesArg) { only = new Set(); for (const part of pagesArg.split(",")) { const [a, b] = part.split("-").map(Number); for (let i = a; i <= (b || a); i++) only.add(i); } }
const ir = await extractFile(file);
convert(ir, {
  debug({ regions, hinos, body }) {
    console.log(`body=${body.toFixed(1)}`);
    const starts = new Map();
    for (const h of hinos) starts.set(h.titleLine, h);
    const owner = new Map();
    for (const h of hinos) for (const e of h.lines) owner.set(e.line, h);
    regions.forEach((r, ri) => {
      if (only && !only.has(r.page)) return;
      console.log(`--- region ${ri} p${r.page} ${r.kind} folio=${r.folio}${r.toc ? " TOC" : ""}`);
      for (const l of r.lines) {
        const h = starts.get(l);
        const o = owner.get(l);
        const tag = h ? `TITLE[${h.hnumero}] ` : o ? `  #${o.hnumero} ` : "        ";
        console.log(`  ${tag.padEnd(12)}${(l.role ?? "").padEnd(8)}${l.styled ? "S" : " "} ${l.y.toFixed(1).padStart(6)} x${l.x0.toFixed(0).padStart(4)} ${l.size.toFixed(1)}${l.bold ? "B" : " "}${l.italic ? "I" : " "} ${l.chunks.map((c) => c.text).join(" | ")}`);
      }
    });
  },
});
