# LVR: a file format for hinários, and a PDF converter

This repository holds two things:

- **[The LVR format](LVR-File-Definition.md)**: a JSON format for an hinário, the
  collection of hinos sung in the Santo Daime tradition. It stores lyrics, metadata and
  the repetition bars printed next to the lines.
- **`lvr-convert`**: a JavaScript library and command line tool that turns the PDF of an
  hinário into a `.lvr` file. It works by fixed rules, without OCR or a language model:
  the same PDF always gives the same result, and the PDF never leaves your device.

Both come from [Livro da Floresta](https://www.livrodafloresta.com), whose app
"O Livro" reads and writes `.lvr` files.

## Command line

Needs Node 22.13 or newer.

```bash
npm install
node bin/lvr-convert.mjs hinario.pdf hinario.lvr --title "Title" --author "Name"
```

Without an output file the result goes to stdout. Without `--title` and `--author`, both
are read from the cover where possible.

## Library

It is not on npm; install it from GitHub, pinned to a tag. In Node:

```js
import { convert, pdfKind } from "@livrodafloresta/lvr-convert";
import { extractFile } from "@livrodafloresta/lvr-convert/node";

const ir = await extractFile("hinario.pdf");
if (pdfKind(ir) === "text") {
  const { lvr, report } = convert(ir, { hinarioTitle: "Title", hinarioAuthor: "" });
  console.log(JSON.stringify(lvr, null, 1));
}
```

In a browser, load pdf.js yourself and hand it in. `web/` is a complete example.

```js
const ir = await extractPdf(pdfjs, await file.arrayBuffer(), { onPage: (n, total) => {} });
```

- `extractPdf(pdfjs, data, opts)` reads the PDF. This is the slow part.
- `pdfKind(ir)` returns `"text"`, `"scan"` or `"empty"`. Only `"text"` can be converted.
- `convert(ir, opts)` returns `{ lvr, report }` within milliseconds, so you can call it
  again on every change in a form.

`report.questions` lists what the PDF leaves open, each with options and a
recommendation. The answers go back in as options:

| Option | Values | Question |
|---|---|---|
| `translations` | `none` (default), `only`, `both` | Keep translations of hinos? |
| `names` | `recebidopor`, `ofereceupara`, `ignore` | What is a plain name under a title? |
| `songAuthor` | `hinario`, `empty` | Who received the hinos without a name? |
| `keep` | list of keys | Take in pieces left out as prayers or headings? |

Pass `names` and `songAuthor` only when the user picks something other than the
recommendation. Without them, the converter decides hino by hino. All types are in
[src/index.d.ts](src/index.d.ts).

## What to expect

- **No scans.** Pages that are pictures have no text to read.
- **Check the result.** On our 29 test PDFs with 992 hinos, 88.6 % came out identical to
  our reference files (October 2026). The rules were developed on these same PDFs, so
  expect less on layouts they do not cover. The PDFs hold lyrics and are not published.
- **Mostly Portuguese.** The rules expect Portuguese hinos. German, English and other
  languages are recognised mainly to tell translations from originals.

## Development

```bash
npm test         # synthetic pages and a generated PDF, no real lyrics
npm run dev      # demo page: open a PDF, answer the questions, download the .lvr
npm run build    # the demo page as static files in dist/
```

The pipeline:

1. `src/extract.js`: PDF to words, painted shapes and images, read glyph by glyph.
2. `src/layout.js`: pages to regions (columns, several pages on one sheet) and lines.
3. `src/bars.js`: thin vertical shapes to repetition bars.
4. `src/convert.js`: lines to hinos, stanzas and metadata.

To see why a PDF converts the way it does, run `scripts/debug.mjs` (line roles),
`scripts/regions.mjs` (how pages split) or `scripts/bars-debug.mjs` (bars) on it.

pdf.js is pinned to an exact version, because the extraction reads its internal operator
list. Run the tests and convert real PDFs again before updating it.

**Please do not post lyrics or hinário PDFs** in issues, pull requests or tests, unless
you hold the rights. Describe the layout, or rebuild it with invented lines as in `test/`.

## License

[MIT](LICENSE), for the format description and the code. It does not cover hinos: the
rights to their lyrics stay with their holders. pdf.js, which the converter depends on,
is licensed under Apache 2.0.
