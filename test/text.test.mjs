import { test } from "node:test";
import assert from "node:assert/strict";
import { capitalCase, titleCase, notationValue, isNotationText, parseNameLine, chordLineKind, removePhrasingHyphens, usesPhrasingHyphens } from "../src/convert/text.js";
import { folioValue } from "../src/convert/layout.js";
import { guessLanguage } from "../src/convert/lang.js";

test("titleCase: every word capitalized, initials kept", () => {
  assert.equal(titleCase("EXAMINE A CONSCIÊNCIA"), "Examine A Consciência");
  assert.equal(titleCase("A.B.C"), "A.B.C");
  assert.equal(titleCase("beija-flor da mata"), "Beija-Flor Da Mata");
});

test("notation: lowercase, printed order, translation after a slash dropped", () => {
  assert.equal(notationValue("(Valsa e Mazurca)"), "valsa e mazurca");
  assert.equal(notationValue("Marcha/Marsch"), "marcha");
  assert.equal(notationValue("(2X)"), "2x");
  assert.equal(notationValue("Marcha - 2x"), "marcha - 2x");
  assert.ok(isNotationText("(marcha)"));
  assert.ok(!isNotationText("(Padrinho Pedro)"));
});

test("names under a title", () => {
  assert.deepEqual(parseNameLine("(ofertado pelo Padrinho Pedro)"), { name: "Padrinho Pedro", role: "author" });
  assert.deepEqual(parseNameLine("Of. Karl"), { name: "Karl", role: "dedication" });
  assert.equal(parseNameLine("Hino ofertado a Paulo pelo Padrinho Pedro").dedication, "Paulo");
  assert.equal(parseNameLine("(Lia)").role, "plain");
  assert.equal(parseNameLine("Eu vou cantar"), null);
});

test("chord lines", () => {
  assert.equal(chordLineKind("A Bm F#m E7"), "strong");
  assert.equal(chordLineKind("C | F | G7"), "strong");
  assert.equal(chordLineKind("E A"), "weak"); // "E A" may be words: the book's other lines decide
  assert.equal(chordLineKind("Eu vou cantar"), null);
});

test("phrasing hyphens: phrases joined for the singing, compounds and pronouns kept", () => {
  assert.equal(removePhrasingHyphens("Vou-por-um caminho de luz"), "Vou por um caminho de luz");
  assert.equal(removePhrasingHyphens("O beija-flor voou"), "O beija-flor voou");
  assert.equal(removePhrasingHyphens("Vou-dar-te as flores"), "Vou dar-te as flores");
  assert.equal(removePhrasingHyphens("Vi-a estrela no céu"), "Vi a estrela no céu");
  assert.equal(removePhrasingHyphens("O beija- flor"), "O beija-flor");
  const lines = Array.from({ length: 20 }, (_, i) => (i % 3 ? "Eu-vou cantar" : "Na luz do dia"));
  assert.ok(usesPhrasingHyphens(lines));
});

test("page numbers", () => {
  assert.equal(folioValue("58"), 58);
  assert.equal(folioValue("* 58"), 58);
  assert.equal(folioValue("Pág. 4"), 4);
  assert.equal(folioValue("- 12 -"), 12);
  assert.equal(folioValue("2x"), null);
});

test("language of a few lines", () => {
  assert.equal(guessLanguage("Eu vou cantar com alegria na luz que vem do coração"), "pt");
  assert.equal(guessLanguage("Ich singe mit der Freude in dem Licht und mein Herz ist nicht allein"), "de");
  assert.equal(guessLanguage("I sing with joy in the light and my heart is with you"), "en");
  assert.equal(guessLanguage("Dem dum dem dum"), null);
});

test("capital case for titles and names: words in capitals only", () => {
  assert.equal(capitalCase("SÔNIA MARIA TAVARES de Almeida"), "Sônia Maria Tavares de Almeida");
  assert.equal(capitalCase("BEIJA-FLOR"), "Beija-Flor");
  assert.equal(capitalCase("Padrinho Pedro"), "Padrinho Pedro");
  assert.equal(capitalCase("A.B.C"), "A.B.C");
});
