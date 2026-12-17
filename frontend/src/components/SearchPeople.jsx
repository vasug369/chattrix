import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import api, { errorMessage } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { Avatar, Banner, Button, EmptyState, GlassCard, Skeleton } from './ui/Glass';
import Icon from './ui/Icon';

const PAGE_SIZE = 15;
/** The server needs 2 letters; one letter matches nearly everyone. */
const MIN_QUERY = 2;

/**
 * Dedicated people search, separate from the post search on the feed.
 * `/user/search` matches display names only (never email addresses) and
 * needs at least 2 letters. Each result can be followed or messaged directly.
 */
export default function SearchPeople() {
  const { user: me } = useAuth();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [followBusyId, setFollowBusyId] = useState(null);

  const searchTimer = useRef(null);

  const runSearch = useCallback(async (pageNum, q) => {
    const trimmed = q.trim();
    if (trimmed.length < MIN_QUERY) {
      setResults([]);
      setHasMore(false);
      setError('');
      setLoading(false);
      setLoadingMore(false);
      return;
    }

    const isFirst = pageNum === 1;
    if (isFirst) setLoading(true);
    else setLoadingMore(true);
    setError('');

    try {
      const { data } = await api.get('/user/search', {
        params: { q: trimmed, page: pageNum, limit: PAGE_SIZE },
      });
      // The server sends counts and isFollowing, never follower lists.
      const items = data.items;
      setResults((prev) => (isFirst ? items : [...prev, ...items]));
      setHasMore(data.pagination.page < data.pagination.pages);
      setPage(data.pagination.page);
    } catch (err) {
      setError(errorMessage(err, 'Could not search for people'));
      if (isFirst) setResults([]);
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, []);

  // Debounced, same pattern as the feed's post search.
  useEffect(() => {
    clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => runSearch(1, query), 350);
    return () => clearTimeout(searchTimer.current);
  }, [query, runSearch]);

  const toggleFollow = async (target) => {
    setFollowBusyId(target._id);
    const wasFollowing = target.isFollowing;
    setResults((prev) =>
      prev.map((u) => (u._id === target._id ? { ...u, isFollowing: !wasFollowing } : u))
    );
    try {
      await api.put(`/user/${target._id}/${wasFollowing ? 'unfollow' : 'follow'}`);
    } catch (err) {
      // roll back on failure
      setResults((prev) =>
        prev.map((u) => (u._id === target._id ? { ...u, isFollowing: wasFollowing } : u))
      );
      setError(errorMessage(err, 'Could not update follow state'));
    } finally {
      setFollowBusyId(null);
    }
  };

  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="mb-4 text-xl font-bold">Search people</h1>

      <GlassCard className="mb-5 p-4">
        <label className="sr-only" htmlFor="input-people-search">Search people by name</label>
        <div className="relative">
          <Icon name="search" size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2" style={{ color: 'var(--text-muted)' }} />
          <input
            id="input-people-search"
            type="search"
            className="gl-input"
            style={{ paddingLeft: '2.6rem', paddingRight: query ? '2.6rem' : undefined }}
            placeholder="Search by name…"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="touch-target absolute right-1 top-1/2 flex -translate-y-1/2 cursor-pointer items-center justify-center rounded-md p-1.5 opacity-70 transition-opacity hover:opacity-100"
            >
              <Icon name="x" size={16} />
            </button>
          )}
        </div>
      </GlassCard>

      {error && <Banner tone="error" onDismiss={() => setError('')}>{error}</Banner>}

      {loading && (
        <div className="flex flex-col gap-3">
          {[0, 1, 2].map((i) => (
            <GlassCard key={i} className="flex items-center gap-3 p-4">
              <Skeleton style={{ width: 44, height: 44, borderRadius: '50%' }} />
              <div className="flex-1 space-y-2">
                <Skeleton style={{ height: 12, width: '35%' }} />
                <Skeleton style={{ height: 10, width: '20%' }} />
              </div>
            </GlassCard>
          ))}
        </div>
      )}

      {!loading && query.trim().length < MIN_QUERY && (
        <GlassCard>
          <EmptyState icon="search" title="Find someone">
            {query.trim() ? 'Keep typing: at least 2 letters of their name.' : 'Start typing a name to find people.'}
          </EmptyState>
        </GlassCard>
      )}

      {!loading && query.trim().length >= MIN_QUERY && !results.length && !error && (
        <GlassCard>
          <EmptyState icon="search" title="No one matched">
            Nothing found for “{query.trim()}”. Try a different name.
          </EmptyState>
        </GlassCard>
      )}

      {!loading && results.length > 0 && (
        <div className="flex flex-col gap-3">
          {results.map((u) => (
            <GlassCard key={u._id} className="flex items-center gap-3 p-4">
              <Link to={`/profile/${u._id}`} className="flex min-w-0 flex-1 items-center gap-3">
                <Avatar src={u.pic} name={u.name} size={44} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{u.name}</p>
                  <p className="truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {u.followerCount ?? 0} {u.followerCount === 1 ? 'follower' : 'followers'}
                  </p>
                </div>
              </Link>
              {u._id !== me?.id && (
                <div className="flex shrink-0 items-center gap-1.5">
                  <Link
                    to="/messages"
                    state={{ contact: { _id: u._id, name: u.name, pic: u.pic, bio: u.bio } }}
                    aria-label={`Message ${u.name}`}
                    title={`Message ${u.name}`}
                    className="touch-target flex h-9 w-9 items-center justify-center rounded-lg transition-colors hover:bg-[var(--surface-hover)]"
                    style={{ color: 'var(--text-dim)' }}
                  >
                    <Icon name="chat" size={18} />
                  </Link>
                  <Button
                    size="sm"
                    variant={u.isFollowing ? 'ghost' : 'primary'}
                    loading={followBusyId === u._id}
                    onClick={() => toggleFollow(u)}
                  >
                    {u.isFollowing ? 'Following' : 'Follow'}
                  </Button>
                </div>
              )}
            </GlassCard>
          ))}
        </div>
      )}

      {hasMore && !loading && (
        <div className="mt-6 flex justify-center">
          <Button variant="ghost" loading={loadingMore} onClick={() => runSearch(page + 1, query)}>
            Load more
          </Button>
        </div>
      )}
    </div>
  );
}
