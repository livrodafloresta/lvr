/**
 * An hinário as an immutable document: every change returns a new one, so undo is a stack
 * of snapshots, and unchanged hinos keep their identity.
 *
 * Nothing in a file gets lost: unknown keys on the root, on `hinario` and on a hino are
 * kept as `extra…` and written back after the known ones. Unknown line keys stay on the
 * line itself.
 */
import { linesToStanzas } from "./lyrics.js";
import { readLvr } from "./parse.js";
import { dealNumbers } from "./numbering.js";
import { lineToLvr } from "./serialize.js";
const KNOWN_ROOT = new Set(["hinario", "songs"]);
const KNOWN_HINARIO = new Set(["title", "recebidopor", "noss_id", "nossairmandade", "nssairmandade", "nid"]);
const KNOWN_SONG = new Set([
    "hnumero",
    "title",
    "recebidopor",
    "hinario1",
    "numero1",
    "notation",
    "words",
    "noss_id",
    "nossairmandade",
    "nssairmandade",
    "nid",
    "ofereceupara",
    "missing",
    "wm",
]);
let keySeq = 0;
function newKey() {
    keySeq += 1;
    return `h${Date.now().toString(36)}${keySeq.toString(36)}`;
}
function extraOf(rec, known) {
    const out = {};
    if (rec == null || typeof rec !== "object" || Array.isArray(rec))
        return out;
    for (const [k, v] of Object.entries(rec)) {
        if (!known.has(k) && v !== undefined)
            out[k] = v;
    }
    return out;
}
/**
 * Reads the text of a `.lvr` file. Throws `LvrParseError` for a file that is no hinário
 * at all; anything it could repair or had to drop is in `warnings`.
 */
export function parseLvr(text, opts) {
    const parsed = readLvr(text, opts);
    // readLvr has already accepted the JSON; this second read only collects the keys it
    // has no field for.
    const raw = JSON.parse(text);
    const rawSongs = raw.songs;
    const redundantCopies = rawSongs.some((s) => s != null && typeof s === "object" && ("hinario1" in s || "numero1" in s));
    return {
        document: {
            ...parsed.hinario,
            redundantCopies,
            hinos: parsed.songs.map(({ index, notation, ofereceupara, ...song }) => ({
                ...song,
                key: newKey(),
                sourceIndex: index,
                notation: notation ?? "",
                ofereceupara: ofereceupara ?? "",
                lines: null,
                extra: extraOf(rawSongs[index], KNOWN_SONG),
            })),
            extraHinario: extraOf(raw.hinario, KNOWN_HINARIO),
            extraRoot: extraOf(raw, KNOWN_ROOT),
        },
        warnings: parsed.warnings,
    };
}
export function createHino(fields = {}) {
    const stanzas = fields.stanzas ?? [];
    return {
        hnumero: "",
        title: "",
        recebidopor: "",
        notation: "",
        ofereceupara: "",
        nossId: null,
        missing: false,
        ...fields,
        key: newKey(),
        sourceIndex: null,
        wm: !fields.missing && !hasText(stanzas),
        stanzas,
        lines: null,
        extra: {},
    };
}
/** A new hinário without hinos. */
export function createDocument(fields = {}) {
    return {
        title: "",
        recebidopor: "",
        hinos: [],
        ...fields,
        nossId: null,
        redundantCopies: true,
        extraHinario: {},
        extraRoot: {},
    };
}
function hasText(stanzas) {
    return stanzas.some((stanza) => stanza.l.some((line) => line.t.trim().length > 0));
}
/** The object a `.lvr` file holds, with the keys in the order O Livro writes them. */
export function toLvrObject(document) {
    const songs = document.hinos.map((hino) => {
        const row = {
            hnumero: hino.hnumero,
            title: hino.title,
            recebidopor: hino.recebidopor,
        };
        if (document.redundantCopies) {
            row.hinario1 = document.title;
            row.numero1 = hino.hnumero;
        }
        if (hino.notation.trim())
            row.notation = hino.notation.trim();
        row.words = hino.stanzas.map((stanza) => ({ l: stanza.l.map(lineToLvr) }));
        if (hino.nossId != null)
            row.noss_id = hino.nossId;
        if (hino.ofereceupara.trim())
            row.ofereceupara = hino.ofereceupara.trim();
        if (hino.missing)
            row.missing = 1;
        if (hino.wm && !hino.missing)
            row.wm = 1;
        return { ...row, ...hino.extra };
    });
    const hinario = { title: document.title, recebidopor: document.recebidopor };
    if (document.nossId != null)
        hinario.noss_id = document.nossId;
    return {
        hinario: { ...hinario, ...document.extraHinario },
        songs,
        ...document.extraRoot,
    };
}
/** The text of a `.lvr` file: compact JSON, byte-identical to an export from O Livro. */
export function serializeLvr(document) {
    return JSON.stringify(toLvrObject(document));
}
/** What would make `parseLvr` reject the written file. */
export function documentProblems(document) {
    const out = [];
    if (document.title.trim().length === 0)
        out.push("no_title");
    if (document.hinos.length === 0)
        out.push("no_songs");
    return out;
}
export function updateHinario(document, patch) {
    return { ...document, ...patch };
}
export function updateHino(document, key, patch) {
    return mapHino(document, key, (hino) => ({ ...hino, ...patch }));
}
/** Sets the lyrics from the editor's rows; `stanzas` and `wm` follow. */
export function setHinoLines(document, key, lines) {
    const stanzas = linesToStanzas(lines);
    return mapHino(document, key, (hino) => ({ ...hino, lines, stanzas, wm: !hasText(stanzas) }));
}
function mapHino(document, key, fn) {
    return { ...document, hinos: document.hinos.map((hino) => (hino.key === key ? fn(hino) : hino)) };
}
export function insertHino(document, index, hino) {
    const hinos = document.hinos.slice();
    hinos.splice(Math.max(0, Math.min(index, hinos.length)), 0, hino);
    return { ...document, hinos };
}
export function removeHino(document, key) {
    return { ...document, hinos: document.hinos.filter((hino) => hino.key !== key) };
}
/**
 * Moves a hino to another place. The numbers stay where they are, so the hinos in
 * between get new ones (see `dealNumbers`).
 */
export function moveHino(document, key, to) {
    const hino = document.hinos.find((x) => x.key === key);
    if (hino == null)
        return document;
    const moved = insertHino(removeHino(document, key), to, hino);
    return { ...moved, hinos: dealNumbers(moved.hinos) };
}
