import type { LvrHino } from "./document.ts";
/** Sorts hino numbers the way people read them: 2 before 10, 12 before "12a". */
export declare function compareNatural(a: string, b: string): number;
/**
 * After a reorder, position decides the number: the numbers the hinário already has
 * are dealt out again in list order. The SET is kept, so an hinário that starts at 0,
 * carries a "12a" or a duplicate (many do) survives being reordered.
 */
export declare function dealNumbers(hinos: LvrHino[]): LvrHino[];
/** Numbers the hinos 1 to n in list order. */
export declare function renumberSequential(hinos: LvrHino[]): LvrHino[];
/** The number a hino added after `index` gets: one past the highest plain number. */
export declare function nextNumber(hinos: LvrHino[]): string;
