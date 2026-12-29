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
/**
 * A row with no text is a gap, never content. The hinários we know have no empty content lines —
 * and none that are whitespace only either, which is why this does NOT trim: a line
 * holding just a space is something the user typed, and it has to survive the save.
 */
export function isGap(line) {
    return line != null && line.t.length === 0;
}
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
export function blankRows(lines) {
    const contentBefore = new Array(lines.length).fill(false);
    const contentAfter = new Array(lines.length).fill(false);
    let seen = false;
    for (let i = 0; i < lines.length; i += 1) {
        contentBefore[i] = seen;
        if (!isGap(lines[i]))
            seen = true;
    }
    seen = false;
    for (let i = lines.length - 1; i >= 0; i -= 1) {
        contentAfter[i] = seen;
        if (!isGap(lines[i]))
            seen = true;
    }
    return lines.map((line, i) => isGap(line) && !(contentBefore[i] && contentAfter[i]));
}
/** Single-row form of `blankRows`, for the operations that only look at the cursor. */
export function isEditableBlank(lines, index) {
    return blankRows(lines)[index] === true;
}
export function cloneLines(lines) {
    return lines.map((line) => ({ ...line }));
}
export function lineLevel(line) {
    const r = line?.r;
    return r === "1" || r === "2" || r === "3" ? parseInt(r, 10) : 0;
}
/** Splits at level k break the run at exactly that level; lower levels run on. */
function splitsAt(line, level) {
    return line?.s === true && lineLevel(line) === level;
}
/**
 * The bar level that actually runs from `prev` into `next` — what the gap row has to
 * show so the editor draws the same bars as a rendered hino.
 */
function levelAcross(prev, next) {
    const shared = Math.min(lineLevel(prev), lineLevel(next));
    if (shared <= 0)
        return 0;
    for (let level = shared; level >= 1; level -= 1) {
        if (!splitsAt(prev, level))
            return level;
    }
    return 0;
}
/** `Stanza[]` (storage) -> flat rows (editor). */
export function stanzasToLines(stanzas) {
    const out = [];
    stanzas.forEach((stanza, stanzaIndex) => {
        if (stanzaIndex > 0)
            out.push({ t: "" });
        (stanza.l ?? []).forEach((line, lineIndex) => {
            const { p, ...rest } = line;
            // A `p` on the first line of a stanza would double the gap that the stanza
            // break already draws — the break wins, the flag is dropped.
            if (p === true && lineIndex > 0) {
                const gap = { t: "", p: true };
                const level = levelAcross(out[out.length - 1], line);
                if (level > 0)
                    gap.r = String(level);
                out.push(gap);
            }
            out.push({ ...rest });
        });
    });
    return out;
}
/** Flat rows (editor) -> `Stanza[]` (storage). Inverse of `stanzasToLines`. */
export function linesToStanzas(lines) {
    const stanzas = [];
    let current = [];
    let pendingParagraph = false;
    const closeStanza = () => {
        if (current.length > 0)
            stanzas.push({ l: current });
        current = [];
    };
    for (const line of lines) {
        if (isGap(line)) {
            if (line.p === true) {
                // Stays inside the stanza; the gap becomes the next line's paragraph flag.
                if (current.length > 0)
                    pendingParagraph = true;
            }
            else {
                closeStanza();
                pendingParagraph = false;
            }
            continue;
        }
        const next = { ...line };
        delete next.p;
        if (pendingParagraph) {
            next.p = true;
            pendingParagraph = false;
        }
        current.push(next);
    }
    closeStanza();
    return stanzas;
}
/**
 * An editor never shows "nothing": an empty song starts as three blank rows. Three
 * rather than one so the field reads as somewhere to write, not as a stray line — and
 * blanks rather than gaps, see `blankRows`. They cost nothing on save: `linesToStanzas`
 * drops every one the user leaves untouched.
 */
export function ensureEditable(lines) {
    const cloned = cloneLines(lines);
    return cloned.some((line) => !isGap(line)) ? cloned : [{ t: "" }, { t: "" }, { t: "" }];
}
/**
 * Max bar level per BLOCK, for the bar column alignment — a block is a stanza as rendered, i.e. the rows between two stanza-break gaps. A `p` gap does not
 * start a new block.
 */
export function blockMaxLevels(lines) {
    const out = new Array(lines.length).fill(0);
    let start = 0;
    let max = 0;
    const flush = (end) => {
        for (let i = start; i < end; i += 1)
            out[i] = max;
        max = 0;
    };
    for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i];
        if (isGap(line) && line.p !== true) {
            flush(i);
            out[i] = 0;
            start = i + 1;
            continue;
        }
        max = Math.max(max, lineLevel(line));
    }
    flush(lines.length);
    return out;
}
function mapLine(lines, index, fn) {
    if (lines[index] == null)
        return lines;
    const next = cloneLines(lines);
    next[index] = fn(next[index]);
    return next;
}
/** The nearest content line in one direction, or -1 if a bar-less gap (or the edge) is in the way. */
function nearestContentIndex(lines, index, step) {
    for (let i = index + step; i >= 0 && i < lines.length; i += step) {
        if (!isGap(lines[i]))
            return i;
        // A gap without a bar ends every run, so nothing can reach past it.
        if (lineLevel(lines[i]) === 0)
            return -1;
    }
    return -1;
}
function nearestContentLevel(lines, index, step) {
    const i = nearestContentIndex(lines, index, step);
    return i < 0 ? 0 : lineLevel(lines[i]);
}
/**
 * The highest bar level this row may carry. A gap may take any level one of its
 * neighbours has: raising it carries the bar across, and `changeBar` gives the other
 * neighbour the same level, so the run never ends as a stray stub inside the gap.
 */
export function barCap(lines, index) {
    const target = lines[index];
    if (target == null)
        return 0;
    if (!isGap(target))
        return 3;
    return Math.max(nearestContentLevel(lines, index, -1), nearestContentLevel(lines, index, 1));
}
/** How many bars currently break after this line, innermost first. */
export function splitDepthOf(line) {
    if (line == null || line.s !== true)
        return 0;
    const n = lineLevel(line);
    if (n <= 0)
        return 0;
    const raw = line.sdepth;
    if (typeof raw === "number" && Number.isFinite(raw)) {
        return Math.max(1, Math.min(n, Math.trunc(raw)));
    }
    return 1;
}
/**
 * The shallowest split depth that changes anything on this line.
 *
 * `s` breaks levels (r - depth + 1)…r, but a level only shows a break if it actually
 * continues into the next row. On a line with r=2 above a line with r=1, level 2 ends
 * by itself — depth 1 is invisible and only depth 2 (which also breaks level 1) does
 * something. Returns 0 when nothing can be broken at all.
 */
export function minMeaningfulSplitDepth(lines, index) {
    const line = lines[index];
    if (line == null || isGap(line))
        return 0;
    const n = lineLevel(line);
    const next = lines[index + 1];
    const nextLevel = next != null ? lineLevel(next) : 0;
    if (n <= 0 || nextLevel <= 0)
        return 0;
    return Math.max(1, n - Math.min(n, nextLevel) + 1);
}
/** Whether one more bar can be broken here. */
export function canSplitMore(lines, index) {
    const line = lines[index];
    if (line == null || isGap(line))
        return false;
    const min = minMeaningfulSplitDepth(lines, index);
    return min > 0 && splitDepthOf(line) < lineLevel(line);
}
export function canSplitLess(lines, index) {
    const line = lines[index];
    return line != null && !isGap(line) && splitDepthOf(line) > 0;
}
/**
 * Bar +/−: `r` cycles 0 → 1 → 2 → 3, clamped at both ends.
 *
 * Bar + on a gap carries the bar across it: a neighbour below the new level is raised
 * to it, whichever side that is. Without that, a gap next to one barred line could
 * only be bridged after barring the other line by hand first. Bar − touches the gap
 * alone; the run then simply ends at it.
 */
export function changeBar(lines, index, delta) {
    const target = lines[index];
    if (target == null)
        return lines;
    const cap = barCap(lines, index);
    if (isGap(target) && delta === 1) {
        const level = Math.min(cap, lineLevel(target) + 1);
        if (level <= lineLevel(target))
            return lines;
        let next = setBarLevel(lines, index, level);
        for (const step of [-1, 1]) {
            const neighbour = nearestContentIndex(next, index, step);
            if (neighbour >= 0 && lineLevel(next[neighbour]) < level) {
                next = setBarLevel(next, neighbour, level);
            }
        }
        return next;
    }
    return setBarLevel(lines, index, Math.max(0, Math.min(cap, lineLevel(target) + delta)));
}
function setBarLevel(lines, index, level) {
    return mapLine(lines, index, (line) => {
        const next = { ...line };
        if (level === 0) {
            delete next.r;
            // A split only means something on a line that has a bar.
            delete next.s;
            delete next.sdepth;
        }
        else {
            next.r = String(level);
            // A bar cannot cross a stanza boundary, so a gap carrying one is a paragraph.
            if (isGap(line))
                next.p = true;
        }
        return next;
    });
}
/**
 * Split +/−: one more or one fewer bar breaks after this line, counted from the
 * innermost. Depth 1 is written as plain `s: true` so existing files round-trip
 * unchanged; only a deeper split adds `sdepth`.
 */
export function changeSplit(lines, index, delta) {
    const target = lines[index];
    if (target == null || isGap(target))
        return lines;
    const level = lineLevel(target);
    const min = minMeaningfulSplitDepth(lines, index);
    if (min === 0)
        return lines;
    const current = splitDepthOf(target);
    let depth;
    if (delta === 1) {
        // Skip depths that would not show: from "no split" jump straight to the shallowest
        // one that breaks a bar the eye can see.
        depth = Math.min(level, current === 0 ? min : current + 1);
    }
    else {
        const lowered = current - 1;
        depth = lowered < min ? 0 : lowered;
    }
    return mapLine(lines, index, (line) => {
        const next = { ...line };
        delete next.sdepth;
        if (depth <= 0) {
            delete next.s;
        }
        else {
            next.s = true;
            if (depth > 1)
                next.sdepth = depth;
        }
        return next;
    });
}
export function setNotation(lines, index, value) {
    return mapLine(lines, index, (line) => {
        const next = { ...line };
        const trimmed = value.trim();
        if (trimmed.length > 0)
            next.ln = trimmed;
        else
            delete next.ln;
        return next;
    });
}
/**
 * "Empty line" toggles: on a gap it removes it, anywhere else it inserts one below.
 * Returns the row the cursor should sit on afterwards.
 *
 * A blank is "anywhere else": it is not a gap the user could remove, so the press adds
 * a row — which is what the toolbar shows, since the button is not lit on a blank.
 */
export function toggleGap(lines, index) {
    const target = lines[index];
    if (target == null)
        return { lines, cursor: index };
    const next = cloneLines(lines);
    if (isGap(target) && !isEditableBlank(lines, index)) {
        next.splice(index, 1);
        if (next.length === 0)
            return { lines: ensureEditable([]), cursor: 0 };
        return { lines: next, cursor: Math.max(0, index - 1) };
    }
    next.splice(index + 1, 0, { t: "" });
    return { lines: next, cursor: index + 1 };
}
/**
 * Where the caret belongs after `insertText`: on the last row it produced, right after
 * what was inserted and before the tail the old line kept. A plain Enter gives an
 * offset of 0 — the whole remainder moved down — a multi-line paste gives the end of
 * its last chunk.
 *
 * `selectionEnd` is the caret from BEFORE the change, which is all some hosts know (React
 * Native hands over the finished value, not the edit that produced it).
 */
export function caretAfterInsert(previousText, selectionEnd, text) {
    const parts = text.split(/\r\n|\r|\n/);
    const tail = previousText.slice(Math.min(Math.max(selectionEnd, 0), previousText.length));
    const lastPart = parts[parts.length - 1] ?? "";
    return { row: parts.length - 1, offset: Math.max(0, lastPart.length - tail.length) };
}
/** Enter and a multi-line paste both arrive as a value containing newlines. */
export function insertText(lines, index, text) {
    const line = lines[index];
    if (line == null)
        return lines;
    const parts = text.split(/\r\n|\r|\n/);
    const next = cloneLines(lines);
    const replacements = parts.map((part, i) => (i === 0 ? { ...line, t: part } : { t: part }));
    if (line.s === true && replacements.length > 1) {
        delete replacements[0].s;
        replacements[replacements.length - 1].s = true;
    }
    next.splice(index, 1, ...replacements);
    return next;
}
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
export function breakLine(lines, index, text, selectionEnd) {
    const line = lines[index];
    if (line == null)
        return { lines, cursor: index, offset: 0 };
    const folded = text.replace(/(?:\r\n|\r|\n){3,}/g, "\n\n");
    const parts = folded.split(/\r\n|\r|\n/);
    if (parts.length === 2) {
        const [head, tail] = parts;
        const unbroken = setLineText(lines, index, head + tail);
        const above = lines[index - 1];
        const below = lines[index + 1];
        if (head.length === 0 && tail.length === 0) {
            const atEnd = !lines.slice(index + 1).some((row) => !isGap(row));
            if (above == null || isGap(above) || !atEnd)
                return { lines: unbroken, cursor: index, offset: 0 };
            if (below != null)
                return { lines: unbroken, cursor: index + 1, offset: 0 };
        }
        else if (tail.length === 0) {
            if (isGap(below))
                return { lines: unbroken, cursor: index + 1, offset: 0 };
        }
        else if (head.length === 0) {
            if (isGap(above))
                return { lines: unbroken, cursor: index, offset: 0 };
        }
    }
    const caret = caretAfterInsert(line.t, selectionEnd, folded);
    return { lines: insertText(lines, index, folded), cursor: index + caret.row, offset: caret.offset };
}
export function setLineText(lines, index, text) {
    return mapLine(lines, index, (line) => ({ ...line, t: text }));
}
/**
 * Backspace at offset 0. On a gap above the line this removes the gap — the natural
 * inverse of "Empty line". Otherwise the line joins the previous one.
 */
export function mergeWithPrevious(lines, index) {
    if (index <= 0 || lines[index] == null)
        return null;
    const next = cloneLines(lines);
    const prev = next[index - 1];
    if (isGap(prev)) {
        next.splice(index - 1, 1);
        return { lines: next, cursor: index - 1, offset: 0 };
    }
    const offset = prev.t.length;
    prev.t = prev.t + next[index].t;
    next.splice(index, 1);
    return { lines: next, cursor: index - 1, offset };
}
