/** The elements' texts. Portuguese is Brazilian, Spanish neutral. */
declare const en: {
    bar: string;
    split: string;
    emptyLine: string;
    notation: string;
    less: string;
    more: string;
    hint: string;
    notationPrompt: string;
    notationPlaceholder: string;
    placeholder: string;
    ok: string;
    cancel: string;
    offeredTo: string;
};
export type StringKey = keyof typeof en;
export type Strings = Record<StringKey, string>;
/**
 * Adds a language or changes texts of an existing one; what is left out falls back to
 * English. Call it before the elements are created, or set their `lang` again.
 */
export declare function registerStrings(lang: string, strings: Partial<Strings>): void;
export type Translate = (key: StringKey, vars?: Record<string, string>) => string;
/** Texts for a language tag: "pt-BR" takes "pt-br" if registered, else "pt", else English. */
export declare function translator(lang: string | null | undefined): Translate;
export {};
