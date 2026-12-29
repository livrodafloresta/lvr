// Show how pages split into regions, with each region's first lines.
//   node scripts/regions.mjs file.pdf [pages]
import { extractFile } from "../src/convert/node.js";
import { splitPage, buildLines } from "../src/convert/layout.js";
const [file, pagesArg] = process.argv.slice(2);
let pages;
if (pagesArg) { pages = []; for (const part of pagesArg.split(",")) { const [a, b] = part.split("-").map(Number); for (let i = a; i <= (b || a); i++) pages.push(i); } }
const ir = await extractFile(file, { pages });
for (const p of ir.pages) {
  const regs = splitPage(p);
  console.log(`p${p.number}: ${regs.length} regions`);
  for (const r of regs) {
    const lines = buildLines(r.words);
    console.log(`   ${r.kind}${r.copy ? " COPY" : ""} folio=${r.folio} box=${r.box.x0.toFixed(0)},${r.box.y0.toFixed(0)}-${r.box.x1.toFixed(0)},${r.box.y1.toFixed(0)} lines=${lines.length} | ${lines.slice(0, 2).map((l) => l.text.slice(0, 40)).join(" / ")}`);
  }
}
