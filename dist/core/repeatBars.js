function clampInt(v, min, max) {
    return Math.max(min, Math.min(max, v));
}
function lineLevel(line) {
    const r = line.r;
    if (r === "1" || r === "2" || r === "3")
        return parseInt(r, 10);
    return 0;
}
/**
 * How many bars break after this line, counted from the innermost. `s: true` alone
 * means 1 — the historical behaviour every existing file relies on.
 */
function splitDepth(line) {
    const n = lineLevel(line);
    if (line.s !== true || n <= 0)
        return 0;
    const raw = line.sdepth;
    if (typeof raw === "number" && Number.isFinite(raw)) {
        return Math.max(1, Math.min(n, Math.trunc(raw)));
    }
    return 1;
}
function splitAtLineLevel(line, level) {
    const n = lineLevel(line);
    const depth = splitDepth(line);
    return depth > 0 && level > n - depth && level <= n;
}
/**
 * Compute per-line repeat bar segments based on contiguous runs per level.
 *
 * Rules:
 * - A line with r=n activates bars at levels 1..n.
 * - For each level k, we form runs of consecutive lines with r>=k.
 *   Runs are broken only when:
 *     - lineLevel(line) < k, or
 *     - the current line has s at that level (split applies *after* the line).
 * - Paragraph gaps (`p`) do not break runs; they simply add vertical distance
 *   between the lines the run spans.
 * - For a run [start, end] at level k, the bar spans exactly from the top of
 *   `start` to the bottom of `end`. Each line in the run gets a segment whose
 *   extensions make its bar reach those run boundaries.
 * - `s` breaks the innermost bar of that line; `sdepth: n` breaks the innermost n
 *   bars instead. Without `sdepth` the depth is 1, which is what every existing file
 *   means: the inner bar breaks, the outer one runs on.
 */
export function computeRepeatBarSegments(lines, opts) {
    const levels = lines.map(lineLevel);
    const out = [];
    // Allow small negative values to slightly trim the bar at the top.
    const topRatio = Math.max(-1, Math.min(1, opts.overhangTopPortion ?? 0.25));
    const bottomRatio = Math.max(-1, Math.min(1, opts.overhangBottomPortion ?? opts.overhangTopPortion ?? 0.25));
    const extendUpConst = opts.lineHeight * topRatio;
    const extendDownConst = opts.lineHeight * bottomRatio;
    const connector = Math.max(0, Math.round(opts.connectorPx ?? 0));
    for (let i = 0; i < lines.length; i++) {
        out.push([]);
        const lvl = clampInt(levels[i] ?? 0, 0, 3);
        for (let k = 1; k <= lvl; k++) {
            // Base constant overhang per line.
            let extendUp = extendUpConst;
            let extendDown = extendDownConst;
            // The connector closes small gaps between neighbouring active lines of one level
            // without making the ends of a run longer.
            if (connector > 0) {
                const prevActive = i > 0 &&
                    (levels[i - 1] ?? 0) >= k &&
                    !splitAtLineLevel(lines[i - 1], k);
                const nextActive = i < lines.length - 1 &&
                    (levels[i + 1] ?? 0) >= k &&
                    !splitAtLineLevel(lines[i], k);
                if (prevActive)
                    extendUp += connector;
                if (nextActive)
                    extendDown += connector;
            }
            out[i].push({
                level: k,
                extendUp,
                extendDown,
            });
        }
    }
    return out;
}
