/**
 * Layout: a page's words -> regions in reading order -> lines.
 *
 * A region is one logical page or column: a cell of an imposed sheet (2-up, 2x2), one
 * of several identical copies on a sheet (only the first is kept), or one column of a
 * multi-column page. Each region gets its own lines, bars and folio (printed page number).
 */

import { median } from "./util.js";

function upperShare(t) {
  const ls = t.match(/\p{L}/gu) ?? [];
  if (!ls.length) return 0;
  return ls.filter((c) => c === c.toUpperCase() && c !== c.toLowerCase()).length / ls.length;
}

// ---------------------------------------------------------------- lines

/**
 * Words -> lines. A line is a run of words on one baseline; it keeps its words, split
 * into chunks wherever the gap is wider than a few spaces (title | notation, tab stops).
 */
export function buildLines(words) {
  const sorted = [...words].sort((a, b) => a.y - b.y || a.x0 - b.x0);
  const rows = [];
  for (const w of sorted) {
    let best = null;
    for (let i = rows.length - 1; i >= 0 && i >= rows.length - 6; i--) {
      const r = rows[i];
      const tol = 0.3 * Math.min(r.size, w.size);
      if (Math.abs(r.y - w.y) <= tol && !r.words.some((o) => o.x0 < w.x1 - 0.5 && w.x0 < o.x1 - 0.5)) {
        best = r;
        break;
      }
    }
    if (best) {
      best.words.push(w);
      best.size = Math.max(best.size, w.size);
    } else {
      rows.push({ y: w.y, size: w.size, words: [w] });
    }
  }
  return rows.map((r) => makeLine(r.words)).sort((a, b) => a.y - b.y || a.x0 - b.x0);
}

export function makeLine(words) {
  const ws = [...words].sort((a, b) => a.x0 - b.x0);
  const chunks = [];
  for (const w of ws) {
    const last = chunks[chunks.length - 1];
    const gap = last ? w.x0 - last.x1 : Infinity;
    const em = Math.max(w.size, last?.size ?? 0);
    const sizeJump = last && Math.min(w.size, last.size) < 0.7 * Math.max(w.size, last.size);
    if (last && gap < 1.6 * em && !(sizeJump && gap > 0.3 * em)) {
      last.words.push(w);
      last.x1 = Math.max(last.x1, w.x1);
    } else {
      chunks.push({ words: [w], x0: w.x0, x1: w.x1, size: w.size });
    }
  }
  for (const c of chunks) {
    c.text = c.words.map((w) => w.str).join(" ");
    c.bold = boldShare(c.words) > 0.5;
    c.italic = c.words.filter((w) => w.italic).reduce((n, w) => n + w.str.length, 0) > c.text.length / 2;
    c.size = median(c.words.map((w) => w.size));
    c.lum = median(c.words.map((w) => w.lum ?? 0));
  }
  const chars = ws.reduce((n, w) => n + w.str.length, 0);
  return {
    words: ws,
    chunks,
    text: chunks.map((c) => c.text).join(" "),
    x0: ws[0].x0,
    x1: Math.max(...ws.map((w) => w.x1)),
    y: median(ws.map((w) => w.y)),
    size: median(ws.flatMap((w) => Array(Math.max(1, w.str.length)).fill(w.size))),
    bold: boldShare(ws) > 0.5,
    italic: ws.filter((w) => w.italic).reduce((n, w) => n + w.str.length, 0) > chars / 2,
    lum: median(ws.map((w) => w.lum ?? 0)),
    font: majority(ws.map((w) => w.font)),
  };
}

function boldShare(ws) {
  const total = ws.reduce((n, w) => n + w.str.length, 0) || 1;
  return ws.filter((w) => w.bold).reduce((n, w) => n + w.str.length, 0) / total;
}

function majority(values) {
  const m = new Map();
  for (const v of values) m.set(v, (m.get(v) ?? 0) + 1);
  let best = null, n = -1;
  for (const [k, c] of m) if (c > n) { best = k; n = c; }
  return best;
}

// ---------------------------------------------------------------- regions

function inBox(o, b) {
  const cx = (o.x0 + o.x1) / 2;
  const cy = o.y != null ? o.y : (o.y0 + o.y1) / 2;
  return cx >= b.x0 && cx < b.x1 && cy >= b.y0 && cy < b.y1;
}

/** Plain text of a word set, for comparing copies. */
function signature(words) {
  return buildLines(words).map((l) => l.text).join("\n");
}

function similar(a, b) {
  if (!a.length || !b.length) return false;
  const la = a.split("\n"), lb = b.split("\n");
  const setB = new Map();
  for (const l of lb) setB.set(l, (setB.get(l) ?? 0) + 1);
  let common = 0;
  for (const l of la) {
    const n = setB.get(l) ?? 0;
    if (n > 0) { common++; setB.set(l, n - 1); }
  }
  if (common / Math.max(la.length, lb.length) >= 0.8) return true;
  // the same text set again (wrapped elsewhere, phrasing hyphens dropped, a word fixed):
  // nearly the same words
  // (chord names left out: the same hino in another key is still a copy)
  const bag = (s) => s.split(/[\s\-‐|]+/).filter((w) => /\p{L}/u.test(w) && !/^[A-H](?:#|b)?(?:m|maj|min|dim|sus|°)?\d*$/.test(w)).map((w) => w.toLowerCase());
  const wa = bag(a), wb = bag(b);
  if (wa.length < 12 || wb.length < 12) return false;
  const cnt = new Map();
  for (const w of wb) cnt.set(w, (cnt.get(w) ?? 0) + 1);
  let same = 0;
  for (const w of wa) {
    const n = cnt.get(w) ?? 0;
    if (n > 0) { same++; cnt.set(w, n - 1); }
  }
  return same / Math.max(wa.length, wb.length) >= 0.85;
}

/**
 * Two copies of one page side by side with a narrow gap between them (too narrow for a
 * gutter between columns): any x in the middle of the sheet that no word crosses and
 * that leaves the same text on both sides.
 */
function findCopySplit(words, box) {
  if (words.length < 20) return null;
  const spans = words.map((w) => [w.x0, w.x1]).sort((a, b) => a[0] - b[0]);
  const w = box.x1 - box.x0;
  let end = -Infinity;
  for (const [x0, x1] of spans) {
    if (end > -Infinity && x0 - end >= 2) {
      const x = (x0 + end) / 2;
      if (x > box.x0 + 0.35 * w && x < box.x0 + 0.65 * w) {
        let left = words.filter((q) => (q.x0 + q.x1) / 2 < x), right = words.filter((q) => (q.x0 + q.x1) / 2 >= x);
        if (similar(signature(left), signature(right))) {
          // a line running across at a word space (a heading over both) stays whole, left
          const whole = [];
          for (const q of right) {
            const near = left.filter((o) => Math.abs(o.y - q.y) < 2 && q.x0 - o.x1 < 0.6 * q.size && q.x0 >= o.x1 - 1);
            if (near.length) whole.push(...words.filter((o) => Math.abs(o.y - q.y) < 2));
          }
          if (whole.length) {
            left = [...left.filter((q) => !whole.includes(q)), ...new Set(whole)];
            right = right.filter((q) => !whole.includes(q));
          }
          return { x, left, right };
        }
      }
    }
    end = Math.max(end, x1);
  }
  return null;
}

/** Lines with some substance (two words or a dozen characters), not stray tails. */
function fullLines(words) {
  return buildLines(words).filter((l) => l.words.length >= 2 || l.text.length >= 12).length;
}

/** Distinct baselines among words. */
function lineCount(words) {
  return buildLines(words).length;
}

/**
 * Best vertical gutter in a set of words: an x no word crosses (apart from header and
 * footer lines above and below the block where both sides have text), with text on both
 * sides. Returns null when there is none.
 */
export function findVerticalGutter(words, box) {
  if (words.length < 6) return null;
  const xs0 = Math.min(...words.map((w) => w.x0));
  const xs1 = Math.max(...words.map((w) => w.x1));
  const width = xs1 - xs0;
  if (width < 60) return null;
  const lo = Math.floor(xs0 + 0.2 * width);
  const hi = Math.ceil(xs1 - 0.2 * width);
  // coverage by words, per point
  const cover = new Map();
  for (let x = lo; x <= hi; x++) cover.set(x, 0);
  for (const w of words) {
    for (let x = Math.max(lo, Math.ceil(w.x0)); x <= Math.min(hi, Math.floor(w.x1)); x++) cover.set(x, cover.get(x) + 1);
  }
  // candidate gutters: runs of minimal coverage
  let best = null;
  const minCover = Math.min(...cover.values());
  // (a heading above and long lines below may cross; the block between them may not)
  if (minCover > 6) return null;
  let runStart = null;
  const runs = [];
  // (with crossers above and below the block, their ragged ends leave the gutter one
  // word deeper here and there)
  const tol = minCover >= 2 ? 2 : 0;
  for (let x = lo; x <= hi + 1; x++) {
    const c = x <= hi ? cover.get(x) : Infinity;
    if (c <= minCover + tol) {
      if (runStart == null) runStart = x;
    } else if (runStart != null) {
      runs.push([runStart, x - 1]);
      runStart = null;
    }
  }
  const em = median(words.map((w) => w.size));
  for (const [a, b] of runs) {
    // word gaps line up by chance over a few lines; a gutter is wide
    if (b - a + 1 < Math.max(8, 1.2 * em)) continue;
    const x = (a + b) / 2;
    const left = words.filter((w) => w.x1 <= x);
    const right = words.filter((w) => w.x0 >= x);
    const cross = words.filter((w) => w.x0 < x && w.x1 > x);
    // each side without the lines that cross (a heading, a long line)
    const crossing = (w) => cross.some((c) => Math.abs(c.y - w.y) < 2);
    const lIn = left.filter((w) => !crossing(w)), rIn = right.filter((w) => !crossing(w));
    if (fullLines(lIn) < 3 || fullLines(rIn) < 3) continue;
    const ly0 = Math.min(...lIn.map((w) => w.y)), ly1 = Math.max(...lIn.map((w) => w.y));
    const ry0 = Math.min(...rIn.map((w) => w.y)), ry1 = Math.max(...rIn.map((w) => w.y));
    const oy0 = Math.max(ly0, ry0), oy1 = Math.min(ly1, ry1);
    if (oy1 - oy0 < 0.3 * Math.min(ly1 - ly0, ry1 - ry0)) continue;
    // crossers only above or below the block both sides share
    if (cross.some((w) => w.y > oy0 && w.y < oy1)) continue;
    // and within the block the two sides stand a gutter apart (word spaces of big type
    // line up by chance)
    const inBlock = (w) => w.y >= oy0 - 1 && w.y <= oy1 + 1;
    const lx1 = Math.max(...lIn.filter(inBlock).map((w) => w.x1)), rx0 = Math.min(...rIn.filter(inBlock).map((w) => w.x0));
    if (rx0 - lx1 < Math.max(8, 1.2 * em)) continue;
    const gap = b - a + 1;
    const score = gap + 0.01 * Math.min(left.length, right.length);
    if (!best || score > best.score) best = { x, gap, score, left, right, cross, oy0, oy1 };
  }
  return best;
}

/** A line that holds only a page number ("12", "- 12 -", "Pág.12", "Página 12"). */
export function folioValue(text) {
  // ornaments set beside the number ("*** 58") are no part of it
  const t = text.trim().replace(/^[*⁎✱✲✳•·◦~]+\s*|\s*[*⁎✱✲✳•·◦~]+$/g, "");
  const m = /^(?:p[áa]g(?:ina)?\.?\s*|page\s*|seite\s*|[-–—]\s*)?(\d{1,4})(?:\s*[-–—])?$/i.exec(t);
  return m ? Number(m[1]) : null;
}

/**
 * A footer line carrying the page number: the number alone, or a "Pág. 4"-like chunk, or
 * a number set smaller than the text. A contents entry ("RELUZ ....... 17") is none.
 */
export function folioLine(line, body) {
  const last = line.chunks[line.chunks.length - 1];
  const v = folioValue(last.text);
  if (v == null) return null;
  if (line.chunks.length === 1 || line.chunks.every((c) => folioValue(c.text) != null)) return v;
  if (/^\D/.test(last.text.trim())) return v;
  if (last.size < 0.92 * body) return v;
  return null;
}

/** Folio of a word set: a page-number line at its bottom (or top) edge. */
function folioOf(words, box) {
  const lines = buildLines(words).filter((l) => /[\p{L}\d]/u.test(l.text));
  if (lines.length < 2) return null;
  const pitch = median(lines.slice(1).map((l, i) => l.y - lines[i].y)) || 12;
  const cand = [];
  const last = lines[lines.length - 1];
  const first = lines[0];
  const body = median(lines.map((l) => l.size));
  // a footer line may also carry other text ("www.example.com   Pág.04"); one stray line
  // may sit below it
  const second = lines.length > 2 ? lines[lines.length - 2] : null;
  for (const [line, edge] of [[last, "bottom"], ...(second ? [[second, "bottom"]] : []), [first, "top"]]) {
    const v = folioLine(line, body);
    // (the number's own size: ornaments beside it may be set larger)
    const c = line.chunks[line.chunks.length - 1];
    const digits = (c.words ?? []).filter((w) => /\d/.test(w.str));
    if (v != null) cand.push({ v, edge, line, size: digits.length ? Math.min(...digits.map((w) => w.size)) : c.size });
  }
  const ok = cand.filter((c) => c.size <= body * 1.3 + 0.5);
  void pitch;
  void box;
  return ok.find((c) => c.edge === "bottom") ?? ok[0] ?? null;
}

/**
 * Horizontal split of a word set into two cells of an imposed sheet. Two kinds of
 * evidence: the halves are copies of each other (the same lines repeat at one vertical
 * offset), or a page-number line ends the upper cell and another one the lower cell.
 */
export function findCellSplit(words, box) {
  const lines = buildLines(words);
  if (lines.length < 6) return null;
  const h = box.y1 - box.y0;
  const make = (y, copies) => {
    const top = words.filter((w) => w.y < y);
    const bottom = words.filter((w) => w.y >= y);
    // a blank cell keeps only its page number
    const blank = (ws) => { const ls = buildLines(ws); return ls.length === 1 && folioLine(ls[0], ls[0].size + 4) != null; };
    if ((lineCount(top) < 2 && !blank(top)) || (lineCount(bottom) < 2 && !blank(bottom))) return null;
    return { y, top, bottom, topBox: { ...box, y1: y }, bottomBox: { ...box, y0: y }, copies };
  };
  // copies: the most common offset between lines with the same text
  const byText = new Map();
  for (const l of lines) {
    if (l.text.length < 4) continue;
    (byText.get(l.text) ?? byText.set(l.text, []).get(l.text)).push(l.y);
  }
  const offsets = new Map();
  for (const ys of byText.values()) {
    for (let i = 0; i < ys.length; i++) for (let j = i + 1; j < ys.length; j++) {
      const d = Math.round(Math.abs(ys[j] - ys[i]));
      offsets.set(d, (offsets.get(d) ?? 0) + 1);
    }
  }
  let bestOff = null;
  for (const [d, n] of offsets) {
    const nn = n + (offsets.get(d - 1) ?? 0) + (offsets.get(d + 1) ?? 0);
    if (d > 0.3 * h && (!bestOff || nn > bestOff.n)) bestOff = { d, n: nn };
  }
  if (bestOff && bestOff.n >= 0.6 * (lines.length / 2)) {
    const twinBelow = (l) => lines.some((o) => o !== l && o.text === l.text && Math.abs(o.y - l.y - bestOff.d) <= 3);
    const twinAbove = (l) => lines.some((o) => o !== l && o.text === l.text && Math.abs(l.y - o.y - bestOff.d) <= 3);
    const lower = lines.filter(twinAbove);
    const upper = lines.filter(twinBelow);
    if (upper.length && lower.length) {
      // the lower copy starts with its first repeated line; what sits between the two
      // copies (a footer, a page number) belongs to the upper one
      const first = lower.reduce((a, b) => (b.y < a.y ? b : a));
      const r = make(first.y - 1.2 * first.size, true);
      if (r) return r;
    }
  }
  // copies with their own line spacing: the halves read the same
  {
    let best = null;
    for (let i = 1; i < lines.length; i++) {
      const a = lines[i - 1], b = lines[i];
      const y = (a.y + b.y - b.size) / 2;
      if (y < box.y0 + 0.3 * h || y > box.y0 + 0.7 * h) continue;
      const gap = b.y - b.size - a.y;
      if (best && gap <= best.gap) continue;
      const top = words.filter((w) => w.y < y), bottom = words.filter((w) => w.y >= y);
      if (similar(signature(top), signature(bottom))) best = { y, gap };
    }
    if (best) {
      const r = make(best.y, true);
      if (r) return r;
    }
  }
  // each half opens with a numbered heading ("33 - O CHEIRO DA FLORESTA"): two pages,
  // even where their page numbers did not print
  {
    const heading = (l) => /^\d{1,3}\s*[-–—.]\s*\p{Lu}/u.test(l.text.trim()) && upperShare(l.text) > 0.7;
    if (heading(lines[0])) {
      let best = null;
      for (let i = 1; i < lines.length; i++) {
        const l = lines[i];
        if (l.y < box.y0 + 0.3 * h || l.y > box.y0 + 0.75 * h || !heading(l)) continue;
        let k = i - 1;
        while (k > 0 && !/\p{L}/u.test(lines[k].text)) k--;
        const gap = l.y - l.size - lines[k].y;
        if (gap < 1.0 * l.size) continue;
        if (!best || gap > best.gap) best = { y: l.y - l.size - 0.3 * gap, gap };
      }
      if (best) {
        const r = make(best.y, false);
        if (r) return r;
      }
    }
  }
  // page numbers: a folio line in the middle zone, and another one at the bottom
  const body = median(lines.map((l) => l.size));
  // (ornaments drawn around the number sit on lines of their own)
  const real = lines.filter((l) => /[\p{L}\d]/u.test(l.text));
  const bottom = [real[real.length - 1], real[real.length - 2]].find((l) => l && folioLine(l, body) != null);
  if (!bottom) {
    // a numbered cell above one that prints no number (a prayer page): its number ends
    // the upper cell, well apart from what follows
    for (let i = 0; i < real.length - 1; i++) {
      const l = real[i], next = real[i + 1];
      if (l.y < box.y0 + 0.3 * h || l.y > box.y0 + 0.7 * h || folioLine(l, body) == null) continue;
      if (next.y - next.size - l.y < 2 * body) continue;
      const r = make((l.y + next.y - next.size) / 2 + 0.25 * l.size, false);
      if (r) return r;
    }
    return null;
  }
  // the upper cell's page number looks like the lower one's: same size, weight and place
  const fx = (l) => { const c = l.chunks[l.chunks.length - 1]; return (c.x0 + c.x1) / 2; };
  const like = (l) => Math.abs(l.size - bottom.size) < 0.6 && l.bold === bottom.bold && Math.abs(fx(l) - fx(bottom)) < 0.15 * (box.x1 - box.x0);
  let best = null;
  for (let i = 0; i < real.length - 1; i++) {
    const l = real[i];
    if (l === bottom) continue;
    if (l.y < box.y0 + 0.25 * h || l.y > box.y0 + 0.75 * h) continue;
    if (folioLine(l, body) == null) continue;
    const next = real[i + 1];
    let y = (l.y + next.y - next.size) / 2 + 0.25 * l.size;
    // a number right above a capitalised heading is that hino's number: the cell
    // starts above it
    if (!like(l) && next.y - l.y < 2 * next.size && upperShare(next.text) > 0.7 && /\p{L}{3}/u.test(next.text)) {
      const prev = real[i - 1];
      y = (prev.y + l.y - l.size) / 2;
    }
    const score = (like(l) ? 0 : 1000) + Math.abs(y - (box.y0 + h / 2));
    if (!best || score < best.score) best = { y, score };
  }
  return best ? make(best.y, false) : null;
}

/**
 * Split one page into regions (in reading order on the sheet). Returns
 * [{ words, box, folio, copyOf, kind }] where kind is "page" | "cell" | "column".
 */
export function splitPage(page) {
  const box = { x0: 0, y0: 0, x1: page.width, y1: page.height };
  const out = [];
  splitRec(page.words, box, out, 0, "page");
  return out;
}

/**
 * Below some stanza gap the text runs in two columns, above it in one: the highest such
 * gap whose lower part has a gutter.
 */
function findColumnBlock(words, box) {
  const lines = buildLines(words);
  if (lines.length < 8) return null;
  const steps = lines.slice(1).map((l, i) => l.y - lines[i].y);
  const pitch = median(steps);
  for (let i = 1; i < lines.length - 3; i++) {
    if (steps[i - 1] < 1.3 * pitch) continue;
    const y = (lines[i - 1].y + lines[i].y - lines[i].size) / 2;
    const below = words.filter((w) => w.y > y);
    const g = findVerticalGutter(below, { ...box, y0: y });
    if (g && !g.cross.length) return { y, above: words.filter((w) => w.y <= y), g };
  }
  return null;
}

/**
 * Page numbers of two cells side by side on one baseline ("201      205"): the sheet
 * splits between them, even when one of the cells is blank.
 */
function folioPairSplit(words, box) {
  const lines = buildLines(words);
  const xs = [];
  const h = box.y1 - box.y0;
  for (const l of lines) {
    if (l.chunks.length !== 2 || !l.chunks.every((c) => folioValue(c.text) != null)) continue;
    // page numbers sit at the foot or the head of the cells
    const rel = (l.y - box.y0) / h;
    if (rel > 0.12 && rel < 0.4 || rel > 0.6 && rel < 0.85) continue;
    const [a, b] = l.chunks;
    if (b.x0 - a.x1 < 0.25 * (box.x1 - box.x0)) continue;
    xs.push((a.x1 + b.x0) / 2);
  }
  if (!xs.length) return null;
  const x = median(xs);
  if (words.some((w) => w.x0 < x - 1 && w.x1 > x + 1)) return null;
  return x;
}

function splitRec(words, box, out, depth, kind) {
  if (depth < 3) {
    const fx = folioPairSplit(words, box);
    if (fx != null) {
      splitRec(words.filter((w) => (w.x0 + w.x1) / 2 < fx), { ...box, x1: fx }, out, depth + 1, "cell");
      splitRec(words.filter((w) => (w.x0 + w.x1) / 2 >= fx), { ...box, x0: fx }, out, depth + 1, "cell");
      return;
    }
    const g = findVerticalGutter(words, box);
    if (g) {
      const leftBox = { ...box, x1: g.x }, rightBox = { ...box, x0: g.x };
      let leftAll = words.filter((w) => w.x1 <= g.x || (w.x0 < g.x && w.x1 > g.x && (w.x0 + w.x1) / 2 < g.x));
      let rightAll = words.filter((w) => !leftAll.includes(w));
      const sigL = signature(leftAll), sigR = signature(rightAll);
      const copies = similar(sigL, sigR);
      // a heading over both copies (the same hino in two keys) stays whole, with the first
      if (copies && g.cross.length) {
        const ys = g.cross.map((w) => w.y);
        const whole = words.filter((w) => ys.some((y) => Math.abs(w.y - y) < 2));
        leftAll = [...leftAll.filter((w) => !whole.includes(w)), ...whole];
        rightAll = rightAll.filter((w) => !whole.includes(w));
      }
      const fl = folioOf(leftAll, leftBox), fr = folioOf(rightAll, rightBox);
      const cells = copies || (fl && fr);
      if (cells) {
        // two pages side by side: crossers belong to the side their centre is on
        splitRec(leftAll, leftBox, out, depth + 1, "cell");
        const before = out.length;
        splitRec(rightAll, rightBox, out, depth + 1, "cell");
        if (copies) for (let i = before; i < out.length; i++) out[i].copy = true;
        return;
      }
      // columns of one page: crossers above the block first, then left, right, below. A
      // line that crosses takes its other words along; lines below that start where the
      // left column starts are that column running on, wider
      const crossYs = (ws) => ws.map((w) => w.y);
      const onLine = (ys) => (w) => ys.some((y) => Math.abs(w.y - y) < 2);
      const aboveYs = crossYs(g.cross.filter((w) => w.y <= g.oy0));
      const belowYs = crossYs(g.cross.filter((w) => w.y >= g.oy1));
      const above = words.filter(onLine(aboveYs));
      const below = words.filter((w) => !above.includes(w) && onLine(belowYs)(w));
      let left = g.left.filter((w) => !above.includes(w) && !below.includes(w));
      const right = g.right.filter((w) => !above.includes(w) && !below.includes(w));
      const leftX0 = left.length ? Math.min(...left.map((w) => w.x0)) : null;
      const belowLeft = below.length && leftX0 != null && Math.abs(Math.min(...below.map((w) => w.x0)) - leftX0) < 2 &&
        right.length && Math.max(...right.map((w) => w.y)) < Math.min(...below.map((w) => w.y));
      if (belowLeft) left = [...left, ...below];
      if (above.length) out.push(region(above, { ...box, y1: g.oy0 }, kind));
      splitRec(left, belowLeft ? { ...leftBox, x1: box.x1 } : leftBox, out, depth + 1, "column");
      splitRec(right, rightBox, out, depth + 1, "column");
      if (below.length && !belowLeft) out.push(region(below, { ...box, y0: g.oy1 }, kind));
      return;
    }
    const cp = findCopySplit(words, box);
    if (cp) {
      splitRec(cp.left, { ...box, x1: cp.x }, out, depth + 1, "cell");
      const before = out.length;
      splitRec(cp.right, { ...box, x0: cp.x }, out, depth + 1, "cell");
      for (let i = before; i < out.length; i++) out[i].copy = true;
      return;
    }
    // a block of columns below a full-width top part (stanzas set side by side at the end)
    const blk = findColumnBlock(words, box);
    if (blk) {
      splitRec(blk.above, { ...box, y1: blk.y }, out, depth + 1, kind);
      splitRec(blk.g.left, { ...box, y0: blk.y, x1: blk.g.x }, out, depth + 1, "column");
      splitRec(blk.g.right, { ...box, y0: blk.y, x0: blk.g.x }, out, depth + 1, "column");
      return;
    }
    const c = findCellSplit(words, box);
    if (c) {
      splitRec(c.top, c.topBox, out, depth + 1, "cell");
      const before = out.length;
      splitRec(c.bottom, c.bottomBox, out, depth + 1, "cell");
      if (c.copies) for (let i = before; i < out.length; i++) out[i].copy = true;
      return;
    }
  }
  out.push(region(words, box, kind));
}

function region(words, box, kind) {
  return { words, box, kind, folio: folioOf(words, box)?.v ?? null };
}

/** Objects (segments, images) that fall into a region's box. */
export function within(objs, box) {
  return objs.filter((o) => inBox(o, box));
}
