import React from 'react';

/* ── one detail: a small tinted tile (label above, value below) ───────── */
export function VRow({ label, value }: { label: string; value: React.ReactNode }) {
  const wide = label === 'Address' || (typeof value === 'string' && value.length > 46);
  return (
    <div className={`td-tile${wide ? ' is-wide' : ''}`}>
      <span className="td-tile-label">{label}</span>
      <span className="td-tile-value">{value ?? '—'}</span>
    </div>
  );
}

/* ── a section heading: it only marks where a coloured card starts (see Sectioned) ── */
export function SectionTitle({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

const TONES: Record<string, string> = { '🚗': 'blue', '👤': 'green', '🛡️': 'amber', '🆕': 'teal', '👪': 'pink', '💳': 'green', '📎': 'pink', '💼': 'purple', '🏦': 'blue' };
const CYCLE = ['blue', 'green', 'purple', 'amber', 'pink', 'teal'];

/** Splits a tab's content at each SectionTitle into coloured cards; the details in each become a grid of tiles. */
export function Sectioned({ children }: { children: React.ReactNode }) {
  // A plain wrapper div (no style) is looked through, so a heading is found however the tab was put together.
  const flat: React.ReactNode[] = [];
  const walk = (n: React.ReactNode) => {
    React.Children.forEach(n, (c) => {
      if (c == null || typeof c === 'boolean') return;
      if (React.isValidElement(c) && (c.type === React.Fragment || (c.type === 'div' && !(c.props as { style?: unknown }).style && !(c.props as { className?: unknown }).className))) walk((c.props as { children?: React.ReactNode }).children);
      else flat.push(c);
    });
  };
  walk(children);

  const groups: { title: React.ReactNode; items: React.ReactNode[] }[] = [];
  flat.forEach((c) => {
    if (React.isValidElement(c) && c.type === SectionTitle) groups.push({ title: (c.props as { children: React.ReactNode }).children, items: [] });
    else if (groups.length) groups[groups.length - 1].items.push(c);
    else groups.push({ title: null, items: [c] });
  });

  return (
    <div className="td-cards">
      {groups.map((g, gi) => {
        const text = typeof g.title === 'string' ? g.title : '';
        const [first, ...rest] = text.split(' ');
        const hasIcon = !!first && !/^[A-Za-z0-9(]/.test(first);
        const tone = (hasIcon && TONES[first]) || CYCLE[gi % CYCLE.length];
        // Consecutive details sit in one grid; anything else (buttons, notes, uploads) keeps its place.
        const blocks: React.ReactNode[] = [];
        let tiles: React.ReactNode[] = [];
        const flush = () => { if (tiles.length) { blocks.push(<div key={`t${blocks.length}`} className="td-tiles">{tiles}</div>); tiles = []; } };
        g.items.forEach((it) => {
          if (React.isValidElement(it) && it.type === VRow) tiles.push(it);
          else { flush(); blocks.push(<React.Fragment key={`b${blocks.length}`}>{it}</React.Fragment>); }
        });
        flush();
        return (
          <section key={gi} className={`td-card tone-${tone}`}>
            {g.title != null && (
              <div className="td-card-head">
                <span className="workspace-module-icon">{hasIcon ? first : '•'}</span>
                <span>{hasIcon ? rest.join(' ') : g.title}</span>
              </div>
            )}
            {blocks}
          </section>
        );
      })}
    </div>
  );
}

/** Applies Sectioned to a tab made of plain markup; tabs that are whole components are left as they are. */
export function sectionize(node: React.ReactNode): React.ReactNode {
  if (React.isValidElement(node) && (node.type === 'div' || node.type === React.Fragment)) return <Sectioned>{(node.props as { children?: React.ReactNode }).children}</Sectioned>;
  return node;
}

