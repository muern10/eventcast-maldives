import { aliases } from "./aliases.ts";

/** One row of public/tariff.json: code, description, lowest %, highest %, national lines, lines without a % rate. */
export type Row = [string, string, number, number, number, number];
export type TariffData = { year: number; groups: Record<string, string>; items: Row[] };

export type Tariff = {
  code: string;
  name: string;
  heading: string;
  chapter: string;
  min: number;
  max: number;
  lines: number;
  /** Some lines are charged per unit or otherwise have no percentage, so min and max are not the full story. */
  hasOtherRate: boolean;
};
type Indexed = Tariff & { nameWords: Set<string>; headingWords: Set<string>; chapterWords: Set<string> };
export type Index = { year: number; list: Indexed[]; byCode: Map<string, Tariff> };

const fillers = new Set(["a", "an", "and", "for", "in", "of", "on", "or", "the", "to", "with"]);

function singular(word: string) {
  if (word.length > 4 && word.endsWith("ies")) return word.slice(0, -3) + "y";
  if (word.length > 4 && /(ch|sh|ss|x)es$/.test(word)) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith("s") && !/(ss|us|is)$/.test(word)) return word.slice(0, -1);
  return word;
}
const words = (text: string) =>
  (text.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((w) => !fillers.has(w)).map(singular);

const aliasList = Object.entries(aliases).map(([term, codes]) => ({ term: words(term).join(" "), codes }));

export function buildIndex(data: TariffData): Index {
  const list = data.items.map(([code, name, min, max, lines, other]) => {
    const heading = data.groups[code.slice(0, 4)] ?? "";
    const chapter = data.groups[code.slice(0, 2)] ?? "";
    return {
      code, name, heading, chapter, min, max, lines,
      hasOtherRate: other > 0,
      nameWords: new Set(words(name)),
      headingWords: new Set(words(heading)),
      chapterWords: new Set(words(chapter)),
    };
  });
  return { year: data.year, list, byCode: new Map(list.map((t) => [t.code, t])) };
}

/** "8517.13.00" → "85171300"; null when the text is not a code. */
export function readCode(query: string) {
  const text = query.trim().replace(/^hs\s*(code)?\s*:?\s*/i, "");
  if (!/^\d[\d.\s-]*$/.test(text)) return null;
  const digits = text.replace(/\D/g, "");
  return digits.length >= 2 && digits.length <= 10 ? digits : null;
}

function scoreWord(item: Indexed, word: string): number {
  if (item.nameWords.has(word)) return 10;
  if (item.headingWords.has(word)) return 5;
  if (item.chapterWords.has(word)) return 2;
  if (word.length >= 3) {
    for (const w of item.nameWords) if (w.startsWith(word)) return 4;
    for (const w of item.headingWords) if (w.startsWith(word)) return 2;
  }
  return 0;
}

export function search(index: Index, query: string, limit = 50): Tariff[] {
  const code = readCode(query);
  if (code) return index.list.filter((t) => t.code.startsWith(code.slice(0, 6))).slice(0, limit);

  const all = words(query);
  const wanted = [...new Set(all)];
  if (!wanted.length) return [];

  const phrase = ` ${all.join(" ")} `;
  // The last word usually names the item ("phone charger"), so an everyday term there
  // wins. After that prefer the longest: "electric car" over "car".
  const matches = aliasList
    .filter((a) => phrase.includes(` ${a.term} `))
    .map((a) => ({ ...a, last: phrase.endsWith(` ${a.term} `) }))
    .sort((a, b) => Number(b.last) - Number(a.last) || b.term.length - a.term.length);
  const alias = matches[0];
  const found = new Set<Indexed>();
  if (alias) {
    // "laptop bag" is a bag; "laptop dell" is still a laptop.
    if (!alias.last && !/^\d+$/.test(all.at(-1)!)) for (const t of ranked(index, [all.at(-1)!], true)) found.add(t);
    for (const prefix of alias.codes) for (const t of index.list) if (t.code.startsWith(prefix)) found.add(t);
  }
  for (const t of ranked(index, wanted, true)) found.add(t);
  // "basmati rice": no description has every word, so accept the ones that match best.
  if (!found.size) for (const t of ranked(index, wanted, false)) found.add(t);
  return [...found].slice(0, limit);
}

function ranked(index: Index, wanted: string[], needAll: boolean) {
  const scored: { item: Indexed; score: number }[] = [];
  for (const item of index.list) {
    const each = wanted.map((w) => scoreWord(item, w));
    if (needAll ? !each.every(Boolean) : !each.some(Boolean)) continue;
    // Shorter descriptions are closer matches; those opening with a searched word are closest.
    const opens = wanted.includes(item.nameWords.values().next().value ?? "") ? 6 : 0;
    const total = each.reduce((sum, n) => sum + n, 0) + each.at(-1)!;
    scored.push({ item, score: total / wanted.length + opens - Math.min(item.nameWords.size, 40) / 20 });
  }
  return scored.sort((a, b) => b.score - a.score || a.item.code.localeCompare(b.item.code)).map((s) => s.item);
}

export function rateText(t: Tariff) {
  if (t.hasOtherRate) return "Special rate";
  return t.min === t.max ? `${t.min}%` : `${t.min}–${t.max}%`;
}

export type Duty = { min: number; max: number };
/** Null when a percentage alone cannot give the duty. */
export function duty(t: Tariff, value: number): Duty | null {
  if (t.hasOtherRate || !Number.isFinite(value) || value < 0) return null;
  const at = (rate: number) => Math.round(value * rate) / 100;
  return { min: at(t.min), max: at(t.max) };
}

export const officialUrl = (query: string) =>
  `https://www.customs.gov.mv/eServices/findtariff?hsSearchIn=${encodeURIComponent(query)}`;

/** One line of text that spreadsheets will not run as a formula. */
export function plainCell(value: string | number) {
  const text = String(value).replace(/[\t\r\n]+/g, " ");
  return typeof value === "string" && /^\s*[=+\-@]/.test(text) ? `'${text}` : text;
}
export const csvCell = (value: string | number) => `"${plainCell(value).replace(/"/g, '""')}"`;
