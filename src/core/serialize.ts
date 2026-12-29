import { KNOWN_LINE_FIELDS, type Line } from "./types.ts";

/** A line as the file holds it: `ln` becomes `lnotation`, unknown fields follow. */
export function lineToLvr(line: Line): Record<string, unknown> {
  // Key order follows LVR-File-Definition §3.3: t, r, lnotation, s, sdepth, p.
  const o: Record<string, unknown> = { t: line.t ?? "" };
  if (line.r != null) o.r = line.r;
  if (line.ln != null && line.ln !== "") o.lnotation = line.ln;
  if (line.s === true) o.s = true;
  if (line.s === true && typeof line.sdepth === "number" && line.sdepth > 1) {
    o.sdepth = line.sdepth;
  }
  if (line.p === true) o.p = true;

  // Fields written by a newer version are carried through rather than dropped, so a
  // round trip never silently degrades a file it did not fully
  // understand.
  const known = new Set<string>([...KNOWN_LINE_FIELDS, "lnotation"]);
  for (const [key, value] of Object.entries(line as Record<string, unknown>)) {
    if (known.has(key) || value === undefined) continue;
    o[key] = value;
  }
  return o;
}

/** A safe file name for an hinário: "{title}.lvr". */
export function lvrFileName(hinarioTitle: string): string {
  const trimmed = (hinarioTitle || "hinario").trim() || "hinario";
  const safe = trimmed
    .replace(/[/\\?%*:|"<>]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
  return `${safe}.lvr`;
}
