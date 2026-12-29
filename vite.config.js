import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const projectRoot = fileURLToPath(new URL(".", import.meta.url)).replace(/\/$/, "");

/**
 * Build only: pdf.js loads its image decoders by file name from one
 * folder (`wasmUrl` in web/pdfjs.js), so they keep their names, in `assets/pdfjs/`,
 * together with the licences of pdf.js and of the decoders.
 */
const pdfjsFiles = {
  name: "pdfjs-files",
  apply: "build",
  generateBundle() {
    const pkg = path.resolve(projectRoot, "node_modules", "pdfjs-dist");
    const wasm = path.join(pkg, "wasm");
    const files = [["LICENSE", path.join(pkg, "LICENSE")]];
    for (const name of fs.readdirSync(wasm)) {
      if (/^(jbig2|openjpeg|qcms_bg)\.wasm$|^LICENSE_/.test(name)) files.push([name, path.join(wasm, name)]);
    }
    for (const [name, from] of files) this.emitFile({ type: "asset", fileName: `assets/pdfjs/${name}`, source: fs.readFileSync(from) });
  },
};

/**
 * The demo pages in web/ (npm run dev; npm run build:web writes web-dist/, a folder that runs
 * on any static web space). Test PDFs go to samples/ (ignored by git, they hold
 * lyrics) and open with ?pdf=/@fs/<absolute path>.
 *
 * The worker gets `.js`, not pdf.js's `.mjs`: a module worker needs a JavaScript MIME
 * type, and not every server sends one for `.mjs`.
 */
export default defineConfig({
  root: "web",
  base: "./",
  plugins: [pdfjsFiles],
  server: {
    fs: { allow: [projectRoot] },
  },
  build: {
    outDir: "../web-dist",
    emptyOutDir: true,
    target: "es2020",
    // pdf.js is one chunk of its own, loaded when a PDF is opened.
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      input: ["index.html", "editor.html"].map((f) => path.join(projectRoot, "web", f)),
      output: {
        assetFileNames: (asset) =>
          asset.names.some((n) => n.includes("pdf.worker")) ? "assets/pdf-worker-[hash].js" : "assets/[name]-[hash][extname]",
      },
    },
  },
});
