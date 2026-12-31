'use client';
import { useEffect, useState } from 'react';
import { LANG_KEY, chosenLang, loadLang } from '.';
import { LANGS } from './langs';
import { Select } from '../ui';

/** False until the words of the chosen language are here, so nothing is drawn in English first. */
export function useWords(): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => { void loadLang().catch(() => undefined).then(() => setReady(true)); }, []);
  return ready;
}
/** The page is loaded again, so every word on it changes at once. */
export function LangPick({ className }: { className?: string }) {
  const [now, setNow] = useState<string>('en');
  useEffect(() => setNow(chosenLang()), []);
  return <Select aria-label="Language" className={className} translate="no" value={now} onChange={(e) => { localStorage.setItem(LANG_KEY, e.target.value); location.reload(); }}>{LANGS.map(([k, name]) => <option key={k} value={k} lang={k} translate="no">{name}</option>)}</Select>;
}
