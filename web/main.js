/**
 * Developer page: pick a PDF, read it with pdf.js, convert, answer the review questions,
 * download the .lvr. `?pdf=<url>` loads a PDF from the dev server instead (for testing).
 */

import { extractPdf, pdfKind, convert } from "../src/convert/index.js";

const $ = (id) => document.getElementById(id);
let ir = null;
let fileName = "hinario";
let result = null;
// asked once per PDF, from the first conversion: only what came up in it
let questions = [];

/** What the form says for each question and option (developer page: English). */
const TEXT = {
  translations: {
    label: (q) => `Translations (${q.count} found)`,
    none: "No translations", only: "Only the translations", both: "Original and translation",
  },
  names: {
    label: (q) => `A plain name under the title (${q.count} hinos) is`,
    recebidopor: "who received it (recebidopor)", ofereceupara: "whom it was offered to (ofereceupara)",
    ignore: "nothing: leave it out",
  },
  songAuthor: {
    label: (q) => `Hinos without a name of their own (${q.count})`,
    hinario: "take the hinário author", empty: "stay without an author",
  },
  keep: { label: () => "Left out as no hino: take in after all" },
  reasons: { prayer: "a prayer", "no lyrics": "a heading without lyrics" },
};

$("file").addEventListener("change", async (ev) => {
  const file = ev.target.files?.[0];
  if (!file) return;
  fileName = file.name.replace(/\.pdf$/i, "");
  await open(await file.arrayBuffer());
});

for (const id of ["title", "author"]) $(id).addEventListener("input", run);
$("questions").addEventListener("change", run);
$("download").addEventListener("click", download);
$("json").addEventListener("click", () => {
  $("out").classList.toggle("hidden");
  $("out").textContent = JSON.stringify(result?.lvr ?? null, null, 1);
});

const preset = new URLSearchParams(location.search).get("pdf");
if (preset) {
  fileName = decodeURIComponent(preset.split("/").pop()).replace(/\.pdf$/i, "");
  fetch(preset).then((r) => r.arrayBuffer()).then(open, (e) => status(`Could not load ${preset}: ${e}`, true));
}

function status(text, warn = false) {
  $("status").textContent = text;
  $("status").classList.toggle("warn", warn);
}

async function open(data) {
  $("review").classList.add("hidden");
  $("result").classList.add("hidden");
  status("Loading pdf.js …");
  const t0 = performance.now();
  try {
    const { default: pdfjs, wasmUrl } = await import("./pdfjs.js");
    ir = await extractPdf(pdfjs, data, { wasmUrl, onPage: (n, total) => status(`Reading page ${n} of ${total} …`) });
  } catch (e) {
    status(`This PDF could not be read: ${e.message ?? e}`, true);
    return;
  }
  const kind = pdfKind(ir);
  if (kind !== "text") {
    status(kind === "scan"
      ? "This PDF holds pictures of pages (a scan), no text: it cannot be converted without OCR."
      : "This PDF has no text.", true);
    return;
  }
  const first = convert(ir);
  // a .lvr needs a hinário title: without one on the cover, the file name stands in
  $("title").value = first.lvr.hinario.title || fileName.replace(/[_-]+/g, " ").trim();
  $("author").value = first.lvr.hinario.recebidopor ?? "";
  questions = first.report.questions;
  renderQuestions();
  run();
  status(`${ir.pages.length} pages read in ${((performance.now() - t0) / 1000).toFixed(1)} s.`);
}

/** One select per question, the recommended option chosen; checkboxes for "keep". */
function renderQuestions() {
  $("questions").replaceChildren(...questions.map((q) => {
    const text = TEXT[q.id];
    if (q.multiple) {
      const fs = document.createElement("fieldset");
      const legend = document.createElement("legend");
      legend.textContent = text.label(q);
      fs.append(legend, ...q.items.map((item) => {
        const label = document.createElement("label");
        const box = document.createElement("input");
        box.type = "checkbox";
        box.name = q.id;
        box.value = item.key;
        label.append(box, `${item.title || "(no title)"} (${TEXT.reasons[item.reason] ?? item.reason}, page ${item.page})`);
        return label;
      }));
      return fs;
    }
    const div = document.createElement("div");
    const label = document.createElement("label");
    label.htmlFor = `q-${q.id}`;
    label.textContent = text.label(q);
    const select = document.createElement("select");
    select.id = `q-${q.id}`;
    select.name = q.id;
    for (const value of q.options) {
      const opt = new Option(`${text[value]}${value === q.recommended ? " (recommended)" : ""}`, value, false, value === q.recommended);
      select.append(opt);
    }
    div.append(label, select);
    return div;
  }));
}

function answers() {
  const a = { hinarioTitle: $("title").value.trim(), hinarioAuthor: $("author").value.trim() };
  for (const q of questions) {
    if (q.multiple) {
      a[q.id] = [...document.querySelectorAll(`input[name="${q.id}"]:checked`)].map((b) => b.value);
      continue;
    }
    const value = $(`q-${q.id}`).value;
    // the recommendation is the converter's own choice: only a different answer goes in
    // (for names that matters: unasked, each name is decided by itself)
    if (value !== q.recommended || q.id === "translations") a[q.id] = value;
  }
  if (a.songAuthor === "hinario") delete a.songAuthor;
  return a;
}

function run() {
  if (!ir) return;
  result = convert(ir, answers());
  const { songs } = result.lvr;
  $("review").classList.remove("hidden");
  $("result").classList.remove("hidden");
  $("summary").textContent = songs.length
    ? `${songs.length} hinos found.`
    : "No hinos found in this PDF.";
  const pages = new Map(result.report.hinos.map((h, i) => [i, h.page]));
  $("hinos").replaceChildren(...songs.map((s, i) => {
    const tr = document.createElement("tr");
    const lines = s.words.reduce((n, w) => n + w.l.length, 0);
    const bars = s.words.reduce((n, w) => n + w.l.filter((l) => l.r).length, 0);
    for (const [text, cls] of [[s.hnumero, "num"], [s.title || "(no title)", ""], [lines, "num"], [bars || "", "num"], [pages.get(i) ?? "", "num"]]) {
      const td = document.createElement("td");
      td.textContent = text;
      if (cls) td.className = cls;
      tr.append(td);
    }
    return tr;
  }));
  const dropped = result.report.dropped ?? [];
  $("droppedBox").classList.toggle("hidden", !dropped.length);
  $("dropped").replaceChildren(...dropped.map((d) => {
    const li = document.createElement("li");
    li.textContent = `${d.title || "(no title)"}: ${d.lang}`;
    return li;
  }));
  if (!$("out").classList.contains("hidden")) $("out").textContent = JSON.stringify(result.lvr, null, 1);
  $("download").disabled = !songs.length || !$("title").value.trim();
}

function download() {
  if (!result?.lvr.songs.length || !result.lvr.hinario.title) return;
  const blob = new Blob([JSON.stringify(result.lvr, null, 1)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${fileName}.lvr`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
