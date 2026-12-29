// Show bar columns and per-line coverage for one region of a page.
//   node scripts/bars-debug.mjs file.pdf page
import { extractFile } from "../src/convert/node.js";
import { splitPage, buildLines, within } from "../src/convert/layout.js";
import { barSegments, barColumns, coverLines, lineBand } from "../src/convert/bars.js";
const [file, pageArg] = process.argv.slice(2);
const ir = await extractFile(file, { pages: [Number(pageArg)] });
const p = ir.pages[0];
for (const r of splitPage(p)) {
  if (r.copy) continue;
  const lines = buildLines(r.words);
  const body = 12;
  const segs = barSegments(within(p.segments, r.box), body);
  const cols = barColumns(segs);
  console.log(`region ${r.kind} box=${r.box.x0.toFixed(0)}-${r.box.x1.toFixed(0)}`);
  cols.forEach((c, i) => console.log(`  col${i} x=${c.x.toFixed(1)} ${c.intervals.map((iv) => `${iv.y0.toFixed(1)}-${iv.y1.toFixed(1)}`).join(" ")}`));
  const hits = coverLines(lines, cols, lines.map((l) => l.x0));
  lines.forEach((l, i) => {
    const b = lineBand(l);
    console.log(`  ${l.y.toFixed(1).padStart(6)} band ${b.in0.toFixed(1)}-${b.in1.toFixed(1)} x0=${l.x0.toFixed(1)} ${[...hits[i]].map(([c, iv]) => `c${c}:${iv}`).join(",").padEnd(10)} ${l.text.slice(0, 40)}`);
  });
}
