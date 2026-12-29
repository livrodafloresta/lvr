/**
 * Pure structure operations for a WYSIWYG lyrics editor.
 *
 * The editor works on ONE FLAT `Line[]`, not on `Stanza[]`. A row whose text is empty
 * is a GAP — and a gap is a real, selectable row, so Bar and Split apply to it like to
 * any other line. That is what makes "a repetition runs across the gap" expressible.
 *
 * With one refinement, `blankRows`: an empty row with no content above it, or none
 * below it, is not a gap but a blank to type into. Only interior ones are gaps.
 *
 * How a gap maps back onto the data (`stanzasToLines` / `linesToStanzas`):
 *
 *   gap without `p`            -> stanza break        bar always ends here
 *   gap with    `p`            -> `p: true` on the following line, same stanza
 *   gap `r`                    -> the bar level that runs across it
 *
 * That mapping is the one the hinários we know (4 300 hinos) use: 15 502 stanza breaks, 315 `p`
 * lines — 67 of them carrying a bar — and NOT a single empty line inside a stanza.
 * Deriving the gap kind from the bar alone would have turned the 248 bar-less `p`
 * lines into stanza breaks, which is why the `p` flag on the gap row is kept
 * independently of `r`.
 *
 * Every function returns a new array; nothing is mutated in place.
 */
import type { Line, Stanza } from "./types.ts";
/**
 * A row with no text is a gap, never content. The hinários we know have no empty content lines —
 * and none that are whitespace only either, which is why this does NOT trim: a line
 * holding just a space is something the user typed, and it has to survive the save.
 */
export declare function isGap(line: Line | undefined): boolean;
/**
 * Which empty rows the editor shows as a blank to type into rather than as a GAP.
 *
 * A gap only means anything BETWEEN two content lines: `linesToStanzas` drops a
 * leading or trailing one and `stanzasToLines` never produces one. So an empty row
 * with nothing above it, or nothing below it, is not a stanza break — it is the blank
 * the user is meant to write in. Without this an empty hino would be a single hairline
 * with no text input anywhere, and `ensureEditable`'s starter rows would read as
 * stanza breaks.
 */
export declare function blankRows(lines: Line[]): boolean[];
/** Single-row form of `blankRows`, for the operations that only look at the cursor. */
export declare function isEditableBlank(lines: Line[], index: number): boolean;
export declare function cloneLines(lines: Line[]): Line[];
export declare function lineLevel(line: Line | undefined): number;
/** `Stanza[]` (storage) -> flat rows (editor). */
export declare function stanzasToLines(stanzas: Stanza[]): Line[];
/** Flat rows (editor) -> `Stanza[]` (storage). Inverse of `stanzasToLines`. */
export declare function linesToStanzas(lines: Line[]): Stanza[];
/**
 * An editor never shows "nothing": an empty song starts as three blank rows. Three
 * rather than one so the field reads as somewhere to write, not as a stray line — and
 * blanks rather than gaps, see `blankRows`. They cost nothing on save: `linesToStanzas`
 * drops every one the user leaves untouched.
 */
export declare function ensureEditable(lines: Line[]): Line[];
/**
 * Max bar level per BLOCK, for the bar column alignment — a block is a stanza as rendered, i.e. the rows between two stanza-break gaps. A `p` gap does not
 * start a new block.
 */
export declare function blockMaxLevels(lines: Line[]): number[];
/**
 * The highest bar level this row may carry. A gap may take any level one of its
 * neighbours has: raising it carries the bar across, and `changeBar` gives the other
 * neighbour the same level, so the run never ends as a stray stub inside the gap.
 */
export declare function barCap(lines: Line[], index: number): number;
/** How many bars currently break after this line, innermost first. */
export declare function splitDepthOf(line: Line | undefined): number;
/**
 * The shallowest split depth that changes anything on this line.
 *
 * `s` breaks levels (r - depth + 1)…r, but a level only shows a break if it actually
 * continues into the next row. On a line with r=2 above a line with r=1, level 2 ends
 * by itself — depth 1 is invisible and only depth 2 (which also breaks level 1) does
 * something. Returns 0 when nothing can be broken at all.
 */
export declare function minMeaningfulSplitDepth(lines: Line[], index: number): number;
/** Whether one more bar can be broken here. */
export declare function canSplitMore(lines: Line[], index: number): boolean;
export declare function canSplitLess(lines: Line[], index: number): boolean;
/**
 * Bar +/−: `r` cycles 0 → 1 → 2 → 3, clamped at both ends.
 *
 * Bar + on a gap carries the bar across it: a neighbour below the new level is raised
 * to it, whichever side that is. Without that, a gap next to one barred line could
 * only be bridged after barring the other line by hand first. Bar − touches the gap
 * alone; the run then simply ends at it.
 */
export declare function changeBar(lines: Line[], index: number, delta: 1 | -1): Line[];
/**
 * Split +/−: one more or one fewer bar breaks after this line, counted from the
 * innermost. Depth 1 is written as plain `s: true` so existing files round-trip
 * unchanged; only a deeper split adds `sdepth`.
 */
export declare function changeSplit(lines: Line[], index: number, delta: 1 | -1): Line[];
export declare function setNotation(lines: Line[], index: number, value: string): Line[];
/**
 * "Empty line" toggles: on a gap it removes it, anywhere else it inserts one below.
 * Returns the row the cursor should sit on afterwards.
 *
 * A blank is "anywhere else": it is not a gap the user could remove, so the press adds
 * a row — which is what the toolbar shows, since the button is not lit on a blank.
 */
export declare function toggleGap(lines: Line[], index: number): {
    lines: Line[];
    cursor: number;
};
/**
 * Where the caret belongs after `insertText`: on the last row it produced, right after
 * what was inserted and before the tail the old line kept. A plain Enter gives an
 * offset of 0 — the whole remainder moved down — a multi-line paste gives the end of
 * its last chunk.
 *
 * `selectionEnd` is the caret from BEFORE the change, which is all some hosts know (React
 * Native hands over the finished value, not the edit that produced it).
 */
export declare function caretAfterInsert(previousText: string, selectionEnd: number, text: string): {
    row: number;
    offset: number;
};
/** Enter and a multi-line paste both arrive as a value containing newlines. */
export declare function insertText(lines: Line[], index: number, text: string): Line[];
/**
 * Enter, or a multi-line paste: the rows afterwards and where the caret goes.
 *
 * Never two empty rows in a row. Between two lines they would show two gaps where the
 * file gets one stanza break (`linesToStanzas` folds them), so an Enter that would add
 * a second one adds no row: at the end of a line it moves onto the empty row already
 * below, at the start of a line or on an empty row it does nothing. A run of blank
 * lines inside a paste folds to one the same way.
 *
 * The exception is the end of the hino. An empty row there is a blank to type into,
 * and Enter on it leaves it behind as the stanza break-to-be and moves on — Enter
 * twice, then type, is how a new stanza starts.
 *
 * Returns a new array even when nothing changed: the input already holds the newline,
 * and the host has to re-render to take it out again and place the caret.
 */
export declare function breakLine(lines: Line[], index: number, text: string, selectionEnd: number): {
    lines: Line[];
    cursor: number;
    offset: number;
};
export declare function setLineText(lines: Line[], index: number, text: string): Line[];
/**
 * Backspace at offset 0. On a gap above the line this removes the gap — the natural
 * inverse of "Empty line". Otherwise the line joins the previous one.
 */
export declare function mergeWithPrevious(lines: Line[], index: number): {
    lines: Line[];
    cursor: number;
    offset: number;
} | null;
