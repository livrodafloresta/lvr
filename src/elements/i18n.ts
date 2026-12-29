/** The elements' texts. Portuguese is Brazilian, Spanish neutral. */

const en = {
  bar: "Repet. bar",
  split: "Repet. split",
  emptyLine: "Empty line",
  notation: "Notation (line)",
  less: "less",
  more: "more",
  hint: "Select a line, the buttons act on it. Repet.= repetition.",
  notationPrompt: "Label to the left of the bars",
  notationPlaceholder: "e.g. 5x",
  placeholder: "Write the first line here",
  ok: "OK",
  cancel: "Cancel",
  offeredTo: "Offered to: {name}",
};

export type StringKey = keyof typeof en;
export type Strings = Record<StringKey, string>;

const pt: Strings = {
  bar: "Barra repet.",
  split: "Corte repet.",
  emptyLine: "Verso vazio",
  notation: "Notação (verso)",
  less: "menos",
  more: "mais",
  hint: "Selecione um verso, os botões agem nele. Repet.= repetição.",
  notationPrompt: "Rótulo à esquerda das barras",
  notationPlaceholder: "por ex. 5x",
  placeholder: "Escreva o primeiro verso aqui",
  ok: "OK",
  cancel: "Cancelar",
  offeredTo: "Ofertado a: {name}",
};

const es: Strings = {
  bar: "Barra repet.",
  split: "Corte repet.",
  emptyLine: "Línea vacía",
  notation: "Notación (línea)",
  less: "menos",
  more: "más",
  hint: "Selecciona una línea, los botones actúan en ella. Repet.= repetición.",
  notationPrompt: "Etiqueta a la izquierda de las barras",
  notationPlaceholder: "p. ej. 5x",
  placeholder: "Escribe aquí la primera línea",
  ok: "OK",
  cancel: "Cancelar",
  offeredTo: "Ofrecido a: {name}",
};

const tables = new Map<string, Partial<Strings>>([
  ["en", en],
  ["pt", pt],
  ["es", es],
]);

/**
 * Adds a language or changes texts of an existing one; what is left out falls back to
 * English. Call it before the elements are created, or set their `lang` again.
 */
export function registerStrings(lang: string, strings: Partial<Strings>) {
  const key = lang.toLowerCase();
  tables.set(key, { ...tables.get(key), ...strings });
}

export type Translate = (key: StringKey, vars?: Record<string, string>) => string;

/** Texts for a language tag: "pt-BR" takes "pt-br" if registered, else "pt", else English. */
export function translator(lang: string | null | undefined): Translate {
  const tag = (lang ?? "").toLowerCase();
  const table = tables.get(tag) ?? tables.get(tag.split("-")[0]) ?? en;
  return (key, vars) => {
    let text = table[key] ?? en[key];
    for (const [k, v] of Object.entries(vars ?? {})) text = text.split(`{${k}}`).join(v);
    return text;
  };
}
