// Synthetic IR for tests: pages built from text lines and bar strokes. The lines are made
// up for the tests; no hinário lyrics belong in this repository.

const CHAR = 0.5; // average advance per character, in ems

/**
 * One page. `lines`: [{ text, y, x?, size?, bold? }]; `bars`: [{ x, y0, y1 }] (dark
 * strokes 1 pt wide).
 */
export function page(number, lines, bars = [], { width = 400, height = 600 } = {}) {
  const words = [];
  for (const l of lines) {
    const size = l.size ?? 12;
    let x = l.x ?? 60;
    for (const str of l.text.split(" ")) {
      const w = str.length * CHAR * size;
      words.push({
        str, x0: x, x1: x + w, y: l.y, size,
        font: l.bold ? "Arial,Bold" : "Arial", bold: !!l.bold, italic: false,
        color: "#000000", lum: 0, alpha: 1,
      });
      x += w + 0.28 * size;
    }
  }
  const segments = bars.map((b) => ({ x0: b.x, x1: b.x + 1, y0: b.y0, y1: b.y1, color: "#000000", alpha: 1, lum: 0, kind: "fill" }));
  return { number, width, height, words, segments, images: [], glyphCount: words.reduce((n, w) => n + w.str.length, 0) };
}

export function ir(pages) {
  return { producer: "test", creator: "test", title: "", numPages: pages.length, pages };
}

/**
 * Lines of a hino laid out from y0: a title, then stanzas (arrays of strings) with the
 * given pitch and a doubled gap between stanzas. Returns { lines, ys } where ys[k][i]
 * is the baseline of line i of stanza k.
 */
export function hino(title, stanzas, { y0 = 60, pitch = 15, x = 60 } = {}) {
  const lines = [{ text: title, y: y0, size: 13, bold: true, x }];
  const ys = [];
  let y = y0 + 2 * pitch;
  for (const st of stanzas) {
    const row = [];
    for (const t of st) {
      lines.push({ text: t, y, x });
      row.push(y);
      y += pitch;
    }
    ys.push(row);
    y += pitch;
  }
  return { lines, ys, end: y };
}

/** A bar beside the lines of baselines ys (size 12): from cap height to below the baseline. */
export function barOver(ys, x = 52) {
  return { x, y0: ys[0] - 10, y1: ys[ys.length - 1] + 3 };
}

/** The bar pattern of a song as text: "1 1 1 1|- - - -" (r per line, stanzas split by |). */
export function bars(song) {
  return song.words.map((w) => w.l.map((l) => `${l.r ?? "-"}${l.s ? "s" : ""}${l.p ? "p" : ""}`).join(" ")).join("|");
}
