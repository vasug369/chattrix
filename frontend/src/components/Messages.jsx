import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useDocumentTitle } from '../lib/documentTitle';
import api, { errorMessage } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import ProfileDrawer from './ProfileDrawer';
import ReportDialog from './ReportDialog';
import { Avatar, Banner, Button, EmptyState, GlassCard, Skeleton } from './ui/Glass';
import Icon from './ui/Icon';
import { dayLabel, fullDate, timeAgo } from '../lib/time';

const formatTime = (iso) =>
  new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/** Inbox preview line: "You: …" for your own last message. */
const previewText = (last) => (last ? `${last.fromMe ? 'You: ' : ''}${last.text}` : '');

/** Below this, the inbox search only filters conversations (see usePeopleSearch). */
const MIN_PEOPLE_QUERY = 2;

/**
 * People matching the inbox search, for starting a conversation with someone
 * new. Debounced; empty under 2 letters (the server's minimum).
 */
function usePeopleSearch(query) {
  const [people, setPeople] = useState([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    const term = query.trim();
    if (term.length < MIN_PEOPLE_QUERY) {
      setPeople([]);
      setBusy(false);
      setErr('');
      return undefined;
    }
    let live = true;
    setBusy(true);
    const t = setTimeout(async () => {
      try {
        const { data } = await api.get('/user/search', { params: { q: term, limit: 8 } });
        if (live) {
          setPeople(data.items);
          setErr('');
        }
      } catch (e) {
        if (live) setErr(errorMessage(e, 'Could not search for people'));
      } finally {
        if (live) setBusy(false);
      }
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [query]);

  return { people, busy, err };
}

export default function Messages() {
  const { user } = useAuth();
  const { socket, isOnline } = useSocket();
  const location = useLocation();
  const navigate = useNavigate();

  const [contacts, setContacts] = useState([]);
  const [selected, setSelected] = useState(null);
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState('');
  const [loadingContacts, setLoadingContacts] = useState(true);
  const [loadingThread, setLoadingThread] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [peerTyping, setPeerTyping] = useState(false);
  const [showSidebarOnMobile, setShowSidebarOnMobile] = useState(true);
  const [profileOpen, setProfileOpen] = useState(false);
  // A received message being reported.
  const [reportingId, setReportingId] = useState(null);

  const searchRef = useRef(null);
  // Starting a chat (from search, a profile or a post) lands in the message
  // box, ready to type, instead of leaving focus on <body>.
  const composeRef = useRef(null);
  const focusCompose = () => requestAnimationFrame(() => composeRef.current?.focus());
  const listRef = useRef(null);
  const typingTimer = useRef(null);
  const selectedRef = useRef(null);

  // The socket handlers below are registered once; without a ref they would
  // close over a stale `selected` and drop messages for the open thread.
  useEffect(() => {
    selectedRef.current = selected;
  }, [selected]);

  const loadContacts = useCallback(async () => {
    setLoadingContacts(true);
    try {
      const { data } = await api.get('/messages/users');
      setContacts(data.items);
    } catch (err) {
      setError(errorMessage(err, 'Could not load your contacts'));
    } finally {
      setLoadingContacts(false);
    }
  }, []);

  useEffect(() => {
    loadContacts();
  }, [loadContacts]);

  const openThread = useCallback(async (contact) => {
    setSelected(contact);
    setShowSidebarOnMobile(false);
    setPeerTyping(false);
    // Otherwise the panel stays open showing the previous person while the
    // thread underneath switches to someone else.
    setProfileOpen(false);
    setLoadingThread(true);
    setError('');
    try {
      const { data } = await api.get(`/messages/${contact._id}`, { params: { limit: 50 } });
      setMessages(data.items);
      // Opening the thread marks it read server-side; clear the badge locally
      // rather than refetching the whole sidebar.
      setContacts((prev) =>
        prev.map((c) => (c._id === contact._id ? { ...c, unreadCount: 0 } : c))
      );
    } catch (err) {
      setError(errorMessage(err, 'Could not load this conversation'));
      setMessages([]);
    } finally {
      setLoadingThread(false);
    }
  }, []);

  // Arriving here from a profile's "Message" button: open a thread with
  // that person even though they have no conversation (and therefore no
  // sidebar entry) yet. Clearing the state afterwards means a page refresh
  // or the back button doesn't keep re-opening it.
  // "Reply privately" from a post also passes which post it was about, shown
  // as a context chip above the composer until the first message is sent.
  const [replyTo, setReplyTo] = useState(null);
  useDocumentTitle(selected?.name ? `${selected.name} · Messages` : null);

  useEffect(() => {
    const contact = location.state?.contact;
    if (!contact) return;
    openThread(contact);
    setReplyTo(location.state?.replyTo ?? null);
    focusCompose();
    navigate(location.pathname, { replace: true, state: {} });
  }, [location.state, location.pathname, navigate, openThread]);

  useEffect(() => {
    if (!socket) return undefined;

    const onNewMessage = (message) => {
      const current = selectedRef.current;
      const fromCurrentThread = current && String(message.senderId) === String(current._id);
      const last = { text: message.message, createdAt: message.createdAt, fromMe: false };
      setContacts((prev) => {
        // Someone new writing first: reload so they appear with their name.
        if (!prev.some((c) => String(c._id) === String(message.senderId))) {
          loadContacts();
          return prev;
        }
        return prev.map((c) => (String(c._id) === String(message.senderId) ? { ...c, lastMessage: last } : c));
      });

      if (fromCurrentThread) {
        setMessages((prev) => [...prev, message]);
        // We are looking at it, so tell the server it has been read.
        api.get(`/messages/${current._id}`, { params: { limit: 1 } }).catch(() => {});
      } else {
        setContacts((prev) =>
          prev.map((c) =>
            String(c._id) === String(message.senderId)
              ? { ...c, unreadCount: (c.unreadCount ?? 0) + 1 }
              : c
          )
        );
      }
    };

    const onTyping = ({ from }) => {
      if (selectedRef.current && String(from) === String(selectedRef.current._id)) setPeerTyping(true);
    };
    const onStopTyping = ({ from }) => {
      if (selectedRef.current && String(from) === String(selectedRef.current._id)) setPeerTyping(false);
    };
    const onMessagesRead = ({ by }) => {
      if (selectedRef.current && String(by) === String(selectedRef.current._id)) {
        setMessages((prev) => prev.map((m) => ({ ...m, readAt: m.readAt ?? new Date().toISOString() })));
      }
    };

    socket.on('newMessage', onNewMessage);
    socket.on('typing', onTyping);
    socket.on('stopTyping', onStopTyping);
    socket.on('messagesRead', onMessagesRead);

    return () => {
      socket.off('newMessage', onNewMessage);
      socket.off('typing', onTyping);
      socket.off('stopTyping', onStopTyping);
      socket.off('messagesRead', onMessagesRead);
    };
  }, [socket, loadContacts]);

  useEffect(() => {
    // Scroll the message list itself. scrollIntoView also scrolled every
    // scrollable ancestor, the window included, which pushed the thread
    // header (and the mobile back button) off the top of the screen.
    const list = listRef.current;
    if (!list) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    list.scrollTo({ top: list.scrollHeight, behavior: reduce ? 'auto' : 'smooth' });
  }, [messages, peerTyping]);

  const handleDraftChange = (e) => {
    setDraft(e.target.value);
    // Grow with the text, up to about four lines, then scroll inside.
    e.target.style.height = 'auto';
    e.target.style.height = `${Math.min(e.target.scrollHeight, 112)}px`;
    if (!socket || !selected) return;

    socket.emit('typing', { to: selected._id });
    clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(() => {
      socket.emit('stopTyping', { to: selected._id });
    }, 1200);
  };

  const send = async (e) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text || !selected) return;

    setSending(true);
    const context = replyTo;
    setDraft('');
    const box = e.currentTarget.querySelector('textarea');
    if (box) box.style.height = '';
    setReplyTo(null);
    clearTimeout(typingTimer.current);
    socket?.emit('stopTyping', { to: selected._id });

    try {
      const { data } = await api.post(`/messages/send/${selected._id}`, {
        message: text,
        ...(context?.postId ? { replyToPostId: context.postId } : {}),
      });
      setMessages((prev) => [...prev, data.data]);
      // First message to someone new: they won't be in the sidebar yet
      // (the list only reflects existing conversations), so add them
      // locally instead of waiting for a refetch.
      const last = { text: data.data.message, createdAt: data.data.createdAt, fromMe: true };
      setContacts((prev) =>
        prev.some((c) => c._id === selected._id)
          ? prev.map((c) => (c._id === selected._id ? { ...c, lastMessage: last } : c))
          : [{ ...selected, unreadCount: 0, lastMessage: last }, ...prev]
      );
    } catch (err) {
      setError(errorMessage(err, 'Message not sent'));
      setDraft(text); // give the text back rather than losing it
      setReplyTo(context);
    } finally {
      setSending(false);
    }
  };

  // One search box does both jobs: it filters your conversations and, from
  // 2 letters, also lists other people you could start one with.
  const { people, busy: peopleBusy, err: peopleErr } = usePeopleSearch(search);
  const newPeople = useMemo(() => {
    const known = new Set(contacts.map((c) => String(c._id)));
    return people.filter((p) => !known.has(String(p._id)) && String(p._id) !== String(user?.id ?? user?._id));
  }, [people, contacts, user]);

  const startWith = (person) => {
    setSearch('');
    setReplyTo(null);
    openThread(person);
    focusCompose();
  };

  const visibleContacts = useMemo(() => {
    const term = search.trim().toLowerCase();
    const list = term
      ? contacts.filter((c) => c.name?.toLowerCase().includes(term))
      : contacts;
    // Most recent conversation first, like every inbox people already know.
    return [...list].sort(
      (a, b) => new Date(b.lastMessage?.createdAt ?? 0) - new Date(a.lastMessage?.createdAt ?? 0)
    );
  }, [contacts, search]);

  return (
    <div
      // Fits the viewport exactly: top bar + page padding, plus the bottom
      // tab bar on phones. dvh tracks the mobile browser's collapsing UI.
      className="grid h-[calc(100dvh-11rem-env(safe-area-inset-bottom))] min-h-[22rem] gap-4 sm:h-[calc(100dvh-12.5rem-env(safe-area-inset-bottom))] md:h-[calc(100dvh-8rem)] md:grid-cols-[300px_1fr]"
    >
      {reportingId && selected && (
        <ReportDialog
          target={{ type: 'message', id: reportingId, name: selected.name }}
          onClose={() => setReportingId(null)}
          // Blocking removes the conversation from the inbox.
          onBlocked={() => {
            setContacts((prev) => prev.filter((c) => c._id !== selected._id));
            setSelected(null);
            setMessages([]);
          }}
        />
      )}

      {/* Contacts */}
      <GlassCard
        className={`flex flex-col overflow-hidden ${showSidebarOnMobile ? 'flex' : 'hidden'} md:flex`}
      >
        <div className="p-4" style={{ borderBottom: '1px solid var(--glass-border)' }}>
          <div className="mb-3 flex items-center justify-between gap-2">
            <h1 className="text-lg font-semibold">Messages</h1>
            <button
              type="button"
              onClick={() => searchRef.current?.focus()}
              aria-label="New message"
              title="New message"
              className="touch-target flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-[var(--surface-hover)]"
              style={{ color: 'var(--text-dim)' }}
            >
              <Icon name="edit" size={18} />
            </button>
          </div>
          <div className="relative">
            <Icon name="search" size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--text-muted)' }} />
            <input
              ref={searchRef}
              type="search"
              className="gl-input"
              style={{ paddingLeft: '2.3rem', paddingRight: search ? '2.4rem' : undefined }}
              placeholder="Search or start a chat"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === 'Escape' && setSearch('')}
              aria-label="Search conversations or find someone to message"
              aria-describedby="inbox-search-hint"
            />
            {search && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  searchRef.current?.focus();
                }}
                aria-label="Clear search"
                className="touch-target absolute right-1 top-1/2 flex -translate-y-1/2 cursor-pointer items-center justify-center rounded-md p-1.5 opacity-70 transition-opacity hover:opacity-100"
              >
                <Icon name="x" size={14} />
              </button>
            )}
          </div>
          <p id="inbox-search-hint" className="sr-only">
            Matches your conversations, and from 2 letters, anyone on Chattrix you can message.
          </p>
        </div>

        <div className="flex-1 overflow-y-auto p-2">
          {loadingContacts &&
            [0, 1, 2, 3].map((i) => (
              <div key={i} className="flex items-center gap-3 p-2.5">
                <Skeleton style={{ width: 42, height: 42, borderRadius: '50%' }} />
                <div className="flex-1 space-y-2">
                  <Skeleton style={{ height: 11, width: '55%' }} />
                  <Skeleton style={{ height: 9, width: '30%' }} />
                </div>
              </div>
            ))}

          {!loadingContacts && !contacts.length && !search.trim() && (
            <EmptyState icon="chat" title="No conversations yet">
              Search for anyone by name above to start one. Free, always.
            </EmptyState>
          )}

          {!loadingContacts && search.trim() && visibleContacts.length > 0 && (
            <p className="gl-label px-2.5 pt-1">Conversations</p>
          )}

          {!loadingContacts &&
            visibleContacts.map((c) => {
              const active = selected?._id === c._id;
              return (
                <button
                  key={c._id}
                  type="button"
                  onClick={() => {
                    setReplyTo(null);
                    openThread(c);
                  }}
                  aria-current={active ? 'true' : undefined}
                  className="flex w-full cursor-pointer items-center gap-3 rounded-xl p-2.5 text-left transition-colors hover:bg-[var(--surface-hover)]"
                  style={{
                    background: active ? 'var(--accent-soft)' : 'transparent',
                    border: `1px solid ${active ? '#c7d2fe' : 'transparent'}`,
                  }}
                >
                  <div className="relative shrink-0">
                    <Avatar src={c.pic} name={c.name} size={42} />
                    {isOnline(c._id) && (
                      <span
                        className="absolute bottom-0 right-0 h-3 w-3 rounded-full"
                        style={{ background: 'var(--success)', border: '2px solid var(--canvas-2)' }}
                        aria-label="Online"
                      />
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <p className={`truncate text-sm ${c.unreadCount > 0 ? 'font-semibold' : 'font-medium'}`}>{c.name}</p>
                      {c.lastMessage && (
                        <time
                          className="shrink-0 text-[11px] tabular-nums"
                          style={{ color: 'var(--text-muted)' }}
                          dateTime={c.lastMessage.createdAt}
                          title={fullDate(c.lastMessage.createdAt)}
                        >
                          {timeAgo(c.lastMessage.createdAt)}
                        </time>
                      )}
                    </div>
                    <p
                      className="truncate text-xs"
                      style={{ color: c.unreadCount > 0 ? 'var(--text)' : 'var(--text-muted)' }}
                    >
                      {previewText(c.lastMessage) || (isOnline(c._id) ? 'Online' : 'No messages yet')}
                    </p>
                  </div>

                  {c.unreadCount > 0 && (
                    <span
                      className="flex h-5 min-w-[20px] items-center justify-center rounded-full px-1.5 text-[11px] font-bold text-white"
                      style={{ background: 'var(--accent)' }}
                    >
                      {c.unreadCount}
                      <span className="sr-only"> unread</span>
                    </span>
                  )}
                </button>
              );
            })}

          {/* People you haven't messaged yet, from the same search box. */}
          {!loadingContacts && search.trim() && (
            <div aria-live="polite">
              {search.trim().length < MIN_PEOPLE_QUERY ? (
                !visibleContacts.length && (
                  <p className="px-2.5 py-3 text-sm" style={{ color: 'var(--text-muted)' }}>
                    Keep typing to find people by name.
                  </p>
                )
              ) : (
                <>
                  {(newPeople.length > 0 || peopleBusy) && <p className="gl-label px-2.5 pt-3">People</p>}
                  {peopleBusy && !newPeople.length && (
                    <p className="px-2.5 py-2 text-sm" style={{ color: 'var(--text-muted)' }}>Searching…</p>
                  )}
                  {peopleErr && (
                    <p className="px-2.5 py-2 text-sm" style={{ color: 'var(--danger)' }}>{peopleErr}</p>
                  )}
                  {newPeople.map((p) => (
                    <button
                      key={p._id}
                      type="button"
                      onClick={() => startWith(p)}
                      className="flex w-full cursor-pointer items-center gap-3 rounded-xl p-2.5 text-left transition-colors hover:bg-[var(--surface-hover)]"
                    >
                      <Avatar src={p.pic} name={p.name} size={42} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{p.name}</span>
                        <span className="block truncate text-xs" style={{ color: 'var(--text-muted)' }}>Start a conversation</span>
                      </span>
                    </button>
                  ))}
                  {!peopleBusy && !peopleErr && !visibleContacts.length && !newPeople.length && (
                    <p className="px-2.5 py-3 text-sm" style={{ color: 'var(--text-muted)' }}>
                      No one found called “{search.trim()}”.
                    </p>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </GlassCard>

      {/* Thread */}
      <GlassCard
        className={`flex flex-col overflow-hidden ${showSidebarOnMobile ? 'hidden' : 'flex'} md:flex`}
      >
        {!selected ? (
          <EmptyState icon="chat" title="Pick a conversation">
            Choose someone on the left to start chatting.
          </EmptyState>
        ) : (
          <>
            <header
              className="flex items-center gap-3 p-4"
              style={{ borderBottom: '1px solid var(--glass-border)' }}
            >
              <button
                type="button"
                onClick={() => setShowSidebarOnMobile(true)}
                className="cursor-pointer md:hidden"
                aria-label="Back to conversations"
              >
                <Icon name="back" size={20} />
              </button>
              {/* Opens the profile beside the thread rather than navigating:
                  checking who you are talking to should not unmount the
                  conversation. The whole identity block is the target, which
                  is both the convention and a big enough hit area on a phone. */}
              <button
                type="button"
                onClick={() => setProfileOpen(true)}
                aria-haspopup="dialog"
                aria-expanded={profileOpen}
                className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-xl p-1 -m-1 text-left transition-colors hover:bg-[var(--surface-hover)]"
                title={`View ${selected.name}'s profile`}
              >
                <Avatar src={selected.pic} name={selected.name} size={40} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{selected.name}</p>
                  <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {peerTyping ? 'typing…' : isOnline(selected._id) ? 'Online' : 'Offline'}
                  </p>
                </div>
              </button>
            </header>

            <div ref={listRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
              {error && <Banner tone="error" onDismiss={() => setError('')}>{error}</Banner>}

              {loadingThread && (
                <div className="space-y-3">
                  {[0, 1, 2].map((i) => (
                    <Skeleton
                      key={i}
                      style={{ height: 38, width: i % 2 ? '45%' : '60%', marginLeft: i % 2 ? 'auto' : 0 }}
                    />
                  ))}
                </div>
              )}

              {!loadingThread && !messages.length && (
                <p className="py-8 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
                  No messages yet. Say hello.
                </p>
              )}

              {!loadingThread &&
                messages.map((m, i) => {
                  const mine = String(m.senderId) === String(user?.id);
                  const day = dayLabel(m.createdAt);
                  const newDay = i === 0 || dayLabel(messages[i - 1].createdAt) !== day;
                  return (
                    <div key={m._id}>
                    {newDay && (
                      <p className="my-2 text-center text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                        {day}
                      </p>
                    )}
                    <div
                      className={`flex ${mine ? 'justify-end' : 'justify-start'} animate-fade-in`}
                    >
                      <div
                        className="max-w-[75%] rounded-2xl px-4 py-2.5"
                        style={{
                          background: mine ? 'var(--accent-gradient)' : 'var(--surface-sunken)',
                          border: mine ? 'none' : '1px solid var(--glass-border)',
                          color: mine ? 'var(--text-on-accent)' : 'var(--text)',
                          borderBottomRightRadius: mine ? 6 : undefined,
                          borderBottomLeftRadius: mine ? undefined : 6,
                        }}
                      >
                        {m.replyTo?.title && (
                          <p
                            className="mb-1.5 flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs"
                            style={{
                              background: mine ? 'rgba(255,255,255,0.16)' : 'var(--accent-soft)',
                              color: mine ? 'var(--text-on-accent)' : 'var(--accent-fg)',
                            }}
                          >
                            <Icon name="reply" size={13} />
                            <span className="min-w-0 truncate">
                              {mine ? 'Replying to their post' : 'Replying to your post'} · <span className="font-semibold">{m.replyTo.title}</span>
                            </span>
                          </p>
                        )}
                        <p className="break-words text-sm">{m.message}</p>
                        {/* 10px at 70% opacity was effectively invisible. 11px
                            at a deliberate colour per bubble: white-ish on the
                            accent gradient, the muted token on glass. */}
                        <div className="mt-1 flex items-center justify-end gap-1.5">
                          <time
                            className="text-[11px] tabular-nums"
                            style={{ color: mine ? '#fff' : 'var(--text-muted)' }}
                            dateTime={m.createdAt}
                          >
                            {formatTime(m.createdAt)}
                          </time>
                          {!mine && (
                            <button
                              type="button"
                              className="-mx-1.5 -my-1 inline-flex min-h-6 cursor-pointer items-center px-1.5 text-[11px] hover:underline"
                              style={{ color: 'var(--text-muted)' }}
                              onClick={() => setReportingId(m._id)}
                              aria-label="Report this message"
                            >
                              Report
                            </button>
                          )}
                          {mine && (
                            <span
                              className="inline-flex items-center leading-none"
                              // Shape (one tick vs two) carries the meaning;
                              // colour only reinforces it.
                              style={{ color: m.readAt ? '#a5f3fc' : '#fff' }}
                              title={m.readAt ? 'Read' : 'Sent'}
                            >
                              <Icon name={m.readAt ? 'check-double' : 'check'} size={14} label={m.readAt ? 'Read' : 'Sent'} />
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    </div>
                  );
                })}

              {peerTyping && (
                <div className="flex justify-start">
                  <div
                    className="rounded-2xl px-4 py-2.5 text-sm"
                    style={{ background: 'var(--surface-sunken)', border: '1px solid var(--glass-border)' }}
                  >
                    <span style={{ color: 'var(--text-muted)' }}>typing…</span>
                  </div>
                </div>
              )}

            </div>

            {replyTo && (
              <div
                className="mx-4 mt-3 flex items-center gap-2 rounded-xl px-3 py-2 text-sm"
                style={{ background: 'var(--accent-soft)', color: 'var(--accent-fg)' }}
              >
                <Icon name="reply" size={16} />
                <span className="min-w-0 flex-1 truncate">
                  Replying to their post · <span className="font-semibold">{replyTo.title}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setReplyTo(null)}
                  aria-label="Remove post context"
                  className="-m-1 cursor-pointer rounded-md p-1 opacity-70 hover:opacity-100"
                >
                  <Icon name="x" size={15} />
                </button>
              </div>
            )}
            {user && !user.isAccountVerified && (
              <p className="mx-4 mt-3 text-sm" style={{ color: 'var(--warning-fg)' }}>
                Verify your email to send messages.{' '}
                <Link to="/verify-email" state={{ email: user.email, autoSend: true }} className="font-semibold underline underline-offset-2">
                  Verify now
                </Link>
              </p>
            )}
            <form
              onSubmit={send}
              className="flex items-end gap-2 p-4"
              style={{ borderTop: replyTo ? 'none' : '1px solid var(--glass-border)' }}
            >
              <textarea
                ref={composeRef}
                className="gl-input resize-none"
                rows={1}
                placeholder="Type a message…"
                value={draft}
                onChange={handleDraftChange}
                onKeyDown={(e) => {
                  // Enter sends on a keyboard; Shift+Enter (and Enter on a
                  // touch keyboard) makes a new line.
                  const touch = window.matchMedia?.('(pointer: coarse)').matches;
                  if (e.key === 'Enter' && !e.shiftKey && !touch && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    e.currentTarget.form?.requestSubmit();
                  }
                }}
                maxLength={2000}
                aria-label="Message"
              />
              <Button type="submit" loading={sending} disabled={!draft.trim()}>
                Send
              </Button>
            </form>
          </>
        )}
      </GlassCard>

      {profileOpen && selected && (
        <ProfileDrawer
          userId={selected._id}
          fallback={selected}
          onClose={() => setProfileOpen(false)}
        />
      )}
    </div>
  );
}
