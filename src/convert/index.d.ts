/** What extractPdf() read: words, painted shapes and images per page. */
export type PdfIr = {
  numPages: number;
  pages: unknown[];
  title: string;
  producer: string;
  creator: string;
};

export type LvrLine = {
  t: string;
  r?: "1" | "2" | "3";
  s?: true;
  sdepth?: number;
  p?: true;
  lnotation?: string;
};

export type LvrSong = {
  hnumero: string;
  title: string;
  recebidopor: string;
  ofereceupara?: string;
  notation?: string;
  words: Array<{ l: LvrLine[] }>;
  [key: string]: unknown;
};

/** The content of a .lvr file, see LVR-File-Definition.md. */
export type Lvr = {
  hinario: { title: string; recebidopor: string };
  songs: LvrSong[];
};

export type LeftOutItem = { key: string; title: string; reason: "prayer" | "no lyrics"; page: number };

/** Only the questions that came up in this PDF. */
export type Question =
  | { id: "translations"; count: number; recommended: string; options: string[] }
  | { id: "names"; count: number; titles: string[]; examples: string[]; recommended: string; options: string[] }
  | { id: "songAuthor"; count: number; recommended: string; options: string[] }
  | { id: "keep"; multiple: true; items: LeftOutItem[]; recommended: string[] };

export type ConvertOptions = {
  /** Overrides the title proposed from the cover. */
  hinarioTitle?: string;
  /** Overrides the author proposed from the cover; "" for a compilation. */
  hinarioAuthor?: string;
  translations?: "none" | "only" | "both";
  /** Role of a plain name under a title. Leave it out to decide each name by itself. */
  names?: "recebidopor" | "ofereceupara" | "ignore";
  /** Hinos without a name of their own. Leave it out to keep section authors. */
  songAuthor?: "hinario" | "empty";
  /** Keys of left-out pieces to take in after all. */
  keep?: string[];
};

export type ConvertReport = {
  proposal: { title: string; recebidopor: string };
  /** One per converted hino, in the same order; `page` is 1-based. */
  hinos: Array<{ hnumero: string; title: string; page: number; reduced: number }>;
  dropped: Array<{ title: string; lang: string }>;
  questions: Question[];
};

export function extractPdf(
  pdfjs: unknown,
  data: ArrayBuffer | Uint8Array,
  opts?: { onPage?: (done: number, total: number) => void; wasmUrl?: string }
): Promise<PdfIr>;

export function pdfKind(ir: PdfIr): "text" | "scan" | "empty";

export function convert(ir: PdfIr, opts?: ConvertOptions): { lvr: Lvr; report: ConvertReport };
