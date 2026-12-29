/**
 * `<lvr-hino-editor>`: a WYSIWYG editor for the lyrics of one hino.
 *
 * The state is ONE flat `Line[]` (never `Stanza[]`, see
 * the header of core/lyrics.ts for why a gap is a real row), and
 * every change is a call into that module.
 *
 * Controlled: the host sets `lines`, the editor reports every change as
 * `lvr-lines-change` ({ lines, coalesce }) and expects the host to set them back —
 * which is what makes undo/redo a host concern. Setting the same array back is free.
 * `coalesce` is a key for folding consecutive keystrokes into one undo step.
 *
 * The toolbar is `position: sticky` at the bottom of the nearest scroll container, so
 * it follows the lyrics on a short hino and pins on a long one . Staying above an on-screen
 * keyboard is the host's job: it sizes that scroll container to the visible area and sets the `keyboard` attribute, which drops the
 * hint so the buttons take as little of the remaining space as possible.
 *
 * A selection across lines is the editor's own (`range`), since one `<input>` cannot
 * hold it: mouse drag, Shift+click, Shift+arrows and Cmd/Ctrl+A make it, `row__mark`
 * draws it, and typing, Enter, Backspace, paste, copy and cut act on it. Within one
 * line the input's native selection stays in charge. Touch keeps the native one only.
 */
import type { Line } from "../core/types.ts";
export type LinesChangeDetail = {
    lines: Line[];
    coalesce: string | null;
};
export declare class LvrHinoEditor extends HTMLElement {
    static observedAttributes: string[];
    private root;
    private rowsEl;
    private rows;
    private toolbar;
    private dialog;
    private dialogInput;
    private dialogTitle;
    private dialogOk;
    private dialogCancel;
    private notationFor;
    private _lines;
    private cursor;
    /** A selection spanning two rows or more; null while the input's own one applies. */
    private range;
    /** The column Shift+Up/Down aims for, kept across shorter rows and gaps. */
    private goalColumn;
    private pointerType;
    private measureCtx;
    private t;
    constructor();
    attributeChangedCallback(): void;
    private applyLang;
    get lines(): Line[];
    set lines(value: Line[]);
    /** Another hino: no row is selected until the user picks one. */
    resetCursor(): void;
    /** Puts the caret into the first line, or the first empty one when there is no text. */
    focusFirstLine(): void;
    private emit;
    /** A toolbar operation on the cursor row; focus and caret are left where they are. */
    private apply;
    /**
     * Bar +/− moves on to the next row, gap or line, so a run of lines is barred (or
     * unbarred) by pressing the same button again and again.
     */
    private stepBarAndMoveOn;
    private toggleGapAtCursor;
    private rowIndex;
    private onFocusIn;
    private onRowsClick;
    private onInput;
    /**
     * Enter and a multi-line paste: both are an insert containing newlines, and
     * `breakLine` never lets either leave two empty rows in a row.
     */
    private insertAt;
    private onPaste;
    private onCopy;
    private onBeforeInput;
    private onKeyDown;
    private setCursor;
    /**
     * Focus a row and place the caret. `offset: null` keeps the input's own caret (a
     * click); a number is clamped to the text.
     */
    private focusRow;
    private orderedRange;
    private nativeSelection;
    /** Where Shift plus `key` takes the moving end; `big` is Cmd/Ctrl. */
    private moveFocus;
    /** Selects from `anchor` to `focus`; within one row that is the input's own selection. */
    private select;
    private clearRange;
    private replaceSelection;
    /** The row and text offset under a point; above or below the rows clamps to their ends. */
    private posFromPoint;
    /**
     * A mouse press places the caret itself, so that a drag can leave its row: the
     * input's own drag selection would stop at its edge. A double or triple click is left
     * to the input (word, line); touch is never taken over.
     */
    private onMouseDown;
    private renderRange;
    private openNotation;
    private commitNotation;
    private closeNotation;
    private createRow;
    private render;
    private updateToolbar;
}
declare global {
    interface HTMLElementTagNameMap {
        "lvr-hino-editor": LvrHinoEditor;
    }
    interface HTMLElementEventMap {
        "lvr-lines-change": CustomEvent<LinesChangeDetail>;
    }
}
