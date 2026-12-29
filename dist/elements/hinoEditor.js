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
import { barCap, blankRows, blockMaxLevels, canSplitLess, canSplitMore, breakLine, changeBar, changeSplit, isGap, lineLevel, mergeWithPrevious, setLineText, setNotation, toggleGap, } from "../core/lyrics.js";
import { computeRepeatBarSegments } from "../core/repeatBars.js";
import { adoptStyles, h, icon, ICONS, NO_AUTOFILL } from "./dom.js";
import { translator } from "./i18n.js";
import css from "./hinoEditorStyles.js";
const BAR_OPTIONS = {
    lineHeight: 1,
    paragraphGap: 0,
    overhangTopPortion: 0,
    overhangBottomPortion: 0,
    connectorPx: 1,
};
/**
 * Pasted text as lines. A line holding only whitespace is a gap: text copied from a web
 * page or a PDF often carries a space or an NBSP on its blank lines, which would
 * otherwise become an invisible content line and swallow the stanza break. Word's soft
 * break (\v) and the Unicode line/paragraph separators break a line too.
 */
function normalizePaste(text) {
    return text
        .split(/\r\n|\r|\n|\u2028|\u2029|\v|\f/)
        .map((line) => (line.trim() === "" ? "" : line))
        .join("\n")
        .replace(/\n+$/, ""); // a trailing newline from a copied block would only add an empty row
}
/**
 * Replaces the text from `start` to `end` (start <= end) with `text`. The rows in
 * between go; the first row keeps its bar, split and notation, like `mergeWithPrevious`.
 * A newline in `text` goes through `breakLine`, so no two empty rows end up in a row.
 */
function replaceRange(lines, start, end, text) {
    const first = lines[start.row];
    const head = first.t.slice(0, start.offset);
    const tail = lines[end.row].t.slice(end.offset);
    const next = [...lines.slice(0, start.row), { ...first, t: head + tail }, ...lines.slice(end.row + 1)];
    if (/\n/.test(text))
        return breakLine(next, start.row, head + text + tail, head.length);
    const at = start.row;
    next[at] = { ...next[at], t: head + text + tail };
    if (next[at].t === "" && isGap(next[at - 1])) {
        next.splice(at, 1);
        return { lines: next, cursor: at - 1, offset: 0 };
    }
    if (next[at].t === "" && isGap(next[at + 1])) {
        next.splice(at, 1);
        return { lines: next, cursor: at, offset: 0 };
    }
    return { lines: next, cursor: at, offset: head.length + text.length };
}
export class LvrHinoEditor extends HTMLElement {
    constructor() {
        super();
        Object.defineProperty(this, "root", {
            enumerable: true,
            configurable: true,
            writable: true,
            value: void 0
        });
        Object.defineProperty(this, "rowsEl", {
            enumerable: true,
            configurable: true,
            writable: true,
            value: void 0
        });
        Object.defineProperty(this, "rows", {
            enumerable: true,
            configurable: true,
            writable: true,
            value: []
        });
        Object.defineProperty(this, "toolbar", {
            enumerable: true,
            configurable: true,
            writable: true,
            value: void 0
        });
        Object.defineProperty(this, "dialog", {
            enumerable: true,
            configurable: true,
            writable: true,
            value: void 0
        });
        Object.defineProperty(this, "dialogInput", {
            enumerable: true,
            configurable: true,
            writable: true,
            value: void 0
        });
        Object.defineProperty(this, "dialogTitle", {
            enumerable: true,
            configurable: true,
            writable: true,
            value: void 0
        });
        Object.defineProperty(this, "dialogOk", {
            enumerable: true,
            configurable: true,
            writable: true,
            value: void 0
        });
        Object.defineProperty(this, "dialogCancel", {
            enumerable: true,
            configurable: true,
            writable: true,
            value: void 0
        });
        Object.defineProperty(this, "notationFor", {
            enumerable: true,
            configurable: true,
            writable: true,
            value: null
        });
        Object.defineProperty(this, "_lines", {
            enumerable: true,
            configurable: true,
            writable: true,
            value: [{ t: "" }, { t: "" }, { t: "" }]
        });
        Object.defineProperty(this, "cursor", {
            enumerable: true,
            configurable: true,
            writable: true,
            value: null
        });
        /** A selection spanning two rows or more; null while the input's own one applies. */
        Object.defineProperty(this, "range", {
            enumerable: true,
            configurable: true,
            writable: true,
            value: null
        });
        /** The column Shift+Up/Down aims for, kept across shorter rows and gaps. */
        Object.defineProperty(this, "goalColumn", {
            enumerable: true,
            configurable: true,
            writable: true,
            value: null
        });
        Object.defineProperty(this, "pointerType", {
            enumerable: true,
            configurable: true,
            writable: true,
            value: ""
        });
        Object.defineProperty(this, "measureCtx", {
            enumerable: true,
            configurable: true,
            writable: true,
            value: null
        });
        Object.defineProperty(this, "t", {
            enumerable: true,
            configurable: true,
            writable: true,
            value: translator("en")
        });
        this.root = this.attachShadow({ mode: "open", delegatesFocus: false });
        adoptStyles(this.root, css);
        this.rowsEl = h("div", { class: "rows", part: "rows" });
        this.rowsEl.addEventListener("input", (e) => this.onInput(e));
        this.rowsEl.addEventListener("keydown", (e) => this.onKeyDown(e));
        this.rowsEl.addEventListener("paste", (e) => this.onPaste(e));
        this.rowsEl.addEventListener("focusin", (e) => this.onFocusIn(e));
        this.rowsEl.addEventListener("click", (e) => this.onRowsClick(e));
        this.rowsEl.addEventListener("pointerdown", (e) => (this.pointerType = e.pointerType));
        this.rowsEl.addEventListener("mousedown", (e) => this.onMouseDown(e));
        this.rowsEl.addEventListener("beforeinput", (e) => this.onBeforeInput(e));
        this.rowsEl.addEventListener("compositionstart", () => {
            if (this.range)
                this.replaceSelection("");
        });
        this.rowsEl.addEventListener("copy", (e) => this.onCopy(e, false));
        this.rowsEl.addEventListener("cut", (e) => this.onCopy(e, true));
        this.rowsEl.addEventListener("focusout", (e) => {
            // Switching windows keeps it, as in any text editor; leaving the lyrics does not.
            if (!document.hasFocus())
                return;
            if (!this.rowsEl.contains(e.relatedTarget))
                this.clearRange();
        });
        // One card per tool, its name
        // on top, "−" / "+" (or the pen) below, split by a hairline.
        const iconButton = (path) => {
            const btn = h("button", { type: "button", class: "step" });
            btn.appendChild(icon(path, "0 0 24 24", "step__icon"));
            return btn;
        };
        const group = (...buttons) => {
            const label = h("span", { class: "tool-group__label" });
            const el = h("div", { class: "tool-group" }, label, h("div", { class: "tool-group__buttons" }, ...buttons));
            return { label, el };
        };
        const bar = { minus: iconButton(ICONS.minus), plus: iconButton(ICONS.plus) };
        const split = { minus: iconButton(ICONS.minus), plus: iconButton(ICONS.plus) };
        const gap = { minus: iconButton(ICONS.minus), plus: iconButton(ICONS.plus) };
        const notationBtn = iconButton(ICONS.pencil);
        notationBtn.classList.add("step--wide");
        const barGroup = group(bar.minus, bar.plus);
        const splitGroup = group(split.minus, split.plus);
        const gapGroup = group(gap.minus, gap.plus);
        const notationGroup = group(notationBtn);
        const hint = h("p", { class: "toolbar__hint" });
        const bar$ = h("div", { class: "toolbar", part: "toolbar" }, hint, h("div", { class: "toolbar__row" }, barGroup.el, splitGroup.el, gapGroup.el, notationGroup.el));
        // Toolbar presses must not take focus: the caret stays in the line, and on a phone
        // the keyboard stays up.
        bar$.addEventListener("pointerdown", (e) => {
            if (e.target.closest("button"))
                e.preventDefault();
        });
        bar.minus.addEventListener("click", () => this.stepBarAndMoveOn(-1));
        bar.plus.addEventListener("click", () => this.stepBarAndMoveOn(1));
        split.minus.addEventListener("click", () => this.apply((l, i) => changeSplit(l, i, -1)));
        split.plus.addEventListener("click", () => this.apply((l, i) => changeSplit(l, i, 1)));
        // "−" removes the selected empty line, "+" inserts one below the selected line: the
        // same toggle as before, with only the button that applies enabled.
        gap.minus.addEventListener("click", () => this.toggleGapAtCursor());
        gap.plus.addEventListener("click", () => this.toggleGapAtCursor());
        notationBtn.addEventListener("click", () => {
            if (this.cursor != null)
                this.openNotation(this.cursor);
        });
        this.toolbar = {
            hint,
            barMinus: bar.minus,
            barPlus: bar.plus,
            splitMinus: split.minus,
            splitPlus: split.plus,
            gapMinus: gap.minus,
            gapPlus: gap.plus,
            notation: notationBtn,
            labels: {
                bar: barGroup.label,
                split: splitGroup.label,
                gap: gapGroup.label,
                notation: notationGroup.label,
            },
        };
        this.dialogTitle = h("p", { class: "dialog__title" });
        this.dialogInput = h("input", { class: "dialog__input", type: "text", ...NO_AUTOFILL });
        this.dialogOk = h("button", { type: "submit", class: "btn btn--primary" });
        this.dialogCancel = h("button", { type: "button", class: "btn" });
        const form = h("form", { method: "dialog", class: "dialog__form" }, this.dialogTitle, this.dialogInput, h("div", { class: "dialog__actions" }, this.dialogCancel, this.dialogOk));
        this.dialog = h("dialog", { class: "dialog", part: "dialog" }, form);
        form.addEventListener("submit", (e) => {
            e.preventDefault();
            this.commitNotation();
        });
        this.dialogCancel.addEventListener("click", () => this.closeNotation());
        this.dialog.addEventListener("cancel", (e) => {
            e.preventDefault();
            this.closeNotation();
        });
        this.root.append(this.rowsEl, bar$, this.dialog);
        this.applyLang();
        this.render();
    }
    attributeChangedCallback() {
        this.applyLang();
        this.render();
    }
    applyLang() {
        this.t = translator(this.getAttribute("lang") ?? document.documentElement.lang);
        this.toolbar.labels.bar.textContent = this.t("bar");
        this.toolbar.labels.split.textContent = this.t("split");
        this.toolbar.labels.gap.textContent = this.t("emptyLine");
        this.toolbar.labels.notation.textContent = this.t("notation");
        this.toolbar.notation.setAttribute("aria-label", this.t("notation"));
        for (const [btn, label, sign] of [
            [this.toolbar.barMinus, "bar", "less"],
            [this.toolbar.barPlus, "bar", "more"],
            [this.toolbar.splitMinus, "split", "less"],
            [this.toolbar.splitPlus, "split", "more"],
            [this.toolbar.gapMinus, "emptyLine", "less"],
            [this.toolbar.gapPlus, "emptyLine", "more"],
        ]) {
            btn.setAttribute("aria-label", `${this.t(label)} ${this.t(sign)}`);
        }
        this.dialogTitle.textContent = this.t("notationPrompt");
        this.dialogInput.placeholder = this.t("notationPlaceholder");
        this.dialogOk.textContent = this.t("ok");
        this.dialogCancel.textContent = this.t("cancel");
    }
    // -------------------------------------------------------------------------
    // Public API
    // -------------------------------------------------------------------------
    get lines() {
        return this._lines;
    }
    set lines(value) {
        if (value === this._lines)
            return;
        this._lines = value.length > 0 ? value : [{ t: "" }, { t: "" }, { t: "" }];
        this.range = null;
        if (this.cursor != null && this.cursor >= this._lines.length) {
            this.cursor = this._lines.length - 1;
        }
        this.render();
    }
    /** Another hino: no row is selected until the user picks one. */
    resetCursor() {
        this.clearRange();
        if (this.cursor != null)
            this.rows[this.cursor]?.el.classList.remove("row--selected");
        this.cursor = null;
        this.updateToolbar();
    }
    /** Puts the caret into the first line, or the first empty one when there is no text. */
    focusFirstLine() {
        const i = Math.max(0, this._lines.findIndex((line) => !isGap(line)));
        this.focusRow(i, 0);
    }
    // -------------------------------------------------------------------------
    // Changes
    // -------------------------------------------------------------------------
    emit(lines, coalesce) {
        this._lines = lines;
        this.render();
        this.dispatchEvent(new CustomEvent("lvr-lines-change", {
            detail: { lines, coalesce },
            bubbles: true,
            composed: true,
        }));
    }
    /** A toolbar operation on the cursor row; focus and caret are left where they are. */
    apply(op) {
        if (this.cursor == null)
            return;
        const next = op(this._lines, this.cursor);
        if (next !== this._lines)
            this.emit(next, null);
    }
    /**
     * Bar +/− moves on to the next row, gap or line, so a run of lines is barred (or
     * unbarred) by pressing the same button again and again.
     */
    stepBarAndMoveOn(delta) {
        if (this.cursor == null)
            return;
        const at = this.cursor;
        this.apply((l, i) => changeBar(l, i, delta));
        if (at + 1 < this._lines.length)
            this.focusRow(at + 1, 0);
    }
    toggleGapAtCursor() {
        if (this.cursor == null)
            return;
        const result = toggleGap(this._lines, this.cursor);
        this.cursor = result.cursor;
        this.emit(result.lines, null);
        this.focusRow(result.cursor, 0);
    }
    rowIndex(target) {
        const el = target?.closest?.(".row");
        return el ? Number(el.dataset.i) : -1;
    }
    onFocusIn(e) {
        const i = this.rowIndex(e.target);
        if (i < 0)
            return;
        if (e.target.classList.contains("row__ln"))
            return;
        this.setCursor(i);
    }
    onRowsClick(e) {
        const target = e.target;
        const i = this.rowIndex(target);
        if (i < 0 || this.range)
            return;
        if (target.closest(".row__ln")) {
            if (!isGap(this._lines[i]))
                this.openNotation(i);
            return;
        }
        // A click beside the text (bar column, row padding) still means "this line".
        if (!target.closest("input"))
            this.focusRow(i, null);
    }
    onInput(e) {
        const input = e.target;
        if (!input.classList.contains("row__input"))
            return;
        const i = this.rowIndex(input);
        if (i < 0)
            return;
        this.emit(setLineText(this._lines, i, input.value), `text:${i}`);
    }
    /**
     * Enter and a multi-line paste: both are an insert containing newlines, and
     * `breakLine` never lets either leave two empty rows in a row.
     */
    insertAt(i, input, inserted) {
        const before = input.value.slice(0, input.selectionStart ?? input.value.length);
        const selEnd = input.selectionEnd ?? input.value.length;
        const after = input.value.slice(selEnd);
        const result = breakLine(this._lines, i, before + inserted + after, selEnd);
        // An Enter that adds no row and deletes no selection is not an undo step. It
        // still moves the caret, onto the empty row that is already there.
        if (JSON.stringify(result.lines) !== JSON.stringify(this._lines)) {
            this.cursor = result.cursor;
            this.emit(result.lines, null);
        }
        this.focusRow(result.cursor, result.offset);
    }
    onPaste(e) {
        const input = e.target;
        if (!input.classList.contains("row__input"))
            return;
        const text = normalizePaste(e.clipboardData?.getData("text/plain") ?? "");
        if (this.range) {
            e.preventDefault();
            this.replaceSelection(text);
            return;
        }
        if (!/\n/.test(text))
            return;
        e.preventDefault();
        this.insertAt(this.rowIndex(input), input, text);
    }
    onCopy(e, cut) {
        if (this.range == null)
            return;
        e.preventDefault();
        const { start, end } = this.orderedRange(this.range);
        const text = this._lines
            .slice(start.row, end.row + 1)
            .map((line, k) => {
            const row = start.row + k;
            return line.t.slice(row === start.row ? start.offset : 0, row === end.row ? end.offset : undefined);
        })
            .join("\n");
        e.clipboardData?.setData("text/plain", text);
        if (cut)
            this.replaceSelection("");
    }
    onBeforeInput(e) {
        if (this.range == null)
            return;
        if (e.inputType === "insertText" || e.inputType === "insertReplacementText") {
            e.preventDefault();
            this.replaceSelection(e.data ?? e.dataTransfer?.getData("text/plain") ?? "");
        }
        else if (e.inputType === "insertParagraph" || e.inputType === "insertLineBreak") {
            e.preventDefault();
            this.replaceSelection("\n");
        }
        else if (e.inputType.startsWith("delete")) {
            e.preventDefault();
            this.replaceSelection("");
        }
    }
    onKeyDown(e) {
        const target = e.target;
        const i = this.rowIndex(target);
        if (i < 0 || e.isComposing)
            return;
        const mod = e.metaKey || e.ctrlKey || e.altKey;
        if (!target.classList.contains("row__input"))
            return;
        const input = target;
        const start = input.selectionStart ?? 0;
        const end = input.selectionEnd ?? 0;
        if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "a") {
            e.preventDefault();
            const last = this._lines.length - 1;
            this.select({ row: 0, offset: 0 }, { row: last, offset: this._lines[last].t.length });
            return;
        }
        if (e.shiftKey && /^(Arrow(Up|Down|Left|Right)|Home|End)$/.test(e.key)) {
            const current = this.range ?? this.nativeSelection(i, input);
            const vertical = e.key === "ArrowUp" || e.key === "ArrowDown";
            const goal = vertical ? (this.goalColumn ?? current.focus.offset) : null;
            const focus = this.moveFocus({ ...current.focus, offset: goal ?? current.focus.offset }, e.key, e.metaKey || e.ctrlKey);
            this.goalColumn = goal;
            // Within one line the input extends its own selection.
            if (this.range == null && focus.row === current.focus.row)
                return;
            e.preventDefault();
            this.select(current.anchor, focus, true);
            return;
        }
        this.goalColumn = null;
        if (this.range) {
            const { start: from, end: to } = this.orderedRange(this.range);
            if (e.key === "Enter" && !mod) {
                e.preventDefault();
                this.replaceSelection("\n");
            }
            else if (e.key === "Backspace" || e.key === "Delete") {
                e.preventDefault();
                this.replaceSelection("");
            }
            else if (/^Arrow(Up|Down|Left|Right)$/.test(e.key) || e.key === "Escape") {
                e.preventDefault();
                const to$ = e.key === "Escape" ? this.range.focus : /Up|Left/.test(e.key) ? from : to;
                this.clearRange();
                this.focusRow(to$.row, to$.offset);
            }
            return;
        }
        if (e.key === "Enter" && !mod) {
            e.preventDefault();
            this.insertAt(i, input, "\n");
        }
        else if (e.key === "Backspace" && !mod && start === 0 && end === 0 && i > 0) {
            const merged = mergeWithPrevious(this._lines, i);
            if (merged == null)
                return;
            e.preventDefault();
            this.cursor = merged.cursor;
            this.emit(merged.lines, null);
            this.focusRow(merged.cursor, merged.offset);
        }
        else if (e.key === "Delete" &&
            !mod &&
            start === input.value.length &&
            end === start &&
            i < this._lines.length - 1) {
            const merged = mergeWithPrevious(this._lines, i + 1);
            if (merged == null)
                return;
            e.preventDefault();
            this.cursor = merged.cursor;
            this.emit(merged.lines, null);
            this.focusRow(merged.cursor, merged.offset);
        }
        else if (e.key === "ArrowUp" && !mod && !e.shiftKey && i > 0) {
            e.preventDefault();
            this.focusRow(i - 1, start);
        }
        else if (e.key === "ArrowDown" && !mod && !e.shiftKey && i < this._lines.length - 1) {
            e.preventDefault();
            this.focusRow(i + 1, start);
        }
    }
    // -------------------------------------------------------------------------
    // Cursor
    // -------------------------------------------------------------------------
    setCursor(i) {
        if (this.cursor === i)
            return;
        const prev = this.cursor;
        this.cursor = i;
        if (prev != null)
            this.rows[prev]?.el.classList.remove("row--selected");
        this.rows[i]?.el.classList.add("row--selected");
        this.updateToolbar();
    }
    /**
     * Focus a row and place the caret. `offset: null` keeps the input's own caret (a
     * click); a number is clamped to the text.
     */
    focusRow(i, offset) {
        const row = this.rows[i];
        if (row == null)
            return;
        this.setCursor(i);
        row.input.focus({ preventScroll: false });
        if (offset != null) {
            const at = Math.min(offset, row.input.value.length);
            try {
                row.input.setSelectionRange(at, at);
            }
            catch {
                /* some input types refuse selection; ours is text */
            }
        }
    }
    // -------------------------------------------------------------------------
    // Selection across lines
    // -------------------------------------------------------------------------
    orderedRange(range) {
        const { anchor, focus } = range;
        const forward = anchor.row < focus.row || (anchor.row === focus.row && anchor.offset <= focus.offset);
        return forward ? { start: anchor, end: focus } : { start: focus, end: anchor };
    }
    nativeSelection(i, input) {
        const s = input.selectionStart ?? 0;
        const e = input.selectionEnd ?? 0;
        const backward = input.selectionDirection === "backward";
        return { anchor: { row: i, offset: backward ? e : s }, focus: { row: i, offset: backward ? s : e } };
    }
    /** Where Shift plus `key` takes the moving end; `big` is Cmd/Ctrl. */
    moveFocus(f, key, big) {
        const last = this._lines.length - 1;
        const len = (row) => this._lines[row]?.t.length ?? 0;
        switch (key) {
            case "ArrowUp":
                return big || f.row === 0 ? { row: 0, offset: 0 } : { row: f.row - 1, offset: Math.min(f.offset, len(f.row - 1)) };
            case "ArrowDown":
                return big || f.row === last
                    ? { row: last, offset: len(last) }
                    : { row: f.row + 1, offset: Math.min(f.offset, len(f.row + 1)) };
            case "ArrowLeft":
                if (big)
                    return { row: f.row, offset: 0 };
                if (f.offset > 0)
                    return { row: f.row, offset: f.offset - 1 };
                return f.row > 0 ? { row: f.row - 1, offset: len(f.row - 1) } : f;
            case "ArrowRight":
                if (big)
                    return { row: f.row, offset: len(f.row) };
                if (f.offset < len(f.row))
                    return { row: f.row, offset: f.offset + 1 };
                return f.row < last ? { row: f.row + 1, offset: 0 } : f;
            case "Home":
                return big ? { row: 0, offset: 0 } : { row: f.row, offset: 0 };
            default:
                return big ? { row: last, offset: len(last) } : { row: f.row, offset: len(f.row) };
        }
    }
    /** Selects from `anchor` to `focus`; within one row that is the input's own selection. */
    select(anchor, focus, keepGoal = false) {
        if (!keepGoal)
            this.goalColumn = null;
        if (anchor.row === focus.row) {
            this.clearRange();
            this.focusRow(focus.row, null);
            const input = this.rows[focus.row]?.input;
            const a = Math.min(anchor.offset, focus.offset);
            const b = Math.max(anchor.offset, focus.offset);
            input?.setSelectionRange(a, b, focus.offset < anchor.offset ? "backward" : "forward");
            return;
        }
        this.range = { anchor, focus };
        this.focusRow(focus.row, focus.offset);
        this.renderRange();
    }
    clearRange() {
        if (this.range == null)
            return;
        this.range = null;
        this.renderRange();
    }
    replaceSelection(text) {
        if (this.range == null)
            return;
        const { start, end } = this.orderedRange(this.range);
        this.range = null;
        const result = replaceRange(this._lines, start, end, text);
        this.cursor = result.cursor;
        this.emit(result.lines, null);
        this.focusRow(result.cursor, result.offset);
    }
    /** The row and text offset under a point; above or below the rows clamps to their ends. */
    posFromPoint(x, y) {
        const rows = this.rows;
        if (rows.length === 0)
            return null;
        let i = rows.findIndex((row) => row.el.getBoundingClientRect().bottom > y);
        if (i < 0)
            return { row: rows.length - 1, offset: this._lines[rows.length - 1]?.t.length ?? 0 };
        if (i === 0 && y < rows[0].el.getBoundingClientRect().top)
            return { row: 0, offset: 0 };
        const input = rows[i].input;
        const text = input.value;
        const style = getComputedStyle(input);
        const rel = x - input.getBoundingClientRect().left - parseFloat(style.paddingLeft) + input.scrollLeft;
        if (rel <= 0)
            return { row: i, offset: 0 };
        this.measureCtx ??= document.createElement("canvas").getContext("2d");
        const ctx = this.measureCtx;
        if (ctx == null)
            return { row: i, offset: text.length };
        ctx.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        let prev = 0;
        for (let k = 1; k <= text.length; k += 1) {
            const w = ctx.measureText(text.slice(0, k)).width;
            if (w >= rel)
                return { row: i, offset: rel - prev < w - rel ? k - 1 : k };
            prev = w;
        }
        return { row: i, offset: text.length };
    }
    /**
     * A mouse press places the caret itself, so that a drag can leave its row: the
     * input's own drag selection would stop at its edge. A double or triple click is left
     * to the input (word, line); touch is never taken over.
     */
    onMouseDown(e) {
        if (this.pointerType !== "mouse" || e.button !== 0)
            return;
        if (e.target.closest(".row__ln"))
            return;
        if (e.detail > 1) {
            this.clearRange();
            return;
        }
        const at = this.posFromPoint(e.clientX, e.clientY);
        if (at == null)
            return;
        e.preventDefault();
        let anchor = at;
        if (e.shiftKey && this.cursor != null) {
            anchor = this.range?.anchor ?? this.nativeSelection(this.cursor, this.rows[this.cursor].input).anchor;
        }
        this.select(anchor, at);
        const onMove = (ev) => {
            if ((ev.buttons & 1) === 0)
                return onUp();
            const to = this.posFromPoint(ev.clientX, ev.clientY);
            if (to != null)
                this.select(anchor, to);
        };
        const onUp = () => {
            window.removeEventListener("mousemove", onMove);
            window.removeEventListener("mouseup", onUp);
        };
        window.addEventListener("mousemove", onMove);
        window.addEventListener("mouseup", onUp);
    }
    renderRange() {
        const range = this.range ? this.orderedRange(this.range) : null;
        this.rowsEl.classList.toggle("rows--ranging", range != null);
        this.rows.forEach((row, i) => {
            const inside = range != null && i > range.start.row && i < range.end.row;
            row.el.classList.toggle("row--range", inside);
            if (range == null || (i !== range.start.row && i !== range.end.row)) {
                row.mark.hidden = true;
                return;
            }
            const t = this._lines[i]?.t ?? "";
            const from = i === range.start.row ? range.start.offset : 0;
            const to = i === range.end.row ? range.end.offset : t.length;
            row.mark.hidden = false;
            row.mark.classList.toggle("row__mark--to-end", i === range.start.row);
            row.markPre.textContent = t.slice(0, from);
            row.markSel.textContent = t.slice(from, to);
        });
    }
    // -------------------------------------------------------------------------
    // Notation
    // -------------------------------------------------------------------------
    openNotation(i) {
        if (isGap(this._lines[i]))
            return;
        this.notationFor = i;
        this.setCursor(i);
        this.dialogInput.value = this._lines[i]?.ln ?? "";
        this.dialog.showModal();
        this.dialogInput.focus();
        this.dialogInput.select();
    }
    commitNotation() {
        const at = this.notationFor;
        const value = this.dialogInput.value;
        this.closeNotation();
        if (at == null)
            return;
        const next = setNotation(this._lines, at, value);
        if (JSON.stringify(next[at]) !== JSON.stringify(this._lines[at]))
            this.emit(next, null);
    }
    closeNotation() {
        const at = this.notationFor;
        this.notationFor = null;
        if (this.dialog.open)
            this.dialog.close();
        if (at != null)
            this.focusRow(at, null);
    }
    // -------------------------------------------------------------------------
    // Rendering
    // -------------------------------------------------------------------------
    createRow() {
        const ln = h("button", { type: "button", class: "row__ln", tabindex: "-1" });
        const bars = h("div", { class: "row__bars", "aria-hidden": "true" });
        const input = h("input", {
            class: "row__input",
            type: "text",
            ...NO_AUTOFILL,
            autocapitalize: "sentences",
            enterkeyhint: "enter",
        });
        // A gap is an input too, one whose caret is hidden: it shows a hairline, lit in the
        // caret's colour while selected. Typing into it simply makes it a
        // line — Enter at the end of a line, then typing, works as in any text editor —
        // and a second Enter adds no second gap (`breakLine`).
        const markPre = h("span", { class: "row__mark-pre" });
        const markSel = h("span", { class: "row__mark-sel" });
        const mark = h("span", { class: "row__mark", "aria-hidden": "true" }, markPre, markSel);
        mark.hidden = true;
        const text = h("div", { class: "row__text" }, mark, input, h("span", { class: "row__hairline", "aria-hidden": "true" }));
        const el = h("div", { class: "row" }, ln, bars, text);
        return { el, ln, bars, input, mark, markPre, markSel, barsKey: "" };
    }
    render() {
        const lines = this._lines;
        const blanks = blankRows(lines);
        const segments = computeRepeatBarSegments(lines, BAR_OPTIONS);
        const maxLevels = blockMaxLevels(lines);
        const allBlank = lines.every(isGap);
        const firstBlank = blanks.indexOf(true);
        for (let i = 0; i < lines.length; i += 1) {
            let row = this.rows[i];
            if (row == null) {
                row = this.createRow();
                this.rows[i] = row;
                this.rowsEl.appendChild(row.el);
            }
            const line = lines[i];
            const gap = isGap(line) && !blanks[i];
            row.el.dataset.i = String(i);
            row.el.className =
                "row" +
                    (gap ? " row--gap" : "") +
                    (line.p === true && gap ? " row--paragraph" : "") +
                    (this.cursor === i ? " row--selected" : "");
            row.ln.textContent = gap ? "" : line.ln ?? "";
            row.ln.disabled = gap;
            row.ln.title = gap ? "" : this.t("notation");
            // Rebuilding the bar spans is cheap, but skipping identical ones keeps typing
            // from touching anything but the input itself.
            const segs = segments[i] ?? [];
            const max = Math.max(1, maxLevels[i] ?? 0);
            const key = `${max}|` + segs.map((s) => `${s.level}:${s.extendUp > 0 ? 1 : 0}${s.extendDown > 0 ? 1 : 0}`).join(",");
            if (key !== row.barsKey) {
                row.barsKey = key;
                row.bars.replaceChildren(...segs.map((seg) => {
                    const span = h("span", { class: "row__bar" });
                    span.style.right = `${(max - seg.level) * 7}px`;
                    if (seg.extendUp > 0)
                        span.classList.add("row__bar--up");
                    if (seg.extendDown > 0)
                        span.classList.add("row__bar--down");
                    return span;
                }));
            }
            if (row.input.value !== line.t)
                row.input.value = line.t;
            row.input.placeholder = allBlank && i === firstBlank ? this.t("placeholder") : "";
            if (gap)
                row.input.setAttribute("aria-label", this.t("emptyLine"));
            else
                row.input.removeAttribute("aria-label");
        }
        while (this.rows.length > lines.length) {
            const row = this.rows.pop();
            row?.el.remove();
        }
        this.renderRange();
        this.updateToolbar();
    }
    updateToolbar() {
        const lines = this._lines;
        const cursor = this.cursor;
        const line = cursor != null ? lines[cursor] : undefined;
        const blanks = blankRows(lines);
        const disabled = line == null || cursor == null;
        const onGap = !disabled && isGap(line) && blanks[cursor] !== true;
        const level = lineLevel(line);
        const cap = !disabled ? barCap(lines, cursor) : 0;
        const canSplitOn = !disabled && canSplitMore(lines, cursor);
        const canSplitOff = !disabled && canSplitLess(lines, cursor);
        const tb = this.toolbar;
        tb.barMinus.disabled = disabled || level <= 0;
        tb.barPlus.disabled = disabled || level >= cap;
        tb.splitMinus.disabled = !canSplitOff;
        tb.splitPlus.disabled = !canSplitOn;
        tb.gapMinus.disabled = disabled || !onGap;
        tb.gapPlus.disabled = disabled || onGap;
        tb.notation.disabled = disabled || onGap;
        tb.notation.classList.toggle("step--active", !disabled && !onGap && !!line?.ln);
        // One hint for every case; it also spells out "Repet.", which the labels abbreviate.
        tb.hint.textContent = this.t("hint");
    }
}
Object.defineProperty(LvrHinoEditor, "observedAttributes", {
    enumerable: true,
    configurable: true,
    writable: true,
    value: ["lang"]
});
if (!customElements.get("lvr-hino-editor"))
    customElements.define("lvr-hino-editor", LvrHinoEditor);
