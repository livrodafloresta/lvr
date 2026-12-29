# Changelog

## 0.2.0

- New: the core (read, edit and write `.lvr`) and the elements `<lvr-viewer>` and
  `<lvr-hino-editor>`.
- **Breaking:** the package is now `@livrodafloresta/lvr`. The converter moved from
  `@livrodafloresta/lvr-convert` to `@livrodafloresta/lvr/convert`, its Node helper to
  `@livrodafloresta/lvr/convert/node`.
- **Breaking:** pdf.js is an optional peer dependency. Add `pdfjs-dist@6.3.289` yourself
  if you use the converter.

## 0.1.0

- The format definition and the PDF converter.
