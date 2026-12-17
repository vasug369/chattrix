import { Fragment, useEffect, useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import api from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { Banner, GlassCard, Skeleton } from './ui/Glass';
import Footer from './ui/Footer';

/**
 * Public legal pages (Figma 17). Readable signed in or out, so the sign-up
 * checkbox can link here.
 *
 * The text comes from the API (backend/legal/<doc>.md), the same file the
 * server checks before it lets anyone sign up, so what people read is
 * exactly what they agree to. Paragraphs may contain [text](/path) links and
 * {{PLACEHOLDERS}} for details that aren't published yet.
 */
const INLINE = /\[([^\]]+)\]\((\/[^)\s]*)\)|\{\{\s*([A-Z0-9_]+)\s*\}\}/g;

/** "GRIEVANCE_OFFICER_NAME" -> "grievance officer name" */
const humanize = (key) => key.toLowerCase().replace(/_/g, ' ');

function renderInline(text) {
  const out = [];
  let last = 0;
  for (const m of text.matchAll(INLINE)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    if (m[1]) {
      out.push(<Link key={m.index} className="gl-link" to={m[2]}>{m[1]}</Link>);
    } else {
      out.push(
        <mark key={m.index} className="legal-pending" data-placeholder={m[3]}>
          {humanize(m[3])} (not yet published)
        </mark>
      );
    }
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out.map((part, i) => <Fragment key={i}>{part}</Fragment>);
}

function LegalShell({ title, updated, sections, children }) {
  const { isAuthenticated } = useAuth();
  const tab = ({ isActive }) =>
    `rounded-lg px-3 py-1.5 text-sm transition-colors ${
      isActive ? 'font-semibold text-[var(--text)]' : 'text-[var(--text-dim)] hover:bg-[var(--surface-hover)]'
    }`;
  const named = sections?.filter((s) => s.title) ?? [];

  return (
    <div className="flex min-h-screen flex-col">
      <header style={{ background: 'rgba(255,255,255,0.94)', borderBottom: '1px solid var(--glass-border)' }}>
        <div className="mx-auto flex h-16 max-w-5xl items-center gap-3 px-4">
          <Link to={isAuthenticated ? '/dashboard' : '/'} className="flex items-center gap-2.5">
            <img src="/favicon.svg" alt="" width="32" height="32" className="h-8 w-8" aria-hidden="true" />
            <span className="text-lg font-bold tracking-tight gl-gradient-text">Chattrix</span>
          </Link>
          <nav aria-label="Legal pages" className="ml-auto flex gap-1">
            <NavLink to="/terms" className={tab}>Terms</NavLink>
            <NavLink to="/privacy" className={tab}>Privacy</NavLink>
          </nav>
        </div>
      </header>

      <main className="mx-auto grid w-full max-w-5xl flex-1 grid-cols-[minmax(0,1fr)] gap-8 px-4 py-10 md:grid-cols-[220px_minmax(0,1fr)] md:py-14">
        {named.length > 0 && (
          <GlassCard className="h-fit p-4 md:sticky md:top-8">
            <p className="gl-label">On this page</p>
            <ul className="flex flex-col gap-0.5">
              {named.map((s) => (
                <li key={s.id}>
                  <a href={`#${s.id}`} className="block rounded-lg px-2 py-1.5 text-sm transition-colors hover:bg-[var(--surface-hover)]" style={{ color: 'var(--text-dim)' }}>
                    {s.title}
                  </a>
                </li>
              ))}
            </ul>
          </GlassCard>
        )}

        <article className={`legal min-w-0 ${named.length ? '' : 'md:col-span-2'}`}>
          <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">{title}</h1>
          {updated && (
            <p className="mt-3 text-sm" style={{ color: 'var(--text-muted)' }}>Last updated {updated}</p>
          )}
          {children}
          {sections?.map((s) => (
            <section key={s.id} aria-labelledby={s.title ? s.id : undefined}>
              {s.title && <h2 id={s.id}>{s.title}</h2>}
              {s.paragraphs.map((p, i) => <p key={i}>{renderInline(p)}</p>)}
            </section>
          ))}
        </article>
      </main>

      <Footer />
    </div>
  );
}

/** Loads one document; `missing` when the server has none yet. */
function useLegalDoc(doc) {
  const [state, setState] = useState({ loading: true, data: null, missing: false, error: false });
  useEffect(() => {
    let live = true;
    api
      .get(`/legal/${doc}`)
      .then(({ data }) => live && setState({ loading: false, data: data.data, missing: false, error: false }))
      .catch((err) =>
        live && setState({ loading: false, data: null, missing: err?.response?.status === 404, error: err?.response?.status !== 404 })
      );
    return () => {
      live = false;
    };
  }, [doc]);
  return state;
}

function LegalPage({ doc, fallbackTitle }) {
  const { loading, data, missing, error } = useLegalDoc(doc);

  if (loading) {
    return (
      <LegalShell title={fallbackTitle}>
        <div className="mt-6 flex max-w-[68ch] flex-col gap-3">
          <Skeleton style={{ height: 14, width: '60%' }} />
          <Skeleton style={{ height: 12, width: '95%' }} />
          <Skeleton style={{ height: 12, width: '85%' }} />
        </div>
      </LegalShell>
    );
  }

  if (!data) {
    return (
      <LegalShell title={fallbackTitle}>
        <div className="mt-6 max-w-[68ch]">
          <Banner tone="info">
            {missing
              ? `The ${fallbackTitle} hasn’t been published yet. It will appear on this page.`
              : `The ${fallbackTitle} couldn’t be loaded. Please try again shortly.`}
          </Banner>
          {doc === 'terms' && !error && (
            <p>
              How we handle your information is covered in the <Link className="gl-link" to="/privacy">Privacy Policy</Link>.
            </p>
          )}
        </div>
      </LegalShell>
    );
  }

  return (
    <LegalShell title={data.title} updated={data.updated} sections={data.sections}>
      {data.status !== 'published' && (
        <div className="mt-6 max-w-[68ch]">
          <Banner tone="info">
            This is a draft and isn’t in effect yet. New sign-ups open once it’s published.
          </Banner>
        </div>
      )}
    </LegalShell>
  );
}

export function PrivacyPage() {
  return <LegalPage doc="privacy" fallbackTitle="Privacy Policy" />;
}

export function TermsPage() {
  return <LegalPage doc="terms" fallbackTitle="Terms of Service" />;
}
