import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import api, { errorMessage } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import PostCard from './PostCard';
import PostComposer from './PostComposer';
import useWideScreen from '../lib/useWideScreen';
import { Avatar, Banner, Button, EmptyState, GlassCard, Skeleton } from './ui/Glass';
import Icon from './ui/Icon';

/**
 * Where the "You're all caught up" line goes (Figma 06, Phase 2).
 * The time of the newest post seen on the last visit is kept per user in
 * localStorage, so the line marks where new posts end without any server
 * change. Read once per visit, then moved forward.
 */
const seenKey = (userId) => `chattrix:feed-seen:${userId}`;

/** Follow / Following toggle for the "People to follow" list (Figma 06). */
function FollowButton({ person, onError }) {
  const [following, setFollowing] = useState(() =>
    Boolean(person.isFollowing)
  );
  const [busy, setBusy] = useState(false);

  const toggle = async () => {
    setBusy(true);
    const was = following;
    setFollowing(!was);
    try {
      await api.put(`/user/${person._id}/${was ? 'unfollow' : 'follow'}`);
    } catch (err) {
      setFollowing(was);
      onError(errorMessage(err, 'Could not update follow state'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Button
      size="sm"
      variant={following ? 'text' : 'ghost'}
      loading={busy}
      onClick={toggle}
      aria-pressed={following}
      aria-label={`${following ? 'Unfollow' : 'Follow'} ${person.name}`}
    >
      {following ? 'Following' : 'Follow'}
    </Button>
  );
}

/** "People to follow": in the sidebar, and inside an empty feed. */
function Suggestions({ people, onError, className = '' }) {
  if (!people.length) return null;
  return (
    <div className={className}>
      <h2 className="mb-3 text-base font-semibold">People to follow</h2>
      <ul className="flex flex-col gap-3">
        {people.map((s) => (
          <li key={s._id} className="flex items-center gap-3">
            <Link
              to={`/profile/${s._id}`}
              className="flex min-w-0 flex-1 items-center gap-3 rounded-xl p-1.5 transition-colors hover:bg-[var(--surface-hover)]"
            >
              <Avatar src={s.pic} name={s.name} size={36} />
              <span className="min-w-0 truncate text-sm font-medium">{s.name}</span>
            </Link>
            <FollowButton person={s} onError={onError} />
          </li>
        ))}
      </ul>
    </div>
  );
}

const authorId = (post) => String(post.author?._id ?? post.author ?? '');

function CaughtUpLine({ children }) {
  return (
    <div role="note" className="flex items-center gap-3 py-1">
      <span className="h-px flex-1" style={{ background: 'var(--glass-border)' }} />
      <span className="flex items-center gap-1.5 text-sm font-medium" style={{ color: 'var(--accent)' }}>
        <Icon name="check" size={16} strokeWidth={2.25} />
        {children}
      </span>
      <span className="h-px flex-1" style={{ background: 'var(--glass-border)' }} />
    </div>
  );
}

const PAGE_SIZE = 10;

export default function Dashboard() {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  // Set by the composer after a successful publish.
  const [posted, setPosted] = useState(Boolean(location.state?.posted));
  // Set by "Keep my account" on the pending-deletion screen; shown once.
  const [restored, setRestored] = useState(() => {
    const flag = sessionStorage.getItem('chattrix:restored');
    sessionStorage.removeItem('chattrix:restored');
    return Boolean(flag);
  });
  // Arriving from /create-post on a wide screen: open the inline composer.
  const [composeOnArrival] = useState(Boolean(location.state?.compose));
  const wide = useWideScreen();
  useEffect(() => {
    if (location.state?.posted || location.state?.compose) navigate(location.pathname, { replace: true, state: {} });
  }, [location.state, location.pathname, navigate]);
  const [posts, setPosts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [suggested, setSuggested] = useState([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  const searchTimer = useRef(null);
  // The previous visit's "seen up to" time, read once before it is moved on.
  const lastSeen = useRef(undefined);
  if (lastSeen.current === undefined && user?.id) {
    const raw = localStorage.getItem(seenKey(user.id));
    lastSeen.current = raw ? Number(raw) : null;
  }

  const loadFeed = useCallback(async (pageNum = 1, query = '') => {
    const isFirst = pageNum === 1;
    if (isFirst) setLoading(true);
    else setLoadingMore(true);
    setError('');

    try {
      // Search now runs server-side. The old page pulled the entire feed and
      // filtered it in the browser, so it could never match a post outside the
      // pages already loaded.
      const endpoint = query ? '/post/search' : '/post/feed';
      const params = query
        ? { q: query, page: pageNum, limit: PAGE_SIZE }
        : { page: pageNum, limit: PAGE_SIZE };

      const { data } = await api.get(endpoint, { params });
      setPosts((prev) => (isFirst ? data.items : [...prev, ...data.items]));
      setHasMore(data.pagination.page < data.pagination.pages);
      setPage(data.pagination.page);
    } catch (err) {
      setError(errorMessage(err, 'Could not load your feed'));
      if (pageNum === 1) setPosts([]);
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, []);

  // One effect loads the feed: immediately on arrival (and when search is
  // cleared), debounced while typing a search. A separate mount effect used
  // to fetch the same first page a second time.
  useEffect(() => {
    clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => loadFeed(1, search.trim()), search ? 350 : 0);
    return () => clearTimeout(searchTimer.current);
  }, [search, loadFeed]);

  useEffect(() => {
    api
      .get('/user/getAllUsers', { params: { limit: 15 } })
      .then(({ data }) =>
        setSuggested(
          data.items
            .filter(
              (u) => u._id !== user?.id && !u.isFollowing
            )
            .slice(0, 5)
        )
      )
      .catch(() => setSuggested([]));
  }, [user?.id]);

  // Move the marker to the newest post now on screen, once the feed is in.
  useEffect(() => {
    if (loading || search || !posts.length || !user?.id) return;
    const newest = new Date(posts[0].createdAt).getTime();
    const stored = Number(localStorage.getItem(seenKey(user.id)) || 0);
    if (newest > stored) localStorage.setItem(seenKey(user.id), String(newest));
  }, [loading, search, posts, user?.id]);

  // Index of the first post the reader has already seen. -1 when every
  // loaded post is new (or this is the first visit), so no line is drawn.
  // Your own posts never count as "new": you've seen them.
  const seenFrom = (() => {
    if (search || !lastSeen.current) return -1;
    const idx = posts.findIndex(
      (p) => authorId(p) !== String(user?.id) && new Date(p.createdAt).getTime() <= lastSeen.current
    );
    if (idx <= 0) return idx;
    const onlyMineAbove = posts.slice(0, idx).every((p) => authorId(p) === String(user?.id));
    return onlyMineAbove ? 0 : idx;
  })();

  const updatePost = (updated) =>
    setPosts((prev) => prev.map((p) => (p._id === updated._id ? updated : p)));

  const removePost = (id) => setPosts((prev) => prev.filter((p) => p._id !== id));

  return (
    <div className="mx-auto grid max-w-5xl grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <section>
        {/* Wide screens write in place; phones get the full-screen composer. */}
        {wide ? (
          <div className="mb-5">
            <PostComposer
              startOpen={composeOnArrival}
              verifyNotice={false}
              onPosted={(post) => {
                setPosts((prev) => [post, ...prev]);
                setPosted(true);
              }}
            />
          </div>
        ) : (
          <GlassCard className="mb-5 flex items-center gap-3 p-3">
            <Avatar src={user?.pic} name={user?.name} size={40} />
            <Link
              to="/create-post"
              className="flex min-h-11 min-w-0 flex-1 items-center rounded-xl px-4 text-[15px]"
              style={{ background: 'var(--surface-sunken)', color: 'var(--text-muted)' }}
            >
              <span className="truncate">What’s on your mind?</span>
            </Link>
          </GlassCard>
        )}

        {user && !user.isAccountVerified && (
          <Banner tone="warning">
            Verify your email to post, comment and message.{' '}
            <Link to="/verify-email" state={{ email: user.email, autoSend: true }} className="font-semibold underline underline-offset-2">
              Verify now
            </Link>
          </Banner>
        )}

        {search && (
          <p className="mb-3 text-sm" style={{ color: 'var(--text-muted)' }}>
            Posts matching “{search}” ·{' '}
            <button type="button" className="cursor-pointer font-medium underline underline-offset-2" style={{ color: 'var(--accent)' }} onClick={() => setSearch('')}>
              Back to your feed
            </button>
          </p>
        )}

        {restored && (
          <Banner tone="success" onDismiss={() => setRestored(false)}>
            Welcome back. Your account is no longer scheduled for deletion.
          </Banner>
        )}

        {posted && (
          <Banner tone="success" onDismiss={() => setPosted(false)}>
            Posted. It’s at the top of your feed, and your followers will see it in theirs.
          </Banner>
        )}

        {error && <Banner tone="error" onDismiss={() => setError('')}>{error}</Banner>}

        {loading && (
          <div className="flex flex-col gap-5">
            {[0, 1, 2].map((i) => (
              <GlassCard key={i} className="p-6">
                <div className="mb-4 flex items-center gap-3">
                  <Skeleton style={{ width: 44, height: 44, borderRadius: '50%' }} />
                  <div className="flex-1 space-y-2">
                    <Skeleton style={{ height: 12, width: '35%' }} />
                    <Skeleton style={{ height: 10, width: '20%' }} />
                  </div>
                </div>
                <Skeleton style={{ height: 14, width: '65%', marginBottom: 10 }} />
                <Skeleton style={{ height: 10, width: '100%', marginBottom: 6 }} />
                <Skeleton style={{ height: 10, width: '85%' }} />
              </GlassCard>
            ))}
          </div>
        )}

        {!loading && !posts.length && (
          <GlassCard>
            {search ? (
              <EmptyState icon="search" title="No posts matched">
                Nothing found for “{search}”. Try a different phrase.
              </EmptyState>
            ) : (
              <EmptyState
                icon="edit"
                title="Your feed is empty"
                action={
                  <div className="flex w-full flex-col items-center gap-6">
                    <div className="flex flex-wrap justify-center gap-2">
                      <Link to="/search" className="gl-btn gl-btn--ghost gl-btn--sm">Find people</Link>
                      {user?.isAccountVerified ? (
                        <Link to="/create-post" className="gl-btn gl-btn--sm">Write a post</Link>
                      ) : (
                        <Link to="/verify-email" state={{ email: user?.email, autoSend: true }} className="gl-btn gl-btn--sm">
                          Verify email
                        </Link>
                      )}
                    </div>
                    <Suggestions
                      people={suggested}
                      me={user?.id}
                      onError={setError}
                      className="w-full max-w-sm border-t border-[var(--glass-border)] pt-5 text-left"
                    />
                  </div>
                }
              >
                Follow a few people and their posts show up here, newest first.
              </EmptyState>
            )}
          </GlassCard>
        )}

        {!loading && posts.length > 0 && (
          <div className="flex flex-col gap-5">
            {seenFrom === 0 && <CaughtUpLine>No new posts since your last visit</CaughtUpLine>}
            {posts.map((post, i) => (
              <div key={post._id} className="flex flex-col gap-5">
                {i === seenFrom && i > 0 && <CaughtUpLine>You’re all caught up · older posts below</CaughtUpLine>}
                <PostCard
                  post={post}
                  currentUserId={user?.id}
                  onChange={updatePost}
                  onDelete={removePost}
                  onError={setError}
                />
              </div>
            ))}
          </div>
        )}

        {/* The feed ends (product rule 4): say so instead of inviting more scrolling. */}
        {!loading && !hasMore && posts.length > 0 && !search && (
          <p className="mt-8 flex items-center justify-center gap-2 text-sm" style={{ color: 'var(--text-muted)' }}>
            <Icon name="check" size={16} />
            That’s everything from the people you follow.
          </p>
        )}

        {hasMore && !loading && (
          <div className="mt-6 flex justify-center">
            <Button
              variant="ghost"
              loading={loadingMore}
              onClick={() => loadFeed(page + 1, search.trim())}
            >
              Load more
            </Button>
          </div>
        )}
      </section>

      {/* Previously `hidden ... lg:flex`, so this whole panel — including
          Discover people — never rendered below the lg breakpoint, i.e. on
          any phone. The single-column grid already stacks it under the feed
          on small screens, so it just needs to actually display. */}
      <aside className="flex flex-col gap-5">
        <GlassCard className="p-4">
          <label className="gl-label" htmlFor="input-search">Search posts</label>
          <div className="relative">
            <Icon name="search" size={17} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2" style={{ color: 'var(--text-muted)' }} />
            <input
              id="input-search"
              type="search"
              className="gl-input"
              style={{ paddingLeft: '2.5rem' }}
              placeholder="Title or text…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </GlassCard>

        {/* Desktop only: on a phone the Me tab is one tap away. The email is
            left out: the feed is no place to display it. */}
        <GlassCard className="hidden p-5 lg:block">
          <Link to="/profile" className="flex items-center gap-3 rounded-xl">
            <Avatar src={user?.pic} name={user?.name} size={44} />
            <div className="min-w-0">
              <p className="truncate font-semibold">{user?.name}</p>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>View your profile</p>
            </div>
          </Link>
        </GlassCard>

        {/* In an empty feed the suggestions sit inside the empty state instead. */}
        {suggested.length > 0 && (loading || posts.length > 0 || search) && (
          <GlassCard className="p-5">
            <Suggestions people={suggested} me={user?.id} onError={setError} />
          </GlassCard>
        )}
        <p className="px-1 text-xs" style={{ color: 'var(--text-muted)' }}>
          Chronological. No ads. No algorithm.
        </p>
      </aside>
    </div>
  );
}
