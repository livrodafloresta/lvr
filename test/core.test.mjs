import { test } from "node:test";
import assert from "node:assert/strict";
import * as lvr from "../src/core/index.ts";

const file = {
  hinario: { title: "Teste", recebidopor: "Fulano", future: { a: 1 } },
  songs: [
    { hnumero: "1", title: "Um", recebidopor: "", words: [
      { l: [{ t: "um", r: "2", lnotation: "3x", s: true, sdepth: 2, future: 7 }, { t: "dois", r: "2" }] },
      { l: [{ t: "tres", r: "1" }, { t: "quatro", r: "1", p: true }] },
    ], noss_id: "9", future: true },
    { hnumero: "2", title: "Dois", recebidopor: "", notation: "valsa", words: [{ l: [{ t: "cinco" }] }], ofereceupara: "Beltrana" },
    { hnumero: "12a", title: "", recebidopor: "", words: [], missing: 1 },
  ],
  futureRoot: "x",
};
const text = JSON.stringify(file);

test("read and write gives the same bytes, unknown fields included", () => {
  const { document, warnings } = lvr.parseLvr(text);
  assert.equal(lvr.serializeLvr(document), text);
  assert.deepEqual(warnings.map((w) => w.code), ["empty_title"]);
  assert.deepEqual(document.hinos.map((h) => h.sourceIndex), [0, 1, 2]);
  assert.equal(document.hinos[0].stanzas[0].l[0].ln, "3x");
});

test("lyrics through the editor's rows and back are unchanged", () => {
  let { document } = lvr.parseLvr(text);
  for (const h of document.hinos.slice(0, 2)) {
    document = lvr.setHinoLines(document, h.key, lvr.ensureEditable(lvr.stanzasToLines(h.stanzas)));
  }
  assert.equal(lvr.serializeLvr(document), text);
});

test("files that are no hinário throw a code", () => {
  const code = (input, opts) => {
    try { lvr.parseLvr(input, opts); } catch (e) { assert.ok(e instanceof lvr.LvrParseError); return e.code; }
  };
  assert.equal(code("nope"), "not_json");
  assert.equal(code("[]"), "bad_root");
  assert.equal(code('{"songs":[]}'), "no_hinario_title");
  assert.equal(code('{"hinario":{"title":"A"},"songs":[]}'), "no_songs");
  assert.equal(code(text, { maxBytes: 10 }), "too_large");
});

test("common mistakes are repaired with a warning", () => {
  const { document, warnings } = lvr.parseLvr(JSON.stringify({
    hinario: { title: "A" },
    songs: [
      { title: "X", nid: 5, words: [{ r: "1", l: [{ t: "a", r: 1 }, { t: "" }, { t: "b", r: "9" }, 3] }] },
      { hnumero: "1", title: "Y", words: [] },
    ],
  }));
  assert.deepEqual(new Set(warnings.map((w) => w.code)), new Set([
    "missing_hnumero", "stanza_level_markers", "bad_repeat_value", "bad_line", "empty_line",
    "legacy_noss_key", "missing_words", "duplicate_hnumero",
  ]));
  assert.deepEqual(document.hinos[0].stanzas, [{ l: [{ t: "a", r: "1" }] }, { l: [{ t: "b" }] }]);
  assert.equal(document.hinos[0].nossId, "5");
  assert.equal(document.hinos[1].wm, true);
});

test("a new hinário", () => {
  let doc = lvr.createDocument({ title: "Novo" });
  assert.deepEqual(lvr.documentProblems(doc), ["no_songs"]);
  const hino = lvr.createHino({ hnumero: lvr.nextNumber(doc.hinos), title: "Um" });
  doc = lvr.insertHino(doc, 0, hino);
  assert.equal(lvr.toLvrObject(doc).songs[0].wm, 1);
  doc = lvr.setHinoLines(doc, hino.key, [{ t: "a" }, { t: "" }, { t: "b" }, { t: "" }]);
  assert.equal(doc.hinos[0].stanzas.length, 2);
  assert.equal(doc.hinos[0].lines.length, 4);
  assert.equal("wm" in lvr.toLvrObject(doc).songs[0], false);
  assert.equal(lvr.parseLvr(lvr.serializeLvr(doc)).warnings.length, 0);
});

test("changes keep the other hinos; moving deals the numbers out again", () => {
  const { document } = lvr.parseLvr(text);
  const [a, b, c] = document.hinos;
  const renamed = lvr.updateHino(document, a.key, { title: "Outro" });
  assert.equal(renamed.hinos[1], b);
  assert.equal(document.hinos[0].title, "Um");
  const moved = lvr.moveHino(document, c.key, 0);
  assert.deepEqual(moved.hinos.map((h) => [h.hnumero, h.key]), [["1", c.key], ["2", a.key], ["12a", b.key]]);
  assert.deepEqual(lvr.removeHino(document, b.key).hinos, [a, c]);
  assert.deepEqual(["12a", "10", "2", "12"].sort(lvr.compareNatural), ["2", "10", "12", "12a"]);
  assert.deepEqual(lvr.renumberSequential(document.hinos).map((h) => h.hnumero), ["1", "2", "3"]);
});

test("a bar carried across a gap makes one stanza with a paragraph", () => {
  let { lines } = lvr.toggleGap([{ t: "a", r: "1" }, { t: "b", r: "1" }], 0);
  assert.equal(lvr.linesToStanzas(lines).length, 2);
  lines = lvr.changeBar(lines, 1, 1);
  assert.deepEqual(lvr.linesToStanzas(lines), [{ l: [{ t: "a", r: "1" }, { t: "b", r: "1", p: true }] }]);
});

test("splits count from the innermost bar and skip invisible depths", () => {
  let lines = lvr.changeSplit([{ t: "a", r: "2" }, { t: "b", r: "2" }], 0, 1);
  assert.deepEqual(lines[0], { t: "a", r: "2", s: true });
  lines = lvr.changeSplit(lines, 0, 1);
  assert.equal(lines[0].sdepth, 2);
  assert.equal(lvr.canSplitMore(lines, 0), false);
  assert.equal(lvr.changeSplit([{ t: "a", r: "2" }, { t: "b", r: "1" }], 0, 1)[0].sdepth, 2);
});

test("Enter never leaves two empty rows in a row", () => {
  const lines = [{ t: "a" }, { t: "" }, { t: "b" }];
  assert.deepEqual(lvr.breakLine(lines, 0, "a\n", 1), { lines, cursor: 1, offset: 0 });
  const split = lvr.breakLine([{ t: "ab" }], 0, "a\nb", 1);
  assert.deepEqual(split, { lines: [{ t: "a" }, { t: "b" }], cursor: 1, offset: 0 });
});

test("bar segments: a split ends only the inner bar", () => {
  const segs = lvr.computeRepeatBarSegments(
    [{ r: "2", s: true }, { r: "2" }],
    { lineHeight: 1, paragraphGap: 0, overhangTopPortion: 0, connectorPx: 1 }
  );
  assert.deepEqual(segs[0].map((s) => [s.level, s.extendDown]), [[1, 1], [2, 0]]);
});

test("file names", () => {
  assert.equal(lvr.lvrFileName('A/B: "C"'), "A-B- -C-.lvr");
  assert.equal(lvr.lvrFileName(""), "hinario.lvr");
});
