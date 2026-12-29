/** The core: reading, editing and writing `.lvr`. No DOM, no dependencies. */

export type { Line, Stanza } from "./types.ts";
export { LvrParseError } from "./parse.ts";
export type { LvrParseErrorCode, LvrWarning, LvrWarningCode } from "./parse.ts";
export { lineToLvr, lvrFileName } from "./serialize.ts";
export {
  createDocument,
  createHino,
  documentProblems,
  insertHino,
  moveHino,
  parseLvr,
  removeHino,
  serializeLvr,
  setHinoLines,
  toLvrObject,
  updateHinario,
  updateHino,
} from "./document.ts";
export type { DocumentProblem, HinoFields, LvrDocument, LvrHino } from "./document.ts";
export { compareNatural, dealNumbers, nextNumber, renumberSequential } from "./numbering.ts";
export * from "./lyrics.ts";
export { computeRepeatBarSegments } from "./repeatBars.ts";
export type { ComputeRepeatBarSegmentsOptions, RepeatBarLine, RepeatBarSegment } from "./repeatBars.ts";
