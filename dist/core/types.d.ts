/** One line of lyrics, as the library holds it in memory. */
export type Line = {
    t: string;
    /** Repetition bars beside the line: "1", "2" or "3". */
    r?: string;
    /** Line notation, left of the bars. The file calls this field `lnotation`. */
    ln?: string;
    /** The innermost bar breaks after this line. */
    s?: boolean;
    /**
     * How many bars break after this line, counted from the innermost. Only meaningful
     * together with `s: true`, which on its own means 1.
     */
    sdepth?: number;
    /** Paragraph gap before this line, within the stanza. */
    p?: boolean;
};
export type Stanza = {
    l: Line[];
};
/** Line fields this library knows. Anything else is carried through verbatim. */
export declare const KNOWN_LINE_FIELDS: readonly ["t", "r", "ln", "s", "sdepth", "p"];
