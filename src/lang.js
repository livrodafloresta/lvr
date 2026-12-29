/** Tiny language guess from function words: pt, es, en, de (or null). */

const WORDS = {
  pt: "o a os as de do da dos das que e é eu meu minha não com para pra em no na nos nas um uma vós nós se mais seu sua vou vem está são quem pai mãe deus me te lhe ao à pro pelo pela tu teu tua sou foi".split(" "),
  es: "el la los las de del que y es yo mi mis no con para en un una se más su voy viene está son quien padre madre dios me te le al tu soy fue".split(" "),
  en: "the and of to my is i you with for in on a an we our this that be are who father mother god will all she he her his it does was were have has your me us they them what".split(" "),
  de: "der die das und ist ich mein meine nicht mit für in auf ein eine wir unser dies sein sind wer vater mutter gott zu den dem des".split(" "),
};
const SETS = Object.fromEntries(Object.entries(WORDS).map(([k, v]) => [k, new Set(v)]));

/** Like guessLanguage, but only when the text says so clearly (for short blocks). */
export function guessLanguageSure(text) {
  const toks = text.toLowerCase().normalize("NFC").match(/\p{L}+/gu) ?? [];
  if (toks.length < 6) return null;
  const score = {};
  for (const [k, set] of Object.entries(SETS)) score[k] = toks.filter((t) => set.has(t)).length / toks.length;
  const best = Object.entries(score).sort((a, b) => b[1] - a[1]);
  // Portuguese and Spanish share their small words; the margin is to the other families
  const family = (l) => (l === "pt" || l === "es" ? "ibero" : l);
  const rival = best.find(([l]) => family(l) !== family(best[0][0]));
  if (best[0][1] < 0.12 || best[0][1] - (rival?.[1] ?? 0) < 0.08) return null;
  return guessLanguage(text) === best[0][0] ? best[0][0] : null;
}

export function guessLanguage(text) {
  const toks = text.toLowerCase().normalize("NFC").match(/\p{L}+/gu) ?? [];
  // too little to tell ("Dem dum, dem dum" is no German)
  if (toks.length < 4 || new Set(toks).size < 5) return null;
  const score = {};
  for (const [k, set] of Object.entries(SETS)) score[k] = toks.filter((t) => set.has(t)).length / toks.length;
  // letters that only some languages use
  if (/[ãõç]/.test(text)) score.pt += 0.05;
  if (/[ñ¿¡]/.test(text)) score.es += 0.05;
  if (/[äöüß]/.test(text)) score.de += 0.05;
  const best = Object.entries(score).sort((a, b) => b[1] - a[1]);
  if (best[0][1] < 0.08) return null;
  return best[0][0];
}
