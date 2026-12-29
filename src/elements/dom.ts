/** Minimal DOM helpers, so the elements need no framework. */

type Child = Node | string | null | undefined | false;
type Attrs = Record<string, string | number | boolean | null | undefined | EventListener>;

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs?: Attrs | null,
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [key, value] of Object.entries(attrs)) {
      if (value == null || value === false) continue;
      if (key.startsWith("on") && typeof value === "function") {
        el.addEventListener(key.slice(2).toLowerCase(), value as EventListener);
      } else if (key === "class") {
        el.className = String(value);
      } else if (value === true) {
        el.setAttribute(key, "");
      } else {
        el.setAttribute(key, String(value));
      }
    }
  }
  append(el, children);
  return el;
}

export function append(parent: Node, children: Child[]) {
  for (const child of children) {
    if (child == null || child === false) continue;
    parent.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
  }
}

/**
 * For every text field: lyrics are not addresses or logins, and an archaic spelling is
 * no typo. The `data-*` ones are what 1Password, LastPass and Bitwarden check.
 */
export const NO_AUTOFILL = {
  autocomplete: "off",
  autocorrect: "off",
  spellcheck: "false",
  "data-1p-ignore": "true",
  "data-lpignore": "true",
  "data-bwignore": "true",
  "data-form-type": "other",
} as const;

const SVG_NS = "http://www.w3.org/2000/svg";

/** An inline icon from a single path, `currentColor`, sized by CSS. */
export function icon(path: string, viewBox = "0 0 24 24", cls = "icon"): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", viewBox);
  svg.setAttribute("class", cls);
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  const p = document.createElementNS(SVG_NS, "path");
  p.setAttribute("d", path);
  svg.appendChild(p);
  return svg;
}

/** Stroke paths from Lucide (ISC licence, see THIRD-PARTY-NOTICES.md). */
export const ICONS = {
  plus: "M5 12h14M12 5v14",
  minus: "M5 12h14",
  pencil:
    "M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497zM15 5l4 4",
};

/** One stylesheet object per CSS text, adopted by every shadow root that needs it. */
const sheetCache = new Map<string, CSSStyleSheet | null>();

export function adoptStyles(root: ShadowRoot, cssText: string) {
  let sheet = sheetCache.get(cssText);
  if (sheet === undefined) {
    try {
      sheet = new CSSStyleSheet();
      sheet.replaceSync(cssText);
    } catch {
      sheet = null;
    }
    sheetCache.set(cssText, sheet);
  }
  if (sheet != null && "adoptedStyleSheets" in root) {
    root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
  } else {
    root.appendChild(h("style", null, cssText));
  }
}
