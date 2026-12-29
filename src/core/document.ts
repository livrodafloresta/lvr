/**
 * An hinário as an immutable document: every change returns a new one, so undo is a stack
 * of snapshots, and unchanged hinos keep their identity.
 *
 * Nothing in a file gets lost: unknown keys on the root, on `hinario` and on a hino are
 * kept as `extra…` and written back after the known ones. Unknown line keys stay on the
 * line itself.
 */

import { linesToStanzas } from "./lyrics.ts";
import { readLvr, type LvrWarning } from "./parse.ts";
import { dealNumbers } from "./numbering.ts";
import { lineToLvr } from "./serialize.ts";
import type { Line, Stanza } from "./types.ts";

export type LvrHino = {
  /** Identity for lists and selection, unique in this session; never written. */
  key: string;
  /** Index in the file's `songs`, which warnings refer to; null for a new hino. */
  sourceIndex: number | null;
  hnumero: string;
  title: string;
  recebidopor: string;
  notation: string;
  ofereceupara: string;
  nossId: string | null;
  /** A placeholder: the hino belongs here but is not in the file. */
  missing: boolean;
  /** The hino has a title but no lyrics. Kept up to date by `setHinoLines`. */
  wm: boolean;
  stanzas: Stanza[];
  /**
   * The editor's rows (see `stanzasToLines`) once the lyrics were edited, else null.
   * They hold what stanzas cannot, such as an empty row at the end while typing.
   * Change them with `setHinoLines`, which updates `stanzas` too.
   */
  lines: Line[] | null;
  extra: Record<string, unknown>;
};

export type LvrDocument = {
  title: string;
  recebidopor: string;
  nossId: string | null;
  /**
   * Whether hinos carry the redundant `hinario1` / `numero1` copies (spec §3.2). Kept
   * as the file had them, and on for a new hinário because O Livro writes them.
   */
  redundantCopies: boolean;
  hinos: LvrHino[];
  extraHinario: Record<string, unknown>;
  extraRoot: Record<string, unknown>;
};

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
function newKey(): string {
  keySeq += 1;
  return `h${Date.now().toString(36)}${keySeq.toString(36)}`;
}

function extraOf(rec: unknown, known: Set<string>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (rec == null || typeof rec !== "object" || Array.isArray(rec)) return out;
  for (const [k, v] of Object.entries(rec as Record<string, unknown>)) {
    if (!known.has(k) && v !== undefined) out[k] = v;
  }
  return out;
}

/**
 * Reads the text of a `.lvr` file. Throws `LvrParseError` for a file that is no hinário
 * at all; anything it could repair or had to drop is in `warnings`.
 */
export function parseLvr(
  text: string,
  opts?: { maxBytes?: number }
): { document: LvrDocument; warnings: LvrWarning[] } {
  const parsed = readLvr(text, opts);
  // readLvr has already accepted the JSON; this second read only collects the keys it
  // has no field for.
  const raw = JSON.parse(text) as Record<string, unknown>;
  const rawSongs = raw.songs as unknown[];
  const redundantCopies = rawSongs.some(
    (s) => s != null && typeof s === "object" && ("hinario1" in s || "numero1" in s)
  );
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

export type HinoFields = Pick<
  LvrHino,
  "hnumero" | "title" | "recebidopor" | "notation" | "ofereceupara" | "missing"
>;

export function createHino(fields: Partial<HinoFields & Pick<LvrHino, "nossId" | "stanzas">> = {}): LvrHino {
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
export function createDocument(fields: Partial<Pick<LvrDocument, "title" | "recebidopor" | "hinos">> = {}): LvrDocument {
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

function hasText(stanzas: Stanza[]): boolean {
  return stanzas.some((stanza) => stanza.l.some((line) => line.t.trim().length > 0));
}

/** The object a `.lvr` file holds, with the keys in the order O Livro writes them. */
export function toLvrObject(document: LvrDocument): Record<string, unknown> {
  const songs = document.hinos.map((hino) => {
    const row: Record<string, unknown> = {
      hnumero: hino.hnumero,
      title: hino.title,
      recebidopor: hino.recebidopor,
    };
    if (document.redundantCopies) {
      row.hinario1 = document.title;
      row.numero1 = hino.hnumero;
    }
    if (hino.notation.trim()) row.notation = hino.notation.trim();
    row.words = hino.stanzas.map((stanza) => ({ l: stanza.l.map(lineToLvr) }));
    if (hino.nossId != null) row.noss_id = hino.nossId;
    if (hino.ofereceupara.trim()) row.ofereceupara = hino.ofereceupara.trim();
    if (hino.missing) row.missing = 1;
    if (hino.wm && !hino.missing) row.wm = 1;
    return { ...row, ...hino.extra };
  });

  const hinario: Record<string, unknown> = { title: document.title, recebidopor: document.recebidopor };
  if (document.nossId != null) hinario.noss_id = document.nossId;

  return {
    hinario: { ...hinario, ...document.extraHinario },
    songs,
    ...document.extraRoot,
  };
}

/** The text of a `.lvr` file: compact JSON, byte-identical to an export from O Livro. */
export function serializeLvr(document: LvrDocument): string {
  return JSON.stringify(toLvrObject(document));
}

export type DocumentProblem = "no_title" | "no_songs";

/** What would make `parseLvr` reject the written file. */
export function documentProblems(document: LvrDocument): DocumentProblem[] {
  const out: DocumentProblem[] = [];
  if (document.title.trim().length === 0) out.push("no_title");
  if (document.hinos.length === 0) out.push("no_songs");
  return out;
}

export function updateHinario(
  document: LvrDocument,
  patch: Partial<Pick<LvrDocument, "title" | "recebidopor">>
): LvrDocument {
  return { ...document, ...patch };
}

export function updateHino(document: LvrDocument, key: string, patch: Partial<HinoFields>): LvrDocument {
  return mapHino(document, key, (hino) => ({ ...hino, ...patch }));
}

/** Sets the lyrics from the editor's rows; `stanzas` and `wm` follow. */
export function setHinoLines(document: LvrDocument, key: string, lines: Line[]): LvrDocument {
  const stanzas = linesToStanzas(lines);
  return mapHino(document, key, (hino) => ({ ...hino, lines, stanzas, wm: !hasText(stanzas) }));
}

function mapHino(document: LvrDocument, key: string, fn: (hino: LvrHino) => LvrHino): LvrDocument {
  return { ...document, hinos: document.hinos.map((hino) => (hino.key === key ? fn(hino) : hino)) };
}

export function insertHino(document: LvrDocument, index: number, hino: LvrHino): LvrDocument {
  const hinos = document.hinos.slice();
  hinos.splice(Math.max(0, Math.min(index, hinos.length)), 0, hino);
  return { ...document, hinos };
}

export function removeHino(document: LvrDocument, key: string): LvrDocument {
  return { ...document, hinos: document.hinos.filter((hino) => hino.key !== key) };
}

/**
 * Moves a hino to another place. The numbers stay where they are, so the hinos in
 * between get new ones (see `dealNumbers`).
 */
export function moveHino(document: LvrDocument, key: string, to: number): LvrDocument {
  const hino = document.hinos.find((x) => x.key === key);
  if (hino == null) return document;
  const moved = insertHino(removeHino(document, key), to, hino);
  return { ...moved, hinos: dealNumbers(moved.hinos) };
}
