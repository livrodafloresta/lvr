#!/usr/bin/env node
// Convert one PDF on the command line.
//   lvr-convert file.pdf [out.lvr] [--title "…"] [--author "…"]
// Without out.lvr the .lvr goes to stdout. Without --title the cover's title (or the
// file name) is used.
import fs from "node:fs";
import path from "node:path";
import { extractFile } from "../src/convert/node.js";
import { convert } from "../src/convert/convert.js";

const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(name);
  if (i < 0) return undefined;
  const v = args[i + 1];
  args.splice(i, 2);
  return v;
};
const title = opt("--title");
const author = opt("--author");
const [file, out] = args;
if (!file) {
  console.error("usage: lvr-convert file.pdf [out.lvr] [--title …] [--author …]");
  process.exit(2);
}
const { lvr, report } = convert(await extractFile(file), {
  ...(title != null ? { hinarioTitle: title } : {}),
  ...(author != null ? { hinarioAuthor: author } : {}),
});
if (!lvr.hinario.title) lvr.hinario.title = path.basename(file).replace(/\.pdf$/i, "").replace(/[_-]+/g, " ");
const json = JSON.stringify(lvr, null, 1);
if (out) fs.writeFileSync(out, json);
else process.stdout.write(json + "\n");
console.error(`${lvr.songs.length} hinos${report.dropped.length ? `, left out: ${report.dropped.map((d) => `${d.title || "(no title)"} (${d.lang})`).join(", ")}` : ""}`);
