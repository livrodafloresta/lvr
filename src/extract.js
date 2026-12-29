/**
 * extract(pdf) -> IR: everything later stages need from a PDF, and nothing else.
 *
 * DOM-free. The caller passes an open pdf.js document and the pdf.js module, so the same
 * code runs in Node (tests, measuring) and in the browser (web/). Open the
 * document with `fontExtraProperties: true`, or font names (and with them bold) stay generic.
 *
 * Coordinates are top-down page points (origin top-left, y grows downwards), as the
 * viewport at scale 1 gives them; a page's /Rotate is applied.
 *
 * IR per page:
 *   { width, height,
 *     words:    [{ str, x0, x1, y, size, font, bold, italic, color }]   y = baseline
 *     segments: [{ x0, x1, y0, y1, color, alpha, lum, kind }]         painted straight shapes
 *     images:   [{ x0, x1, y0, y1, kind }] }
 *
 * Text is read glyph by glyph from the operator list, not through getTextContent(): its
 * space heuristic puts a space into every letter-spaced gap ("cer tainty" from InDesign's
 * tracking). Here a space is a space glyph, or a gap that is wide for its line.
 *
 * pdf.js has no documented geometry API: paths come from the operator list, whose format
 * changed in 5.1 (`constructPath` = [paintOp, [Float32Array of DrawOPS], minMax]). The
 * version is pinned in package.json; test/pdf.test.mjs catches a break.
 */

import { median } from "./util.js";

const SPACING_ACCENTS = { "\u00b4": "\u0301", "`": "\u0300", "^": "\u0302", "\u02c6": "\u0302", "~": "\u0303", "\u02dc": "\u0303", "\u00a8": "\u0308", "\u00b8": "\u0327" };

const DRAW_MOVE = 0;
const DRAW_LINE = 1;
const DRAW_CURVE = 2;
const DRAW_QUAD = 3;
const DRAW_CLOSE = 4;

const IDENTITY = [1, 0, 0, 1, 0, 0];

function mul(m, n) {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

function apply(m, x, y) {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

/** "#rrggbb" -> relative luminance 0..1; anything else (patterns, "transparent") -> null. */
function luminance(color) {
  if (typeof color !== "string" || !/^#[0-9a-f]{6}$/i.test(color)) return null;
  const v = parseInt(color.slice(1), 16);
  const r = (v >> 16) & 255;
  const g = (v >> 8) & 255;
  const b = v & 255;
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

const BOLD_RE = /bold|black|heavy|semibold|demibold|extrabold|ultrabold|[-,]bd\b|bd$|-b$|,b$/i;
const ITALIC_RE = /italic|oblique|[-,]it\b|[-,]bi\b|kursiv|-i$/i;
const LIGATURES = { "\uFB00": "ff", "\uFB01": "fi", "\uFB02": "fl", "\uFB03": "ffi", "\uFB04": "ffl", "\uFB05": "st", "\uFB06": "st", "\u0132": "IJ", "\u0133": "ij" };

/**
 * Split a flat DrawOPS stream into subpaths of transformed points. Curves keep only their
 * end points: a bar is never a curve, and a curved outline is never thin and straight.
 */
function subpaths(data, ctm) {
  const out = [];
  let cur = null;
  let curved = false;
  for (let i = 0; i < data.length; ) {
    const op = data[i++];
    if (op === DRAW_MOVE) {
      if (cur && cur.length) out.push({ pts: cur, curved });
      cur = [apply(ctm, data[i], data[i + 1])];
      curved = false;
      i += 2;
    } else if (op === DRAW_LINE) {
      (cur ??= []).push(apply(ctm, data[i], data[i + 1]));
      i += 2;
    } else if (op === DRAW_CURVE) {
      (cur ??= []).push(apply(ctm, data[i + 4], data[i + 5]));
      curved = true;
      i += 6;
    } else if (op === DRAW_QUAD) {
      (cur ??= []).push(apply(ctm, data[i + 2], data[i + 3]));
      curved = true;
      i += 4;
    } else if (op === DRAW_CLOSE) {
      if (cur && cur.length) out.push({ pts: cur, curved, closed: true });
      cur = null;
    } else {
      break;
    }
  }
  if (cur && cur.length) out.push({ pts: cur, curved });
  return out;
}

function bbox(pts) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  return { x0, y0, x1, y1 };
}

function fontInfo(page, id, cache) {
  if (cache.has(id)) return cache.get(id);
  let obj = null;
  try {
    obj = page.commonObjs.get(id);
  } catch {
    obj = null;
  }
  const name = String(obj?.name || obj?.loadedName || "").replace(/^[A-Z]{6}\+/, "");
  const info = {
    name,
    bold: BOLD_RE.test(name) || !!obj?.black,
    italic: ITALIC_RE.test(name),
    matrix: obj?.fontMatrix || [0.001, 0, 0, 0.001, 0, 0],
    vertical: !!obj?.vertical,
    type3: !!obj?.isType3Font,
  };
  cache.set(id, info);
  return info;
}

/**
 * Walk the operator list with a CTM stack. Collects painted straight shapes (any
 * orientation: later stages pick the bars), image boxes, and every glyph with its box.
 */
function walkOps(page, opList, OPS, viewportTransform) {
  const segments = [];
  const images = [];
  const glyphs = [];
  const fonts = new Map();
  let ctm = viewportTransform.slice();
  let st = {
    fill: "#000000", stroke: "#000000", fa: 1, sa: 1, lw: 1,
    font: null, fontSize: 0, fontDir: 1, charSpacing: 0, wordSpacing: 0, hScale: 1,
    leading: 0, rise: 0, mode: 0, tm: IDENTITY, x: 0, y: 0, lineX: 0, lineY: 0,
  };
  const stack = [];

  const pushSegment = (b, color, alpha, kind) => {
    segments.push({ x0: b.x0, x1: b.x1, y0: b.y0, y1: b.y1, color, alpha, lum: luminance(color), kind });
  };

  const showText = (items) => {
    const font = st.font;
    if (!font || st.fontSize === 0) return;
    const size = st.fontSize;
    const widthScale = size * font.matrix[0];
    const hs = st.hScale * st.fontDir;
    // text space -> page: CTM x Tm x translate(x, y + rise) x scale(hs, 1)
    const base = mul(ctm, st.tm);
    // baseline direction on the page
    const ux = base[0] * hs, uy = base[1] * hs;
    const horizontal = ux > 0 && Math.abs(uy) < 0.02 * ux;
    // effective glyph height in page units
    const yScale = Math.hypot(base[2], base[3]) * size * Math.abs(font.matrix[3]) * 1000;
    let x = 0;
    for (const g of items) {
      if (typeof g === "number") {
        x += (-g * size) / 1000;
        continue;
      }
      if (!g) continue;
      const spacing = (g.isSpace ? st.wordSpacing : 0) + st.charSpacing;
      const adv = (g.width ?? 0) * widthScale + spacing * st.fontDir;
      const gx = st.x + x * hs;
      const w = (g.width ?? 0) * widthScale * hs;
      const [ax, ay] = apply(base, gx, st.y + st.rise);
      const [bx, by] = apply(base, gx + w, st.y + st.rise);
      let u = (g.unicode ?? "").replace(/[\u0000-\u001f\u007f\u00ad\u200b-\u200f\ufeff]/g, "");
      if (u.length === 1 && LIGATURES[u]) u = LIGATURES[u];
      // invisible text: render mode 3/7, fully transparent, or white fill (white on white)
      const fillLum = luminance(st.fill);
      const invisible = st.mode === 3 || st.mode === 7 || st.fa === 0 || (fillLum != null && fillLum > 0.97 && (st.mode === 0 || st.mode === 4));
      if (!invisible) {
        glyphs.push({
          op: opIndex,
          u,
          x0: Math.min(ax, bx), x1: Math.max(ax, bx), y: (ay + by) / 2,
          dx: bx - ax, dy: by - ay, horizontal,
          size: yScale,
          font: font.name, bold: font.bold, italic: font.italic,
          color: st.fill, alpha: st.fa,
          // isSpace is about char code 32 (word spacing applies to it); a subset font
          // may map that code to a letter, so the decision follows the unicode
          space: /^\s*$/.test(u),
        });
      }
      x += adv;
    }
    st.x += x * hs;
  };

  const { fnArray, argsArray } = opList;
  // white boxes painted over text hide it ("covered" page numbers)
  const whiteBoxes = [];
  let opIndex = 0;
  for (let k = 0; k < fnArray.length; k++) {
    const fn = fnArray[k];
    const args = argsArray[k];
    opIndex = k;
    switch (fn) {
      case OPS.save:
        stack.push({ ctm, st: { ...st } });
        break;
      case OPS.restore: {
        const s = stack.pop();
        if (s) {
          // the text position is not part of the graphics state
          const { x, y, lineX, lineY, tm } = st;
          ({ ctm, st } = s);
          Object.assign(st, { x, y, lineX, lineY, tm });
        }
        break;
      }
      case OPS.transform:
        ctm = mul(ctm, args);
        break;
      case OPS.paintFormXObjectBegin:
        stack.push({ ctm, st: { ...st } });
        if (args[0]) ctm = mul(ctm, args[0]);
        break;
      case OPS.paintFormXObjectEnd: {
        const s = stack.pop();
        if (s) ({ ctm, st } = s);
        break;
      }
      case OPS.setLineWidth:
        st.lw = args[0];
        break;
      case OPS.setGState:
        for (const [key, value] of args[0]) {
          if (key === "LW") st.lw = value;
          else if (key === "CA") st.sa = value;
          else if (key === "ca") st.fa = value;
          else if (key === "Font") {
            st.font = fontInfo(page, value[0], fonts);
            st.fontSize = Math.abs(value[1]);
            st.fontDir = value[1] < 0 ? -1 : 1;
          }
        }
        break;
      case OPS.setFillRGBColor:
        st.fill = args[0];
        break;
      case OPS.setStrokeRGBColor:
        st.stroke = args[0];
        break;
      case OPS.setFillTransparent:
        st.fill = "transparent";
        break;
      case OPS.setStrokeTransparent:
        st.stroke = "transparent";
        break;
      case OPS.setFillColorN:
        st.fill = "pattern";
        break;
      case OPS.setStrokeColorN:
        st.stroke = "pattern";
        break;
      // ---- text state
      case OPS.beginText:
        st.tm = IDENTITY;
        st.x = st.lineX = 0;
        st.y = st.lineY = 0;
        break;
      case OPS.setFont:
        st.font = fontInfo(page, args[0], fonts);
        st.fontSize = Math.abs(args[1]);
        st.fontDir = args[1] < 0 ? -1 : 1;
        break;
      case OPS.setCharSpacing:
        st.charSpacing = args[0];
        break;
      case OPS.setWordSpacing:
        st.wordSpacing = args[0];
        break;
      case OPS.setHScale:
        st.hScale = args[0] / 100;
        break;
      case OPS.setLeading:
        st.leading = -args[0];
        break;
      case OPS.setTextRise:
        st.rise = args[0];
        break;
      case OPS.setTextRenderingMode:
        st.mode = args[0];
        break;
      case OPS.moveText:
        st.x = st.lineX += args[0];
        st.y = st.lineY += args[1];
        break;
      case OPS.setLeadingMoveText:
        st.leading = args[1];
        st.x = st.lineX += args[0];
        st.y = st.lineY += args[1];
        break;
      case OPS.setTextMatrix: {
        const m = args[0];
        st.tm = [m[0], m[1], m[2], m[3], m[4], m[5]];
        st.x = st.lineX = 0;
        st.y = st.lineY = 0;
        break;
      }
      case OPS.nextLine:
        st.x = st.lineX += 0;
        st.y = st.lineY += st.leading;
        st.x = st.lineX;
        break;
      case OPS.showText:
      case OPS.showSpacedText:
        showText(args[0]);
        break;
      case OPS.nextLineShowText:
        st.y = st.lineY += st.leading;
        st.x = st.lineX;
        showText(args[0]);
        break;
      case OPS.nextLineSetSpacingShowText:
        st.wordSpacing = args[0];
        st.charSpacing = args[1];
        st.y = st.lineY += st.leading;
        st.x = st.lineX;
        showText(args[2]);
        break;
      // ---- paths
      case OPS.constructPath: {
        const paintOp = args[0];
        const data = args[1]?.[0];
        if (!data || typeof data.length !== "number") break;
        const strokes = paintOp === OPS.stroke || paintOp === OPS.closeStroke ||
          paintOp === OPS.fillStroke || paintOp === OPS.eoFillStroke ||
          paintOp === OPS.closeFillStroke || paintOp === OPS.closeEOFillStroke;
        const fills = paintOp === OPS.fill || paintOp === OPS.eoFill ||
          paintOp === OPS.fillStroke || paintOp === OPS.eoFillStroke ||
          paintOp === OPS.closeFillStroke || paintOp === OPS.closeEOFillStroke ||
          paintOp === OPS.rawFillPath;
        if (!strokes && !fills) break; // endPath / clip only
        // line width in page units: scale by the CTM's x/y factor
        const sx = Math.hypot(ctm[0], ctm[1]);
        const sy = Math.hypot(ctm[2], ctm[3]);
        for (const sp of subpaths(data, ctm)) {
          if (sp.curved) continue;
          const b = bbox(sp.pts);
          if (fills && sp.pts.length >= 3) {
            pushSegment(b, st.fill, st.fa, "fill");
            const lum = luminance(st.fill);
            if (lum != null && lum > 0.97 && st.fa >= 0.99 && b.x1 - b.x0 > 2 && b.y1 - b.y0 > 2) whiteBoxes.push({ ...b, op: k });
          }
          if (strokes) {
            // each straight piece of a stroked path is a line of width lw
            const pts = sp.closed ? [...sp.pts, sp.pts[0]] : sp.pts;
            for (let i = 1; i < pts.length; i++) {
              const [ax, ay] = pts[i - 1];
              const [bx, by] = pts[i];
              const vertical = Math.abs(ax - bx) < Math.abs(ay - by);
              const half = (st.lw * (vertical ? sx : sy)) / 2 || 0.5;
              const lb = vertical
                ? { x0: Math.min(ax, bx) - half, x1: Math.max(ax, bx) + half, y0: Math.min(ay, by), y1: Math.max(ay, by) }
                : { x0: Math.min(ax, bx), x1: Math.max(ax, bx), y0: Math.min(ay, by) - half, y1: Math.max(ay, by) + half };
              pushSegment(lb, st.stroke, st.sa, "stroke");
            }
          }
        }
        break;
      }
      case OPS.paintImageXObject:
      case OPS.paintInlineImageXObject:
      case OPS.paintImageMaskXObject:
      case OPS.paintSolidColorImageMask:
      case OPS.paintImageXObjectRepeat: {
        const b = bbox([apply(ctm, 0, 0), apply(ctm, 1, 0), apply(ctm, 0, 1), apply(ctm, 1, 1)]);
        const mask = fn === OPS.paintImageMaskXObject || fn === OPS.paintSolidColorImageMask;
        images.push({ ...b, kind: mask ? "mask" : "image", color: st.fill, alpha: st.fa });
        break;
      }
      default:
        break;
    }
  }
  const visible = whiteBoxes.length
    ? glyphs.filter((g) => {
        const cx = (g.x0 + g.x1) / 2, cy = g.y - 0.3 * g.size;
        return !whiteBoxes.some((b) => b.op > g.op && cx > b.x0 && cx < b.x1 && cy > b.y0 && cy < b.y1);
      })
    : glyphs;
  return { segments, images, glyphs: visible };
}

/**
 * Glyphs -> words. Glyphs on one baseline are joined left to right; a word ends at a
 * space glyph or at a gap clearly wider than the line's own letter spacing. A glyph drawn
 * again on top of itself (fake bold, shadow) is dropped and makes its word bold.
 */
export function wordsFromGlyphs(glyphs) {
  const horiz = glyphs.filter((g) => g.horizontal);
  // each font's space width on this page, for lines that set no space glyph
  const byFont = new Map();
  for (const g of horiz) if (g.space && g.x1 > g.x0) (byFont.get(g.font) ?? byFont.set(g.font, []).get(g.font)).push((g.x1 - g.x0) / g.size);
  const fontSpace = new Map([...byFont].map(([f, v]) => [f, median(v)]));
  horiz.sort((a, b) => a.y - b.y || a.x0 - b.x0);
  // baseline rows
  const rows = [];
  for (const g of horiz) {
    let row = null;
    for (let i = rows.length - 1; i >= 0 && i >= rows.length - 4; i--) {
      if (Math.abs(rows[i].y - g.y) < Math.max(0.6, 0.12 * Math.min(rows[i].size, g.size))) {
        row = rows[i];
        break;
      }
    }
    if (row) row.glyphs.push(g);
    else rows.push({ y: g.y, size: g.size, glyphs: [g] });
  }
  const words = [];
  for (const row of rows) {
    const gs = row.glyphs.sort((a, b) => a.x0 - b.x0);
    // accents drawn as glyphs of their own go onto their letter: combining marks (zero
    // width) and spacing accents set over the letter before them
    const base = [];
    for (const g of gs) {
      const spacing = SPACING_ACCENTS[g.u];
      const isMark = /^\p{M}+$/u.test(g.u);
      if (isMark || spacing) {
        let host = null;
        for (let k = base.length - 1; k >= 0; k--) {
          const b = base[k];
          if (b.space) continue;
          const overlap = Math.min(b.x1, g.x1) - Math.max(b.x0, g.x0);
          if (isMark ? g.x0 <= b.x1 + 0.3 * g.size && g.x0 >= b.x0 - 0.1 : overlap > 0.4 * Math.min(b.x1 - b.x0, g.x1 - g.x0)) host = b;
          break;
        }
        if (host) {
          host.u = (host.u + (isMark ? g.u : spacing)).normalize("NFC");
          continue;
        }
        if (isMark) continue;
      }
      base.push(g);
    }
    // drop glyphs painted twice at (almost) the same place
    const kept = [];
    for (const g of base) {
      // painted again on top: same letter, boxes nearly the same
      const dup = kept.find((k) => k.u === g.u && Math.abs(k.y - g.y) < 0.2 * g.size &&
        Math.min(k.x1, g.x1) - Math.max(k.x0, g.x0) > 0.7 * Math.max(0.1, Math.min(k.x1 - k.x0, g.x1 - g.x0)));
      if (dup) {
        if (!g.space) dup.fakeBold = true;
        continue;
      }
      kept.push(g);
    }
    // the line's own letter spacing: median gap between non-space neighbours
    const gaps = [];
    for (let i = 1; i < kept.length; i++) {
      if (kept[i].space || kept[i - 1].space) continue;
      gaps.push((kept[i].x0 - kept[i - 1].x1) / kept[i].size);
    }
    const rawTracking = Math.min(0.12, median(gaps));
    const tracking = Math.max(0, rawTracking);
    // a word gap made by positioning: wide compared with the letter spacing, and at least
    // half of the font's own space where the line shows one
    const spaces = kept.filter((g) => g.space && g.x1 > g.x0).map((g) => (g.x1 - g.x0) / g.size);
    const spaceW = spaces.length ? median(spaces) : fontSpace.get(kept[0]?.font) ?? null;
    const wordGap = spaceW ? Math.max(tracking + 0.1, Math.min(tracking + 0.17, 0.6 * spaceW)) : tracking + 0.17;
    let cur = null;
    const flush = () => {
      if (cur && cur.str.trim() !== "") words.push(finishWord(cur));
      cur = null;
    };
    for (let gi = 0; gi < kept.length; gi++) {
      const g = kept[gi];
      if (g.space) {
        // a space glyph kerned back to nothing ("ﬁ" -261 " " "rm") separates nothing
        const nextG = kept.slice(gi + 1).find((x) => !x.space);
        if (cur && nextG && (nextG.x0 - cur.x1) / Math.max(g.size, 1) - rawTracking < 0.05) continue;
        flush();
        continue;
      }
      if (cur) {
        const gap = (g.x0 - cur.x1) / Math.max(g.size, 1);
        const sizeJump = Math.abs(g.size - cur.size) > 0.25 * cur.size;
        // after a comma or a stop even a narrow gap is a space ("Luz,Amor")
        const afterPunct = /[,;:.!?]$/.test(cur.str) && !/\d$/.test(cur.str.slice(0, -1)) && /\p{L}/u.test(g.u);
        // a change from bold to regular type with another size is another word
        // ("CACHIMBANDO..Daniel": the name set right after the title)
        const styleJump = g.font !== cur.font && g.bold !== cur.bold && Math.abs(g.size - cur.size) > 0.1 * cur.size;
        if (gap > wordGap || (afterPunct && gap > tracking + 0.06) || gap < -0.5 || sizeJump || styleJump || g.font !== cur.font && gap > tracking + 0.08) flush();
      }
      if (!cur) {
        cur = { str: "", x0: g.x0, x1: g.x1, ys: [], size: g.size, font: g.font, bold: g.bold, italic: g.italic, color: g.color, alpha: g.alpha, n: 0, fake: 0, sizes: [] };
      }
      cur.str += g.u;
      cur.x1 = Math.max(cur.x1, g.x1);
      cur.ys.push(g.y);
      cur.sizes.push(g.size);
      cur.n++;
      if (g.fakeBold) cur.fake++;
      if (g.bold) cur.bold = true;
    }
    flush();
  }
  return words;
}

function finishWord(w) {
  return {
    str: w.str.normalize("NFC"),
    x0: w.x0,
    x1: w.x1,
    y: median(w.ys),
    size: median(w.sizes),
    font: w.font,
    bold: w.bold || w.fake > w.n / 2,
    italic: w.italic,
    color: w.color,
    lum: luminance(w.color),
    alpha: w.alpha,
  };
}

/**
 * @param {object} pdf    an open pdf.js PDFDocumentProxy
 * @param {object} pdfjs  the pdf.js module (for OPS)
 * @param {{ pages?: number[], onPage?: (i:number, n:number) => void }} [opts]
 */
export async function extract(pdf, pdfjs, opts = {}) {
  const { OPS } = pdfjs;
  const meta = await pdf.getMetadata().catch(() => null);
  const info = meta?.info ?? {};
  const pages = [];
  const n = pdf.numPages;
  const wanted = opts.pages ?? Array.from({ length: n }, (_, i) => i + 1);
  for (const pageNo of wanted) {
    const page = await pdf.getPage(pageNo);
    const viewport = page.getViewport({ scale: 1 });
    const opList = await page.getOperatorList();
    const { segments, images, glyphs } = walkOps(page, opList, OPS, viewport.transform);
    const words = wordsFromGlyphs(glyphs);
    pages.push({ number: pageNo, width: viewport.width, height: viewport.height, words, segments, images, glyphCount: glyphs.length, ...(opts.keepGlyphs ? { glyphs } : {}) });
    page.cleanup();
    opts.onPage?.(pageNo, n);
  }
  return {
    producer: info.Producer ?? "",
    creator: info.Creator ?? "",
    title: info.Title ?? "",
    numPages: n,
    pages,
  };
}
