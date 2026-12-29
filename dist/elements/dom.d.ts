/** Minimal DOM helpers, so the elements need no framework. */
type Child = Node | string | null | undefined | false;
type Attrs = Record<string, string | number | boolean | null | undefined | EventListener>;
export declare function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs?: Attrs | null, ...children: Child[]): HTMLElementTagNameMap[K];
export declare function append(parent: Node, children: Child[]): void;
/**
 * For every text field: lyrics are not addresses or logins, and an archaic spelling is
 * no typo. The `data-*` ones are what 1Password, LastPass and Bitwarden check.
 */
export declare const NO_AUTOFILL: {
    readonly autocomplete: "off";
    readonly autocorrect: "off";
    readonly spellcheck: "false";
    readonly "data-1p-ignore": "true";
    readonly "data-lpignore": "true";
    readonly "data-bwignore": "true";
    readonly "data-form-type": "other";
};
/** An inline icon from a single path, `currentColor`, sized by CSS. */
export declare function icon(path: string, viewBox?: string, cls?: string): SVGSVGElement;
/** Stroke paths from Lucide (ISC licence, see THIRD-PARTY-NOTICES.md). */
export declare const ICONS: {
    plus: string;
    minus: string;
    pencil: string;
};
export declare function adoptStyles(root: ShadowRoot, cssText: string): void;
export {};
