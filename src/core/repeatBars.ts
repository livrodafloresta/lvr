export type RepeatBarLine = {
  /** Repeat group level as string "1" | "2" | "3" (from data) */
  r?: string;
  /** How many bars break after this line, innermost first. Absent/invalid = 1. */
  sdepth?: number;
  /** Split marker: splits only the innermost bar of that line */
  s?: boolean;
  /** Paragraph gap before this line */
  p?: boolean;
};

export type RepeatBarSegment = {
  /** 1..level(line) */
  level: number;
  /** Extra pixels to extend upwards beyond base height */
  extendUp: number;
  /** Extra pixels to extend downwards beyond base height */
  extendDown: number;
};

export type ComputeRepeatBarSegmentsOptions = {
  /** Base row height (typically one text line height) */
  lineHeight: number;
  /** Additional vertical gap introduced before a line when `p` is set */
  paragraphGap: number;
  /**
   * Portion of the line height used as overhang above the line.
   * 0 = none, 0.5 = half a line height, 1 = a full line height.
   */
  overhangTopPortion?: number;
  /**
   * Portion of the line height used as overhang below the line.
   * Defaults to overhangTopPortion.
   */
  overhangBottomPortion?: number;
  /**
   * Extra connector height in pixels that is used to visually close small gaps
   * between adjacent lines on the same level.
   * Added to extendUp/extendDown where the neighbouring line is active.
   */
  connectorPx?: number;
};

function clampInt(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function lineLevel(line: RepeatBarLine): number {
  const r = line.r;
  if (r === "1" || r === "2" || r === "3") return parseInt(r, 10);
  return 0;
}

/**
 * How many bars break after this line, counted from the innermost. `s: true` alone
 * means 1 — the historical behaviour every existing file relies on.
 */
function splitDepth(line: RepeatBarLine): number {
  const n = lineLevel(line);
  if (line.s !== true || n <= 0) return 0;
  const raw = line.sdepth;
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return Math.max(1, Math.min(n, Math.trunc(raw)));
  }
  return 1;
}

function splitAtLineLevel(line: RepeatBarLine, level: number): boolean {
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
export function computeRepeatBarSegments(
  lines: RepeatBarLine[],
  opts: ComputeRepeatBarSegmentsOptions
): RepeatBarSegment[][] {
  const levels = lines.map(lineLevel);
  const out: RepeatBarSegment[][] = [];
  // Allow small negative values to slightly trim the bar at the top.
  const topRatio = Math.max(-1, Math.min(1, opts.overhangTopPortion ?? 0.25));
  const bottomRatio = Math.max(
    -1,
    Math.min(1, opts.overhangBottomPortion ?? opts.overhangTopPortion ?? 0.25)
  );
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
        const prevActive =
          i > 0 &&
          (levels[i - 1] ?? 0) >= k &&
          !splitAtLineLevel(lines[i - 1], k);
        const nextActive =
          i < lines.length - 1 &&
          (levels[i + 1] ?? 0) >= k &&
          !splitAtLineLevel(lines[i], k);

        if (prevActive) extendUp += connector;
        if (nextActive) extendDown += connector;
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

