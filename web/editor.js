/** Demo: both elements on one document. The page holds the state, so undo is a stack. */
import {
  createDocument, createHino, ensureEditable, lvrFileName, parseLvr, serializeLvr, setHinoLines, stanzasToLines,
} from "../src/core/index.ts";
import "../src/elements/index.ts";

const $ = (id) => document.getElementById(id);

// Invented lyrics: two bars, one breaking, and a paragraph the outer bar runs across.
let doc = createDocument({
  title: "Example",
  hinos: [
    createHino({
      hnumero: "1", title: "A Estrela", notation: "marcha", recebidopor: "Fulano",
      stanzas: [
        { l: [{ t: "Eu vou cantar com alegria", r: "2" }, { t: "Na luz que vem do coração", r: "2", s: true }, { t: "Eu sigo firme no caminho", r: "2" }, { t: "Com amor e com atenção", r: "2" }] },
        { l: [{ t: "A estrela brilha no céu", r: "1", ln: "3x" }, { t: "E a lua mostra o caminho", r: "1", p: true }] },
      ],
    }),
    createHino({
      hnumero: "2", title: "O Vento", ofereceupara: "Beltrana",
      stanzas: [{ l: [{ t: "O vento leva a semente" }, { t: "Que a terra vai receber" }] }],
    }),
  ],
});
let selected = doc.hinos[0].key;
let undo = [];
let lastStep = null;

function show() {
  const hino = doc.hinos.find((h) => h.key === selected);
  $("hino").replaceChildren(...doc.hinos.map((h) => new Option(`${h.hnumero} ${h.title}`, h.key, false, h.key === selected)));
  $("editor").lines = hino.lines ?? ensureEditable(stanzasToLines(hino.stanzas));
  $("viewer").hinos = [hino];
  $("undo").disabled = undo.length === 0;
}

function select(key) {
  selected = key;
  lastStep = null;
  $("editor").resetCursor();
  show();
}

$("editor").addEventListener("lvr-lines-change", (e) => {
  const { lines, coalesce } = e.detail;
  // keystrokes in one line share a key and become one undo step
  if (coalesce == null || coalesce !== lastStep) undo.push(doc);
  lastStep = coalesce;
  doc = setHinoLines(doc, selected, lines);
  show();
});
$("hino").addEventListener("change", (e) => select(e.target.value));
$("undo").addEventListener("click", () => {
  doc = undo.pop();
  lastStep = null;
  show();
});
$("file").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const { document: opened, warnings } = parseLvr(await file.text());
    doc = opened;
    undo = [];
    $("message").textContent = warnings.length ? `${warnings.length} warnings` : "";
    select(doc.hinos[0].key);
  } catch (err) {
    $("message").textContent = `Not a .lvr file: ${err.message}`;
  }
});
$("save").addEventListener("click", () => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([serializeLvr(doc)], { type: "application/json" }));
  a.download = lvrFileName(doc.title);
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

show();
