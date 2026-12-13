import type { ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import { MailOutlined, PhoneOutlined } from '@ant-design/icons';
import SiteChrome from './SiteChrome';
import '../styles/policy.css';

export interface PolicySection { id: string; title: string; body: ReactNode }

const PAGES = [
  { to: '/terms', label: 'Terms of use' },
  { to: '/privacy', label: 'Privacy policy' },
  { to: '/refund-policy', label: 'Refund and cancellation' },
];

const UPDATED = 'December 2026';

/** The shared design of the policy pages: a heading band, the three policies, a contents list and numbered cards. */
export default function PolicyLayout({ title, summary, highlights, sections }: { title: string; summary: string; highlights: { heading: string; text: string }[]; sections: PolicySection[] }) {
  // The router owns the address bar, so the contents list scrolls instead of changing it.
  const go = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  return (
    <SiteChrome>
      <section className="pl-hero">
        <div className="pl-wrap">
          <span className="pl-eyebrow">Askus Next Global Solutions</span>
          <h1>{title}</h1>
          <p>{summary}</p>
          <span className="pl-updated">Last updated: {UPDATED}</span>
          <nav className="pl-tabs" aria-label="Policies">
            {PAGES.map((p) => <NavLink key={p.to} to={p.to}>{p.label}</NavLink>)}
          </nav>
        </div>
      </section>

      <div className="pl-wrap pl-highlights">
        {highlights.map((h) => (
          <div key={h.heading} className="pl-highlight"><strong>{h.heading}</strong><span>{h.text}</span></div>
        ))}
      </div>

      <div className="pl-wrap pl-body">
        <aside className="pl-toc" aria-label="Contents">
          <h2>On this page</h2>
          <ol>
            {sections.map((s) => <li key={s.id}><button type="button" onClick={() => go(s.id)}>{s.title}</button></li>)}
          </ol>
        </aside>

        <div className="pl-main">
          {sections.map((s, i) => (
            <section key={s.id} id={s.id} className="pl-card">
              <header><span className="pl-num">{String(i + 1).padStart(2, '0')}</span><h2>{s.title}</h2></header>
              {s.body}
            </section>
          ))}

          <div className="pl-contact">
            <div>
              <h2>Still have a question?</h2>
              <p>Tell us what you need and we will help you.</p>
            </div>
            <div className="pl-contact-actions">
              <a href="mailto:contact@askussolutions.in"><MailOutlined aria-hidden /> contact@askussolutions.in</a>
              <a href="tel:+917358447586"><PhoneOutlined aria-hidden /> 73584 47586</a>
            </div>
          </div>
        </div>
      </div>
    </SiteChrome>
  );
}
