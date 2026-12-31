import { LANGS, type Lang } from './langs';

/**
 * The words of the site in the reader's own language. The English text is the key, so a page is written once, in English, and
 * whatever has no translation yet stays readable. "Add {0} items" also finds "Add 12 items".
 */
export const LANG_KEY = 'khata_lang';
let words: Map<string, string> | null = null;
let patterns: [RegExp, string][] = [];
/** "{0} items" is for "12 items", not for "Scan items"; and no English words may slip in as a value. */
const NUMBER = '([\\d₹−-].*)', VALUE = '(?![a-z])(.+)';
const found = new Map<string, string>();
let lang: Lang = 'en';
/** The language for dates, such as hi-IN. */
export const locale = () => `${lang}-IN`;
export const chosenLang = (): Lang => { const l = typeof localStorage === 'undefined' ? null : localStorage.getItem(LANG_KEY); return LANGS.find(([k]) => k === l)?.[0] ?? 'en'; };
export const speaking = () => words !== null;

export function learn(to: Lang, list: Record<string, string>) {
  lang = to; words = new Map(Object.entries(list)); found.clear();
  const plain = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // The one with the most fixed words wins: "{0} left" must not take what "{0} old bills left" is for.
  patterns = Object.entries(list).filter(([k]) => k.includes('{0}')).sort(([a], [b]) => b.length - a.length)
    .map(([k, v]) => [new RegExp(`^${k.split(/\{\d\}/).map((part, i) => (i ? (/^ [a-z]/.test(part) ? NUMBER : VALUE) : '') + plain(part)).join('')}$`, 's'), v]);
}
/** One text in the reader's language, or the same text when it is English or not known. */
export function tr(text: string): string {
  if (!words || !/[A-Za-z]/.test(text)) return text;
  const known = found.get(text);
  if (known !== undefined) return known;
  const core = text.trim(), start = text.indexOf(core);
  let out = words.get(core.replace(/\s+/g, ' '));
  if (out === undefined) for (const [test, to] of patterns) { const m = test.exec(core); if (m) { out = to.replace(/\{(\d)\}/g, (_, n: string) => m[Number(n) + 1]); break; } }
  if (out === undefined && process.env.NODE_ENV === 'development') ((globalThis as { missing?: Set<string> }).missing ??= new Set()).add(core);
  const said = out === undefined ? text : text.slice(0, start) + out + text.slice(start + core.length);
  if (found.size > 3000) found.clear();
  found.set(text, said);
  return said;
}
/** Fetches the words of the chosen language. True when a page can be drawn. */
export async function loadLang(): Promise<void> {
  const l = chosenLang();
  if (l === lang) return;
  if (l === 'en') { words = null; lang = 'en'; return; }
  const list = (await import(`./made/${l}.json`)) as { default: Record<string, string> };
  learn(l, list.default);
  document.documentElement.lang = locale();
}
