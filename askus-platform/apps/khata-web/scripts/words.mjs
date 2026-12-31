// Makes the word lists of the website and the phone app from lib/lang/words-*.txt, one row a text:
// English|Hindi|Marathi|Gujarati|Bengali|Tamil|Telugu|Kannada|Malayalam|Punjabi|Odia
// Run `npm run words` after changing them. It stops on a missing column, a lost {0} or a letter of another script.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const here = fileURLToPath(new URL('../lib/lang/', import.meta.url)), app = fileURLToPath(new URL('../../../mobile/khata/assets/lang/', import.meta.url));
const LANGS = { hi: 'Devanagari', mr: 'Devanagari', gu: 'Gujarati', bn: 'Bengali', ta: 'Tamil', te: 'Telugu', kn: 'Kannada', ml: 'Malayalam', pa: 'Gurmukhi', or: 'Oriya' };
const lists = Object.fromEntries(Object.keys(LANGS).map((l) => [l, {}])), wrong = [], known = new Set();
const places = (s) => (s.match(/\{\d\}/g) ?? []).sort().join();
for (const f of readdirSync(here).filter((n) => /^words-.*\.txt$/.test(n)).sort()) readFileSync(here + f, 'utf8').split(/\r?\n/).forEach((row, i) => {
  if (!row.trim()) return;
  const [en, ...rest] = row.split('|'), at = `${f}:${i + 1}`;
  if (rest.length !== 10) return void wrong.push(`${at} has ${rest.length} translations: ${en}`);
  if (known.has(en)) wrong.push(`${at} is there twice: ${en}`);
  known.add(en);
  Object.entries(LANGS).forEach(([l, script], n) => {
    const t = rest[n], odd = [...t].find((c) => /\p{L}|\p{M}/u.test(c) && !new RegExp(`[\\p{Script=Latin}\\p{Script_Extensions=${script}}]|\\p{Script=Inherited}`, 'u').test(c));
    if (!t || t !== t.trim()) wrong.push(`${at} ${l} is empty or has a space at its edge`);
    if (places(t) !== places(en)) wrong.push(`${at} ${l} lost a place: ${t}`);
    if (odd) wrong.push(`${at} ${l} has a letter of another script (U+${odd.codePointAt(0).toString(16)}): ${t}`);
    lists[l][en] = t;
  });
});
if (wrong.length) { console.error(wrong.join('\n')); process.exit(1); }
for (const dir of [here + 'made/', app]) { mkdirSync(dir, { recursive: true }); for (const l in lists) writeFileSync(`${dir}${l}.json`, JSON.stringify(lists[l], null, 0) + '\n'); }
console.log(`${known.size} texts in ${Object.keys(LANGS).length} languages`);
