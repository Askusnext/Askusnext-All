/**
 * The quotes as the customer reads them: Third Party first, then the package policies, each under its own title. With only
 * one kind there is a single untitled group. `i` stays the row's place in the saved list: links and payments go by it. The web app has the same.
 */
export function quoteSections<R extends { policyType?: string | null }>(rows: R[]): { title: string | null; rows: { r: R; i: number }[] }[] {
  const all = rows.map((r, i) => ({ r, i }));
  const tp = all.filter(({ r }) => r.policyType === 'Third Party');
  if (!tp.length || tp.length === all.length) return [{ title: null, rows: all }];
  return [{ title: 'Third Party policy', rows: tp }, { title: 'Package policy (own damage + third party)', rows: all.filter(({ r }) => r.policyType !== 'Third Party') }];
}
