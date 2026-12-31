import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import api, { errorMessage } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { Banner, Button, EmptyState, GlassCard, Skeleton } from '../ui/Glass';
import Icon from '../ui/Icon';
import JoinButton from './JoinButton';

const PAGE_SIZE = 20;

export function CommunityBadge({ community }) {
  const priv = community.visibility === 'private';
  return (
    <span className="gl-pill" title={priv ? 'Only members see posts and members' : 'Anyone signed in can read it'}>
      <Icon name={priv ? 'lock' : 'globe'} size={12} />
      {priv ? 'Private' : 'Public'}
    </span>
  );
}

function CommunityRow({ community, onChange }) {
  return (
    <li className="flex items-start gap-3 p-4 sm:items-center sm:p-5">
      <div
        aria-hidden="true"
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-lg font-bold"
        style={{ background: 'var(--accent-soft)', color: 'var(--accent-fg)' }}
      >
        {community.name.slice(0, 1).toUpperCase()}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <Link to={`/c/${community.slug}`} className="truncate font-semibold hover:underline">
            {community.name}
          </Link>
          <CommunityBadge community={community} />
        </div>
        {community.description && (
          <p className="mt-0.5 line-clamp-2 text-sm" style={{ color: 'var(--text-dim)' }}>{community.description}</p>
        )}
        <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
          {community.memberCount} {community.memberCount === 1 ? 'member' : 'members'}
          {community.joinPolicy === 'approval' && ' · Approval to join'}
        </p>
      </div>
      <JoinButton community={community} onChange={onChange} size="sm" />
    </li>
  );
}

/** Communities: yours first, then find more. */
export default function Communities() {
  const { user } = useAuth();
  const [mine, setMine] = useState(null);
  const [results, setResults] = useState([]);
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState('');
  const timer = useRef(null);

  const loadMine = () =>
    api
      .get('/communities/mine')
      .then(({ data }) => setMine(data.data))
      .catch(() => setMine({ active: [], pending: [] }));

  const search = async (term, pageNum = 1) => {
    setLoading(pageNum === 1);
    setError('');
    try {
      const { data } = await api.get('/communities', { params: { q: term || undefined, page: pageNum, limit: PAGE_SIZE } });
      setResults((prev) => (pageNum === 1 ? data.items : [...prev, ...data.items]));
      setHasMore(data.pagination.page < data.pagination.pages);
      setPage(data.pagination.page);
    } catch (err) {
      setError(errorMessage(err, 'Could not load communities'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMine();
  }, []);

  useEffect(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => search(q.trim()), q ? 300 : 0);
    return () => clearTimeout(timer.current);
  }, [q]);

  // Keep both lists in step after joining or leaving from either one.
  const changed = (next) => {
    setResults((prev) => prev.map((c) => (c._id === next._id ? next : c)));
    loadMine();
  };

  const joined = mine?.active ?? [];
  // Browsing: communities you're already in are listed under "Yours", so don't
  // repeat them. A search still shows every match.
  const shown = q.trim() ? results : results.filter((c) => c.membership?.status !== 'active');
  const pending = mine?.pending ?? [];

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 animate-fade-in-up">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Communities</h1>
          <p className="mt-1 text-sm" style={{ color: 'var(--text-dim)' }}>
            Clubs, classes and circles. Join to see their posts in your feed.
          </p>
        </div>
        {user?.isAccountVerified ? (
          <Link to="/communities/new" className="gl-btn" id="btn-new-community">
            <Icon name="plus" size={16} />
            New community
          </Link>
        ) : (
          <Link to="/verify-email" state={{ email: user?.email, autoSend: true }} className="gl-btn gl-btn--ghost">
            Verify email to create one
          </Link>
        )}
      </header>

      {joined.length > 0 && (
        <section aria-labelledby="mine-h">
          <h2 id="mine-h" className="gl-label">Yours</h2>
          <GlassCard>
            <ul className="divide-y divide-[var(--glass-border)]">
              {joined.map((c) => <CommunityRow key={c._id} community={c} onChange={changed} />)}
            </ul>
          </GlassCard>
        </section>
      )}

      {pending.length > 0 && (
        <section aria-labelledby="pending-h">
          <h2 id="pending-h" className="gl-label">Waiting for approval</h2>
          <GlassCard>
            <ul className="divide-y divide-[var(--glass-border)]">
              {pending.map((c) => <CommunityRow key={c._id} community={c} onChange={changed} />)}
            </ul>
          </GlassCard>
        </section>
      )}

      <section aria-labelledby="find-h" className="flex flex-col gap-3">
        <h2 id="find-h" className="gl-label">Find communities</h2>
        <div className="relative">
          <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2" style={{ color: 'var(--text-muted)' }}>
            <Icon name="search" size={18} />
          </span>
          <input
            type="search"
            className="gl-input pl-10"
            placeholder="Search by name or topic"
            aria-label="Search communities"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>

        {error && <Banner tone="error" onDismiss={() => setError('')}>{error}</Banner>}

        {loading ? (
          <GlassCard className="flex flex-col gap-4 p-5">
            {[0, 1, 2].map((i) => <Skeleton key={i} style={{ height: 44 }} />)}
          </GlassCard>
        ) : shown.length ? (
          <GlassCard>
            <ul className="divide-y divide-[var(--glass-border)]">
              {shown.map((c) => <CommunityRow key={c._id} community={c} onChange={changed} />)}
            </ul>
          </GlassCard>
        ) : (
          <GlassCard>
            <EmptyState
              icon="people"
              title={q ? 'No communities match that' : results.length ? 'You’re in all of them so far' : 'No communities yet'}
              action={
                user?.isAccountVerified && (
                  <Link to="/communities/new" className="gl-btn gl-btn--sm">Start one</Link>
                )
              }
            >
              {q ? 'Try a shorter word, or start the community yourself.' : results.length ? 'Start another for a club, class or friends.' : 'Start one for your club, class or friends.'}
            </EmptyState>
          </GlassCard>
        )}

        {hasMore && !loading && (
          <Button variant="ghost" onClick={() => search(q.trim(), page + 1)} className="self-center">
            Show more
          </Button>
        )}
      </section>
    </div>
  );
}
