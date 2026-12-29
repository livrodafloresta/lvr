# LVR: a file format for hinários, and its JavaScript library

`.lvr` is a JSON format for an hinário, the collection of hinos sung in the Santo Daime
tradition. It stores lyrics, metadata and the repetition bars printed next to the lines.
This repository holds the [definition of the format](LVR-File-Definition.md) and one
package with three parts:

| Import | What it does | Needs |
|---|---|---|
| `@livrodafloresta/lvr` | read, edit and write `.lvr` | nothing |
| `@livrodafloresta/lvr/elements` | `<lvr-viewer>` and `<lvr-hino-editor>` | a browser |
| `@livrodafloresta/lvr/convert` | turn the PDF of an hinário into `.lvr` | pdf.js |

It comes from [Livro da Floresta](https://www.livrodafloresta.com), whose app "O Livro"
reads and writes `.lvr` files.

## Install

It is not on npm. Install it from GitHub, pinned to a tag:

```bash
npm install "github:livrodafloresta/lvr#v0.2.0"
```

Only the converter needs pdf.js; add `pdfjs-dist@6.3.289` if you use it.

## Read, edit, write

```js
import { parseLvr, serializeLvr, updateHino } from "@livrodafloresta/lvr";

const { document, warnings } = parseLvr(text); // throws LvrParseError
const first = document.hinos[0];
const changed = updateHino(document, first.key, { title: "A Estrela" });
const newText = serializeLvr(changed);
```

A document is never changed in place: every function returns a new one, so undo is a stack
of documents. Fields the library does not know survive reading and writing.

- **Documents:** `createDocument`, `createHino`, `updateHinario`, `updateHino`,
  `setHinoLines`, `insertHino`, `removeHino`, `moveHino`, `documentProblems`,
  `toLvrObject`, `lvrFileName`
- **Numbers:** `nextNumber`, `dealNumbers`, `renumberSequential`, `compareNatural`
- **Lyrics as rows:** an editor works on one flat list in which an empty row is a gap.
  `stanzasToLines` and `linesToStanzas` convert; `changeBar`, `changeSplit`, `toggleGap`,
  `breakLine` and others in [src/core/lyrics.ts](src/core/lyrics.ts) change it.
- **Drawing bars:** `computeRepeatBarSegments`

One difference to the file: a line's notation is `ln` in memory and `lnotation` in the file.

## Elements

```js
import { ensureEditable, setHinoLines, stanzasToLines } from "@livrodafloresta/lvr";
import "@livrodafloresta/lvr/elements"; // registers both elements

viewer.hinos = document.hinos;

editor.lines = hino.lines ?? ensureEditable(stanzasToLines(hino.stanzas));
editor.addEventListener("lvr-lines-change", (e) => {
  document = setHinoLines(document, hino.key, e.detail.lines);
  editor.lines = e.detail.lines;
});
```

They are plain custom elements and work with any framework. [web/editor.js](web/editor.js)
is a complete example with undo, opening and saving.

**`<lvr-viewer>`** shows hinos as they are printed.
- Properties: `hinos`, `cover` (`{ title, recebidopor }`, shown with `pages`), `scroller`
  (the element that scrolls it). `reveal(index)` scrolls to a hino.
- Attributes: `lang`, `hide-author`, `pages` (each hino on a sheet of its own).

**`<lvr-hino-editor>`** edits the lyrics of one hino.
- Property: `lines`. Methods: `focusFirstLine()`, and `resetCursor()` when you show
  another hino.
- Event: `lvr-lines-change` with `{ lines, coalesce }`. Changes in a row with the same
  `coalesce` key are keystrokes in one line and belong in one undo step.
- Attributes: `lang`, `keyboard` (set it while an on-screen keyboard is open, for a
  smaller toolbar).

Texts come in English, Brazilian Portuguese and Spanish. `registerStrings(lang, strings)`
adds a language or changes texts.

Colours are CSS custom properties on the element:

- Viewer: `--lvr-paper`, `--lvr-ink`, `--lvr-ink-strong`, `--lvr-ink-muted`, `--lvr-bar`,
  `--lvr-rule`, `--lvr-font-size`
- Editor: `--lvr-bg`, `--lvr-input-bg`, `--lvr-border`, `--lvr-text`, `--lvr-muted`,
  `--lvr-accent`, `--lvr-accent-on`, `--lvr-selected`, `--lvr-selected-gap`,
  `--lvr-range`, `--lvr-caret`, `--lvr-bar`, `--lvr-row-height`

Both use the fonts Lora and Public Sans if the page loads them, else system fonts.

## Convert a PDF

The converter works by fixed rules, without OCR or a language model: the same PDF always
gives the same result, and the PDF never leaves your device.

On the command line, in a clone of this repository (Node 22.13 or newer):

```bash
npm install
node bin/lvr-convert.mjs hinario.pdf hinario.lvr --title "Title" --author "Name"
```

Without an output file the result goes to stdout. Without `--title` and `--author`, both
are read from the cover where possible.

In Node:

```js
import { convert, pdfKind } from "@livrodafloresta/lvr/convert";
import { extractFile } from "@livrodafloresta/lvr/convert/node";

const ir = await extractFile("hinario.pdf");
if (pdfKind(ir) === "text") {
  const { lvr, report } = convert(ir, { hinarioTitle: "Title", hinarioAuthor: "" });
}
```

In a browser, load pdf.js yourself and hand it in, as [web/main.js](web/main.js) does:

```js
const ir = await extractPdf(pdfjs, await file.arrayBuffer(), { onPage: (n, total) => {} });
```

- `extractPdf(pdfjs, data, opts)` reads the PDF. This is the slow part.
- `pdfKind(ir)` returns `"text"`, `"scan"` or `"empty"`. Only `"text"` can be converted.
- `convert(ir, opts)` returns `{ lvr, report }` within milliseconds, so you can call it
  again on every change in a form. `lvr` is the object a file holds:
  `parseLvr(JSON.stringify(lvr))` makes a document of it.

`report.questions` lists what the PDF leaves open, each with options and a
recommendation. The answers go back in as options:

| Option | Values | Question |
|---|---|---|
| `translations` | `none` (default), `only`, `both` | Keep translations of hinos? |
| `names` | `recebidopor`, `ofereceupara`, `ignore` | What is a plain name under a title? |
| `songAuthor` | `hinario`, `empty` | Who received the hinos without a name? |
| `keep` | list of keys | Take in pieces left out as prayers or headings? |

Pass `names` and `songAuthor` only when the user picks something other than the
recommendation. Without them, the converter decides hino by hino.

What to expect:

- **No scans.** Pages that are pictures have no text to read.
- **Check the result.** On our 29 test PDFs with 992 hinos, 88.6 % came out identical to
  our reference files (October 2026). The rules were developed on these same PDFs, so
  expect less on layouts they do not cover. The PDFs hold lyrics and are not published.
- **Mostly Portuguese.** The rules expect Portuguese hinos. German, English and other
  languages are recognised mainly to tell translations from originals.

## Development

Needs Node 22.18 or newer.

```bash
npm test             # invented lyrics and a generated PDF
npm run build        # core and elements into dist/, which is committed
npm run dev          # demo pages: / converts a PDF, /editor.html shows the elements
```

Commit `dist/` together with the source; the tests on GitHub check that they match.

How the converter works:

1. `extract.js`: PDF to words, painted shapes and images, read glyph by glyph.
2. `layout.js`: pages to regions (columns, several pages on one sheet) and lines.
3. `bars.js`: thin vertical shapes to repetition bars.
4. `convert.js`: lines to hinos, stanzas and metadata.

To see why a PDF converts the way it does, run `scripts/debug.mjs` (line roles),
`scripts/regions.mjs` (how pages split) or `scripts/bars-debug.mjs` (bars) on it.

pdf.js is pinned to an exact version, because the extraction reads its internal operator
list. Run the tests and convert real PDFs again before updating it.

**Please do not post lyrics or hinário PDFs** in issues, pull requests or tests, unless
you hold the rights. Describe the layout, or rebuild it with invented lines as in `test/`.

## License

[MIT](LICENSE), for the format description and the code. A few icons have
[their own licences](THIRD-PARTY-NOTICES.md). The licence does not cover hinos: the rights
to their lyrics stay with their holders.
