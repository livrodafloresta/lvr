/**
 * Repetition bars: thin dark vertical shapes left of the lines -> r / s / p per line.
 *
 * A bar column is a set of segments at one x. Segments that touch (within a small gap) are
 * one interval; Word draws one segment per text line, flush. For each line we look at its
 * inner band (the middle of the text height): every column with an interval covering it
 * counts towards r. Between two lines of one column, the same interval means the bar runs
 * on; a different interval means it broke (s), whatever the gap between the lines.
 */

import { median } from "./util.js";

const DARK = 0.6;

/** Candidate bar segments of a region: thin, tall enough, vertical, visibly dark. */
export function barSegments(segments, bodySize) {
  const maxW = Math.max(4.5, 0.3 * bodySize);
  const out = [];
  for (const s of segments) {
    const w = s.x1 - s.x0;
    const h = s.y1 - s.y0;
    if (w > maxW || w <= 0.05) continue;
    if (h < 3 || h < 2 * w) continue;
    if (s.alpha === 0) continue;
    if (s.color === "transparent") continue;
    if (s.lum != null && s.lum > DARK) continue;
    out.push(s);
  }
  return dedupe(out);
}

/**
 * The same stroke painted twice (fill + outline, or two passes) counts once: pieces that
 * touch or overlap side by side and share most of their height are one bar.
 */
function dedupe(segs) {
  const out = [];
  for (const s of segs.sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0)) {
    const same = out.find((o) => {
      const xGap = Math.max(o.x0, s.x0) - Math.min(o.x1, s.x1);
      const yOver = Math.min(o.y1, s.y1) - Math.max(o.y0, s.y0);
      return xGap < 0.3 && yOver > 0.6 * Math.min(o.y1 - o.y0, s.y1 - s.y0);
    });
    if (same) {
      same.x0 = Math.min(same.x0, s.x0);
      same.x1 = Math.max(same.x1, s.x1);
      same.y0 = Math.min(same.y0, s.y0);
      same.y1 = Math.max(same.y1, s.y1);
      continue;
    }
    out.push({ ...s });
  }
  return out;
}

/**
 * Group segments into columns and merge touching segments into intervals. A segment joins
 * a column close in x (hand-placed bars wobble by a point or two) unless it overlaps that
 * column's segments vertically: then it is a second bar beside the first.
 * Returns [{ x, intervals: [{ y0, y1 }] }].
 */
export function barColumns(segs, gapTol = 0.6, maxShift = 0) {
  const cols = [];
  for (const s of [...segs].sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0)) {
    const cx = (s.x0 + s.x1) / 2;
    let best = null;
    for (const c of cols) {
      const dx = Math.abs(c.x - cx);
      if (dx > 2.5) continue;
      const overlaps = c.segs.some((o) => Math.min(o.y1, s.y1) - Math.max(o.y0, s.y0) > 1 && Math.abs((o.x0 + o.x1) / 2 - cx) > 0.6);
      if (overlaps) continue;
      if (!best || dx < best.dx) best = { c, dx };
    }
    if (best) {
      best.c.segs.push(s);
      best.c.x = cx;
    } else {
      cols.push({ x: cx, segs: [s] });
    }
  }
  // a bar that goes on after its break a little further right or left (set by hand): two
  // columns close together that never stand beside each other are one
  if (maxShift > 0) {
    const meets = (a, b) => a.segs.some((o) => b.segs.some((q) => Math.min(o.y1, q.y1) - Math.max(o.y0, q.y0) > 1));
    for (let merged = true; merged; ) {
      merged = false;
      for (let i = 0; i < cols.length && !merged; i++) for (let j = i + 1; j < cols.length && !merged; j++) {
        const a = cols[i], b = cols[j];
        if (Math.abs(a.x - b.x) > maxShift || meets(a, b)) continue;
        // and no third column between them
        if (cols.some((c) => c !== a && c !== b && c.x > Math.min(a.x, b.x) && c.x < Math.max(a.x, b.x))) continue;
        a.segs.push(...b.segs);
        a.shifted = true;
        cols.splice(j, 1);
        merged = true;
      }
    }
  }
  for (const c of cols) {
    c.x = median(c.segs.map((s) => (s.x0 + s.x1) / 2));
    const sorted = c.segs.sort((a, b) => a.y0 - b.y0);
    const ivs = [];
    for (const s of sorted) {
      const last = ivs[ivs.length - 1];
      const sx = (s.x0 + s.x1) / 2;
      if (last && s.y0 <= last.y1 + gapTol) {
        last.y1 = Math.max(last.y1, s.y1);
        last.x = Math.min(last.x, sx);
      } else ivs.push({ y0: s.y0, y1: s.y1, x: sx });
    }
    // a shifted piece stands where the bar began
    if (c.shifted) {
      const x0 = Math.min(...ivs.map((iv) => iv.x));
      for (const iv of ivs) iv.x = x0;
    }
    c.intervals = ivs;
  }
  return cols.sort((a, b) => a.x - b.x);
}

/** Vertical box of a text line. */
export function lineBand(line) {
  const top = line.y - 0.72 * line.size;
  const bottom = line.y + 0.22 * line.size;
  // the middle of the letters (between x-height and cap height), narrow
  // the letters' body, from the x-height down to just above the baseline
  return { top, bottom, in0: line.y - 0.62 * line.size, in1: line.y - 0.08 * line.size };
}

/**
 * Assign bars to the lines of one region chunk (lines in top-down order, all from the
 * same region). A column counts for a line when it sits left of the line's text block
 * (centred lines start at different x; the block's left edge is what the bar hugs) and
 * one of its intervals covers the line's inner band. Returns per line Map(col -> interval).
 */
export function coverLines(lines, columns, blockLeft) {
  return lines.map((line, i) => {
    const band = lineBand(line);
    const left = Math.min(line.x0, blockLeft?.[i] ?? line.x0);
    const hits = new Map();
    columns.forEach((c, ci) => {
      // an interval covers the line when it spans most of the letters' body
      const need = 0.25 * (band.in1 - band.in0);
      const ii = c.intervals.findIndex((iv) => Math.min(iv.y1, band.in1) - Math.max(iv.y0, band.in0) >= need);
      if (ii < 0) return;
      const x = c.intervals[ii].x;
      if (x > left + 1.5) return;
      if (left - x > 5 * line.size) return;
      hits.set(ci, ii);
    });
    return hits;
  });
}
