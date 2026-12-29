/**
 * An hinário as an immutable document: every change returns a new one, so undo is a stack
 * of snapshots, and unchanged hinos keep their identity.
 *
 * Nothing in a file gets lost: unknown keys on the root, on `hinario` and on a hino are
 * kept as `extra…` and written back after the known ones. Unknown line keys stay on the
 * line itself.
 */
import { type LvrWarning } from "./parse.ts";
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
/**
 * Reads the text of a `.lvr` file. Throws `LvrParseError` for a file that is no hinário
 * at all; anything it could repair or had to drop is in `warnings`.
 */
export declare function parseLvr(text: string, opts?: {
    maxBytes?: number;
}): {
    document: LvrDocument;
    warnings: LvrWarning[];
};
export type HinoFields = Pick<LvrHino, "hnumero" | "title" | "recebidopor" | "notation" | "ofereceupara" | "missing">;
export declare function createHino(fields?: Partial<HinoFields & Pick<LvrHino, "nossId" | "stanzas">>): LvrHino;
/** A new hinário without hinos. */
export declare function createDocument(fields?: Partial<Pick<LvrDocument, "title" | "recebidopor" | "hinos">>): LvrDocument;
/** The object a `.lvr` file holds, with the keys in the order O Livro writes them. */
export declare function toLvrObject(document: LvrDocument): Record<string, unknown>;
/** The text of a `.lvr` file: compact JSON, byte-identical to an export from O Livro. */
export declare function serializeLvr(document: LvrDocument): string;
export type DocumentProblem = "no_title" | "no_songs";
/** What would make `parseLvr` reject the written file. */
export declare function documentProblems(document: LvrDocument): DocumentProblem[];
export declare function updateHinario(document: LvrDocument, patch: Partial<Pick<LvrDocument, "title" | "recebidopor">>): LvrDocument;
export declare function updateHino(document: LvrDocument, key: string, patch: Partial<HinoFields>): LvrDocument;
/** Sets the lyrics from the editor's rows; `stanzas` and `wm` follow. */
export declare function setHinoLines(document: LvrDocument, key: string, lines: Line[]): LvrDocument;
export declare function insertHino(document: LvrDocument, index: number, hino: LvrHino): LvrDocument;
export declare function removeHino(document: LvrDocument, key: string): LvrDocument;
/**
 * Moves a hino to another place. The numbers stay where they are, so the hinos in
 * between get new ones (see `dealNumbers`).
 */
export declare function moveHino(document: LvrDocument, key: string, to: number): LvrDocument;
