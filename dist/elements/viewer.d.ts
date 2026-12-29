/**
 * `<lvr-viewer>`: shows hinos as they are printed, with repetition bars.
 *
 * The header has the number, the title and a row with author and notation; "offered to"
 * takes the author's place when there is no author shown.
 *
 * Usage: `viewer.hinos = [{ hnumero, title, recebidopor, notation, stanzas }]`.
 * The author shows only when the hinos have several; `hide-author`
 * hides it always.
 * Attributes: `lang` (else the page's), `hide-author`, `pages` (each hino
 * on a sheet of its own, after `viewer.cover` if set).
 *
 * An hino object that comes again keeps its rendered element: hand over the same object
 * for an unchanged hino, and a whole hinário costs one hino per edit. `reveal(i)` scrolls
 * `scroller` to hino i once it is rendered and visible.
 *
 * Copying a selection goes through `selectionText`: the browser's own text has no empty
 * line between stanzas (they are divs), so pasting it into the editor lost them.
 */
import type { Stanza } from "../core/types.ts";
export type ViewerHino = {
    hnumero: string;
    title: string;
    recebidopor?: string;
    notation?: string;
    ofereceupara?: string;
    missing?: boolean;
    stanzas: Stanza[];
};
export type ViewerCover = {
    title: string;
    recebidopor: string;
};
export declare class LvrViewer extends HTMLElement {
    private root;
    private host;
    private _hinos;
    private _cover;
    static observedAttributes: string[];
    private timer;
    private rendered;
    private coverEl;
    private renderedShowAuthor;
    private pending;
    private resize;
    private _scroller;
    constructor();
    private onCopy;
    connectedCallback(): void;
    disconnectedCallback(): void;
    get hinos(): ViewerHino[];
    set hinos(value: ViewerHino[]);
    set cover(value: ViewerCover | null);
    /** The element that scrolls the viewer; `reveal` moves it. */
    set scroller(el: HTMLElement | null);
    /** Scrolls to hino `index` (in `hinos`), now or as soon as it is rendered and visible. */
    reveal(index: number): void;
    attributeChangedCallback(): void;
    private schedule;
    private render;
    private applyReveal;
}
declare global {
    interface HTMLElementTagNameMap {
        "lvr-viewer": LvrViewer;
    }
}
