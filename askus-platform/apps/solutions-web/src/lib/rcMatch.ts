/** Checks that the numbers typed on the form are the ones printed on the uploaded RC. */
export const RC_FIELDS = [
  { name: 'vehicleRegNo', label: 'Registration No.' },
  { name: 'engineNo', label: 'Engine No.' },
  { name: 'chassisNo', label: 'Chassis No.' },
] as const;

/** Capitals and digits only. O, Q and I are folded into 0 and 1, which readers often confuse. */
export const plain = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/[OQ]/g, '0').replace(/I/g, '1');

/**
 * True when `value` is written on the document as a whole word, or as neighbouring words ("TN 37 CF 6032").
 * Part of a longer number does not count, so a half-typed number never matches.
 */
export function isOnDocument(value: string, texts: string[]): boolean {
  const wanted = plain(value);
  if (wanted.length < 5) return false;
  const words = texts.flatMap((t) => t.split(/[^A-Za-z0-9]+/)).map(plain).filter(Boolean);
  for (let i = 0; i < words.length; i++) {
    let run = '';
    for (let j = i; j < words.length && run.length < wanted.length; j++) run += words[j];
    if (run === wanted) return true;
  }
  return false;
}

/** Labels of the fields that are filled in but not found on the RC. */
export const notOnRc = (values: Record<string, unknown>, texts: string[]) =>
  RC_FIELDS.filter((f) => {
    const v = String(values[f.name] ?? '').trim();
    return v !== '' && !isOnDocument(v, texts);
  }).map((f) => f.label);
