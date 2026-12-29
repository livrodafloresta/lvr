import { type Line } from "./types.ts";
/** A line as the file holds it: `ln` becomes `lnotation`, unknown fields follow. */
export declare function lineToLvr(line: Line): Record<string, unknown>;
/** A safe file name for an hinário: "{title}.lvr". */
export declare function lvrFileName(hinarioTitle: string): string;
