/**
 * Reads the text of a `.lvr` file.
 *
 * File content is untrusted, so the input is treated as unknown throughout. `lnotation`
 * in the file becomes `ln` on a `Line` here; `lineToLvr` (serialize.ts) turns it back.
 *
 * Unknown fields are ignored or carried along, never treated as an error.
 */
import { KNOWN_LINE_FIELDS } from "./types.js";
export class LvrParseError extends Error {
    constructor(code, message) {
        super(message);
        Object.defineProperty(this, "code", {
            enumerable: true,
            configurable: true,
            writable: true,
            value: void 0
        });
        this.name = "LvrParseError";
        this.code = code;
    }
}
/** `O_Cruzeiro.lvr` is 95 KB; 8 MB is far beyond any legitimate hinário. */
const DEFAULT_MAX_BYTES = 8 * 1024 * 1024;
const STANZA_MARKER_KEYS = ["r", "s", "p", "lnotation"];
function asRecord(value) {
    return value != null && typeof value === "object" && !Array.isArray(value)
        ? value
        : null;
}
function asTrimmedString(value) {
    if (typeof value === "string")
        return value.trim();
    if (typeof value === "number" && Number.isFinite(value))
        return String(value);
    return "";
}
function asOptionalString(value) {
    const text = asTrimmedString(value);
    return text.length > 0 ? text : null;
}
function normalizeRepeat(value, warnings, songIndex) {
    if (value == null)
        return undefined;
    const text = typeof value === "number" ? String(value) : typeof value === "string" ? value.trim() : null;
    if (text == null) {
        warnings.push({ code: "bad_repeat_value", songIndex, detail: String(value) });
        return undefined;
    }
    if (text === "1" || text === "2" || text === "3")
        return text;
    if (text.length > 0)
        warnings.push({ code: "bad_repeat_value", songIndex, detail: text });
    return undefined;
}
function parseLine(raw, warnings, songIndex) {
    const rec = asRecord(raw);
    if (rec == null) {
        warnings.push({ code: "bad_line", songIndex });
        return null;
    }
    if (typeof rec.t !== "string") {
        warnings.push({ code: "bad_line", songIndex, detail: JSON.stringify(rec).slice(0, 80) });
        return null;
    }
    // A text-less line survives parseLine and is re-encoded in `parseWords`; the storage
    // model has no place for it (see `normalizeBlankLines`).
    const line = { t: rec.t };
    const r = normalizeRepeat(rec.r, warnings, songIndex);
    if (r != null)
        line.r = r;
    const ln = asOptionalString(rec.lnotation);
    if (ln != null)
        line.ln = ln;
    if (rec.s === true || rec.s === 1 || rec.s === "1")
        line.s = true;
    if (rec.p === true || rec.p === 1 || rec.p === "1")
        line.p = true;
    // sdepth: how many bars break, innermost first. Only meaningful with `s`, and never
    // deeper than the line has bars. Anything else is dropped with a warning.
    if (line.s === true && rec.sdepth != null) {
        const depth = typeof rec.sdepth === "number"
            ? rec.sdepth
            : typeof rec.sdepth === "string"
                ? Number(rec.sdepth.trim())
                : NaN;
        const level = r != null ? parseInt(r, 10) : 0;
        if (Number.isFinite(depth) && Number.isInteger(depth) && depth >= 1 && depth <= level) {
            // Depth 1 is the default; storing it would only add noise to the round trip.
            if (depth > 1)
                line.sdepth = depth;
        }
        else {
            warnings.push({ code: "bad_split_depth", songIndex, detail: String(rec.sdepth) });
        }
    }
    // Everything this library does not know rides along untouched, so a file written by a
    // newer version survives being read and written again here.
    const known = new Set([...KNOWN_LINE_FIELDS, "lnotation"]);
    for (const [key, value] of Object.entries(rec)) {
        if (known.has(key))
            continue;
        line[key] = value;
    }
    return line;
}
function isBlank(line) {
    return line.t.trim().length === 0;
}
function hasBar(line) {
    return line.r === "1" || line.r === "2" || line.r === "3";
}
/**
 * Re-encodes `{"t": ""}` rows, which the format does not have.
 *
 * Spec §5 allows exactly two ways to write a blank: a new stanza, or `p: true` on the
 * line after it when a bar runs across the gap. A line object for the blank itself is
 * neither — the hinários we know hold 0 of them in 78 512 lines, and `linesToStanzas` in the
 * editor normalises them away. Without this the illegal row would render as a gap that no
 * split or stanza break explains, and be written straight back out.
 *
 * Keeping the blank inside the stanza needs a reason — an explicit `p`, or a bar on the
 * blank row itself. Otherwise the gap ends the stanza, which is what the spec's default
 * case says and what a bar-less gap means anyway.
 */
function normalizeBlankLines(lines) {
    if (!lines.some(isBlank))
        return [{ l: lines }];
    const stanzas = [];
    let current = [];
    let pendingParagraph = false;
    for (const line of lines) {
        if (isBlank(line)) {
            // A blank before any text has no stanza to end and no line to mark.
            if (current.length === 0)
                continue;
            if (line.p === true || hasBar(line))
                pendingParagraph = true;
            else {
                stanzas.push({ l: current });
                current = [];
                pendingParagraph = false;
            }
            continue;
        }
        // An existing `p` is never removed here — only added, so a file that already used
        // the sanctioned encoding passes through untouched.
        current.push(pendingParagraph ? { ...line, p: true } : line);
        pendingParagraph = false;
    }
    if (current.length > 0)
        stanzas.push({ l: current });
    return stanzas;
}
function parseWords(raw, warnings, songIndex) {
    if (!Array.isArray(raw))
        return [];
    const out = [];
    for (const rawStanza of raw) {
        const rec = asRecord(rawStanza);
        if (rec == null)
            continue;
        // Spec §3.3 names this as the typical authoring mistake: markers belong on the
        // line objects. Discard them and warn.
        const strayKeys = STANZA_MARKER_KEYS.filter((k) => rec[k] != null);
        if (strayKeys.length > 0) {
            warnings.push({ code: "stanza_level_markers", songIndex, detail: strayKeys.join(", ") });
        }
        const lines = [];
        for (const rawLine of Array.isArray(rec.l) ? rec.l : []) {
            const line = parseLine(rawLine, warnings, songIndex);
            if (line != null)
                lines.push(line);
        }
        const blanks = lines.filter(isBlank).length;
        if (blanks > 0) {
            warnings.push({ code: "empty_line", songIndex, detail: String(blanks) });
        }
        for (const stanza of normalizeBlankLines(lines))
            out.push(stanza);
    }
    return out;
}
function hasAnyText(stanzas) {
    for (const stanza of stanzas) {
        for (const line of stanza.l) {
            if (line.t.trim().length > 0)
                return true;
        }
    }
    return false;
}
export function readLvr(jsonText, opts) {
    const maxBytes = opts?.maxBytes ?? DEFAULT_MAX_BYTES;
    if (jsonText.length > maxBytes) {
        throw new LvrParseError("too_large", `File is larger than ${Math.round(maxBytes / 1024)} KB.`);
    }
    let raw;
    try {
        raw = JSON.parse(jsonText);
    }
    catch {
        throw new LvrParseError("not_json", "File is not valid JSON.");
    }
    const root = asRecord(raw);
    if (root == null)
        throw new LvrParseError("bad_root", "Root is not an object.");
    const warnings = [];
    const hinarioRec = asRecord(root.hinario);
    if (hinarioRec == null)
        throw new LvrParseError("no_hinario_title", "Missing `hinario` object.");
    const hinarioTitle = asTrimmedString(hinarioRec.title);
    if (hinarioTitle.length === 0) {
        throw new LvrParseError("no_hinario_title", "Missing `hinario.title`.");
    }
    const rawSongs = root.songs;
    if (!Array.isArray(rawSongs) || rawSongs.length === 0) {
        throw new LvrParseError("no_songs", "Missing or empty `songs` array.");
    }
    const hinarioNossId = readNossId(hinarioRec, warnings, null);
    const songs = [];
    const seenNossIds = new Set();
    const seenHnumeros = new Set();
    for (let index = 0; index < rawSongs.length; index += 1) {
        const rec = asRecord(rawSongs[index]);
        if (rec == null) {
            warnings.push({ code: "bad_line", songIndex: index, detail: "song is not an object" });
            continue;
        }
        let hnumero = asTrimmedString(rec.hnumero);
        if (hnumero.length === 0) {
            hnumero = String(index + 1);
            warnings.push({ code: "missing_hnumero", songIndex: index });
        }
        const title = typeof rec.title === "string" ? rec.title.trim() : "";
        // Hinos without a title exist in print: not fatal.
        if (title.length === 0)
            warnings.push({ code: "empty_title", songIndex: index });
        const stanzas = parseWords(rec.words, warnings, index);
        const isMissing = rec.missing === 1 || rec.missing === "1";
        // A `missing` placeholder has no words by definition — deriving "title but no
        // lyrics" there would be wrong, and it is what makes export -> parse -> export
        // byte-stable for the 7 hinários that carry placeholders.
        const wordsMissing = !isMissing && !hasAnyText(stanzas);
        if (wordsMissing && rec.wm !== 1 && rec.wm !== "1") {
            warnings.push({ code: "missing_words", songIndex: index });
        }
        const nossId = readNossId(rec, warnings, index);
        if (nossId != null) {
            if (seenNossIds.has(nossId)) {
                warnings.push({ code: "duplicate_noss_id", songIndex: index, detail: nossId });
            }
            seenNossIds.add(nossId);
        }
        if (seenHnumeros.has(hnumero)) {
            warnings.push({ code: "duplicate_hnumero", songIndex: index, detail: hnumero });
        }
        seenHnumeros.add(hnumero);
        songs.push({
            index,
            hnumero,
            title,
            recebidopor: asTrimmedString(rec.recebidopor),
            ofereceupara: asOptionalString(rec.ofereceupara),
            notation: asOptionalString(rec.notation),
            nossId,
            missing: isMissing,
            wm: rec.wm === 1 || rec.wm === "1" || wordsMissing,
            stanzas,
        });
    }
    if (songs.length === 0)
        throw new LvrParseError("no_songs", "No readable songs in file.");
    return {
        hinario: {
            title: hinarioTitle,
            recebidopor: asTrimmedString(hinarioRec.recebidopor),
            nossId: hinarioNossId,
        },
        songs,
        warnings,
    };
}
/** Accepts `noss_id` plus the two aliases seen in the wild; warns on the aliases. */
function readNossId(rec, warnings, songIndex) {
    const direct = normalizeNossId(rec.noss_id);
    if (direct != null)
        return direct;
    for (const alias of ["nossairmandade", "nssairmandade", "nid"]) {
        const value = normalizeNossId(rec[alias]);
        if (value != null) {
            warnings.push({ code: "legacy_noss_key", songIndex, detail: alias });
            return value;
        }
    }
    return null;
}
function normalizeNossId(value) {
    if (value == null)
        return null;
    const text = String(value).trim();
    return text.length > 0 ? text : null;
}
