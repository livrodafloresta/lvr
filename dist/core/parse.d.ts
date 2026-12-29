/**
 * Reads the text of a `.lvr` file.
 *
 * File content is untrusted, so the input is treated as unknown throughout. `lnotation`
 * in the file becomes `ln` on a `Line` here; `lineToLvr` (serialize.ts) turns it back.
 *
 * Unknown fields are ignored or carried along, never treated as an error.
 */
import { type Stanza } from "./types.ts";
export type LvrWarningCode = "stanza_level_markers" | "bad_repeat_value" | "bad_split_depth" | "bad_line" | "missing_words" | "missing_hnumero" | "legacy_noss_key" | "duplicate_noss_id" | "duplicate_hnumero" | "empty_line" | "empty_title";
export type LvrWarning = {
    code: LvrWarningCode;
    /** Index into `songs`, or null for file-level warnings. */
    songIndex: number | null;
    detail?: string;
};
export type RawHino = {
    index: number;
    hnumero: string;
    title: string;
    recebidopor: string;
    ofereceupara: string | null;
    notation: string | null;
    nossId: string | null;
    missing: boolean;
    wm: boolean;
    stanzas: Stanza[];
};
export type RawLvr = {
    hinario: {
        title: string;
        recebidopor: string;
        nossId: string | null;
    };
    songs: RawHino[];
    warnings: LvrWarning[];
};
export type LvrParseErrorCode = "not_json" | "bad_root" | "no_hinario_title" | "no_songs" | "too_large";
export declare class LvrParseError extends Error {
    code: LvrParseErrorCode;
    constructor(code: LvrParseErrorCode, message: string);
}
export declare function readLvr(jsonText: string, opts?: {
    maxBytes?: number;
}): RawLvr;
