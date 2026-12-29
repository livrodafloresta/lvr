// End to end on synthetic pages: segmentation, stanzas, bars and the rules that decide
// what goes into the .lvr. The lines are invented for these tests.
import { test } from "node:test";
import assert from "node:assert/strict";
import { convert } from "../src/convert/convert.js";
import { page, ir, hino, barOver, bars } from "./helpers.mjs";
import { parseLvr, toLvrObject } from "../src/core/index.ts";

const A = ["Eu vou cantar com alegria", "Na luz que vem do coração", "Eu sigo firme no caminho", "Com amor e com atenção"];
const B = ["A estrela brilha no céu", "E a lua mostra o caminho", "Eu peço força ao meu Pai", "Para seguir sempre unido"];
const C = ["O vento leva a semente", "Que a terra vai receber", "E tudo que é verdadeiro", "Um dia vai florescer"];
const D = ["Eu canto para a floresta", "Que me ensina a viver", "Com a força do meu Mestre", "Eu vou permanecer"];

const songsOf = (pages, opts = {}) => convert(ir(pages), { hinarioTitle: "Teste", hinarioAuthor: "", ...opts }).lvr.songs;

test("numbered hinos, one per page, stanzas from the gaps", () => {
  const h1 = hino("1. A ESTRELA (marcha)", [A, B]);
  const h2 = hino("2. O VENTO", [C, D]);
  const songs = songsOf([page(1, h1.lines), page(2, h2.lines)]);
  assert.equal(songs.length, 2);
  assert.deepEqual(songs.map((s) => [s.hnumero, s.title, s.notation]), [["1", "A Estrela", "marcha"], ["2", "O Vento", undefined]]);
  assert.deepEqual(songs[0].words.map((w) => w.l.length), [4, 4]);
  assert.equal(songs[0].words[1].l[0].t, B[0]);
});

test("a bar beside a stanza gives r; a broken bar gives s", () => {
  const h = hino("1. A ESTRELA", [A, B]);
  const ys = h.ys[0];
  const one = songsOf([page(1, h.lines, [barOver(ys)])])[0];
  assert.equal(bars(one), "1 1 1 1|- - - -");
  const broken = songsOf([page(1, h.lines, [barOver(ys.slice(0, 2)), barOver(ys.slice(2))])])[0];
  assert.equal(bars(broken), "1 1s 1 1|- - - -");
});

test("the same bar on every stanza stays on the first one only", () => {
  const h = hino("1. A ESTRELA", [A, B, C]);
  const song = songsOf([page(1, h.lines, h.ys.map((ys) => barOver(ys)))])[0];
  assert.equal(bars(song), "1 1 1 1|- - - -|- - - -");
});

test("a bar on every second stanza, starting bare, is drawn as printed", () => {
  const h = hino("1. A ESTRELA", [A, B, C, D]);
  const song = songsOf([page(1, h.lines, [barOver(h.ys[1]), barOver(h.ys[3])])])[0];
  assert.equal(bars(song), "- - - -|1 1 1 1|- - - -|1 1 1 1");
});

test("a translation of a hino is left out, a hino of its own in another language stays", () => {
  const de = ["Ich singe mit der Freude", "Im Licht das aus dem Herzen kommt", "Ich gehe fest auf dem Weg", "Mit Liebe und mit der Achtung"];
  const de2 = ["Der Wind trägt den Samen", "Den die Erde empfangen wird", "Und alles was wahr ist", "Wird eines Tages blühen"];
  const pt = hino("1. A ESTRELA", [A, B]);
  const tr = hino("1. DER STERN", [de, de2]);
  const own = hino("2. DER WIND", [de2, de]);
  const pt3 = hino("3. O VENTO", [C, D]);
  const pages = [page(1, pt.lines), page(2, tr.lines), page(3, own.lines), page(4, pt3.lines)];
  assert.deepEqual(songsOf(pages).map((s) => s.title), ["A Estrela", "Der Wind", "O Vento"]);
  // the review form asks, recommending none; only the translations, or both
  const { report } = convert(ir(pages), { hinarioTitle: "Teste" });
  assert.deepEqual(report.questions.find((q) => q.id === "translations"), { id: "translations", count: 1, recommended: "none", options: ["none", "only", "both"] });
  assert.deepEqual(songsOf(pages, { translations: "only" }).map((s) => s.title), ["Der Stern", "Der Wind", "O Vento"]);
  assert.deepEqual(songsOf(pages, { translations: "both" }).map((s) => s.title), ["A Estrela", "Der Stern", "Der Wind", "O Vento"]);
});

test("a hino printed without a title keeps an empty title", () => {
  const h1 = hino("1. A ESTRELA", [A, B]);
  const lines = [{ text: "2", y: 60, size: 13, bold: true }, ...hino("", [C, D]).lines.slice(1)];
  const songs = songsOf([page(1, h1.lines), page(2, lines)]);
  assert.deepEqual(songs.map((s) => [s.hnumero, s.title]), [["1", "A Estrela"], ["2", ""]]);
  assert.equal(songs[1].words[0].l[0].t, C[0]);
});

test("a prayer printed between the hinos is no hino", () => {
  const h1 = hino("1. A ESTRELA", [A, B]);
  const prayer = hino("PAI NOSSO", [["Pai nosso que estais no céu", "Santificado seja o vosso nome", "Venha a nós o vosso reino", "Seja feita a vossa vontade"]]);
  const h2 = hino("2. O VENTO", [C, D]);
  const pages = [page(1, h1.lines), page(2, prayer.lines), page(3, h2.lines)];
  assert.deepEqual(songsOf(pages).map((s) => s.hnumero), ["1", "2"]);
  // ... unless the reader takes it in after all
  const { report } = convert(ir(pages), { hinarioTitle: "Teste" });
  const keep = report.questions.find((q) => q.id === "keep");
  assert.deepEqual(keep.items.map((i) => [i.title, i.reason]), [["PAI NOSSO", "prayer"]]);
  assert.equal(songsOf(pages, { keep: [keep.items[0].key] }).length, 3);
});

test("a name under the title: a dedication in one author's book", () => {
  const h = hino("1. A ESTRELA", [A, B]);
  h.lines.splice(1, 0, { text: "(Of. Maria)", y: 72, size: 11 });
  const [song] = songsOf([page(1, h.lines)], { hinarioAuthor: "Fulano De Tal" });
  assert.equal(song.recebidopor, "Fulano De Tal");
  assert.equal(song.ofereceupara, "Maria");
});

test("titles and names leave capitals behind, notation is lowercase", () => {
  const h = hino("1. A ESTRELA DO MAR - Marcha - Valsa", [A, B]);
  h.lines.splice(1, 0, { text: "(Of. MARIA DA LUZ)", y: 72, size: 11 });
  const [song] = songsOf([page(1, h.lines)], { hinarioAuthor: "FULANO DE TAL" });
  assert.deepEqual([song.title, song.notation, song.recebidopor, song.ofereceupara], ["A Estrela Do Mar", "marcha - valsa", "Fulano De Tal", "Maria da Luz"]);
});

test("what the converter writes, the reader accepts without warnings", () => {
  const h = hino("1. A ESTRELA (marcha)", [A, B]);
  const { lvr } = convert(ir([page(1, h.lines, [barOver(h.ys[0])])]), { hinarioTitle: "Teste" });
  const { document, warnings } = parseLvr(JSON.stringify(lvr));
  assert.deepEqual(warnings, []);
  assert.deepEqual(toLvrObject(document), lvr);
});
