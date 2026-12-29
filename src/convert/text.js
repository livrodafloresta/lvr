/** Text helpers: case, chord lines, notation words, names. */

const LOWER_WORDS_PT = new Set([]);
void LOWER_WORDS_PT;

export function letters(s) {
  return (s.match(/\p{L}/gu) ?? []).length;
}

export function upperShare(s) {
  const ls = s.match(/\p{L}/gu) ?? [];
  if (!ls.length) return 0;
  return ls.filter((c) => c === c.toUpperCase() && c !== c.toLowerCase()).length / ls.length;
}

/**
 * Title Case with every word capitalized (spec §3.1): "EXAMINE A CONSCIÊNCIA" ->
 * "Examine A Consciência". Words are never changed otherwise. A word that is
 * uppercase while the heading is not (an initialism like "ABC") stays as it is.
 */
export function titleCase(s) {
  const allCaps = upperShare(s) > 0.9;
  return s
    .split(/(\s+)/)
    .map((w) => {
      if (/^\s+$/.test(w) || !w) return w;
      // initials stay as they are ("A.B.C")
      if (/^(?:\p{Lu}\.)+\p{Lu}?\.?$/u.test(w)) return w;
      // a mixed-case heading keeps its letters; only word starts go up ("Sant’Ana", "ABC")
      return capWord(allCaps ? w.toLowerCase() : w);
    })
    .join("");
}

/**
 * Words set in capitals become Capital Case ("SÔNIA MARIA" -> "Sônia Maria", "BEIJA-FLOR"
 * -> "Beija-Flor"); everything else stays. Single letters and initials ("A.B.C") too.
 */
export function capitalCase(s) {
  if (s == null) return s;
  return s.replace(/\p{L}[\p{L}'’]*/gu, (w) => (letters(w) >= 2 && w === w.toUpperCase() && w !== w.toLowerCase() ? w[0] + w.slice(1).toLowerCase() : w))
    .replace(/\s+/g, " ").trim();
}

function capWord(w) {
  // capitalize the first letter, also after a leading quote/paren, and after a hyphen
  return w.replace(/^([^\p{L}\d]*)(\p{L})/u, (m, pre, c) => pre + c.toUpperCase())
    .replace(/-(\p{L})/gu, (m, c) => "-" + c.toUpperCase());
}

// ---------------------------------------------------------------- chords

const CHORD = /^[\(\[]?([A-H](?:#|b|♯|♭|is|es|s(?=-?m))?(?:-?m|-|maj|min|dim|aug|sus|add|M|º|°|\+)?\d{0,2}(?:\(?[#b♭♯]?\d{1,2}\)?)*(?:\/(?:[A-H](?:#|b|♯|♭)?|\d{1,2}[b#+-]?))?|[a-h](?:#|b)?\d?)[\)\]]?,?$/;
const CHORD_EXTRA = /^(?:\d\)|\d+x|x\d|\(?\d\)?|\d[ªº]|[-–|/\\.:]+|N\.C\.|%|\*)$/i;
const stripBars = (t) => t.replace(/^\|+|\|+$/g, "");

/**
 * Chord or melody-note line ("A Bm F#m", "G 2) D 3) g F#"): "strong" when it cannot be
 * lyrics, "weak" when it could be ("E", "D A") and only the book's other chord lines
 * decide. Returns "strong" | "weak" | null.
 */
export function chordLineKind(text) {
  const toks = text.trim().split(/\s+|\|/).filter(Boolean);
  if (!toks.length) return null;
  let chords = 0, other = 0, upperChords = 0;
  for (const raw of toks) {
    // "g(2)": a melody note held for two counts
    const t = (stripBars(raw) || raw).replace(/(?<=\S)\(\d+\)$/, "");
    if (t === "(" || t === ")") continue;
    if (CHORD.test(t)) {
      chords++;
      if (/^[\(\[]?[A-H]/.test(t)) upperChords++;
    } else if (!CHORD_EXTRA.test(t)) other++;
  }
  if (other > 0 || chords === 0) return null;
  const plainLetters = toks.filter((t) => /^[A-Ha-h]$/.test(t)).length;
  // single letters may be words ("E", "A", "E a E")
  if (plainLetters === chords && (chords < 3 || upperChords === 0)) return upperChords > 0 ? "weak" : null;
  if (upperChords === 0 && chords < 3) return "weak";
  return "strong";
}

export function isChordLine(text) {
  return chordLineKind(text) === "strong";
}

// ---------------------------------------------------------------- notation

/**
 * Form words that make up a notation, Portuguese first, then what other languages
 * print for the same thing (a bilingual book writes "Marcha/Marsch").
 */
const TERMS = [
  ["valsa", "walzer", "waltz", "vals"],
  ["marcha", "marsch", "march"],
  ["mazurca", "mazurka"],
  ["marchinha", "kleiner marsch"],
  ["bolero"], ["samba"], ["xote"], ["baião", "baiao"],
  ["de pé", "em pé", "im stehen", "standing", "de pie"],
  ["fogos", "feuerwerk", "fireworks"],
  ["chamado"], ["a capella", "a cappella"],
];
// words around a notation that say nothing ("Cantar 2x" -> "2x")
const NOISE_WORDS = new Set(["cantar", "canta", "repetir", "sing", "singen"]);
const TERM_OF = new Map();
for (const group of TERMS) for (const t of group) TERM_OF.set(t, group[0]);

function strip(t) {
  return t.replace(/^[\s(\[–—-]+|[\s)\]–—-]+$/g, "").trim().toLowerCase();
}

/** Pieces of a notation text: split at " - ", commas, parentheses and glued words ("StehenValsa"). */
function pieces(text) {
  return text
    .replace(/\p{L}+/gu, (w) => (NOISE_WORDS.has(w.toLowerCase()) ? " " : w))
    .replace(/(\p{Ll})(\p{Lu})/gu, "$1 – $2")
    .split(/\s+[-–—]\s+|\s*[-–—]\s*$|^\s*[-–—]\s*|[,;()[\]]/)
    .map(strip)
    .filter(Boolean);
}

function isTerm(p) {
  if (/^\d\s*x$|^x\s*\d$|^bis$/.test(p)) return true;
  if (TERM_OF.has(p)) return true;
  // "marcha e valsa", "marcha 2x", "marcha/valsa", "valsa/walzer"
  const ws = p.split(/\s*\/\s*|\s+e\s+|\s+and\s+|\s+und\s+|\s+/).filter(Boolean);
  // filler words only inside multi-word terms ("de pé", "a capella")
  return ws.length > 0 && ws.every((w) => TERM_OF.has(w) || /^\d\s*x$/.test(w) || (ws.length > 1 && ["de", "em", "pé", "im", "stehen", "a", "capella", "cappella"].includes(w))) &&
    ws.some((w) => TERM_OF.has(w) || /^\d\s*x$/.test(w) || ["pé", "stehen", "capella", "cappella"].includes(w));
}

export function isNotationText(text) {
  const t = text.trim();
  if (!t || t.length > 60) return false;
  const ps = pieces(t);
  return ps.length > 0 && ps.every(isTerm);
}

/**
 * Notation as printed, lowercase, without parentheses: "(Valsa e Mazurca)" -> "valsa e
 * mazurca", "(2X)" -> "2x". A translation after a slash goes ("Marcha/Marsch" -> "marcha"),
 * two forms stay ("marcha/valsa"). Several pieces are joined with " - ".
 */
export function notationValue(text) {
  return pieces(text)
    .map((p) => {
      // "Marcha / Valsa" (spaced) is two pieces; "marcha/valsa" one
      if (/\s\/\s/.test(p)) return p.split(/\s+\/\s+/).map((q) => q.trim()).join(" - ");
      const [a, b] = p.split(/\s*\/\s*/);
      if (b != null && TERM_OF.has(a) && TERM_OF.get(b) === TERM_OF.get(a) && b !== a) return a;
      return p.replace(/\s+/g, " ").replace(/\b(\d)\s+x\b/g, "$1x");
    })
    .join(" - ");
}

// ---------------------------------------------------------------- names

/**
 * A line under a title naming a person: "(ofertado pelo Pad. Pedro)", "Of. Karl",
 * "Recebido por X", "Isabel Prado - Luz da Manhã #99", "(Lia)".
 * Returns { name, role } with role "author" | "dedication" | "plain", or null.
 */
export function parseNameLine(text) {
  let t = text.trim();
  const paren = /^\(.*\)$/.test(t);
  t = t.replace(/^\(\s*|\s*\)$/g, "").trim();
  let m;
  // "Hino ofertado a Paulo pelo Padrinho Pedro", "Hymn offered to Paulo by X"
  if ((m = /^(?:hino\s+|hymn\s+)?(?:ofertad[oa]|oferecid[oa]|offered)\s+(?:a|à|ao|para|to)\s+(.+?)\s+(?:por|pel[oa]|by)\s+(.+)$/i.exec(t))) return { name: clean(m[2]), role: "author", dedication: clean(m[1]) };
  if ((m = /^(?:hino\s+|hymn\s+)?(?:ofertad[oa]|oferecid[oa]|offered)\s+(?:por|pel[oa]|by)\s+(?:d[ao]na?\s+)?(.+)$/i.exec(t))) return { name: clean(m[1]), role: "author" };
  if ((m = /^(?:hino\s+)?(?:ofertad[oa]|oferecid[oa]|offered|of\.?|ofer\.?|dedicad[oa])\s+(?:a|à|ao|para|pra|to)\s+(.+)$/i.exec(t))) return { name: clean(m[1]), role: "dedication" };
  if ((m = /^(?:of\.|of:|para:)\s*(.+)$/i.exec(t))) return { name: clean(m[1]), role: "dedication" };
  if ((m = /^(?:recebid[oa]\s+por|received\s+by|autor[a]?:?|author:?)\s+(.+)$/i.exec(t))) return { name: clean(m[1]), role: "author" };
  if (paren && /\p{L}/u.test(t)) return { name: clean(t), role: "plain" };
  return null;
}

function clean(s) {
  return s.replace(/\s*#\s*\d+\s*$/, "").replace(/\s+/g, " ").trim();
}

// ---------------------------------------------------------------- phrasing hyphens

const CLITICS = new Set(["me", "te", "se", "nos", "vos", "lhe", "lhes", "o", "a", "os", "as", "lo", "la", "los", "las", "no", "na"]);
const COMPOUNDS = new Set(["beija-flor", "beija-flores", "guarda-chuva", "arco-íris", "bem-vindo", "bem-vinda", "bem-vindos", "bem-vindas", "bem-te-vi", "sempre-viva", "guarda-roupa"]);
const HYPHEN_WORDS = /[\p{L}!?][-‐‑][\p{L}]/u;

/**
 * Some prints join the words of a phrase with hyphens to show the singing ("Por-um-atalho
 * e um caminho"). A book does that when hyphens between words are everywhere.
 */
export function usesPhrasingHyphens(lines) {
  if (lines.length < 20) return false;
  const n = lines.filter((t) => {
    const m = t.match(/\S*[\p{L}!?][-‐‑]\p{L}\S*/gu) ?? [];
    return m.some((w) => !COMPOUNDS.has(w.toLowerCase().replace(/[^\p{L}-]/gu, "")) && !isEnclisis(w));
  }).length;
  return n >= 0.15 * lines.length;
}

function isEnclisis(token) {
  const parts = token.replace(/[^\p{L}‐‑-]/gu, "").split(/[-‐‑]/);
  return parts.length === 2 && CLITICS.has(parts[1].toLowerCase()) && /(?:ar|er|ir|or|á|ê|ô|ei|ou|iu|em)$/i.test(parts[0]);
}

/** Phrasing hyphens -> spaces; compounds ("beija-flor") and enclisis ("dar-te") stay. */
export function removePhrasingHyphens(text) {
  // a compound broken after its hyphen ("beija- flor") is one word
  text = text.replace(/(\p{L}+)-\s+(\p{Ll}+)/gu, (m, a, b) => (COMPOUNDS.has(`${a}-${b}`.toLowerCase()) ? `${a}-${b}` : m));
  return text.replace(/\S+/g, (tok, at) => {
    if (!HYPHEN_WORDS.test(tok)) return tok;
    const bare = tok.toLowerCase().replace(/[^\p{L}‐‑-]/gu, "");
    // "Vi-a estrela": an article before a word, not a pronoun after the verb
    const article = /[-‐‑](?:o|a|os|as)$/i.test(tok) && /^\s+\p{Ll}/u.test(text.slice(at + tok.length));
    if (COMPOUNDS.has(bare) || (isEnclisis(tok) && !article)) return tok;
    // keep a compound inside a chain ("Vem-beija-flor" -> "Vem beija-flor")
    const parts = tok.split(/(?<=[\p{L}!?])[-‐‑](?=\p{L})/u);
    const out = [];
    for (let i = 0; i < parts.length; i++) {
      const pair = i + 1 < parts.length ? `${parts[i]}-${parts[i + 1]}` : null;
      // a compound or a pronoun after its verb at the end of a chain ("Vou-dar-te")
      if (pair && (COMPOUNDS.has(pair.toLowerCase().replace(/[^\p{L}-]/gu, "")) ||
        (i + 2 === parts.length && isEnclisis(pair) && !["o", "a", "os", "as"].includes(parts[i + 1].toLowerCase())))) {
        out.push(pair);
        i++;
      } else out.push(parts[i]);
    }
    return out.join(" ");
  });
}
