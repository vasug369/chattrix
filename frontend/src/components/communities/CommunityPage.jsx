import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useDocumentTitle } from '../../lib/documentTitle';
import api, { errorMessage } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import useWideScreen from '../../lib/useWideScreen';
import PostCard from '../PostCard';
import PostComposer from '../PostComposer';
import { Avatar, Banner, Button, EmptyState, GlassCard, Skeleton } from '../ui/Glass';
import Icon from '../ui/Icon';
import CommunityForm from './CommunityForm';
import { CommunityBadge } from './Communities';
import JoinButton from './JoinButton';

const PAGE_SIZE = 20;
const ROLE_LABEL = { owner: 'Owner', moderator: 'Moderator', member: 'Member' };

/** Paged list loader shared by posts, members and requests. */
function usePaged(url, enabled) {
  const [items, setItems] = useState([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(
    async (pageNum = 1) => {
      if (!enabled) return;
      setLoading(pageNum === 1);
      setError('');
      try {
        const { data } = await api.get(url, { params: { page: pageNum, limit: PAGE_SIZE } });
        setItems((prev) => (pageNum === 1 ? data.items : [...prev, ...data.items]));
        setHasMore(data.pagination.page < data.pagination.pages);
        setPage(data.pagination.page);
      } catch (err) {
        setError(errorMessage(err, 'Could not load this list'));
      } finally {
        setLoading(false);
      }
    },
    [url, enabled]
  );

  useEffect(() => {
    load(1);
  }, [load]);

  return { items, setItems, loading, error, setError, hasMore, more: () => load(page + 1), reload: () => load(1) };
}

function Posts({ community, me, compose }) {
  const wide = useWideScreen();
  const location = useLocation();
  const [posted, setPosted] = useState(Boolean(location.state?.posted));
  const list = usePaged(`/communities/${community.slug}/posts`, community.permissions.canRead);

  if (!community.permissions.canRead) {
    return (
      <GlassCard>
        <EmptyState icon="lock" title="Members only">
          Posts in {community.name} are visible to members. Ask to join and a moderator will review it.
        </EmptyState>
      </GlassCard>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      {community.permissions.canPost &&
        (wide ? (
          <PostComposer
            community={community}
            startOpen={compose}
            onPosted={(post) => {
              list.setItems((prev) => [post, ...prev]);
              setPosted(true);
            }}
          />
        ) : (
          <Link to={`/create-post?community=${community.slug}`} className="gl-btn w-full">
            <Icon name="plus" size={16} />
            Post to {community.name}
          </Link>
        ))}
      {posted && <Banner tone="success" onDismiss={() => setPosted(false)}>Posted to {community.name}.</Banner>}
      {list.error && <Banner tone="error" onDismiss={() => list.setError('')}>{list.error}</Banner>}

      {list.loading ? (
        <GlassCard className="flex flex-col gap-3 p-6">
          <Skeleton style={{ height: 14, width: '40%' }} />
          <Skeleton style={{ height: 10, width: '90%' }} />
          <Skeleton style={{ height: 10, width: '70%' }} />
        </GlassCard>
      ) : list.items.length ? (
        list.items.map((p) => (
          <PostCard
            key={p._id}
            post={p}
            currentUserId={me}
            hideCommunity
            canModerate={community.permissions.canModerate}
            onChange={(u) => list.setItems((prev) => prev.map((x) => (x._id === u._id ? u : x)))}
            onDelete={(id) => list.setItems((prev) => prev.filter((x) => x._id !== id))}
            onError={list.setError}
          />
        ))
      ) : (
        <GlassCard>
          <EmptyState icon="edit" title="No posts yet">
            {community.permissions.canPost ? 'Start the conversation: the first post sets the tone.' : 'Join to start the conversation.'}
          </EmptyState>
        </GlassCard>
      )}
      {list.hasMore && !list.loading && <Button variant="ghost" className="self-center" onClick={list.more}>Show more</Button>}
    </div>
  );
}

function Members({ community, me, onCommunityChange }) {
  const list = usePaged(`/communities/${community.slug}/members`, community.permissions.canRead);
  const [busyId, setBusyId] = useState(null);
  const [confirm, setConfirm] = useState(null); // { id, action }

  if (!community.permissions.canRead) {
    return (
      <GlassCard>
        <EmptyState icon="lock" title="Members only">Only members can see who’s in {community.name}.</EmptyState>
      </GlassCard>
    );
  }

  const run = async (id, fn) => {
    setBusyId(id);
    try {
      await fn();
      setConfirm(null);
      await list.reload();
      onCommunityChange();
    } catch (err) {
      list.setError(errorMessage(err, 'Could not update this member'));
    } finally {
      setBusyId(null);
    }
  };
  // Moderator <-> member changes update the row in place: reloading re-sorted
  // the list by role, sliding another person's button under the pointer.
  const setRole = (id, role) =>
    role === 'owner'
      ? run(id, () => api.patch(`/communities/${community.slug}/members/${id}/role`, { role }))
      : (async () => {
          setBusyId(id);
          try {
            await api.patch(`/communities/${community.slug}/members/${id}/role`, { role });
            list.setItems((prev) => prev.map((m) => (m._id === id ? { ...m, role } : m)));
          } catch (err) {
            list.setError(errorMessage(err, 'Could not update this member'));
          } finally {
            setBusyId(null);
          }
        })();
  const remove = (id) => run(id, () => api.delete(`/communities/${community.slug}/members/${id}`));
  const myRole = community.membership?.status === 'active' ? community.membership.role : null;

  return (
    <div className="flex flex-col gap-3">
      {list.error && <Banner tone="error" onDismiss={() => list.setError('')}>{list.error}</Banner>}
      <GlassCard>
        {list.loading ? (
          <div className="flex flex-col gap-3 p-5">{[0, 1, 2].map((i) => <Skeleton key={i} style={{ height: 40 }} />)}</div>
        ) : (
          <ul className="divide-y divide-[var(--glass-border)]">
            {list.items.map((m) => {
              const self = String(m._id) === String(me);
              const canRemove = !self && m.role !== 'owner' && (myRole === 'owner' || (myRole === 'moderator' && m.role === 'member'));
              const confirming = confirm?.id === m._id;
              return (
                <li key={m._id} className="flex flex-wrap items-center gap-3 p-4">
                  <Link to={`/profile/${m._id}`} className="flex min-w-0 flex-1 items-center gap-3">
                    <Avatar src={m.pic} name={m.name} size={40} />
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{m.name}{self && ' (you)'}</span>
                      <span className="block text-xs" style={{ color: 'var(--text-muted)' }}>{ROLE_LABEL[m.role]}</span>
                    </span>
                  </Link>
                  {confirming ? (
                    <span className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm">{confirm.action === 'owner' ? `Make ${m.name} the owner? You’ll become a moderator.` : `Remove ${m.name}?`}</span>
                      <Button
                        size="sm"
                        variant={confirm.action === 'owner' ? 'primary' : 'danger'}
                        loading={busyId === m._id}
                        onClick={() => (confirm.action === 'owner' ? setRole(m._id, 'owner') : remove(m._id))}
                      >
                        {confirm.action === 'owner' ? 'Make owner' : 'Remove'}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setConfirm(null)} autoFocus>Cancel</Button>
                    </span>
                  ) : (
                    <span className="flex flex-wrap gap-1.5">
                      {myRole === 'owner' && !self && m.role === 'member' && (
                        <Button size="sm" variant="ghost" loading={busyId === m._id} onClick={() => setRole(m._id, 'moderator')} aria-label={`Make ${m.name} a moderator`}>Make moderator</Button>
                      )}
                      {myRole === 'owner' && !self && m.role === 'moderator' && (
                        <>
                          <Button size="sm" variant="ghost" loading={busyId === m._id} onClick={() => setRole(m._id, 'member')} aria-label={`Make ${m.name} a member`}>Make member</Button>
                          <Button size="sm" variant="ghost" onClick={() => setConfirm({ id: m._id, action: 'owner' })} aria-label={`Make ${m.name} the owner`}>Make owner</Button>
                        </>
                      )}
                      {canRemove && (
                        <Button size="sm" variant="text" onClick={() => setConfirm({ id: m._id, action: 'remove' })} aria-label={`Remove ${m.name}`}>Remove</Button>
                      )}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </GlassCard>
      {list.hasMore && !list.loading && <Button variant="ghost" className="self-center" onClick={list.more}>Show more</Button>}
    </div>
  );
}

function Requests({ community, onCommunityChange }) {
  const list = usePaged(`/communities/${community.slug}/requests`, community.permissions.canModerate);
  const [busyId, setBusyId] = useState(null);
  const listRef = useRef(null);

  const decide = async (id, approve) => {
    setBusyId(id);
    // Where focus goes once this row is gone: the next request's Approve
    // (or the previous one), else the list itself.
    const rows = [...(listRef.current?.querySelectorAll('li') ?? [])];
    const at = rows.findIndex((li) => li.dataset.id === String(id));
    const nextId = (rows[at + 1] ?? rows[at - 1])?.dataset.id;
    try {
      await api.post(`/communities/${community.slug}/requests/${id}`, { approve });
      list.setItems((prev) => prev.filter((r) => r._id !== id));
      requestAnimationFrame(() => {
        const target = nextId && listRef.current?.querySelector(`li[data-id="${nextId}"] button`);
        (target || document.getElementById('requests-panel'))?.focus();
      });
      onCommunityChange();
    } catch (err) {
      list.setError(errorMessage(err, 'Could not update this request'));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      {list.error && <Banner tone="error" onDismiss={() => list.setError('')}>{list.error}</Banner>}
      <GlassCard id="requests-panel" tabIndex={-1} aria-label="Requests to join" className="outline-none">
        {list.loading ? (
          <div className="flex flex-col gap-3 p-5">{[0, 1].map((i) => <Skeleton key={i} style={{ height: 40 }} />)}</div>
        ) : list.items.length ? (
          <ul ref={listRef} className="divide-y divide-[var(--glass-border)]">
            {list.items.map((r) => (
              <li key={r._id} data-id={r._id} className="flex flex-wrap items-center gap-3 p-4">
                <Link to={`/profile/${r._id}`} className="flex min-w-0 flex-1 items-center gap-3">
                  <Avatar src={r.pic} name={r.name} size={40} />
                  <span className="truncate font-medium">{r.name}</span>
                </Link>
                <span className="flex gap-1.5">
                  <Button size="sm" loading={busyId === r._id} onClick={() => decide(r._id, true)} aria-label={`Approve ${r.name}`}>Approve</Button>
                  <Button size="sm" variant="ghost" disabled={busyId === r._id} onClick={() => decide(r._id, false)} aria-label={`Decline ${r.name}`}>Decline</Button>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon="check" title="No requests waiting">New requests to join show up here.</EmptyState>
        )}
      </GlassCard>
    </div>
  );
}

function Settings({ community, onSaved }) {
  const navigate = useNavigate();
  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const remove = async () => {
    setBusy(true);
    try {
      await api.delete(`/communities/${community.slug}`);
      navigate('/communities', { replace: true });
    } catch (err) {
      setError(errorMessage(err, 'Could not delete the community'));
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <GlassCard className="p-5 sm:p-6">
        <h2 className="mb-4 text-lg font-semibold">Community settings</h2>
        <CommunityForm community={community} onSaved={onSaved} onCancel={() => navigate(`/c/${community.slug}`)} />
      </GlassCard>

      <GlassCard className="p-5 sm:p-6" style={confirming ? { borderColor: '#fecdd3' } : undefined}>
        <h2 className="font-semibold">Delete community</h2>
        <p className="mt-1 text-sm" style={{ color: 'var(--text-muted)' }}>
          Deletes {community.name}, all of its posts and its member list. Members keep their accounts. This can’t be undone.
        </p>
        {error && <Banner tone="error" onDismiss={() => setError('')}>{error}</Banner>}
        {confirming ? (
          <div className="mt-4 flex flex-col gap-3">
            <label htmlFor="confirm-community-delete" className="gl-label">Type the community name to confirm</label>
            <input id="confirm-community-delete" className="gl-input" value={typed} onChange={(e) => setTyped(e.target.value)} autoFocus autoComplete="off" />
            <div className="flex gap-2">
              <Button variant="danger" loading={busy} disabled={typed.trim() !== community.name} onClick={remove}>Delete community</Button>
              <Button variant="ghost" onClick={() => setConfirming(false)}>Cancel</Button>
            </div>
          </div>
        ) : (
          <Button variant="danger" className="mt-4" onClick={() => setConfirming(true)}>
            <Icon name="trash" size={16} />
            Delete community
          </Button>
        )}
      </GlassCard>
    </div>
  );
}

/** One community: header, then Posts / Members / Requests / Settings. */
export default function CommunityPage() {
  const { slug, tab = 'posts' } = useParams();
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [compose] = useState(Boolean(location.state?.compose));
  const [community, setCommunity] = useState(null);
  const [error, setError] = useState('');
  const [notFound, setNotFound] = useState(false);
  useDocumentTitle(community?.name);

  const load = useCallback(() => {
    api
      .get(`/communities/${slug}`)
      .then(({ data }) => setCommunity(data.data))
      .catch((err) => {
        if (err?.response?.status === 404) setNotFound(true);
        else setError(errorMessage(err, 'Could not load this community'));
      });
  }, [slug]);

  useEffect(() => {
    setCommunity(null);
    setNotFound(false);
    load();
  }, [load]);

  if (notFound) {
    return (
      <GlassCard className="mx-auto max-w-3xl">
        <EmptyState icon="people" title="Community not found" action={<Link to="/communities" className="gl-btn gl-btn--sm">See communities</Link>}>
          It may have been renamed or deleted.
        </EmptyState>
      </GlassCard>
    );
  }
  if (!community) {
    return (
      <div className="mx-auto max-w-3xl">
        {error ? <Banner tone="error">{error}</Banner> : <GlassCard className="p-6"><Skeleton style={{ height: 60 }} /></GlassCard>}
      </div>
    );
  }

  const p = community.permissions;
  const tabs = [
    { id: 'posts', label: 'Posts' },
    { id: 'members', label: 'Members', count: community.memberCount },
    // Open communities have nothing to approve, so no Requests tab unless
    // something is waiting (e.g. left over from when it required approval).
    ...(p.canModerate && (community.joinPolicy === 'approval' || community.pendingCount)
      ? [{ id: 'requests', label: 'Requests', count: community.pendingCount || null }]
      : []),
    ...(p.canManage ? [{ id: 'settings', label: 'Settings' }] : []),
  ];
  const active = tabs.some((t) => t.id === tab) ? tab : 'posts';
  // A tab you can't use (e.g. /requests as a member): go to the community
  // itself rather than showing Posts under the wrong address.
  if (tab !== 'posts' && active !== tab) return <Navigate to={`/c/${slug}`} replace />;

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5 animate-fade-in-up">
      <Link to="/communities" className="flex w-fit items-center gap-1.5 text-sm" style={{ color: 'var(--text-dim)' }}>
        <Icon name="back" size={16} />
        Communities
      </Link>

      <GlassCard variant="glass-strong" className="p-5 sm:p-6">
        <div className="flex flex-wrap items-start gap-4">
          <div
            aria-hidden="true"
            className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl text-2xl font-bold"
            style={{ background: 'var(--accent-soft)', color: 'var(--accent-fg)' }}
          >
            {community.name.slice(0, 1).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1 basis-56">
            <h1 className="text-2xl font-bold tracking-tight">{community.name}</h1>
            <p className="mt-1 flex flex-wrap items-center gap-2 text-sm" style={{ color: 'var(--text-muted)' }}>
              <CommunityBadge community={community} />
              {community.memberCount} {community.memberCount === 1 ? 'member' : 'members'}
              {community.joinPolicy === 'approval' && ' · Approval to join'}
            </p>
            {community.description && (
              <p className="mt-3 whitespace-pre-wrap text-[15px]" style={{ color: 'var(--text-dim)' }}>{community.description}</p>
            )}
          </div>
          <JoinButton community={community} onChange={setCommunity} onError={setError} />
        </div>
        {community.membership?.status === 'pending' && (
          <p className="mt-4 text-sm" style={{ color: 'var(--text-dim)' }}>Your request is waiting for a moderator.</p>
        )}
      </GlassCard>

      {error && <Banner tone="error" onDismiss={() => setError('')}>{error}</Banner>}

      {/* Equal-width tabs that always fit, down to 360px. */}
      <nav aria-label={`${community.name} sections`} className="gl-segmented w-full sm:w-fit">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-current={active === t.id ? 'page' : undefined}
            onClick={() => navigate(t.id === 'posts' ? `/c/${slug}` : `/c/${slug}/${t.id}`)}
            className={`flex min-h-11 cursor-pointer sm:min-h-10 items-center justify-center gap-1 whitespace-nowrap rounded-lg px-2 py-1.5 text-[13px] sm:px-3 sm:text-sm ${active === t.id ? 'bg-white font-semibold shadow-sm' : ''}`}
            style={{ color: active === t.id ? 'var(--text)' : 'var(--text-dim)' }}
          >
            {t.label}
            {t.count != null && (
              <>
                <span className="sr-only">, </span>
                <span className="tabular-nums" style={{ color: 'var(--text-muted)' }}>{t.count}</span>
              </>
            )}
          </button>
        ))}
      </nav>

      {active === 'posts' && <Posts key={community.membership?.status ?? 'none'} community={community} me={user?.id} compose={compose} />}
      {active === 'members' && <Members community={community} me={user?.id} onCommunityChange={load} />}
      {active === 'requests' && <Requests community={community} onCommunityChange={load} />}
      {active === 'settings' && (
        <Settings
          community={community}
          onSaved={(c) => {
            setCommunity(c);
            navigate(`/c/${c.slug}`);
          }}
        />
      )}
    </div>
  );
}
