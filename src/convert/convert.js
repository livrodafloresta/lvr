/**
 * convert(ir) -> { lvr, report }: the whole PDF -> .lvr pipeline after extraction.
 *
 *   regions   pages -> logical pages/columns in reading order (layout.js)
 *   lines     words -> lines; boilerplate (running heads, folios, URLs) marked
 *   segment   lines -> hinos: title, meta lines (author, notation), lyric lines
 *   stanzas   vertical gaps -> stanza breaks; bars -> r / s / p (bars.js)
 *   reduce    bar patterns repeated through a hino are kept on the first period only;
 *             bars on continuation pages are dropped (spec §5)
 *   normalize Title Case, notation, names
 */

import { buildLines, makeLine, splitPage, within, folioValue } from "./layout.js";
import { barSegments, barColumns, coverLines, lineBand } from "./bars.js";
import { chordLineKind, usesPhrasingHyphens, removePhrasingHyphens, isNotationText, notationValue, parseNameLine, titleCase, capitalCase, upperShare, letters } from "./text.js";
import { median, quantile } from "./util.js";
import { guessLanguage, guessLanguageSure } from "./lang.js";

const SYMBOL_FONT = /wingding|webding|dingbat|symbol|sorts|zapf|bookshelf|marlett/i;
const MUSIC_FONT = /anastasia|maestro|sonata|opus|petrucci|jazz|bravura|emmentaler|musescore|finale|toccata|engraver|broadway/i;

/** Sheet music or other glyph salad: mostly not letters, or set in a music font. */
function isNoise(l) {
  if (l.words.some((w) => MUSIC_FONT.test(w.font ?? ""))) return true;
  // guitar tablature: "B T | 1 1 0 | 1 1 0", "D 2-2-0-0 3-3-3"
  const bars = (l.text.match(/\|/g) ?? []).length;
  const alnum = l.text.match(/[\p{L}\p{N}]/gu) ?? [];
  if (bars >= 2 && alnum.filter((c) => /\d/.test(c)).length >= 0.5 * alnum.length) return true;
  const toks = l.text.trim().split(/\s+/);
  const fret = toks.filter((t) => /^\d+(?:[-–]\d+)*-?$/.test(t)).length;
  if (toks.length >= 3 && fret >= 0.6 * toks.length) return true;
  // a digit and a letter or two ("(5 ó"): fingering marks, no words
  if (/\d/.test(l.text) && letters(l.text) >= 1 && letters(l.text) <= 2 && l.text.replace(/\s+/g, "").length <= 6 &&
    !NUM_ONLY.test(l.text.trim()) && !/^\d+\s*[xX]$|^\(\d+\s*[xX]\)$|^\d+[ªº]?$/.test(l.text.trim())) return true;
  // numbers only ("0 0", "3 6": fingerings, bar numbers)
  if (toks.length >= 2 && fret === toks.length) return true;
  // a string name and fret numbers ("E 3-3-3", "B T 1"), tab letters alone ("B T")
  if (/^[A-HT](?:\s+[A-HT])?(?:\s+[\d-]+)*(?:\s+\(\d+x\))?$/.test(l.text.trim()) && /[\d-]{3,}|^[A-HT]\s+[A-HT]/.test(l.text.trim())) return true;
  // ordinary punctuation and fill-in blanks ("Para: ______", "O,o,o ...") are not noise
  const chars = l.text.replace(/[\s.,;:!?…'"()\[\]_\-–—/]+/g, "");
  if (chars.length < 3) return false;
  const lettersOrDigits = (chars.match(/[\p{L}\p{N}]/gu) ?? []).length;
  return lettersOrDigits < 0.5 * chars.length;
}

// ---------------------------------------------------------------- regions

function collectRegions(ir) {
  const regions = [];
  for (const page of ir.pages) {
    for (const r of splitPage(page)) {
      if (r.copy) continue;
      const lines = buildLines(r.words);
      if (!lines.length && !within(page.segments, r.box).length) continue;
      regions.push({
        page: page.number,
        kind: r.kind,
        folio: r.folio,
        box: r.box,
        lines,
        segments: within(page.segments, r.box),
        images: within(page.images, r.box),
        pageWidth: page.width,
        pageHeight: page.height,
      });
    }
  }
  // a cell whose page number did not print: when page numbers follow the hino numbers
  // (folio = number + k), its first hino number gives it back
  const leadNum = (r) => {
    const l = r.lines.find((x) => /\p{L}/u.test(x.text));
    const m = l && /^(\d{1,3})\s*[-–—.)]\s*\p{L}/u.exec(l.text.trim());
    return m ? Number(m[1]) : null;
  };
  const offs = new Map();
  for (const r of regions) {
    const n = leadNum(r);
    if (r.kind === "cell" && r.folio != null && n != null) offs.set(r.folio - n, (offs.get(r.folio - n) ?? 0) + 1);
  }
  const both = [...offs.values()].reduce((a, b) => a + b, 0);
  const [bestOff, bestN] = [...offs].sort((a, b) => b[1] - a[1])[0] ?? [null, 0];
  if (bestOff != null && bestN >= 4 && bestN >= 0.7 * both) {
    for (const r of regions) if (r.kind === "cell" && r.folio == null && leadNum(r) != null) r.folio = leadNum(r) + bestOff;
  }
  // imposed sheets without any page numbers (folded sheets): the hino numbers give the order
  {
    const cellsAll = regions.filter((r) => r.kind === "cell");
    const nums = cellsAll.map(leadNum).filter((n) => n != null);
    if (cellsAll.length >= 4 && cellsAll.every((r) => r.folio == null) && nums.length >= 0.6 * cellsAll.length && new Set(nums).size === nums.length) {
      for (const r of regions) {
        const n = leadNum(r);
        if (n != null) { r.folio = n; r.kind = "cell"; }
      }
    }
  }
  // imposed sheets: put cells back into printed page order
  const cells = regions.filter((r) => r.kind === "cell");
  const withFolio = cells.filter((r) => r.folio != null);
  const unique = new Set(withFolio.map((r) => r.folio)).size;
  if (cells.length >= 4 && withFolio.length >= 0.6 * cells.length && unique >= 0.9 * withFolio.length) {
    let key = -1;
    const keyed = regions.map((r, i) => {
      if (r.folio != null) key = r.folio;
      else key += 0.001;
      return { r, key, i };
    });
    keyed.sort((a, b) => a.key - b.key || a.i - b.i);
    return keyed.map((k) => k.r);
  }
  return regions;
}

// ---------------------------------------------------------------- line roles

const CONTINUED_RE = /\(\s*(?:continued|continua[çc][ãa]o|cont\.?)\s*(?:\.{2,}|…)?\s*\)\s*$/i;
const DATE_RE = /^(?:(?:january|february|march|april|may|june|july|august|september|october|november|december|janeiro|fevereiro|março|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)\s+\d{1,2},?\s+\d{4}|\d{1,2}\s+(?:de\s+)?\p{L}+\s+(?:de\s+)?\d{4}|\d{1,2}[./-]\d{1,2}[./-]\d{2,4})$/iu;
const CONT_RE = /^(?:\(?\s*(?:cont(?:inua(?:ção|cao|çao|cão)?|inued|\.)?\s*(?:\.{2,}|…)?\s*\d*\s*\)?)|-+>|→|⟹|➔|➜|segue)\s*\.*$/i;
const URL_RE = /(?:www\.|https?:\/\/|\.com\b|\.org\b|\.net\b|\.eu\b|\.br\b)/i;

function keyOf(text) {
  return text.toLowerCase().replace(/\d+/g, "#").replace(/\s+/g, " ").trim();
}

function markBoilerplate(regions) {
  // running heads and feet: the first or last line of a region, repeated (digits aside)
  // on many regions at about the same height
  const counts = new Map();
  for (const r of regions) {
    const n = r.lines.length;
    if (!n) continue;
    const seen = new Set();
    for (const [l, edge] of [[r.lines[0], "top"], [r.lines[n - 1], "bottom"]]) {
      const k = `${edge}|${keyOf(l.text)}|${Math.round(l.y / 8)}`;
      if (seen.has(k)) continue;
      seen.add(k);
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
  }
  const minCount = Math.max(3, 0.2 * regions.length);
  // a number alone at the top of a region is a page number only when such numbers
  // follow the page order (number - page = constant); otherwise it is a hino number
  const tops = new Map();
  for (const r of regions) {
    const l = r.lines[0];
    const v = l && r.lines.length > 1 ? folioValue(l.text) : null;
    if (v != null) tops.set(v - r.page, (tops.get(v - r.page) ?? 0) + 1);
  }
  let topOffset = null;
  const topTotal = [...tops.values()].reduce((a, b) => a + b, 0);
  for (const [off, n] of tops) if (n >= 3 && n >= 0.7 * topTotal && (topOffset == null || n > tops.get(topOffset))) topOffset = off;
  for (const r of regions) {
    const n = r.lines.length;
    r.lines.forEach((l, i) => {
      const edge = i === 0 ? "top" : i === n - 1 ? "bottom" : null;
      if (edge && folioValue(l.text) == null && !NUM_ONLY.test(l.text.trim())) {
        const k = `${edge}|${keyOf(l.text)}|${Math.round(l.y / 8)}`;
        const near = (counts.get(k) ?? 0) + (counts.get(`${edge}|${keyOf(l.text)}|${Math.round(l.y / 8) - 1}`) ?? 0) + (counts.get(`${edge}|${keyOf(l.text)}|${Math.round(l.y / 8) + 1}`) ?? 0);
        if (near >= minCount) l.role = "boiler";
      }
      if (URL_RE.test(l.text) && letters(l.text) < 60) l.role = "boiler";
      // a page number on the baseline of the last line (or set smaller beside any line)
      const lastChunk = l.chunks[l.chunks.length - 1];
      const lastWord = l.words[l.words.length - 1];
      const bareLast = /[^\p{L}\p{N}\s.,;:()\-–—º°]/u.test(lastChunk.text) ? lastChunk.text.replace(/[^\p{L}\p{N}\s]/gu, "").trim() : lastChunk.text.trim();
      if (l.chunks.length > 1 && folioValue(bareLast) != null && (i === n - 1 || lastChunk.size < 0.75 * median(l.chunks.slice(0, -1).map((c) => c.size)) || bareLast !== lastChunk.text.trim())) {
        const keep = l.chunks.slice(0, -1);
        Object.assign(l, makeLine(keep.flatMap((c) => c.words)));
      } else {
        // trailing ornaments and a page number set smaller ("… na luz   * 33 *")
        const ws = [...l.words];
        const bodySize = median(ws.filter((w) => /\p{L}/u.test(w.str)).map((w) => w.size));
        let changed = false;
        while (ws.length > 1) {
          const w = ws[ws.length - 1];
          const ornament = /^[^\p{L}\p{N}.,;:!?…_()"'«»“”‘’\-–—]+$/u.test(w.str);
          if (ornament || (/^\d{1,4}$/.test(w.str) && w.size < 0.8 * bodySize)) { ws.pop(); changed = true; }
          else break;
        }
        if (changed && ws.some((w) => /\p{L}/u.test(w.str))) Object.assign(l, makeLine(ws));
      }
      // a page number alone at the top or bottom of the region
      const v = folioValue(l.text);
      if ((i === 0 || i === n - 1) && v != null) {
        const other = n === 1 ? null : i === 0 ? r.lines[1] : r.lines[n - 2];
        const pageNo = i === n - 1 || (topOffset != null && v - r.page === topOffset);
        const alone = other ? Math.abs(l.y - other.y) > 0.5 * l.size : l.y > r.box.y0 + 0.85 * (r.box.y1 - r.box.y0);
        if (pageNo && alone) l.role = "boiler";
      }
    });
  }
}

/** "A Mensagem          A Mensagem": a sheet with two copies that was not split. */
function dropCopyChunks(l, pageWidth) {
  if (l.chunks.length !== 2) return;
  const [a, b] = l.chunks;
  if (a.text === b.text && b.x0 - a.x1 > 0.08 * pageWidth) Object.assign(l, makeLine(a.words));
}

const ORNAMENT_CHUNK = (c) => !/[\p{L}\p{N}]/u.test(c.text) || c.words.every((w) => SYMBOL_FONT.test(w.font ?? ""));

function classifyLines(regions, body) {
  for (const r of regions) {
    for (const l of r.lines) {
      if (l.role) continue;
      dropCopyChunks(l, r.pageWidth);
      // ornaments set beside the text ("Eu sigo no caminho      ***")
      if (l.chunks.length > 1 && l.chunks.some(ORNAMENT_CHUNK) && !l.chunks.every(ORNAMENT_CHUNK)) {
        Object.assign(l, makeLine(l.chunks.filter((c) => !ORNAMENT_CHUNK(c)).flatMap((c) => c.words)));
      }
      // a chord column right of the lyrics ("Eu canto aqui        D")
      if (l.chunks.length > 1) {
        const last = l.chunks[l.chunks.length - 1];
        const lyric = l.chunks.slice(0, -1).map((c) => c.text).join(" ");
        if (chordLineKind(last.text) && /^[A-H]/.test(last.text.trim()) && letters(lyric) >= 6 && !chordLineKind(lyric)) {
          Object.assign(l, makeLine(l.chunks.slice(0, -1).flatMap((c) => c.words)));
        }
      }
      // a lone chord at the end of a lyric line ("na luz do dia   D"): no Portuguese word
      // is a single B, C, D, F, G or H
      if (l.words.length >= 4 && /^[BCDFGH](?:#|b)?m?\d?$/.test(l.words[l.words.length - 1].str) && /\p{Ll}$/u.test(l.words[l.words.length - 2].str) && !/^tom$/i.test(l.words[l.words.length - 2].str)) {
        Object.assign(l, makeLine(l.words.slice(0, -1)));
      }
      // fill-in underscores glued to the last word ("você__")
      if (/\p{L}_{2,}$/u.test(l.text)) {
        const ws = l.words.slice();
        const lw = ws[ws.length - 1];
        ws[ws.length - 1] = { ...lw, str: lw.str.replace(/_+$/, "") };
        Object.assign(l, makeLine(ws));
      }
      // a symbol-font glyph glued to a word ("merecer$" with $ from Wingdings)
      if (l.words.some((w) => SYMBOL_FONT.test(w.font ?? "")) && !l.words.every((w) => SYMBOL_FONT.test(w.font ?? ""))) {
        Object.assign(l, makeLine(l.words.filter((w) => !SYMBOL_FONT.test(w.font ?? ""))));
      }
      const t = l.text.trim();
      // "* 37": a page number between ornaments
      if (/[^\p{L}\p{N}\s.,;:()\-–—º°]/u.test(t) && folioValue(t.replace(/[^\p{L}\p{N}\s]/gu, "").trim()) != null) {
        l.role = "boiler";
        l.styled = false;
        continue;
      }
      const ck = chordLineKind(t);
      if (ck === "strong") l.role = "chord";
      else if (ck === "weak") { l.role = "text"; l.weakChord = true; }
      else if (isNoise(l) || /^[b-df-hj-np-tv-zB-DF-HJ-NP-TV-Z]$/.test(t)) l.role = "ornament";
      else if (CONT_RE.test(t)) l.role = "cont";
      else if (/^(?:fim|fin|the end|ende)\s*[.!]?$/i.test(t)) l.role = "ornament";
      else if (DATE_RE.test(t)) l.role = "boiler";
      else if (!/[\p{L}\p{N}]/u.test(t) || SYMBOL_FONT.test(l.font ?? "")) l.role = "ornament";
      else if (chordLineKind(t) === "strong") l.role = "chord";
      else {
        l.role = "text";
        if (chordLineKind(t) === "weak") l.weakChord = true;
      }
      l.styled = isStyled(l, body);
    }
  }
  // "E", "D A": chords too, where the book has chord lines in that style
  const chordStyles = new Map();
  for (const r of regions) for (const l of r.lines) if (l.role === "chord") {
    const k = `${l.font}|${Math.round(l.size)}|${l.bold}`;
    chordStyles.set(k, (chordStyles.get(k) ?? 0) + 1);
  }
  const strong = [...chordStyles.values()].reduce((a, b) => a + b, 0);
  for (const r of regions) for (const l of r.lines) {
    if (!l.weakChord || l.role !== "text") continue;
    if ((chordStyles.get(`${l.font}|${Math.round(l.size)}|${l.bold}`) ?? 0) >= 3 || strong >= 20) l.role = "chord";
  }
}

function isStyled(l, body) {
  if (l.size >= body * 1.12) return true;
  if (l.bold) return true;
  if (letters(l.text) >= 3 && upperShare(l.text) >= 0.85) return true;
  return false;
}

// ---------------------------------------------------------------- titles

const NUM = String.raw`(\d{1,3}[a-zA-Z]?|[IVX]{1,6}|[IVX]*L[IVX]*|X?C[IVXL]*(?=[IVXL]))`;
const NUM_TITLE = new RegExp(String.raw`^(?:[Hh](?:ino|INO)\s+)?${NUM}(\s*[.\-–—:)º°]+\s*|\s+)(.*\p{L}.*)$`, "u");
const NUM_ONLY = new RegExp(String.raw`^(?:[Hh](?:ino|INO)\s*(?:[Nn][º°oO.]\s*)?)?${NUM}\s*[.\-–—:)º°]?(?:\s+(\(.*\)))?$`, "u");

function isRoman(s) {
  return /^[IVXLC]+$/.test(s);
}

/**
 * Is line i of a region the start of a hino? Returns { hnumero, titleLines, metaChunks,
 * next } (next = index of the first line after the title block) or null.
 */
function titleAt(lines, i, body, ctx) {
  const l = lines[i];
  if (l.role !== "text") return null;
  const next = lines.slice(i + 1).find((x) => x.role === "text" || x.role === "chord");
  let first = l.chunks[0];
  let rest = l.chunks.slice(1);
  // "1. A PORTA Padrinho Pedro": the styled run is the title, plain words after it are meta
  const run = styledRun(first.words);
  if (run > 0 && run < first.words.length) {
    const head = first.words.slice(0, run), tail = first.words.slice(run);
    first = { ...first, words: head, text: head.map((w) => w.str).join(" ") };
    rest = [{ ...first, words: tail, text: tail.map((w) => w.str).join(" "), bold: false }, ...rest];
  }
  // "12 - TITLE", "I. TITLE", "01 TITLE"
  let m = NUM_TITLE.exec(first.text);
  if (m) {
    const [, num, sep, title] = m;
    const strongSep = /[.\-–—:)º°]/.test(sep);
    const styled = l.styled || (run > 0 && run < l.chunks[0].words.length);
    if (/^(?:vezes|vez|times|mal|x)\b/i.test(title.trim())) m = null; // "ORAR 12 VEZES": an instruction
    else if (isRoman(num) && !strongSep) m = null;
    else if (!styled && !(strongSep && /^\d/.test(num) && upperShare(title) > 0.6)) m = null;
    else if (letters(title) < 2) m = null;
    if (m) {
      // "FLECHA LIGEIRA (Zé Carlos - Marcha)": what is in parentheses is meta
      const pm = /^(.*?\p{L}.*?)\s+(\([^)]*\)?)\s*$/u.exec(title);
      if (pm && !isNotationText(pm[2])) return { hnumero: normNum(num), title: pm[1], titleLine: l, metaChunks: [{ ...first, text: pm[2] }, ...rest], end: i + 1 };
      return { hnumero: normNum(num), title, titleLine: l, metaChunks: rest, end: i + 1 };
    }
  }
  // number alone, title on the next line
  const nm = NUM_ONLY.exec(first.text);
  if (nm) {
    // the title may come after a small notation line set beside the number ("61  valsa")
    const between = [];
    let t2 = next;
    let j = t2 ? lines.indexOf(t2) : -1;
    while (t2 && t2.role === "text" && !t2.styled && isNotationText(t2.text) && between.length < 2) {
      between.push(t2);
      t2 = lines.slice(j + 1).find((x) => x.role === "text" || x.role === "chord");
      j = t2 ? lines.indexOf(t2) : -1;
    }
    // the number line and the title line belong together: close and title styled
    // (a small number over a line is a fret or a page number, not a hino's number)
    if (t2 && t2.role === "text" && t2.styled && (l.styled || t2.styled) && t2.y - l.y < 3.5 * Math.max(l.size, t2.size) && l.size >= 0.75 * t2.size &&
      letters(t2.chunks[0].text) >= 2 && Number(nm[1]) !== 0) {
      const extra = [...(nm[2] ? [{ ...first, text: nm[2] }] : []), ...rest, ...between.flatMap((b) => b.chunks)];
      return { hnumero: normNum(nm[1]), title: t2.chunks[0].text, titleLine: t2, metaChunks: [...extra, ...t2.chunks.slice(1)], end: j + 1 };
    }
  }
  // unnumbered: a styled line opening the region, plain lines below it
  if (ctx?.allowPlain && i === ctx.firstText && l.styled && letters(first.text) >= 3 && !isNotationText(first.text)) {
    const after = lines.slice(i + 1).filter((x) => x.role === "text").slice(0, 3);
    const small = (x) => x.size < 0.8 * l.size && x.size < 0.9 * body;
    if (after.length >= 2 && !after[0].styled || (after[0] && (isMetaish(after[0]) || small(after[0])) && after[1] && !after[1].styled)) {
      return { hnumero: null, title: first.text, titleLine: l, metaChunks: rest, end: i + 1 };
    }
  }
  // unnumbered inside a numbered book: a styled line that a name or notation line follows
  if (ctx?.allowInner && l.styled && upperShare(first.text) >= 0.85 && letters(first.text) >= 3 && next && next.role === "text" &&
    isMetaish(next) && i > 0 && l.y - lines[i - 1].y > 2.2 * l.size) {
    return { hnumero: null, title: first.text, titleLine: l, metaChunks: rest, end: i + 1 };
  }
  return null;
}

/**
 * Length of the leading run of title-styled words (bold or capitals, numbers included) when
 * plain words follow it; 0 when there is no such split.
 */
function styledRun(words) {
  const isStyledWord = (w) => w.bold || (letters(w.str) >= 1 && upperShare(w.str) >= 0.85) || !/\p{L}/u.test(w.str);
  let k = 0;
  while (k < words.length && isStyledWord(words[k]) && !/^\(/.test(words[k].str)) k++;
  if (k === 0 || k === words.length) return 0;
  // a part in parentheses after the run is meta whatever its style ("(Osvaldo – Marcha – 2X)")
  if (/^\([^()]*\)$/.test(words.slice(k).map((w) => w.str).join(" "))) return letters(words.slice(0, k).map((w) => w.str).join("")) >= 2 ? k : 0;
  // the rest must be plain, and the run must hold letters
  if (!words.slice(k).every((w) => !w.bold && (letters(w.str) < 2 || upperShare(w.str) < 0.85))) return 0;
  if (letters(words.slice(0, k).map((w) => w.str).join("")) < 2) return 0;
  return k;
}

/** Word overlap of two titles ("EU PEÇO A MEU SÃO MIGUEL" / "EU PEÇO A SÃO MIGUEL"). */
function titleSim(a, b) {
  const wa = foldTitle(a).split(" ").filter(Boolean), wb = foldTitle(b).split(" ").filter(Boolean);
  if (!wa.length || !wb.length) return 0;
  const sb = new Set(wb);
  const common = wa.filter((w) => sb.has(w)).length;
  return (2 * common) / (wa.length + wb.length);
}

function foldTitle(t) {
  return String(t).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\(.*?\)/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}

function isMetaish(x) {
  const t = x.text.trim();
  return /^\(.*\)$/.test(t) || !!parseNameLine(t) || isNotationText(t);
}

function normNum(n) {
  if (/^\d/.test(n)) return n.replace(/^0+(?=\d)/, "");
  return n.toUpperCase();
}

// ---------------------------------------------------------------- segmentation

function segment(regions, body) {
  const hinos = [];
  let cur = null;
  const front = [];
  const sections = [];
  let forceBreak = false;
  let lastChordY = null;
  let regionOwner = null;
  const partHeadings = [];
  // inside a part under its own heading, unnumbered pieces stand outside the numbering
  let inPart = false;
  // books whose hinos carry no numbers: then a styled line opening a page is a title
  let numbered = 0;
  for (const r of regions) for (let i = 0; i < r.lines.length; i++) if (titleAt(r.lines, i, body)) numbered++;
  const plainTitles = numbered < 3;
  // one hino per page, numbered like the page: a page without a title whose number goes
  // on from the last hino is a hino whose title did not print
  let folioHits = 0, folioCells = 0;
  const titledNumbers = new Set();
  for (const r of regions) for (let i = 0; i < r.lines.length; i++) {
    const t = titleAt(r.lines, i, body);
    if (t?.hnumero && /^\d+$/.test(t.hnumero)) titledNumbers.add(Number(t.hnumero));
  }
  for (const r of regions) {
    if (r.folio == null) continue;
    const t = r.lines.map((l, i) => titleAt(r.lines, i, body)).find(Boolean);
    if (!t || !/^\d+$/.test(t.hnumero ?? "")) continue;
    folioCells++;
    if (Number(t.hnumero) === r.folio) folioHits++;
  }
  const folioIsNumber = folioCells >= 5 && folioHits >= 0.8 * folioCells;
  // titles set as pictures (one picture per word, in a row above the lyrics): no title
  // text anywhere, but each such row starts a hino
  const imageTitled = numbered === 0 && regions.filter((r) => titleImages(r, body)).length >= 3;
  for (let ri = 0; ri < regions.length; ri++) {
    const r = regions[ri];
    const lines = r.lines;
    const ctx = { firstText: lines.findIndex((l) => l.role === "text"), allowPlain: plainTitles, allowInner: !plainTitles };
    // a region with many titles and little else is a table of contents
    const titleIdx = [];
    for (let i = 0; i < lines.length; i++) if (titleAt(lines, i, body, ctx)) titleIdx.push(i);
    const textLines = lines.filter((l) => l.role === "text").length;
    // entries that end in a page number ("O BÁLSAMO DO CÉU ....... 14")
    const paged = lines.filter((l) => l.role === "text" && l.chunks.length > 1 && /^\d{1,3}$/.test(l.chunks[l.chunks.length - 1].text)).length;
    if ((titleIdx.length >= 5 && titleIdx.length >= 0.4 * textLines) || (paged >= 5 && paged >= 0.5 * textLines)) {
      r.toc = true;
      continue;
    }
    // a cover (few big lines, no title) starts a section; prose pages belong to no hino
    const text = lines.filter((l) => l.role === "text");
    if (!titleIdx.length && text.length && text.length <= 6 && isCover(text, body)) {
      r.cover = true;
      inPart = false;
      cur = null;
      sections.push({ start: hinos.length, lines: text, region: ri });
      if (!hinos.length) for (const l of text) front.push({ line: l, region: ri });
      continue;
    }
    // a page that repeats one before the hinos (the colophon again on the back cover)
    if (!titleIdx.length && hinos.length && text.length >= 2) {
      const fold = (t) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
      const before = new Set(front.map((f) => fold(f.line.text)));
      if (text.filter((l) => before.has(fold(l.text))).length >= 0.8 * text.length) {
        cur = null;
        continue;
      }
    }
    if (!titleIdx.length && imageTitled && titleImages(r, body) && text.length >= 4) {
      cur = { hnumero: null, title: "", titleLine: text[0], metaChunks: [], metaLines: [], lines: [], startRegion: ri, imageTitle: true };
      hinos.push(cur);
    }
    if (!titleIdx.length && folioIsNumber && cur && r.folio != null && /^\d+$/.test(cur.hnumero ?? "") && r.folio === Number(cur.hnumero) + 1 &&
      regions[cur.startRegion].folio !== r.folio && !titledNumbers.has(r.folio) && text.length >= 4) {
      cur = { hnumero: String(r.folio), title: "", titleLine: text[0], metaChunks: [], metaLines: [], lines: [], startRegion: ri, untitled: true };
      hinos.push(cur);
    }
    if (!titleIdx.length && isProse(text)) {
      r.prose = true;
      cur = null;
      continue;
    }
    // a page without a title continues the hino only if it reads like its lyrics: about
    // the same size, not set bold where the lyrics are not (a colophon after the last hino)
    // (a page opening with a heading starts a piece of its own; that is decided below)
    if (!titleIdx.length && cur && cur.lines.length >= 4 && text.length && !(hinos.length && headingAt(lines, ctx.firstText))) {
      const lyr = cur.lines.map((e) => e.line);
      const sz = median(lyr.map((x) => x.size));
      const rsz = median(text.map((x) => x.size));
      const boldShare = (ls) => ls.filter((x) => x.bold || x.italic).length / ls.length;
      // set centred where the hino is set flush left (a poem or a note between hinos)
      const spread = (ls, f) => { const v = ls.map(f); return quantile(v, 0.9) - quantile(v, 0.1); };
      const centred = (ls) => ls.length >= 4 && spread(ls, (x) => x.x0) > 3 * median(ls.map((x) => x.size)) && spread(ls, (x) => (x.x0 + x.x1) / 2) < 0.3 * spread(ls, (x) => x.x0);
      const flush = (ls) => ls.length >= 4 && spread(ls, (x) => x.x0) < 0.5 * median(ls.map((x) => x.size));
      if (Math.abs(rsz - sz) > 0.35 * sz || (Math.abs(rsz - sz) > 0.15 * sz && boldShare(text) >= 0.6 && boldShare(lyr) < 0.2) ||
        (Math.abs(rsz - sz) > 0.08 * sz && boldShare(text) < 0.2 && boldShare(lyr) >= 0.8) ||
        (centred(text) && flush(lyr.filter((x) => regions[cur.startRegion].lines.includes(x))))) {
        r.foreign = true;
        cur = null;
        continue;
      }
    }
    let i = 0;
    lastChordY = null;
    while (i < lines.length) {
      const l = lines[i];
      // "10. LEGADO (continued...)" in plain type: the hino goes on
      if (cur && l.role === "text" && CONTINUED_RE.test(l.text.trim()) && NUM_TITLE.test(l.text.trim())) {
        i++;
        let k = 0;
        while (i < lines.length && lines[i].role === "text" && k < 2 && (isMetaish(lines[i]) || lines[i].italic)) { i++; k++; }
        continue;
      }
      const t = titleAt(lines, i, body, ctx);
      let sameAsCur = t && cur && t.hnumero === cur.hnumero && (foldTitle(t.title) === foldTitle(cur.title) || titleSim(t.title, cur.title) >= 0.75);
      if (sameAsCur) {
        // the same heading over lyrics in another language: the translation on the facing
        // page, a song of its own
        const after = lines.slice(t.end).filter((x) => x.role === "text").map((x) => x.text).join(" ");
        const mine = cur.lines.map((e) => e.line.text).join(" ");
        const la = guessLanguage(after), lb = guessLanguage(mine);
        if (la && lb && la !== lb) sameAsCur = false;
      }
      if (t && cur && (CONTINUED_RE.test(t.title) || sameAsCur)) {
        // "10. LEGADO (continued...)": the same hino goes on; skip its repeated head
        i = t.end;
        let k = 0;
        while (i < lines.length && lines[i].role === "text" && lines[i].y - lines[i - 1].y < 3 * lines[i].size &&
          (isMetaish(lines[i]) || (k < 2 && (lines[i].italic || lines[i].size < 0.9 * body)))) { i++; k++; }
        // the same hino again (a page of tablature or sheet music for it): what follows
        // counts only if it reads like lyrics, not like chords and fret numbers
        if (sameAsCur) {
          const rest = lines.slice(i);
          const stop = rest.findIndex((x, j) => titleAt(lines, i + j, body, ctx));
          const section = stop < 0 ? rest : rest.slice(0, stop);
          const noisy = section.filter((x) => x.role === "ornament" || x.role === "chord").length;
          // or a copy of its lyrics (set small next to the tablature): lines it already has
          const fold = (t) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
          const known = new Set(cur.lines.map((e) => fold(e.line.text)));
          const said = section.filter((x) => x.role === "text" && letters(x.text) >= 3);
          const copy = said.length >= 3 && said.filter((x) => known.has(fold(x.text))).length >= 0.8 * said.length;
          if (section.length && (noisy >= 0.35 * section.length || copy)) i += section.length;
        }
        continue;
      }
      if (t) {
        // a notation set just above the number line ("valsa" over "22") belongs to it
        const above = [];
        if (cur) {
          while (cur.lines.length) {
            const e = cur.lines[cur.lines.length - 1];
            if (e.region !== ri || !isNotationText(e.line.text) || l.y - e.line.y > 3 * l.size || e.line.size > 0.8 * l.size) break;
            above.unshift(e.line);
            cur.lines.pop();
          }
        }
        cur = {
          hnumero: t.hnumero,
          title: t.title,
          titleLine: t.titleLine,
          metaChunks: [],
          metaLines: [],
          lines: [],
          head: [],
          startRegion: ri,
        };
        cur.metaChunks.push(...above.flatMap((x) => x.chunks));
        hinos.push(cur);
        i = t.end;
        // the rest of the title line: more title in the same style, else meta
        for (const c of t.metaChunks) {
          if (!cur.metaChunks.length && c.bold === t.titleLine.bold && Math.abs(c.size - t.titleLine.size) < 0.5 &&
            upperShare(c.text) >= 0.8 && !isNotationText(c.text) && !/^\(/.test(c.text)) cur.title += " " + c.text;
          else cur.metaChunks.push(c);
        }
        // wrapped title: next line in the same style, close below
        while (i < lines.length && lines[i].role === "text" && sameStyle(lines[i], t.titleLine) && lines[i].styled &&
          lines[i].y - lines[i - 1].y < 1.6 * t.titleLine.size && !titleAt(lines, i, body, ctx)) {
          cur.title += " " + lines[i].chunks[0].text;
          cur.metaChunks.push(...lines[i].chunks.slice(1));
          i++;
        }
        // lines up to the first lyric line may be meta (decided once the hino is known)
        continue;
      }
      if (l.role === "cont") {
        // "Cont. 13": the region goes on with hino 13, wherever imposition put it
        const m = /(\d{1,3})\s*\)?\s*$/.exec(l.text);
        const target = m && hinos.find((h) => h.hnumero === String(Number(m[1])));
        if (target && target !== cur) { regionOwner = target; }
        i++;
        continue;
      }
      if (l.role === "boiler" || l.role === "ornament") {
        i++;
        continue;
      }
      // "Este hinário pertence a:", "Telefone:": a form at the back of the book
      if (/pertence\s+a\s*:?\s*_*$|^(?:this|dieses?)\s+\S+\s+(?:belongs\s+to|geh[öo]rt)\s*:?\s*_*$|(?:belongs\s+to|geh[öo]rt)\s*:\s*_*$|^(?:nome|name|telefone|phone|endere[çc]o|e-?mail)\s*:\s*_*$/i.test(l.text.trim())) {
        cur = null;
        break;
      }
      // a heading over the heading that opens the page ("HINOS DO ANIVERSÁRIO" over
      // "PARABENS Marcha"): the title of a part, not of a hino; no author goes on into it
      // (set apart further than a wrapped title's second line)
      // (before the first hino: any heading over a hino's head, "ABERTURA" over "SOL, LUA ,
      // ESTRELA (marcha)" and its author)
      if (i === ctx.firstText && headingAt(lines, i) && (hinos.length ? headingAt(lines, i + 1) && lines[i + 1].y - l.y < 2.5 * l.size &&
        lines[i + 1].y - l.y >= 1.6 * l.size && Math.abs(lines[i + 1].size - l.size) < 1.5 : hinoHead(lines, i + 1))) {
        if (hinos.length) {
          partHeadings.push(hinos.length);
          inPart = true;
        }
        ctx.firstText = i + 1;
        i++;
        continue;
      }
      // once the hinos have begun, a heading opening a page starts a piece of its own;
      // before, only one that names who it is by
      if (!cur && !(i === ctx.firstText && headingAt(lines, i) && (hinos.length || namedHeading(lines[i]) || hinoHead(lines, i)))) {
        front.push({ line: l, region: ri });
        i++;
        continue;
      }
      // a page never continues a hino with a heading: a styled line opening the region
      // starts an item of its own (an unnumbered piece, or one without lyrics to drop)
      // stanza numbers ("I", "II", "3.") alone on a line: not lyrics, but a stanza starts
      // a number opening the page that continues the hino numbers, with no title under it:
      // a hino printed without a title (its title stays empty)
      const nTop = /^(\d{1,3})\s*[.)º°]?$/.exec(l.text.trim());
      if (nTop && i === ctx.firstText && cur && /^\d+$/.test(cur.hnumero) && Number(nTop[1]) === Number(cur.hnumero) + 1) {
        const first = lines.slice(i + 1).find((x) => x.role === "text");
        if (first) {
          cur = { hnumero: nTop[1].replace(/^0+(?=\d)/, ""), title: "", titleLine: l, metaChunks: [], metaLines: [], lines: [], startRegion: ri, untitled: true };
          hinos.push(cur);
          i++;
          continue;
        }
      }
      if (l.role === "text" && /^\d{1,2}$/.test(l.text.trim()) && l.size < 0.7 * body) { i++; continue; } // a detached superscript ("A" + "7")
      if (l.role === "text" && /^(?:\d{1,3}|[IVXL]{1,6})\s*[.)º°]?$/.test(l.text.trim())) {
        l.role = "label";
        forceBreak = true;
        i++;
        continue;
      }
      const hs = i === ctx.firstText ? headingSplit(l) : null;
      if (hs) {
        cur = { hnumero: null, title: hs.head, titleLine: l, metaChunks: hs.metaChunks, metaLines: [], lines: [], startRegion: ri, heading: true, inPart, hinoHead: hinoHead(lines, i) };
        hinos.push(cur);
        i++;
        while (i < lines.length && lines[i].role === "text" && sameStyle(lines[i], l) && lines[i].styled && upperShare(lines[i].text) >= 0.85 &&
          lines[i].y - lines[i - 1].y < 1.6 * l.size) {
          cur.title += " " + lines[i].chunks[0].text;
          i++;
        }
        continue;
      }
      if (l.role === "chord") { lastChordY = l.y; i++; continue; }
      // a chord line between two lyric lines takes up the space a stanza gap would
      if (lastChordY != null && lastChordY < l.y) l.chordY = lastChordY;
      lastChordY = null;
      (regionOwner ?? cur).lines.push({ line: l, region: ri, breakBefore: forceBreak });
      forceBreak = false;
      i++;
    }
    regionOwner = null;
  }
  for (const h of hinos) splitHead(h);
  joinWrapped(hinos, regions);
  // unnumbered hinos: count on from the one before where the book numbers its hinos in
  // sequence; "0" where the numbers are something else (numbers in the source hinários)
  const nums = hinos.map((h) => parseInt(h.hnumero, 10)).filter(Number.isFinite);
  let seq = 0;
  for (let k = 1; k < nums.length; k++) if (nums[k] === nums[k - 1] + 1 || nums[k] === 1) seq++;
  const sequential = nums.length < 3 || seq >= 0.6 * (nums.length - 1);
  let lastNum = null;
  for (const h of hinos) {
    if (h.hnumero == null) {
      h.hnumero = String(lastNum == null || !sequential || h.inPart ? 0 : lastNum + 1);
      h.unnumbered = true;
    }
    const n = parseInt(h.hnumero, 10);
    if (Number.isFinite(n)) lastNum = n;
  }
  // with several covers, each section's hinos default to that cover's author; a contents
  // page naming the parts with their pages has the name for a cover that prints none
  if (sections.filter((sec) => sec.start > 0).length >= 1 && sections.length >= 2) {
    const parts = partIndex(regions);
    const partOf = (sec) => parts.get(regions[sec.region].folio ?? regions[sec.region].page);
    const useParts = sections.filter(partOf).length >= 2;
    for (const sec of sections) {
      const author = (useParts && partOf(sec)) || coverAuthor(sec.lines);
      if (!author) continue;
      for (let k = sec.start; k < hinos.length; k++) hinos[k].sectionAuthor = author;
    }
  }
  for (const start of partHeadings) {
    const next = sections.find((sec) => sec.start > start)?.start ?? hinos.length;
    for (let k = start; k < next; k++) hinos[k].sectionAuthor = "";
  }
  return { hinos, front, sections };
}

// opening words of the prayers printed in many hinários (folded: lowercase, no accents)
// (the session prayers, also as the German, English or Spanish books print them: sign of
// the cross, Our Father, Hail Mary, Hail Holy Queen, Creed, Key of Harmony, Consecration
// of the Space, the prayer of thanks)
const PRAYER_RE = new RegExp("^(?:" + [
  "pai nosso que estais", "ave maria cheia de graca", "deus vos salve", "salve rainha mae de misericordia", "creio em deus pai",
  "pelo sinal da santa cruz", "desejo harmonia amor verdade e justica", "no circulo infinito da divina presenca", "agradeco te oh deus porque",
  "vater unser im himmel", "gegrusset seist du maria", "im zeichen des heiligen kreuzes", "ich wunsche allen meinen geschwistern harmonie",
  "im inneren des unendlichen kreises", "oh gott ich danke dir dafur",
  "our father who art", "hail mary full of grace", "by the sign of the holy cross", "i wish harmony love truth and justice",
  "in the infinite circle of the divine presence",
  "padre nuestro que estas", "dios te salve maria", "por la senal de la santa cruz", "deseo armonia amor verdad y justicia",
].join("|") + ")");
const foldPrayer = (t) => foldTitle(String(t).replace(/ß/g, "ss"));

/**
 * A styled heading line: an uppercase run of letters (bold or not), not a notation. What
 * follows the run, or a part in parentheses, is meta. Returns { head, metaChunks } or null.
 */
function headingSplit(l) {
  if (!l || l.role !== "text") return null;
  const c = l.chunks[0];
  const run = styledRun(c.words);
  let head = c.text, metaChunks = l.chunks.slice(1);
  if (run) {
    head = c.words.slice(0, run).map((w) => w.str).join(" ");
    const tail = c.words.slice(run);
    metaChunks = [{ ...c, words: tail, text: tail.map((w) => w.str).join(" ") }, ...metaChunks];
  } else {
    // a part in parentheses is meta when it names who the hino is by or for, or its form
    // ("(DOCTOR FRITZ)" alone stays in the title)
    const k = c.words.findIndex((w, j) => j > 0 && /^\(/.test(w.str));
    const paren = k > 0 ? c.words.slice(k).map((w) => w.str).join(" ") : "";
    if (k > 0 && (namedHeading({ text: paren }) || isNotationText(paren))) {
      head = c.words.slice(0, k).map((w) => w.str).join(" ");
      const tail = c.words.slice(k);
      metaChunks = [{ ...c, words: tail, text: tail.map((w) => w.str).join(" ") }, ...metaChunks];
    }
  }
  if (!(l.styled || run > 0) || upperShare(head) < 0.85 || letters(head) < 3 || isNotationText(head)) return null;
  return { head, metaChunks };
}

function headingAt(lines, i) {
  return !!headingSplit(lines[i]);
}

/** A row of small pictures above a region's text: a heading set as images. */
function titleImages(r, body) {
  const first = r.lines.find((l) => l.role === "text");
  if (!first) return false;
  const top = first.y - first.size;
  const imgs = r.images.filter((im) => im.y1 <= top && im.y1 - im.y0 <= 2.5 * body && im.y1 - im.y0 >= 0.3 * body);
  return imgs.some((a) => imgs.filter((b) => Math.abs((a.y0 + a.y1) / 2 - (b.y0 + b.y1) / 2) < 0.3 * (a.y1 - a.y0)).length >= 2);
}

/**
 * The head of an unnumbered hino: a heading with its form or a name in parentheses, or
 * with a name line under it ("Mestre Irineu #29"), and lyrics below.
 */
function hinoHead(lines, i) {
  const hs = headingSplit(lines[i]);
  if (!hs) return false;
  const after = lines.slice(i + 1).filter((x) => x.role === "text");
  if (after.length < 5) return false;
  const meta = hs.metaChunks.map((c) => c.text).join(" ").trim();
  const noted = meta && (isNotationText(meta) || namedHeading({ text: meta }));
  const named = /^\p{Lu}[\p{L}.' /-]+\s#\s*\d+$/u.test(after[0].text.trim()) || ["author", "dedication"].includes(parseNameLine(after[0].text)?.role);
  // or a line under the lyrics saying whom the hino was offered to, or by whom
  const last = after[after.length - 1].text.trim();
  const signed = /^\(?\s*(?:hino|hymn)\s+(?:ofertad|oferecid|offered|recebid|received)/i.test(last) && !!parseNameLine(last);
  return !!(noted || named || signed);
}

/** "HISTÓRIA (ofertado pelo Padrinho Pedro)": a heading that names who it is by or for. */
function namedHeading(l) {
  const m = /\(([^)]*)\)?\s*$/.exec(l.text);
  const name = m && parseNameLine(`(${m[1]})`);
  return !!name && name.role !== "plain";
}

/**
 * A contents page listing the parts of a compilation by person, each with the page it
 * starts on ("Maria Lopes | pg.17", "Francisco Moreira Filho" / "(O Caminho) | pg.41").
 * Returns Map(page -> name) of the region with the most such entries. Titles in
 * parentheses and headings ending in a colon are not part of the name.
 */
function partIndex(regions) {
  let best = new Map();
  for (const r of regions) {
    const found = new Map();
    let pending = [];
    for (const l of r.lines) {
      if (l.role !== "text") continue;
      const m = /^(.*?)\s*(?:\b(?:pg|p[áa]g|p|page|s)\.?\s*)(\d{1,3})$/i.exec(l.text);
      if (!m) {
        if (/:\s*$/.test(l.text)) pending = [];
        else pending.push(l);
        continue;
      }
      const name = [...pending.filter((x) => Math.abs(x.size - l.size) < 0.5).map((x) => x.text), m[1]]
        .join(" ")
        .replace(/\([^)]*\)/g, " ")
        .replace(/[|]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      pending = [];
      if (/^\p{Lu}/u.test(name) && !/\d/.test(name) && name.split(" ").length >= 2 && name.split(" ").length <= 7) found.set(parseInt(m[2], 10), name);
    }
    if (found.size > best.size) best = found;
  }
  return best;
}

/**
 * The name on a cover. Groups of lines in one size; "Hinário" alone (or ending in
 * "da/do/de") leads into the title, and a name may follow it.
 */
function coverAuthor(lines) {
  const groups = [];
  for (const l of lines) {
    const g = groups[groups.length - 1];
    if (g && l.y - g[g.length - 1].y < 1.6 * l.size && Math.abs(l.size - g[0].size) < 1) g.push(l);
    else groups.push([l]);
  }
  const texts = groups.map((g) => g.map((l) => l.text).join(" ").trim());
  let k = 0;
  if (/^hin[áa]rio$/i.test(texts[0])) k = 1;
  else if (/^hin[áa]rio\s+d[aoe]s?$/i.test(texts[0])) return texts[1] ?? "";
  // texts[k] is the title; a later group is the name
  return texts.length > k + 1 ? texts[texts.length - 1] : "";
}

/** Big type: most characters at 1.3x the body size or more, some at 1.6x. */
function isCover(text, body) {
  const chars = text.reduce((n, l) => n + l.text.length, 0);
  const big = text.filter((l) => l.size >= 1.3 * body).reduce((n, l) => n + l.text.length, 0);
  return big >= 0.7 * chars && Math.max(...text.map((l) => l.size)) >= 1.6 * body;
}

/**
 * Running prose: many lines, sentences that go on from line to line in lowercase. A short
 * lowercase line is the tail of a wrapped verse, not prose.
 */
function isProse(text) {
  if (text.length < 6) return false;
  const maxW = Math.max(...text.map((l) => l.x1 - l.x0));
  // verse stands in stanzas: short blocks between gaps; prose runs on
  const steps = text.slice(1).map((l, i) => l.y - text[i].y);
  const pitch = median(steps);
  const blocks = [1];
  for (const d of steps) {
    if (d > 1.4 * pitch) blocks.push(1);
    else blocks[blocks.length - 1]++;
  }
  // (paragraphs of one to three lines are prose: a prayer in short parts)
  if (blocks.length >= 3 && Math.max(...blocks) <= 6 && median(blocks) >= 3) return false;
  let lower = 0;
  for (let i = 1; i < text.length; i++) if (/^\p{Ll}/u.test(text[i].text) && text[i].x1 - text[i].x0 >= 0.6 * maxW) lower++;
  return lower >= 0.3 * (text.length - 1);
}

/**
 * A long line the layout program wrapped: the next line starts lowercase and its first
 * word would not have fitted after the line's end (right edge from the widest lines of
 * regions that are as wide as this one).
 */
// words a verse line does not end on: articles, prepositions, possessives, "São"
const FUNCTION_WORDS = new Set(["o", "a", "os", "as", "um", "uma", "do", "da", "dos", "das", "de", "no", "na", "nos", "nas", "em", "com", "por", "pra", "para", "pelo", "pela", "ao", "à", "são"]);
const POSSESSIVES = new Set(["teu", "tua", "meu", "minha", "seu", "sua", "nosso", "nossa"]);
// names of the doctrine that a verse does not split
const NAME_PAIRS = new Set(["jesus cristo", "mestre irineu", "raimundo irineu", "irineu serra", "virgem maria", "santa maria",
  "santo daime", "rei salomão", "padrinho sebastião", "sebastião mota", "nossa senhora", "mestre império"]);

function joinWrapped(hinos, regions) {
  const limits = new Map();
  const limitOf = (ri) => {
    if (limits.has(ri)) return limits.get(ri);
    const w = regions[ri].box.x1 - regions[ri].box.x0;
    const xs = [];
    regions.forEach((r) => {
      if (Math.abs(r.box.x1 - r.box.x0 - w) > 3) return;
      for (const l of r.lines) if (l.role === "text") xs.push(l.x1 - r.box.x0);
    });
    const lim = regions[ri].box.x0 + quantile(xs, 0.97);
    limits.set(ri, lim);
    fullLim.set(ri, regions[ri].box.x0 + Math.max(...xs));
    return lim;
  };
  // the widest line seen: an uppercase start wraps only where even that measure is full
  const fullLim = new Map();
  const wrapAt = (prev, e) => {
    const l = e.line;
    const close = prev && prev.region === e.region && l.y > (prev.line.yLast ?? prev.line.y) && l.y - (prev.line.yLast ?? prev.line.y) < 1.6 * Math.max(l.size, prev.line.size);
    if (!close || !/^\p{L}/u.test(l.text)) return null;
    const first = l.words[0];
    const lim = limitOf(e.region);
    if (prev.line.x1 + 0.28 * l.size + (first.x1 - first.x0) <= lim - 1) return null;
    if (/^\p{Ll}/u.test(l.text)) return "lower";
    // a line cannot end on an article or a preposition ("Eu sigo a luz do teu" /
    // "Caminho"); a lone word can be a verse ("Daime", "Fortificai")
    // (a possessive only after an article: "do teu" / "Mestre", but "Pai meu" ends a verse)
    const tail = prev.line.text.trim().toLowerCase().split(/[\s-]+/);
    const [w1, w2] = [tail[tail.length - 2], tail[tail.length - 1]];
    if (l.words.length <= 3 && (FUNCTION_WORDS.has(w2) || (POSSESSIVES.has(w2) && FUNCTION_WORDS.has(w1)))) return "lower";
    // nor inside a name ("… do Mestre" / "Irineu …", "… Jesus" / "Cristo …")
    const next = l.text.trim().toLowerCase().split(/[\s,;.!?-]+/)[0];
    if (l.words.length <= 3 && NAME_PAIRS.has(`${w2} ${next}`)) return "lower";
    // an uppercase start: only a short tail after a line that fills the measure
    if (prev.line.x1 + 0.28 * l.size + (first.x1 - first.x0) <= fullLim.get(e.region) - 1) return null;
    const prevWidth = prev.line.x1 - prev.line.x0;
    // (in big type a few letters are a fifth of the line)
    if (l.words.length <= 3 && l.x1 - l.x0 < 0.5 * prevWidth && prev.line.x1 > lim - Math.max(0.2 * prevWidth, 2.5 * l.size)) return "upper";
    return null;
  };
  for (const h of hinos) {
    const out = [];
    for (const e of h.lines) {
      const prev = out[out.length - 1];
      const kind = wrapAt(prev, e);
      if (kind === "lower") {
        prev.line = mergeLines(prev.line, e.line);
        continue;
      }
      out.push({ ...e, upperWrap: kind === "upper" });
    }
    h.lines = out;
    joinUpperWraps(h);
  }
}

/**
 * An uppercase tail ("Eu peço à sempre" / "Virgem") is joined only when that
 * gives its stanza the line count the hino's other stanzas have.
 */
function joinUpperWraps(h) {
  if (!h.lines.some((e) => e.upperWrap)) return;
  // stanza blocks by vertical gaps
  const steps = h.lines.slice(1).map((e, k) => (e.region === h.lines[k].region ? e.line.y - (h.lines[k].line.yLast ?? h.lines[k].line.y) : Infinity));
  const pitch = quantile(steps.filter((d) => d > 0 && d < Infinity), 0.3) || 12;
  const blocks = [[h.lines[0]]];
  h.lines.slice(1).forEach((e, k) => {
    if (steps[k] > 1.45 * pitch) blocks.push([e]);
    else blocks[blocks.length - 1].push(e);
  });
  const sizes = blocks.map((b) => b.length - b.filter((e) => e.upperWrap).length);
  const plain = blocks.filter((b) => !b.some((e) => e.upperWrap)).map((b) => b.length);
  const target = plain.length ? median(plain) : null;
  const out = [];
  blocks.forEach((b, k) => {
    const merge = b.some((e) => e.upperWrap) && (sizes[k] === target || (target == null && new Set(sizes).size === 1));
    for (const e of b) {
      if (merge && e.upperWrap && out.length) out[out.length - 1].line = mergeLines(out[out.length - 1].line, e.line);
      else out.push(e);
    }
  });
  h.lines = out;
}

function mergeLines(a, b) {
  return { ...a, text: `${a.text} ${b.text}`, chunks: [...a.chunks, ...b.chunks], words: [...a.words, ...b.words], x1: Math.max(a.x1, b.x1), yLast: b.yLast ?? b.y };
}

/**
 * Meta lines (author, notation, dedication) sit between the title and the lyrics. The
 * hino's own lyric size decides: they are smaller, in parentheses, italic, or known words.
 */
function splitHead(h) {
  if (!h.lines.length) return;
  const sizes = h.lines.flatMap((e) => Array(Math.max(1, Math.round(e.line.text.length / 8))).fill(e.line.size));
  const lyricSize = median(sizes);
  let k = 0;
  while (k < h.lines.length && k < 4 && h.lines[k].region === h.startRegion && isMetaLine(h.lines[k].line, lyricSize, k)) k++;
  // a name right under the title in the lyrics' type, set apart from them ("Fernando
  // Lopes / Clara")
  if (k === 0 && h.lines.length > 2) {
    const a = h.lines[0].line, b = h.lines[1].line, c = h.lines[2].line;
    const words = a.text.split(/\s+/);
    const capital = words.filter((w) => letters(w) >= 3 && !/^(?:de|da|do|das|dos)$/i.test(w)).every((w) => /^\p{Lu}/u.test(w));
    const apart = (b.chordY ?? b.y) - a.y > 1.6 * Math.max(1, c.y - (c.chordY ?? b.y));
    if (capital && words.length <= 5 && apart && !/[,.;!?]$/.test(a.text)) k = 1;
  }
  h.metaLines = h.lines.slice(0, k).map((e) => e.line);
  h.lines = h.lines.slice(k);
  // notes after the lyrics: small print, or a lone notation ("2x" under the last stanza)
  h.tailNotes = [];
  // a footnote marked with asterisks ("***repetir as duas" / "linhas …")
  const fn = h.lines.findIndex((e, j) => j > 0 && j >= h.lines.length - 3 && /^\*+\s*\p{L}/u.test(e.line.text.trim()));
  if (fn > 0 && h.lines.slice(fn + 1).every((e) => /^\p{Ll}/u.test(e.line.text.trim()))) h.tailNotes.push(...h.lines.splice(fn).map((e) => e.line));
  while (h.lines.length > 1) {
    const last = h.lines[h.lines.length - 1].line;
    const t = last.text.trim();
    const dated = /^\(.*(?:\b(?:1[89]|20)\d\d\b|\b\d{1,2}[./]\d{1,2}[./]\d{2,4}\b).*\)$/.test(t) ||
      // an instruction in parentheses after the lyrics ("(depois do instrumental - …)")
      (/^\(.*\)$/.test(t) && t.split(/\s+/).length >= 4 && !/author|dedication/.test(parseNameLine(t)?.role ?? ""));
    // "Hino ofertado a Paulo pelo Padrinho Pedro" under the lyrics: who it is by or for
    const labelled = /^\(?\s*(?:hino|hymn|ofertad|oferecid|offered|recebid|received)/i.test(t) && ["author", "dedication"].includes(parseNameLine(t)?.role);
    if (last.size < 0.8 * lyricSize || (isNotationText(t) && t.length <= 12) || dated || labelled || (/^\(.*\)$/.test(t) && parseNameLine(t)?.role === "author")) {
      h.tailNotes.unshift(last);
      h.lines.pop();
    } else break;
  }
}

function sameStyle(a, b) {
  return a.bold === b.bold && Math.abs(a.size - b.size) < 0.5 && a.font === b.font;
}

const KEY_RE = /^\(?\s*(?:tom|tonalidade|key|tonart)\s*[-:–]?\s*[A-H](?:#|b)?m?\s*\)?$/i;

function isMetaLine(x, lyricSize, k) {
  const t = x.text.trim();
  if (KEY_RE.test(t)) return true;
  // "Padrinho Marina #12": a name with the number of the hino in its own hinário
  if (/^\p{Lu}[\p{L}.' /-]+\s#\s*\d+$/u.test(t) && k < 3) return true;
  if (isNotationText(t)) return true;
  if (/^\(.*\)$/.test(t)) return true;
  if (parseNameLine(t)) return true;
  // "Valsa - (Madrinha Helena)": notation and a name in parentheses
  const pieces = splitOutsideParens(t);
  if (pieces.length > 1 && pieces.every((p) => isNotationText(p) || /^\(.*\)$/.test(p.trim()) || parseNameLine(p))) return true;
  if (x.size < lyricSize * 0.9) return true;
  if (x.italic && k < 2) return true;
  return false;
}

// ---------------------------------------------------------------- stanzas & bars

/**
 * Lines of one hino -> words (stanzas of line objects with r/s/p). Works per region:
 * a region change is always a stanza break.
 */
function buildWords(hino, regions, body, mpdf = false) {
  const out = []; // { t, r, s, sdepth, p, newStanza, cont, region }
  const byRegion = [];
  for (const e of hino.lines) {
    const last = byRegion[byRegion.length - 1];
    if (e.breakBefore) e.line.breakBefore = true;
    if (last && last.region === e.region) last.lines.push(e.line);
    else byRegion.push({ region: e.region, lines: [e.line] });
  }
  // the hino's own line pitch: median baseline step between neighbours
  const steps = [];
  const lastY = (l) => l.yLast ?? l.y;
  // the step to a line from the line printed above it (a chord line counts)
  const stepTo = (prev, line) => {
    const a = lastY(prev);
    if (line.chordY != null && line.chordY > a && line.chordY < line.y) return Math.max(line.chordY - a, line.y - line.chordY);
    return line.y - a;
  };
  // a page set in another size (a continuation page scaled to fit) has its own leading:
  // its steps count in proportion
  const hinoSize = median(hino.lines.map((e) => e.line.size));
  for (const g of byRegion) {
    const sz = median(g.lines.map((l) => l.size));
    g.scale = Math.abs(sz / hinoSize - 1) > 0.1 ? sz / hinoSize : 1;
  }
  for (const g of byRegion) for (let i = 1; i < g.lines.length; i++) steps.push(stepTo(g.lines[i - 1], g.lines[i]) / g.scale);
  // the line pitch: also from a chord line to its lyric line (where every lyric line
  // stands apart, that is the only plain step there is)
  const chordSteps = hino.lines.filter((e) => e.line.chordY != null).map((e) => e.line.y - e.line.chordY);
  // chorded and plain stanzas may be set with different leading: the wider one counts
  const plainSteps = [];
  for (const g of byRegion) for (let i = 1; i < g.lines.length; i++) if (g.lines[i].chordY == null) plainSteps.push((g.lines[i].y - lastY(g.lines[i - 1])) / g.scale);
  const qa = quantile(steps.filter((s) => s > 0), 0.3);
  const qp = plainSteps.length >= 3 ? quantile(plainSteps.filter((s) => s > 0), 0.3) : 0;
  const qc = chordSteps.length >= 2 ? quantile([...steps, ...chordSteps].filter((s) => s > 0), 0.3) : 0;
  const pitch = (chordSteps.length >= 2 ? Math.max(qp, qc) : qa) || body * 1.2;
  const chordPitch = chordSteps.length ? median(chordSteps) : pitch;
  const isGap = gapRule(steps, pitch, hino.lines.some((e) => e.line.chordY != null), chordPitch, mpdf);
  for (const g of byRegion) {
    // small labels left of the text block ("3x" between the bars) -> lnotation
    const labels = [];
    const left0 = quantile(g.lines.map((l) => l.x0), 0.2);
    const lineSize = median(g.lines.map((x) => x.size));
    g.lines = g.lines.filter((l) => {
      const isLabel = l.text.length <= 8 && l.size < 0.8 * lineSize && l.x1 < left0 - 0.5;
      if (isLabel) labels.push(l);
      // a small note set into the right of the lines ("só na 2ª", "( 5)") is for the
      // musicians, not lyrics
      const aside = l.text.length <= 16 && l.size < 0.75 * lineSize && l.x0 > left0 + 3 * lineSize;
      return !isLabel && !aside;
    });
    for (const lab of labels) {
      let best = null;
      for (const l of g.lines) if (!best || Math.abs(l.y - lab.y) < Math.abs(best.y - lab.y)) best = l;
      if (best) best.lnotation = lab.text.trim();
    }
    if (!g.lines.length) continue;
    const region = regions[g.region];
    const cont = g.region !== hino.startRegion;
    // a rule between columns (at the region's edge, running most of its height) is no bar
    const regionH = region.box.y1 - region.box.y0;
    const segs = barSegments(region.segments, body).filter((sg) => !(
      (Math.abs(sg.x0 - region.box.x0) < 4 || Math.abs(sg.x1 - region.box.x1) < 4) && sg.y1 - sg.y0 > 0.4 * regionH));
    // bars must sit left of these lines
    const cols = barColumns(segs, 0.6, 1.5 * body);
    // left edge of each line's block (lines between stanza gaps)
    const blockLeft = new Array(g.lines.length);
    for (let a = 0; a < g.lines.length; ) {
      let b = a + 1;
      while (b < g.lines.length && isGap(stepTo(g.lines[b - 1], g.lines[b]) / g.scale, g.lines[b].chordY != null, g.lines[b - 1].chordY != null, g.lines[b + 1]?.chordY != null, g.lines[b + 1] && stepTo(g.lines[b], g.lines[b + 1]) / g.scale) !== true) b++;
      // ("slot" and "maybe" count as within the block here)
      const left = Math.min(...g.lines.slice(a, b).map((l) => l.x0));
      for (let k = a; k < b; k++) blockLeft[k] = left;
      a = b;
    }
    const hits = coverLines(g.lines, cols, blockLeft);
    for (let i = 0; i < g.lines.length; i++) {
      const line = g.lines[i];
      const prev = g.lines[i - 1];
      let gapBreak = false;
      if (prev) {
        const step = stepTo(prev, line) / g.scale;
        gapBreak = isGap(step, line.chordY != null, prev.chordY != null, g.lines[i + 1]?.chordY != null, g.lines[i + 1] && stepTo(line, g.lines[i + 1]) / g.scale);
      }
      const h = hits[i];
      const hp = i > 0 ? hits[i - 1] : null;
      // a narrower gap where one bar stops and the next starts is the bar's own break
      if (gapBreak === "maybe") gapBreak = !(h.size && hp?.size && [...h].some(([c, iv]) => hp.has(c) && hp.get(c) !== iv));
      if (gapBreak === "slot") gapBreak = !(h.size && hp?.size && [...h].some(([c, iv]) => hp.get(c) === iv));
      let newStanza = i === 0 || !!line.breakBefore;
      let p = false;
      if (gapBreak) {
        // a bar running across the gap keeps the stanza together
        const spans = hp && [...h].some(([c, iv]) => hp.get(c) === iv);
        if (spans) p = true;
        else newStanza = true;
      }
      // "(3x)" after a line repeats that line: a line notation; "(Cantar 2x)" is for the hino
      let t = line.text;
      let lnotation = line.lnotation;
      const rep = /\s*\((\d)\s*[xX]\)\s*$/.exec(t);
      const sing = /\s*\((?:cantar|repetir|sing)\s+(\d)\s*[xX]\)\s*$/i.exec(t);
      if (sing) { t = t.slice(0, sing.index); hino.extraNotes = [...(hino.extraNotes ?? []), `${sing[1]}x`]; }
      else if (rep && letters(t.slice(0, rep.index)) >= 3) { t = t.slice(0, rep.index); lnotation ??= `${rep[1]}x`; }
      out.push({ t, line, r: h.size, hits: h, p, newStanza, cont, region: g.region, lnotation });
    }
  }
  // s: a column covering both neighbours with different intervals (same stanza)
  for (let i = 0; i < out.length - 1; i++) {
    const a = out[i], b = out[i + 1];
    if (b.newStanza || a.region !== b.region) continue;
    let broken = 0;
    for (const [c, iv] of a.hits) if (b.hits.has(c) && b.hits.get(c) !== iv) broken++;
    if (broken > 0) {
      a.s = true;
      if (broken > 1) a.sdepth = broken;
    }
  }
  return out;
}

/**
 * Which steps between lyric lines are stanza gaps. Larger-than-line steps are grouped by
 * size; the most common group is the book's stanza gap, and anything at least that wide
 * is one. In a hino with chord lines a step of two plain lines that is not that gap is an
 * empty chord slot (a line without chords sits a chord line lower), not a gap.
 */
function gapRule(steps, pitch, chorded, chordPitch = pitch, halfLineBreaks = false) {
  const big = steps.filter((s) => s > 1.12 * pitch).sort((a, b) => a - b);
  const groups = [];
  for (const v of big) {
    const g = groups[groups.length - 1];
    if (g && v <= g[0] * 1.08) g.push(v);
    else groups.push([v]);
  }
  // a slightly wider step counts only when it recurs (paragraph spacing used as the gap);
  // once, it is a break in the bar or a wobble
  // (not where a clearly wider step recurs: then the slightly wider ones are jitter)
  const clear = groups.some((g) => g[0] >= 1.4 * pitch && g.length >= 2);
  const usable = groups.filter((g) => g[0] >= 1.25 * pitch || (g.length >= 3 && !clear));
  if (!usable.length) return (step) => step > 1.45 * pitch;
  // the usual stanza gap: the most frequent; on a tie, the wider
  const main = usable.reduce((a, b) => (b.length > a.length || (b.length === a.length && b[0] > a[0]) ? b : a));
  const gap = main[0];
  const floor = Math.min(...usable.map((g) => g[0]));
  return (step, chordAbove, prevChordAbove, nextChordAbove, nextStep) => {
    if (step < 0.97 * floor) return false;
    // the next line follows at the plain pitch without a chord line: the chorded block
    // ended above, so this is no empty chord slot
    const plainAfter = chorded && !chordAbove && !nextChordAbove && nextStep != null && nextStep < 0.7 * step;
    // inside a block with chords, a line without chords sits a chord line lower; that
    // is not a gap (between two chorded lines it is that slot even where it is as wide
    // as the stanza gap)
    const slot = Math.abs(step - 2 * pitch) < 0.12 * pitch || Math.abs(step - 2 * chordPitch) < 0.12 * chordPitch;
    if (chorded && !chordAbove && prevChordAbove && slot && !plainAfter && (nextChordAbove || Math.abs(step - gap) > 0.1 * gap)) return false;
    // a line without chords a chord line lower, under a bar that runs on: a slot too
    // (the caller knows the bars)
    if (chorded && !chordAbove && slot && !plainAfter) return "slot";
    // between the smallest gap seen and the book's usual one: a gap unless a bar breaks
    // there (the caller decides with the bars)
    // (NossaIrmandade's mPDF export sets a bar break inside a stanza with half a line of
    // space; elsewhere a step that wide is a stanza gap)
    return step >= 0.95 * gap || step >= (halfLineBreaks ? 1.6 : 1.3) * pitch ? true : "maybe";
  };
}

// ---------------------------------------------------------------- pattern reduction

function stanzasOf(rows) {
  const st = [];
  for (const row of rows) {
    if (row.newStanza || !st.length) st.push([]);
    st[st.length - 1].push(row);
  }
  return st;
}

function unitCode(unit) {
  const barred = unit.filter((r) => r.r > 0).length;
  if (barred === 0) return "0";
  if (barred === unit.length) {
    const rs = new Set(unit.map((r) => r.r));
    if (rs.size === 1) {
      // fully barred stanzas match whatever their length when the breaks sit in the same
      // places; a bar over one line is not a bar over several
      const marks = unit.map((r, i) => (r.s ? `s${r.sdepth ?? 1}@${i}` : "") + (r.p ? `p@${i}` : "")).filter(Boolean).join(",");
      // the same breaks counted from the end ("1 1 1s 1 1" against "1 1s 1 1")
      const back = unit.map((r, i) => (r.s ? `s${r.sdepth ?? 1}@${unit.length - 1 - i}` : "") + (r.p ? `p@${unit.length - i}` : "")).filter(Boolean).join(",");
      return `F${unit[0].r}:${marks}${unit.length === 1 ? "#1" : ""}|${back}`;
    }
  }
  return unit.map((r) => `${r.r}${r.s ? "s" + (r.sdepth ?? 1) : ""}${r.p ? "p" : ""}`).join(".");
}

/**
 * Bars repeated in every period of stanzas are kept on the first period only. The period
 * must cover the whole hino and occur at least twice. Units are stanzas joined by `p`.
 */
/**
 * The bar pattern of the stanzas, as printed (continuation pages included):
 *  - every stanza alike (period 1): bars stay on the first one only;
 *  - alternating (period 2) through the whole hino: kept as printed, nothing dropped;
 *  - otherwise: as printed, apart from what continuation pages repeat (finishRows).
 * The period must cover the whole hino and occur at least twice.
 */
function reduceRepeats(rows) {
  const units = stanzasOf(rows);
  const n = units.length;
  if (n < 2) return { reduced: false };
  // (a blank line inside a barred stanza is no part of the pattern: the next stanza
  // repeats the bars whether or not its own gap is spanned)
  const codes = units.map(unitCode).map((c) => c.replace(/p@\d+,?|(?<=\d)p/g, "").replace(/,(?=\||$)/g, ""));
  if (!codes.some((c) => c !== "0")) return { reduced: false };
  // fully barred stanzas match when their breaks agree counted from the start or the end
  const same = (a, b, k) => {
    if (a === b) return true;
    // counted from the end only where every stanza takes part (period 1, three or more)
    if (k !== 1 || n < 3 || !a.startsWith("F") || !b.startsWith("F")) return a.split("|")[0] === b.split("|")[0];
    const [fa, ba] = a.split("|"), [fb, bb] = b.split("|");
    return fa === fb || (ba === bb && fa.split(":")[0] === fb.split(":")[0] && !fa.includes("#1") && !fb.includes("#1"));
  };
  // stanzas of two lengths taking turns (4, 2, 4, 2) take turns as two kinds
  const lens = units.map((u) => u.length);
  // (the last stanza may run longer or shorter)
  const lenTurns = n >= 4 && lens[0] !== lens[1] && lens.slice(0, -1).every((l, i) => l === lens[i % 2]);
  for (let k = 1; 2 * k <= n && k <= 3; k++) {
    if (k === 1 && lenTurns) continue;
    if (!codes.slice(0, k).some((c) => c !== "0")) continue;
    let ok = true;
    for (let i = k; i < n && ok; i++) if (!same(codes[i], codes[i % k], k)) ok = false;
    if (!ok) continue;
    // every stanza alike, barred stanzas of two or three kinds taking turns, or a barred
    // stanza followed by bare ones: the first turn shows it. A turn that starts bare, or
    // holds two barred stanzas next to a bare one (the checked files disagree there), is
    // drawn as printed
    const head = codes.slice(0, k);
    const reduce = k === 1 || head.every((c) => c !== "0") || (head[0] !== "0" && head.slice(1).every((c) => c === "0"));
    if (reduce) for (let u = k; u < n; u++) stripBars(units[u]);
    return { reduced: reduce, period: k, keepAll: !reduce };
  }
  return { reduced: false };
}

function stripBars(unit) {
  for (const r of unit) {
    if (r.p) {
      r.p = false;
      r.newStanza = true;
    }
    r.r = 0;
    r.s = false;
    delete r.sdepth;
    delete r.lnotation;
  }
}

// ---------------------------------------------------------------- assembly

function finishRows(rows, firstPageBars, keepCont) {
  // continuation pages carry no bars (spec §5): they repeat what the first page has. A
  // hino whose first page has no bar repeats nothing, and a pattern that alternates
  // through the whole hino is drawn as printed.
  if (firstPageBars && !keepCont) {
    for (const r of rows) {
      if (!r.cont || !r.r) continue;
      if (r.p) { r.p = false; r.newStanza = true; }
      r.r = 0;
      r.s = false;
      delete r.sdepth;
      delete r.lnotation;
    }
  }
  // s only between two barred lines of one stanza, never on a stanza's last line
  for (let i = 0; i < rows.length; i++) {
    const a = rows[i], b = rows[i + 1];
    if (a.s && (!b || b.newStanza || !a.r || !b.r)) {
      a.s = false;
      delete a.sdepth;
    }
    if (a.p && !a.r) {
      a.p = false;
      a.newStanza = true;
    }
  }
  const words = [];
  for (const row of rows) {
    if (row.newStanza || !words.length) words.push({ l: [] });
    const o = { t: row.t };
    if (row.r > 0) o.r = String(Math.min(3, row.r));
    if (row.s) o.s = true;
    if (row.s && row.sdepth > 1) o.sdepth = Math.min(row.sdepth, row.r);
    if (row.p) o.p = true;
    if (row.lnotation) o.lnotation = row.lnotation;
    words[words.length - 1].l.push(o);
  }
  return words;
}

function songMeta(hino, hinarioAuthor, opts = {}, stats = null) {
  const tn = splitTitleNotation(cleanTitle(hino.title));
  const song = { hnumero: hino.hnumero, title: titleCase(tn.title), recebidopor: "" };
  const notations = [...tn.notes];
  let author = null, dedication = null;
  const plain = [];
  const texts = [...(tn.meta ? [tn.meta] : []), ...hino.metaChunks.map((c) => c.text), ...hino.metaLines.flatMap((l) => l.chunks.map((c) => c.text))];
  const tails = (hino.tailNotes ?? []).map((l) => l.text);
  const readName = (t, fromTail) => {
    const name = parseNameLine(t);
    if (name) {
      if (name.role === "dedication") dedication ??= name.name;
      else if (name.role === "author") {
        author ??= name.name;
        if (name.dedication) dedication ??= name.dedication;
      } else if (!fromTail) plain.push({ name: name.name, paren: true });
      return true;
    }
    return false;
  };
  for (const raw of texts) {
    let t = raw.trim();
    if (!t || KEY_RE.test(t)) continue;
    if (isNotationText(t)) { notations.push(notationValue(t)); continue; }
    // "(Otávio - Marcha)": the parentheses hold the whole meta
    const wrapped = /^\((.*)\)?$/.exec(t);
    const inParens = !!wrapped;
    if (wrapped && !parseNameLine(t)?.dedication) t = wrapped[1].replace(/\)$/, "").trim();
    // "Name - Source #8 Marcha": a notation word at the end (kept in printed order)
    const tail = /\s+(\S+)$/.exec(t);
    let tailNote = null;
    if (tail && isNotationText(tail[1]) && letters(t.slice(0, tail.index)) >= 3) {
      tailNote = notationValue(tail[1]);
      t = t.slice(0, tail.index).replace(/[\s\-–—,;:/]+$/, "").trim();
    }
    processMeta(t, inParens);
    if (tailNote) notations.push(tailNote);
  }
  function processMeta(t, inParens) {
    if (readName(t)) return;
    // "Mad. Rosa - Ofertado por Lia", "Isabel Prado - Luz da Manhã #99": the first
    // part is a name, later parts count only when they say what they are; a nickname in
    // quotes stays with its name ("Antônia – “Tonha”")
    const parts = [];
    for (const p of splitOutsideParens(t)) {
      if (parts.length && /^[“"«].*[”"»]$/.test(p)) parts[parts.length - 1] += ` – ${p}`;
      else parts.push(p);
    }
    if (parts.length > 1) {
      let named = false;
      for (const p of parts) {
        if (isNotationText(p)) { notations.push(notationValue(p)); continue; }
        if (readName(p)) { named = true; continue; }
        // the first unlabelled part is a name; later ones are sources ("Nova Era #21")
        if (!named && (letters(p) >= 3 || /^\(?\p{Lu}\p{Ll}\)?$/u.test(p.trim()))) {
          plain.push({ name: p.replace(/^\(|\)$/g, "").replace(/\s*#\s*\d+\s*$/, "").trim(), paren: inParens || /^\(/.test(p) });
          named = true;
        }
      }
      return;
    }
    // a name ("Sé" counts too: a capitalised word of two letters)
    if ((letters(t) >= 3 || /^\p{Lu}\p{Ll}$/u.test(t)) && t.length < 40) plain.push({ name: t.replace(/\s*#\s*\d+\s*$/, "").trim(), paren: inParens });
  }
  for (const t of tails) {
    if (isNotationText(t)) notations.push(notationValue(t));
    else readName(t, true);
  }
  notations.push(...(hino.extraNotes ?? []));
  // a name with no label (spec §3.2; the review form asks): in parentheses it is a
  // dedication; plain, it is the author in a compilation and a dedication in one
  // author's book
  // the same person also when one name is the other one shortened ("Padrinho Pedro
  // Antunes" for "Padrinho Pedro Antunes de Lima"): every word of the shorter, in order
  const same = (a, b) => {
    if (!a || !b) return false;
    const wa = a.toLowerCase().split(/\s+/), wb = b.toLowerCase().split(/\s+/);
    const [short, long] = wa.length <= wb.length ? [wa, wb] : [wb, wa];
    if (short.length < 2 && long.length > 1) return false;
    let k = 0;
    for (const w of long) if (w === short[k]) k++;
    return k === short.length && short[0] === long[0];
  };
  // a name has its words capitalised ("Só voz", an instruction, has not)
  const nameLike = (n) => n.split(/[\s/]+/).filter((w) => letters(w) >= 3 && !/^(?:de|da|do|das|dos|del|e|y|von|van)$/i.test(w)).every((w) => /^[\p{Lu}"“'(]/u.test(w));
  const names = plain.filter((p) => nameLike(p.name));
  if (names.length) {
    const { name, paren } = names[0];
    // (a part of the book with no author of its own counts as a compilation)
    const rule = paren || (hino.sectionAuthor ?? hinarioAuthor) ? "ofereceupara" : "recebidopor";
    const mode = opts.names ?? rule;
    // (the author's full name, as the book or the user gives it)
    const owner = hino.sectionAuthor ?? hinarioAuthor;
    if (!same(name, owner) && author == null && dedication == null) stats?.plainNames.push({ title: hino.title, name: capitalCase(nameCase(name)), rule });
    if (same(name, owner)) author ??= owner.length >= name.length ? owner : name;
    else if (mode === "ofereceupara") dedication ??= name;
    else if (mode === "recebidopor") author ??= name;
  }
  if (author == null) stats?.noName.push(hino.title);
  const fallback = opts.songAuthor === "empty" ? "" : hino.sectionAuthor ?? hinarioAuthor ?? "";
  song.recebidopor = author != null ? nameCase(author) : fallback;
  if (dedication) song.ofereceupara = nameCase(dedication);
  // each once, in the order printed
  const uniq = [...new Set(notations)];
  if (uniq.length) song.notation = uniq.join(" - ");
  return song;
}

/** A name printed in capitals reads as one: "SÔNIA MARIA TAVARES DE ALMEIDA" -> "Sônia Maria Tavares de Almeida". */
function nameCase(name) {
  if (upperShare(name) < 0.9 || letters(name) < 4) return name;
  return name.toLowerCase().split(/(\s+)/).map((w, k) =>
    k > 0 && /^(?:de|da|do|das|dos|e|di|del|von|van)$/.test(w) ? w : w.replace(/^(\P{L}*)(\p{L})/u, (m, a, b) => a + b.toUpperCase())).join("");
}

/** "Valsa - (Bruno - Clara)" -> ["Valsa", "(Bruno - Clara)"]: dashes inside parentheses stay. */
function splitOutsideParens(t) {
  const parts = [];
  let depth = 0, cur = "";
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (c === "(") depth++;
    if (c === ")") depth = Math.max(0, depth - 1);
    if (depth === 0 && /[-–—]/.test(c) && t[i - 1] === " " && t[i + 1] === " ") {
      parts.push(cur.trim());
      cur = "";
      continue;
    }
    cur += c;
  }
  parts.push(cur.trim());
  return parts.filter(Boolean);
}

function cleanTitle(t) {
  return t.replace(/\s+/g, " ").trim();
}

/** "DEFUMAR 2x", "ESTA FORÇA (2x)", "TITLE (Marcha)": notation printed in the title. */
function splitTitleNotation(title) {
  const notes = [];
  let t = title.trim();
  // a key printed with the title ("CLAREIA (Chamado) Tom - D", "(Tom- F)") goes
  t = t.replace(/\s*[-–—]?\s*\(?\s*(?:tom|tonalidade|key)\s*[-:–]?\s*[A-H](?:#|b)?m?\s*\)?\s*$/i, "").trim();
  // "LINHAGEM (Pad. Pedro)": a name in parentheses after the title is meta
  const pm = /^(.*?\p{L}.*?)\s+(\([^()]*\))$/u.exec(t);
  if (pm && !isNotationText(pm[2]) && letters(pm[2]) >= 3) return { title: pm[1], notes, meta: pm[2] };
  for (;;) {
    const m = /\s+(\([^()]*\)|\d\s*[xX]|[xX]\s*\d)\s*$/.exec(t);
    if (!m || !isNotationText(m[1])) break;
    notes.unshift(notationValue(m[1]));
    t = t.slice(0, m.index).trim();
  }
  // "BRILHANTES PEDRAS FINAS - Marcha - Valsa": the form after a dash
  for (;;) {
    const m = /\s+[-–—]\s*([^-–—]*\S)\s*$/.exec(t);
    if (!m || !isNotationText(m[1])) break;
    notes.unshift(notationValue(m[1]));
    t = t.slice(0, m.index).trim();
  }
  return { title: t.replace(/\s*[-–—]\s*$/, ""), notes };
}

/**
 * A proposal for the hinário's title and author, from its cover: the first page before
 * the hinos with big type. Lines group into blocks (same size, close together). A label
 * ("Hinário", "Caderno de Hinário") is no title; a block that starts with "Hinário …" is
 * one. The author is a block that reads like a name, or the one after "Recebido por". The
 * PDF's own title is the fallback. The review form asks the user either way.
 */
function hinarioMeta(front, regions, body, docTitle) {
  const byRegion = new Map();
  for (const f of front) if (f.line.role === "text") (byRegion.get(f.region) ?? byRegion.set(f.region, []).get(f.region)).push(f.line);
  // the cover has the biggest type of the first pages
  const maxSize = (ls) => Math.max(...ls.map((l) => l.size));
  const cover = [...byRegion.values()].slice(0, 4).filter((ls) => ls.length <= 16 && (maxSize(ls) >= 1.1 * body || ls.length <= 6))
    .sort((a, b) => maxSize(b) - maxSize(a))[0];
  let title = "", author = "";
  if (cover) {
    const blocks = [];
    for (const l of cover) {
      for (const c of l.chunks) {
        const b = blocks[blocks.length - 1];
        const last = b?.lines[b.lines.length - 1];
        // (a line in parentheses stands alone: "(músicos)")
        const own = /^\(.*\)$/.test(c.text.trim()) || /^\(.*\)$/.test(last?.text.trim() ?? "");
        if (b && !own && Math.abs(c.size - b.size) < 1 && !!c.bold === b.bold && (last.y === l.y || l.y - last.y < 2.2 * c.size)) b.lines.push({ y: l.y, text: c.text });
        else blocks.push({ size: c.size, bold: !!c.bold, lines: [{ y: l.y, text: c.text }] });
      }
    }
    for (const b of blocks) b.text = b.lines.map((x) => x.text).join(" ").replace(/[“”"«»]/g, "").replace(/\s+/g, " ").trim();
    const latin = (t) => (t.match(/\p{Script=Latin}/gu) ?? []).length >= 0.5 * letters(t);
    // (no addresses, dates, page numbers, institutions)
    const institution = (t) => /\b(?:igreja|centro|associa[çc][ãa]o|sociedade|comunidade|funda[çc][ãa]o|ecl[ée]tico)\b/i.test(t);
    const usable = blocks.filter((b) => letters(b.text) >= 2 && latin(b.text) && !/\d|©|@|www\.|https?:/i.test(b.text) && !/^\(.*\)$/.test(b.text) && !institution(b.text));
    const label = (t) => /^(?:caderno\s+de\s+)?(?:hin[áa]rios?|hinos)\s*:?$/i.test(t);
    const named = (t) => {
      const ws = t.split(/\s+/);
      if (/^(?:o|a|os|as|um|uma|no|na|der|die|das|the|el|la|los|las)$/i.test(ws[0])) return false; // a title ("O Chaveirão")
      if (ws.length > 6 || ws.some((w) => !/^[\p{L}.'’-]+$/u.test(w))) return false;
      if (ws.some((w) => GENERIC_WORDS.has(w.toLowerCase()))) return false;
      const caps = ws.filter((w) => !/^(?:de|da|do|das|dos|e)$/i.test(w));
      if (caps.length === 1 && upperShare(caps[0]) > 0.9 && caps[0].length > 3) return false; // an acronym
      return caps.every((w) => /^\p{Lu}/u.test(w));
    };
    const lead = usable.findIndex((b) => /^(?:recebid[oa]\s+por|received\s+by|autor[a]?|author)\s*:?$/i.test(b.text));
    // "Hinário Hinos Novos", not "Hinário cifrado e partiturado pelo Padrinho …"
    const strong = usable.find((b) => /^hin[áa]rio\s+\S/i.test(b.text) && !/:$/.test(b.text) && b.text.split(" ").length <= 6 &&
      !/\s(?:por|pelo|pela|by|para|von|für)\s/i.test(b.text));
    const candidates = usable.filter((b, k) => k !== lead && !label(b.text) && !/:$/.test(b.text) && !/^(?:recebid[oa]\s+por|received\s+by)/i.test(b.text));
    const authorBlock = lead >= 0 && usable[lead + 1] ? usable[lead + 1] : null;
    // the biggest block; a name only when nothing about as big is a title
    const bySize = candidates.filter((b) => b !== authorBlock).sort((a, b) => b.size - a.size);
    let titleBlock = strong ?? bySize[0];
    if (!strong && titleBlock && named(titleBlock.text)) titleBlock = bySize.find((b) => !named(b.text) && b.size >= 0.9 * titleBlock.size) ?? titleBlock;
    if (titleBlock) title = titleCase(titleBlock.text);
    // "Hinário" set right above the title, not bigger than it, belongs to it
    const above = titleBlock && usable[usable.indexOf(titleBlock) - 1];
    if (!strong && above && /^(?:hin[áa]rio|hinos)$/i.test(above.text) && above.size >= 0.6 * titleBlock.size && above.size <= 1.05 * titleBlock.size) {
      title = titleCase(`${above.text} ${titleBlock.text}`);
    }
    // "HINÁRIO" over a name and no other name: that person's hinário
    const lab = usable.find((b) => label(b.text) && !/:$/.test(b.text));
    const others = candidates.filter((b) => b !== titleBlock && named(b.text));
    if (!strong && titleBlock && named(titleBlock.text) && titleBlock.text.split(" ").length >= 2 && lab && !others.length) {
      title = titleCase(`${lab.text} ${titleBlock.text}`);
      author = upperShare(titleBlock.text) > 0.9 ? titleCase(titleBlock.text) : titleBlock.text;
    }
    // the author: named, before any list ("Hinários:"), the fullest name if it repeats
    let pick = authorBlock;
    if (!pick && !author) {
      const stop = usable.findIndex((b) => /:$/.test(b.text));
      const names = usable.filter((b, k) => b !== titleBlock && (stop < 0 || k < stop) && named(b.text));
      pick = names.sort((a, b) => b.text.split(" ").length - a.text.split(" ").length)[0] ?? null;
    }
    if (pick) author = upperShare(pick.text) > 0.9 ? titleCase(pick.text) : pick.text;
  }
  if (!title && docTitle) {
    // the document's own title, when it is a title and not a file name or a placeholder
    const t = docTitle.replace(/\.(?:pdf|docx?|docm|odt)$/i, "").replace(/_+/g, " ").replace(/\s+\d{4}$/, "").trim();
    if (t && !/^(?:microsoft|untitled|ohne titel|sem t[ií]tulo|documento?\b|hin[áa]?rio$)/i.test(t) && !/[-]\S*[-]|\d/.test(t) && letters(t) >= 3) title = titleCase(t);
  }
  return { title, recebidopor: author };
}

// words of a cover that belong to places and institutions, not to a person's name
const GENERIC_WORDS = new Set(["hinário", "hinario", "hinários", "hinos", "hino", "caderno", "igreja", "centro", "céu", "ceu", "homenagem", "ritual", "família", "familia",
  "edição", "edicao", "comunidade", "associação", "associacao", "sociedade", "fundação", "doutrina", "matriz", "patrono", "anos"]);

/**
 * What the review form asks about this PDF: only questions that came up, each with the
 * options and the one recommended. The answers go back into convert() as options:
 *   translations: "none" | "only" | "both"
 *   names:        "recebidopor" | "ofereceupara" | "ignore" (a plain name under a title)
 *   songAuthor:   "hinario" | "empty" (hinos without a name of their own)
 *   keep:         keys of left-out pieces to take in after all
 * A form sends `names` only when the reader picks against the recommendation: the
 * converter decides each name by itself otherwise (a name in parentheses is a dedication).
 */
function reviewQuestions({ translations, leftOut, stats, hinarioAuthor }) {
  const qs = [];
  if (translations) qs.push({ id: "translations", count: translations, recommended: "none", options: ["none", "only", "both"] });
  if (stats.plainNames.length) {
    const of = stats.plainNames.filter((n) => n.rule === "ofereceupara").length;
    qs.push({
      id: "names", count: stats.plainNames.length, titles: stats.plainNames.map((n) => n.title),
      examples: [...new Set(stats.plainNames.map((n) => n.name))],
      recommended: of >= stats.plainNames.length - of ? "ofereceupara" : "recebidopor", options: ["recebidopor", "ofereceupara", "ignore"],
    });
  }
  if (stats.noName.length) {
    qs.push({ id: "songAuthor", count: stats.noName.length, recommended: hinarioAuthor ? "hinario" : "empty", options: ["hinario", "empty"] });
  }
  if (leftOut.length) qs.push({ id: "keep", multiple: true, items: leftOut, recommended: [] });
  return qs;
}

/**
 * @param {object} ir   output of extract()
 * @param {object} [opts]
 * @returns {{ lvr: object, report: object }}
 */
export function convert(ir, opts = {}) {
  const regions = collectRegions(ir);
  const allLines = regions.flatMap((r) => r.lines);
  const body = median(allLines.flatMap((l) => Array(Math.max(1, Math.round(l.text.length / 8))).fill(l.size))) || 11;
  markBoilerplate(regions);
  classifyLines(regions, body);
  const { hinos, front } = segment(regions, body);
  if (opts.debug) opts.debug({ regions, hinos, front, body });
  const proposal = hinarioMeta(front, regions, body, ir.title);
  const hinario = { ...proposal };
  if (opts.hinarioTitle != null) hinario.title = opts.hinarioTitle;
  if (opts.hinarioAuthor != null) hinario.recebidopor = opts.hinarioAuthor;
  const songs = [];
  const report = { regions: regions.length, body, proposal, hinos: [], dropped: [] };
  // translations of the book's hinos are left out (see below)
  // a hino whose later columns or pages are in another language carries its translation
  // (columns side by side, or facing pages): that part becomes a song of its own
  const split = [];
  for (const h of hinos) {
    const parts = [];
    for (const e of h.lines) {
      const last = parts[parts.length - 1];
      if (last && last.region === e.region) last.lines.push(e);
      else parts.push({ region: e.region, lines: [e] });
    }
    const langOf = (p) => guessLanguage(p.lines.map((e) => e.line.text).join(" "));
    // a part may hold the end of the hino and the start of its translation: split it at
    // stanza gaps where the language changes
    for (let pi = 0; pi < parts.length; pi++) {
      const blocks = [];
      const pl = parts[pi].lines;
      const steps = pl.slice(1).map((e, k) => e.line.y - (pl[k].line.yLast ?? pl[k].line.y)).filter((d) => d > 0);
      const step = quantile(steps, 0.3) || pl[0].line.size * 1.2;
      for (const e of pl) {
        const last = blocks[blocks.length - 1];
        const prev = last?.lines[last.lines.length - 1];
        if (last && e.line.y - (prev.line.yLast ?? prev.line.y) < 1.45 * step) last.lines.push(e);
        else blocks.push({ region: parts[pi].region, lines: [e] });
      }
      const bl = blocks.map((b) => guessLanguageSure(b.lines.map((e) => e.line.text).join(" ")));
      const known = bl.filter(Boolean);
      if (new Set(known).size > 1) {
        const merged = [];
        blocks.forEach((b, k) => {
          const lg = bl[k] ?? merged[merged.length - 1]?.lang ?? null;
          const last = merged[merged.length - 1];
          if (last && last.lang === lg) last.lines.push(...b.lines);
          else merged.push({ region: b.region, lines: [...b.lines], lang: lg });
        });
        parts.splice(pi, 1, ...merged);
        pi += merged.length - 1;
      }
    }
    const own = parts.length ? langOf(parts[0]) : null;
    const mine = [], other = [];
    let otherLang = null;
    for (const p of parts) {
      const lg = langOf(p);
      if (own && lg && lg !== own) { other.push(...p.lines); otherLang = lg; }
      else mine.push(...p.lines);
    }
    const original = { ...h, lines: mine };
    split.push(original);
    if (other.length) {
      // the translation of this hino may have its own titled start already (facing pages:
      // EN 11, PT 11, EN continued, PT continued): the part goes on there
      const twin = split.find((x) => x !== split[split.length - 1] && x.hnumero === h.hnumero && !x.translationOf &&
        guessLanguage(x.lines.map((e) => e.line.text).join(" ")) === otherLang);
      if (twin) twin.lines.push(...other);
      else split.push({ ...h, lines: other, translationOf: original, startRegion: other[0].region, metaLines: [], metaChunks: [], tailNotes: [] });
    }
  }
  hinos.splice(0, hinos.length, ...split);
  const langs = hinos.map((h) => guessLanguage(h.lines.map((e) => e.line.text).join(" ")));
  // the book's language: of its numbered hinos (a translation is never numbered on its own)
  const count = new Map();
  const numberedOnes = hinos.some((h) => !h.translationOf && !h.unnumbered);
  hinos.forEach((h, k) => {
    if (!langs[k] || h.translationOf || (numberedOnes && h.unnumbered)) return;
    // hinos are Portuguese originals far more often than not: a tie goes to Portuguese
    count.set(langs[k], (count.get(langs[k]) ?? 0) + h.lines.length * (langs[k] === "pt" ? 1.2 : 1));
  });
  const main = [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  // a song in another language is a translation when its original is in the book: split
  // off a hino, or a song with the same number or title, or an unnumbered one set right
  // next to a hino of the same length. Translations are left out; a hino of its own in
  // another language stays
  const twinOf = (h, k) => {
    if (h.translationOf) return hinos.indexOf(h.translationOf);
    if (!main || !langs[k] || langs[k] === main) return -1;
    // (a prayer is no translation of the hino next to it; it is left out as a prayer)
    if (h.unnumbered && PRAYER_RE.test(foldPrayer(h.lines.slice(0, 2).map((e) => e.line.text).join(" ")))) return -1;
    return hinos.findIndex((m, j) => {
      if (j === k || m.translationOf || langs[j] !== main) return false;
      if (h.hnumero && h.hnumero !== "0" && m.hnumero === h.hnumero) return true;
      if (foldTitle(m.title) && foldTitle(m.title) === foldTitle(h.title)) return true;
      // (only for a song without a number of its own: one with a number is a hino of its own)
      return h.unnumbered && Math.abs(j - k) === 1 && Math.abs(m.lines.length - h.lines.length) <= 0.25 * Math.max(m.lines.length, h.lines.length);
    });
  };
  const twins = hinos.map(twinOf);
  const translated = new Set(twins.filter((j) => j >= 0));
  // the review form asks: no translations (the default), only them (in place of their
  // originals), or both
  const want = opts.translations ?? "none";
  const kept = hinos.filter((h, k) => {
    const isTranslation = twins[k] >= 0;
    if (isTranslation ? want !== "none" : !(want === "only" && translated.has(k))) return true;
    report.dropped.push({ title: h.title, lang: isTranslation ? `translation ${langs[k] ?? "?"}` : "original of a translation" });
    return false;
  });
  const translations = twins.filter((j) => j >= 0).length;
  // pieces left out that the reader may want after all (a prayer, a heading); the
  // review form names them, and `opts.keep` (their keys) brings them back
  const keep = new Set(opts.keep ?? []);
  const leftOut = [];
  const keyOf = (h) => `${h.startRegion}:${foldTitle(h.title)}`;
  const hinosOnly = kept.filter((h) => {
    // an unnumbered heading with nothing but headings under it has no lyrics
    // (lines in the heading's size count as headings too, unless the head says it is a
    // hino: its form or author next to it, and plain lyrics under a bold title)
    if (h.unnumbered && !h.imageTitle && h.lines.every((e) => e.line.styled && (upperShare(e.line.text) >= 0.85 ||
      (Math.abs(e.line.size - h.titleLine.size) < 1 && (!h.hinoHead || e.line.bold === h.titleLine.bold))))) {
      leftOut.push({ key: keyOf(h), title: h.title, reason: "no lyrics", page: regions[h.startRegion].page });
      if (keep.has(keyOf(h))) return true;
      report.dropped.push({ title: h.title, lang: "no lyrics" });
      return false;
    }
    // the prayers many hinários print (Pai Nosso, Ave Maria, Salve Rainha) are no hinos
    if (h.unnumbered && h.lines.length && PRAYER_RE.test(foldPrayer(h.lines.slice(0, 2).map((e) => e.line.text).join(" ")))) {
      leftOut.push({ key: keyOf(h), title: h.title, reason: "prayer", page: regions[h.startRegion].page });
      if (keep.has(keyOf(h))) return true;
      report.dropped.push({ title: h.title, lang: "prayer" });
      return false;
    }
    return true;
  });
  if (hinosOnly.length && hinosOnly.every((h) => h.unnumbered)) hinosOnly.forEach((h, k) => (h.hnumero = String(k + 1)));
  const phrasing = usesPhrasingHyphens(hinosOnly.flatMap((h) => h.lines.map((e) => e.line.text)));
  if (phrasing) for (const h of hinosOnly) for (const e of h.lines) e.line = { ...e.line, text: removePhrasingHyphens(e.line.text) };
  const stats = { plainNames: [], noName: [] };
  for (const h of hinosOnly) {
    const rows = buildWords(h, regions, body, /^mPDF\b/.test(ir.producer ?? ""));
    if (!rows.length) continue;
    const firstPageBars = rows.some((r) => !r.cont && r.r > 0);
    const red = reduceRepeats(rows);
    const words = finishRows(rows, firstPageBars, !!red.keepAll);
    const song = songMeta(h, hinario.recebidopor, opts, stats);
    song.words = words;
    songs.push(song);
    report.hinos.push({ hnumero: song.hnumero, title: song.title, page: regions[h.startRegion].page, reduced: red.reduced ? red.period : 0 });
  }
  report.questions = reviewQuestions({ translations, leftOut, stats, hinarioAuthor: hinario.recebidopor });
  // no capitals in titles and names, notation in lowercase
  for (const k of ["title", "recebidopor"]) if (hinario[k]) hinario[k] = capitalCase(hinario[k]);
  for (const song of songs) {
    for (const k of ["title", "recebidopor", "ofereceupara"]) if (song[k]) song[k] = capitalCase(song[k]);
    if (song.notation) song.notation = song.notation.toLowerCase().replace(/\s+/g, " ").trim();
  }
  return { lvr: { hinario, songs }, report };
}

void lineBand;
