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

import { computeRepeatBarSegments } from "../core/repeatBars.ts";
import type { Stanza } from "../core/types.ts";
import { adoptStyles, h } from "./dom.ts";
import { translator, type Translate } from "./i18n.ts";
import css from "./viewerStyles.ts";

export type ViewerHino = {
  hnumero: string;
  title: string;
  recebidopor?: string;
  notation?: string;
  ofereceupara?: string;
  missing?: boolean;
  stanzas: Stanza[];
};

const SVG_NS = "http://www.w3.org/2000/svg";

/** Sun, moon, stars: the end mark. Icons by Font Awesome (CC BY 4.0, see THIRD-PARTY-NOTICES.md). */
const SLE_PATHS = [
  "M320 32C328.4 32 336.3 36.4 340.6 43.7L396.1 136.3L500.9 110C509.1 108 517.8 110.4 523.7 116.3C529.6 122.2 532 131 530 139.1L503.7 243.8L596.4 299.3C603.6 303.6 608.1 311.5 608.1 319.9C608.1 328.3 603.7 336.2 596.4 340.5L503.7 396.1L530 500.8C532 509 529.6 517.7 523.7 523.6C517.8 529.5 509 532 500.9 530L396.2 503.7L340.7 596.4C336.4 603.6 328.5 608.1 320.1 608.1C311.7 608.1 303.8 603.7 299.5 596.4L243.9 503.7L139.2 530C131 532 122.4 529.6 116.4 523.7C110.4 517.8 108 509 110 500.8L136.2 396.1L43.6 340.6C36.4 336.2 32 328.4 32 320C32 311.6 36.4 303.7 43.7 299.4L136.3 243.9L110 139.1C108 130.9 110.3 122.3 116.3 116.3C122.3 110.3 131 108 139.2 110L243.9 136.2L299.4 43.6L301.2 41C305.7 35.3 312.6 31.9 320 31.9zM320 176C240.5 176 176 240.5 176 320C176 399.5 240.5 464 320 464C399.5 464 464 399.5 464 320C464 240.5 399.5 176 320 176zM320 416C267 416 224 373 224 320C224 267 267 224 320 224C373 224 416 267 416 320C416 373 373 416 320 416z",
  "M320 64C178.6 64 64 178.6 64 320C64 461.4 178.6 576 320 576C388.8 576 451.3 548.8 497.3 504.6C504.6 497.6 506.7 486.7 502.6 477.5C498.5 468.3 488.9 462.6 478.8 463.4C473.9 463.8 469 464 464 464C362.4 464 280 381.6 280 280C280 207.9 321.5 145.4 382.1 115.2C391.2 110.7 396.4 100.9 395.2 90.8C394 80.7 386.6 72.5 376.7 70.3C358.4 66.2 339.4 64 320 64z",
  "M479.9 375.9L452.1 424L507.8 424L480 375.9zM447.6 320L387.4 216L252.6 216L192.4 320L252.6 424L387.4 424L447.6 320zM512.3 320L570.7 420.9C574.2 426.9 576 433.7 576 440.6C576 462.3 558.4 480 536.6 480L419.6 480L358.3 585.8C350.5 599.6 335.8 608 320 608C304.2 608 289.5 599.6 281.6 585.8L220.3 480L103.3 480C81.6 480 63.9 462.4 63.9 440.6C63.9 433.7 65.7 426.9 69.2 420.9L127.7 320L69.3 219.1C65.8 213.1 64 206.3 64 199.4C64 177.6 81.6 160 103.4 160L220.4 160L281.7 54.2C289.5 40.4 304.2 32 320 32C335.8 32 350.5 40.4 358.4 54.2L419.7 160L536.7 160C558.4 160 576.1 177.6 576.1 199.4C576.1 206.3 574.3 213.1 570.8 219.1L512.3 320zM452.1 216L479.9 264.1L507.7 216L452 216zM355 160L320 99.6L285 160L355 160zM187.9 216L132.2 216L160 264.1L187.8 216zM160.1 375.9L132.3 424L188 424L160.2 375.9zM285 480L320 540.4L355 480L285 480z",
];

function sle(): HTMLElement {
  const wrap = h("div", { class: "sle", "aria-hidden": "true" });
  for (const d of SLE_PATHS) {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 640 640");
    svg.setAttribute("class", "sle__icon");
    svg.setAttribute("fill", "currentColor");
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", d);
    svg.appendChild(path);
    wrap.appendChild(svg);
  }
  return wrap;
}

const COLUMN_EM = 0.25;

/** What a copy takes, one line each. The line notation and the SLE stay out. */
const COPY_BLOCKS =
  ".line__text, .hino__number, .hino__title, .hino__author, .hino__notation, .hino__offered, .cover__title, .cover__author";

/**
 * The selected text, one line per block and an empty line between stanzas (and before
 * a `p` line, which shows a gap as well), between header and lyrics, and between hinos.
 */
function selectionText(root: ShadowRoot, range: Range): string {
  let out = "";
  let prevGroup: Element | null = null;
  for (const el of root.querySelectorAll(COPY_BLOCKS)) {
    if (!range.intersectsNode(el)) continue;
    const part = document.createRange();
    part.selectNodeContents(el);
    if (range.compareBoundaryPoints(Range.START_TO_START, part) > 0) part.setStart(range.startContainer, range.startOffset);
    if (range.compareBoundaryPoints(Range.END_TO_END, part) < 0) part.setEnd(range.endContainer, range.endOffset);
    const text = part.toString();
    const group = el.closest(".strophe, .hino__header, .cover, .hino__offered");
    if (prevGroup != null) {
      out += group !== prevGroup || el.closest(".line--paragraph") ? "\n\n" : "\n";
    }
    out += text;
    prevGroup = group;
  }
  return out;
}

/** The selection inside `root` as a live Range, or null when it lies elsewhere. */
function selectionIn(root: ShadowRoot): Range | null {
  const sel = document.getSelection();
  // No `isCollapsed` here: for a selection inside a shadow root it reports true.
  if (sel == null || sel.rangeCount === 0) return null;
  const composed = (sel as Selection & { getComposedRanges?: (o: unknown) => StaticRange[] }).getComposedRanges;
  const r = composed
    ? composed.call(sel, { shadowRoots: [root] })[0]
    : ((root as ShadowRoot & { getSelection?: () => Selection | null }).getSelection?.()?.getRangeAt(0) ?? null);
  if (r == null || r.collapsed || !root.contains(r.startContainer) || !root.contains(r.endContainer)) return null;
  const range = document.createRange();
  range.setStart(r.startContainer, r.startOffset);
  range.setEnd(r.endContainer, r.endOffset);
  return range;
}

function lineLevel(r: string | undefined): number {
  return r === "1" || r === "2" || r === "3" ? parseInt(r, 10) : 0;
}

function renderStanza(stanza: Stanza): HTMLElement {
  const segments = computeRepeatBarSegments(stanza.l, {
    lineHeight: 1,
    paragraphGap: 0,
    overhangTopPortion: 0,
    overhangBottomPortion: 0,
    connectorPx: 1,
  });
  const maxLevel = Math.max(1, ...stanza.l.map((line) => lineLevel(line.r)));
  const el = h("div", { class: "strophe" });
  stanza.l.forEach((line, i) => {
    const bars = h("div", { class: "line__bars", "aria-hidden": "true" });
    for (const seg of (segments[i] ?? []).slice().sort((a, b) => a.level - b.level)) {
      const layer = h("span", { class: "line__bar" });
      layer.style.insetInlineEnd = `${Math.max(0, maxLevel - seg.level) * COLUMN_EM}em`;
      layer.style.top = `${-seg.extendUp}em`;
      layer.style.height = `${1 + seg.extendUp + seg.extendDown}em`;
      bars.appendChild(layer);
    }
    el.appendChild(
      h(
        "div",
        { class: `line${line.p ? " line--paragraph" : ""}` },
        h("div", { class: "line__lnotation" }, line.ln ?? ""),
        bars,
        h("div", { class: "line__content" }, h("span", { class: "line__text" }, line.t))
      )
    );
  });
  return el;
}

function renderHino(
  hino: ViewerHino,
  opts?: { showAuthor?: boolean; t?: Translate }
): HTMLElement {
  const showAuthor = !!hino.recebidopor && opts?.showAuthor !== false;
  const t = opts?.t ?? translator("en");
  const offered = hino.ofereceupara ? t("offeredTo", { name: hino.ofereceupara }) : "";
  // Without an author, "offered to" takes its place in the
  // row under the title; with one, it goes below the last stanza.
  const offeredInHeader = !!offered && !showAuthor;
  const meta =
    showAuthor || offeredInHeader || hino.notation
      ? h(
          "div",
          { class: "hino__meta" },
          showAuthor
            ? h("p", { class: "hino__author" }, hino.recebidopor ?? "")
            : offeredInHeader
              ? h("p", { class: "hino__author" }, offered)
              : h("span"),
          hino.notation ? h("p", { class: "hino__notation" }, hino.notation) : null
        )
      : null;
  const body = h("div", { class: "hino__body" });
  hino.stanzas.forEach((stanza, i) => {
    if (i === hino.stanzas.length - 1) {
      body.appendChild(
        h(
          "div",
          { class: "hino__last" },
          renderStanza(stanza),
          offered && !offeredInHeader ? h("p", { class: "hino__offered" }, offered) : null,
          sle()
        )
      );
    } else {
      body.appendChild(renderStanza(stanza));
    }
  });
  return h(
    "article",
    { class: `hino${hino.missing ? " hino--missing" : ""}` },
    h(
      "header",
      { class: "hino__header" },
      h(
        "div",
        { class: "hino__heading" },
        h("div", { class: "hino__number" }, hino.hnumero),
        h("div", { class: "hino__rule" }),
        h("h2", { class: "hino__title" }, hino.title)
      ),
      meta
    ),
    body
  );
}

export type ViewerCover = { title: string; recebidopor: string };

export class LvrViewer extends HTMLElement {
  private root: ShadowRoot;
  private host: HTMLElement;
  private _hinos: ViewerHino[] = [];
  private _cover: ViewerCover | null = null;
  static observedAttributes = ["lang", "hide-author", "pages"];
  private timer = 0;
  private rendered = new WeakMap<ViewerHino, HTMLElement>();
  private coverEl: { cover: ViewerCover; el: HTMLElement } | null = null;
  private renderedShowAuthor: boolean | null = null;
  private pending: number | null = null;
  private resize: ResizeObserver | null = null;
  private _scroller: HTMLElement | null = null;

  constructor() {
    super();
    this.root = this.attachShadow({ mode: "open" });
    adoptStyles(this.root, css);
    this.host = h("div", { class: "page", part: "page" });
    this.root.appendChild(this.host);
  }

  // A selection in a shadow root counts as the body's: the copy event goes there.
  private onCopy = (e: ClipboardEvent) => {
    const range = selectionIn(this.root);
    if (range == null || e.clipboardData == null) return;
    e.preventDefault();
    e.clipboardData.setData("text/plain", selectionText(this.root, range));
  };

  connectedCallback() {
    document.addEventListener("copy", this.onCopy);
  }

  disconnectedCallback() {
    document.removeEventListener("copy", this.onCopy);
  }

  get hinos(): ViewerHino[] {
    return this._hinos;
  }

  set hinos(value: ViewerHino[]) {
    this._hinos = value;
    // Typing sets this on every keystroke, and a long hino (941 lines exist) is a full
    // rebuild; the preview may trail the typing by a moment.
    this.schedule();
  }

  set cover(value: ViewerCover | null) {
    this._cover = value;
    this.schedule();
  }

  /** The element that scrolls the viewer; `reveal` moves it. */
  set scroller(el: HTMLElement | null) {
    this.resize?.disconnect();
    this._scroller = el;
    // A hidden preview (another tab, another mode) has no geometry: reveal when it shows.
    // The viewer's own box is watched too; the scroller's alone missed coming back.
    this.resize = el ? new ResizeObserver(() => this.applyReveal()) : null;
    if (el) {
      this.resize!.observe(el);
      this.resize!.observe(this);
    }
  }

  /** Scrolls to hino `index` (in `hinos`), now or as soon as it is rendered and visible. */
  reveal(index: number) {
    this.pending = index;
    if (!this.timer) this.applyReveal();
  }

  attributeChangedCallback() {
    this.rendered = new WeakMap();
    this.coverEl = null;
    this.render();
  }

  private schedule() {
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.render(), 90);
  }

  private render() {
    clearTimeout(this.timer);
    this.timer = 0;
    // One author for the whole hinário is on the cover already.
    const authors = new Set(this._hinos.map((x) => x.recebidopor?.trim()).filter((name) => !!name));
    const showAuthor = !this.hasAttribute("hide-author") && authors.size !== 1;
    if (showAuthor !== this.renderedShowAuthor) this.rendered = new WeakMap();
    this.renderedShowAuthor = showAuthor;
    const pages = this.hasAttribute("pages");
    const t = translator(this.getAttribute("lang") ?? document.documentElement.lang);
    const want: HTMLElement[] = [];
    const cover = pages ? this._cover : null;
    if (cover) {
      if (this.coverEl?.cover !== cover) this.coverEl = { cover, el: renderCover(cover) };
      want.push(this.coverEl.el);
    }
    for (const hino of this._hinos) {
      let el = this.rendered.get(hino);
      if (!el) {
        el = renderHino(hino, { showAuthor, t });
        if (pages) el = h("div", { class: "sheet" }, el);
        this.rendered.set(hino, el);
      }
      want.push(el);
    }
    // Moves only what changed, so the scroll position holds while typing.
    want.forEach((el, i) => {
      if (this.host.children[i] !== el) this.host.insertBefore(el, this.host.children[i] ?? null);
    });
    while (this.host.children.length > want.length) this.host.lastElementChild!.remove();
    this.applyReveal();
  }

  private applyReveal() {
    const scroller = this._scroller;
    const index = this.pending;
    if (index == null || !scroller || this.timer || scroller.clientHeight === 0) return;
    const el = this.rendered.get(this._hinos[index]);
    if (!el) return;
    this.pending = null;
    const gap = parseFloat(getComputedStyle(scroller).paddingTop) || 0;
    scroller.scrollTop += el.getBoundingClientRect().top - scroller.getBoundingClientRect().top - gap;
  }
}

/** The first sheet: the hinário's title and who received it. */
function renderCover(cover: ViewerCover): HTMLElement {
  return h(
    "div",
    { class: "sheet sheet--cover" },
    h(
      "div",
      { class: "cover" },
      h("h1", { class: "cover__title" }, cover.title),
      h("div", { class: "hino__rule" }),
      cover.recebidopor ? h("p", { class: "cover__author" }, cover.recebidopor) : null
    )
  );
}

if (!customElements.get("lvr-viewer")) customElements.define("lvr-viewer", LvrViewer);

declare global {
  interface HTMLElementTagNameMap {
    "lvr-viewer": LvrViewer;
  }
}
