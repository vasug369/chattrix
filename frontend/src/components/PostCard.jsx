import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import api, { errorMessage } from '../lib/api';
import LikersDialog from './LikersDialog';
import ReportDialog from './ReportDialog';
import { Avatar, Button, GlassCard } from './ui/Glass';
import MoreMenu from './ui/MoreMenu';
import Icon from './ui/Icon';
import { fullDate, timeAgo } from '../lib/time';


const flyingHeart = (e) => {
  const heart = document.createElement('div');
  heart.setAttribute('aria-hidden', 'true');
  heart.style.color = 'var(--danger)';
  heart.innerHTML =
    '<svg viewBox="0 0 24 24" width="26" height="26" fill="currentColor"><path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.4a4.3 4.3 0 0 1 7.5 2.4C19.5 15.4 12 20 12 20Z"/></svg>';
  heart.className = 'flying-heart';
  heart.style.left = `${e.clientX - 12}px`;
  heart.style.top = `${e.clientY - 20}px`;
  document.body.appendChild(heart);
  setTimeout(() => heart.remove(), 1000);
};

/**
 * A single feed post.
 *
 * Extracted from the 561-line Dashboard so the feed, the profile grid and
 * search results can all render posts the same way.
 */
/** Short label for an untitled post (message references, alt text). */
const excerpt = (post) => {
  const text = (post.content ?? '').replace(/\s+/g, ' ').trim();
  return text.length > 80 ? `${text.slice(0, 79).trimEnd()}…` : text;
};

/**
 * canModerate: the viewer moderates this post's community, so they may
 * remove it. hideCommunity: on the community's own page the chip is noise.
 */
export default function PostCard({ post, currentUserId, onChange, onDelete, onError, canModerate = false, hideCommunity = false }) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [showComments, setShowComments] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [editing, setEditing] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const keepRef = useRef(null);

  // Put focus on the safe choice when the delete confirmation opens.
  useEffect(() => {
    if (confirmingDelete) keepRef.current?.focus();
  }, [confirmingDelete]);
  const [draft, setDraft] = useState({ title: post.title, content: post.content });
  // What is being reported: the post itself or one of its comments.
  const [reportTarget, setReportTarget] = useState(null);
  // "Liked by" list: { url, title } of the post or a comment.
  const [likers, setLikers] = useState(null);
  // The comment being replied to: { id, name }.
  const [replyTo, setReplyTo] = useState(null);
  const commentInputRef = useRef(null);

  const author = post.author ?? {};
  const authorId = author._id ?? author;
  const isOwner = currentUserId && String(authorId) === String(currentUserId);
  const likes = post.likes ?? [];
  const liked = likes.some((id) => String(id) === String(currentUserId));

  const toggleLike = async (e) => {
    if (!liked) flyingHeart(e);
    // Optimistic: the like should feel instant. Reverted from the server
    // response if the request fails.
    const previous = likes;
    const next = liked
      ? likes.filter((id) => String(id) !== String(currentUserId))
      : [...likes, currentUserId];
    onChange({ ...post, likes: next });

    try {
      const { data } = await api.put(`/post/${post._id}/like`);
      onChange({ ...post, likes: data.data.likes });
    } catch (err) {
      onChange({ ...post, likes: previous });
      onError?.(errorMessage(err, 'Could not update your like'));
    }
  };

  const submitComment = async (e) => {
    e.preventDefault();
    if (!commentText.trim()) return;
    setBusy(true);
    try {
      const { data } = await api.post(`/post/${post._id}/comment`, {
        content: commentText,
        ...(replyTo ? { parentId: replyTo.id } : {}),
      });
      onChange(data.data);
      setCommentText('');
      setReplyTo(null);
    } catch (err) {
      onError?.(errorMessage(err, 'Could not post your comment'));
    } finally {
      setBusy(false);
    }
  };

  const saveEdit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const { data } = await api.put(`/post/update/${post._id}`, draft);
      onChange(data.data);
      setEditing(false);
    } catch (err) {
      onError?.(errorMessage(err, 'Could not save your changes'));
    } finally {
      setBusy(false);
    }
  };

  // Confirmed inline (see the danger row under the header) rather than with
  // window.confirm, which can't be styled, blocks the page and reads poorly
  // to screen readers.
  const remove = async () => {
    setBusy(true);
    try {
      await api.delete(`/post/${post._id}`);
      onDelete(post._id);
    } catch (err) {
      onError?.(errorMessage(err, 'Could not delete the post'));
      setBusy(false);
    }
  };

  const comments = post.comments ?? [];
  // Instagram-style threads: top-level comments, each followed by its
  // replies. A reply whose comment is gone shows as a top-level comment.
  const topIds = new Set(comments.filter((c) => !c.parent).map((c) => String(c._id)));
  const threads = comments
    .filter((c) => !c.parent || !topIds.has(String(c.parent)))
    .map((c) => ({ comment: c, replies: comments.filter((r) => r.parent && String(r.parent) === String(c._id)) }));

  const startReply = (c) => {
    setReplyTo({ id: c._id, name: c.name ?? 'this comment' });
    commentInputRef.current?.focus();
  };

  const toggleCommentLike = async (c) => {
    const had = (c.likes ?? []).some((id) => String(id) === String(currentUserId));
    const withLikes = (likesNext) =>
      comments.map((x) => (String(x._id) === String(c._id) ? { ...x, likes: likesNext } : x));
    const previous = c.likes ?? [];
    const next = had ? previous.filter((id) => String(id) !== String(currentUserId)) : [...previous, currentUserId];
    onChange({ ...post, comments: withLikes(next) });
    try {
      const { data } = await api.put(`/post/${post._id}/comments/${c._id}/like`);
      onChange({ ...post, comments: withLikes(data.data.likes) });
    } catch (err) {
      onChange({ ...post, comments: withLikes(previous) });
      onError?.(errorMessage(err, 'Could not update your like'));
    }
  };

  const renderComment = (c, isReply) => {
    const cLikes = c.likes ?? [];
    const cLiked = cLikes.some((id) => String(id) === String(currentUserId));
    const who = c.name ?? 'this person';
    return (
      <div className="flex gap-2.5">
        <Avatar name={c.name} size={isReply ? 26 : 30} />
        <div className="min-w-0 flex-1">
          <div className="rounded-xl px-3 py-2" style={{ background: 'var(--surface-sunken)' }}>
            <div className="flex items-baseline gap-2">
              <span className="text-xs font-semibold">{c.name ?? 'Someone'}</span>
              <time
                className="text-[11px]"
                style={{ color: 'var(--text-dim)' }}
                dateTime={c.createdAt}
                title={fullDate(c.createdAt)}
              >
                {timeAgo(c.createdAt)}
              </time>
            </div>
            <p className="mt-0.5 break-words text-sm" style={{ color: 'var(--text-dim)' }}>
              {c.content}
            </p>
          </div>
          {c._id && (
            <div className="mt-0.5 flex flex-wrap items-center gap-x-1 px-1.5 text-[11px] font-medium" style={{ color: 'var(--text-dim)' }}>
              {cLikes.length > 0 && (
                <button
                  type="button"
                  className="inline-flex min-h-8 cursor-pointer items-center px-1.5 hover:underline"
                  onClick={() => setLikers({ url: `/post/${post._id}/comments/${c._id}/likes`, title: 'Comment likes' })}
                  aria-label={`See who liked ${who}’s comment (${cLikes.length})`}
                >
                  {cLikes.length} {cLikes.length === 1 ? 'like' : 'likes'}
                </button>
              )}
              {currentUserId && (
                <button
                  type="button"
                  className="inline-flex min-h-8 cursor-pointer items-center px-1.5 hover:underline"
                  onClick={() => startReply(isReply ? { ...c, _id: c.parent } : c)}
                  aria-label={`Reply to ${who}`}
                >
                  Reply
                </button>
              )}
              {String(c.author) !== String(currentUserId) && (
                <button
                  type="button"
                  className="inline-flex min-h-8 cursor-pointer items-center px-1.5 hover:underline"
                  aria-label={`Report comment by ${who}`}
                  onClick={() => setReportTarget({ type: 'comment', id: c._id, postId: post._id, name: c.name })}
                >
                  Report
                </button>
              )}
            </div>
          )}
        </div>
        {c._id && currentUserId && (
          <button
            type="button"
            onClick={() => toggleCommentLike(c)}
            aria-pressed={cLiked}
            aria-label={cLiked ? `Remove like from ${who}’s comment` : `Like ${who}’s comment`}
            className="touch-target mt-1 flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-[var(--surface-hover)]"
            style={{ color: cLiked ? 'var(--danger)' : 'var(--text-muted)' }}
          >
            <Icon name="heart" size={15} filled={cLiked} />
          </button>
        )}
      </div>
    );
  };

  return (
    <GlassCard hover className="p-4 animate-fade-in-up sm:p-6">
      {likers && <LikersDialog url={likers.url} title={likers.title} onClose={() => setLikers(null)} />}
      {reportTarget && (
        <ReportDialog
          target={reportTarget}
          onClose={() => setReportTarget(null)}
          // Blocking the author hides their posts everywhere, this one included.
          onBlocked={() => reportTarget.type === 'post' && onDelete?.(post._id)}
        />
      )}
      <header className="mb-4 flex items-center gap-3">
        <Link to={`/profile/${authorId}`}>
          <Avatar src={author.pic} name={author.name} size={44} />
        </Link>
        <div className="min-w-0 flex-1">
          <Link
            to={`/profile/${authorId}`}
            className="block truncate font-semibold transition-opacity hover:opacity-80"
          >
            {author.name ?? 'Unknown user'}
          </Link>
          {post.community?.slug && !hideCommunity && (
            <Link
              to={`/c/${post.community.slug}`}
              className="mt-0.5 flex w-fit max-w-full items-center gap-1 truncate text-xs font-medium hover:underline"
              style={{ color: 'var(--accent)' }}
            >
              <Icon name={post.community.visibility === 'private' ? 'lock' : 'people'} size={13} />
              <span className="truncate">{post.community.name}</span>
            </Link>
          )}
          <time
            className="text-xs"
            style={{ color: 'var(--text-muted)' }}
            dateTime={post.createdAt}
            title={fullDate(post.createdAt)}
          >
            {timeAgo(post.createdAt)}
            {post.updatedAt && ' · edited'}
          </time>
        </div>

        {!isOwner && currentUserId && (
          <MoreMenu
            label="Post actions"
            items={[
              {
                label: 'Report post',
                icon: 'flag',
                onSelect: () => setReportTarget({ type: 'post', id: post._id, name: author.name }),
              },
              ...(canModerate
                ? [{ label: 'Remove from community', icon: 'trash', onSelect: () => setConfirmingDelete(true) }]
                : []),
            ]}
          />
        )}

        {isOwner && !editing && (
          <MoreMenu
            label="Your post actions"
            items={[
              { label: 'Edit post', icon: 'edit', onSelect: () => setEditing(true) },
              { label: 'Delete post', icon: 'trash', danger: true, onSelect: () => setConfirmingDelete(true) },
            ]}
          />
        )}
      </header>

      {confirmingDelete && (
        <div
          role="alertdialog"
          aria-labelledby={`del-${post._id}`}
          className="mb-4 mt-4 flex flex-wrap items-center gap-3 rounded-xl px-4 py-3"
          style={{ background: 'var(--danger-soft)', border: '1px solid #fecdd3' }}
        >
          <p id={`del-${post._id}`} className="min-w-0 flex-1 text-sm font-medium" style={{ color: 'var(--danger-fg)' }}>
            {isOwner ? "Delete this post? This can't be undone." : "Remove this post from the community? This can't be undone."}
          </p>
          <div className="flex gap-2">
            <Button ref={keepRef} size="sm" variant="ghost" onClick={() => setConfirmingDelete(false)} disabled={busy}>
              Keep it
            </Button>
            <Button size="sm" variant="danger" onClick={remove} loading={busy}>
              Delete
            </Button>
          </div>
        </div>
      )}

      {editing ? (
        /* Editing used to happen through window.prompt(), which cannot show
           validation errors and truncates long content. */
        <form onSubmit={saveEdit} className="mb-4 flex flex-col gap-3">
          <input
            className="gl-input"
            value={draft.title}
            onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))}
            aria-label="Title (optional)"
            placeholder="Title (optional)"
            maxLength={120}
          />
          <textarea
            className="gl-input"
            style={{ minHeight: '6rem', resize: 'vertical' }}
            value={draft.content}
            onChange={(e) => setDraft((d) => ({ ...d, content: e.target.value }))}
            aria-label="Post content"
            required
          />
          <div className="flex gap-2">
            <Button type="submit" size="sm" loading={busy}>Save</Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setEditing(false);
                setDraft({ title: post.title, content: post.content });
              }}
            >
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <div className="mb-4">
          {post.title && <h2 className="mb-1.5 text-base font-semibold leading-snug sm:text-lg">{post.title}</h2>}
          <p className="whitespace-pre-wrap break-words text-[15px] leading-relaxed" style={{ color: 'var(--text-dim)' }}>
            {post.content}
          </p>
        </div>
      )}

      {post.pic && (
        <img
          src={post.pic}
          alt={post.title ? `Image for “${post.title}”` : `Image shared by ${author.name ?? 'a member'}`}
          loading="lazy"
          className="mb-4 w-full rounded-xl object-cover"
          style={{ maxHeight: 420, border: '1px solid var(--glass-border)' }}
        />
      )}

      <footer className="-mx-2 flex flex-wrap items-center gap-1">
        {/* One like toggle. There used to be a separate "Dislike" button that
            called the very same endpoint, so it silently removed your like. */}
        <button
          type="button"
          onClick={toggleLike}
          aria-pressed={liked}
          aria-label={liked ? 'Remove like' : 'Like this post'}
          className="touch-target flex min-h-10 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm transition-colors duration-150 hover:bg-[var(--surface-hover)]"
          style={{ color: liked ? 'var(--danger)' : 'var(--text-dim)' }}
        >
          <Icon name="heart" size={18} filled={liked} />
          {!likes.length && <span className="tabular-nums">0</span>}
        </button>
        {likes.length > 0 && (
          <button
            type="button"
            onClick={() => setLikers({ url: `/post/${post._id}/likes`, title: 'Likes' })}
            aria-label={`See who liked this post (${likes.length})`}
            className="touch-target -ml-2 flex min-h-10 cursor-pointer items-center rounded-lg px-1.5 py-1.5 text-sm tabular-nums transition-colors duration-150 hover:bg-[var(--surface-hover)] hover:underline"
            style={{ color: liked ? 'var(--danger)' : 'var(--text-dim)' }}
          >
            {likes.length}
          </button>
        )}

        <button
          type="button"
          onClick={() => setShowComments((s) => !s)}
          aria-expanded={showComments}
          aria-label={`${showComments ? 'Hide' : 'Show'} comments (${comments.length})`}
          className="touch-target flex min-h-10 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm transition-colors duration-150 hover:bg-[var(--surface-hover)]"
          style={{ color: 'var(--text-dim)' }}
        >
          <Icon name="comment" size={18} />
          <span className="tabular-nums" aria-hidden="true">{comments.length}</span>
        </button>

        {/* Figma 12 "Reply privately": opens a DM with the author, so a
            question about a post doesn't have to be asked in public. */}
        {!isOwner && currentUserId && author._id && (
          <button
            type="button"
            onClick={() =>
              navigate('/messages', {
                state: {
                  contact: { _id: author._id, name: author.name, pic: author.pic, bio: author.bio },
                  replyTo: { postId: post._id, title: post.title || excerpt(post) },
                },
              })
            }
            className="touch-target flex min-h-10 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-medium transition-colors duration-150 hover:bg-[var(--accent-soft)]"
            style={{ color: 'var(--accent)' }}
          >
            <Icon name="reply" size={17} />
            Reply privately
          </button>
        )}
      </footer>

      {showComments && (
        <div className="mt-4 animate-fade-in">
          {replyTo && (
            <div className="mb-1.5 flex items-center gap-2 text-xs" style={{ color: 'var(--text-dim)' }}>
              <span>Replying to <strong style={{ color: 'var(--text)' }}>{replyTo.name}</strong></span>
              <button
                type="button"
                onClick={() => setReplyTo(null)}
                className="inline-flex min-h-8 cursor-pointer items-center px-1 hover:underline"
                aria-label={`Cancel reply to ${replyTo.name}`}
              >
                Cancel
              </button>
            </div>
          )}
          <form onSubmit={submitComment} className="mb-3 flex gap-2">
            <input
              ref={commentInputRef}
              className="gl-input"
              placeholder={replyTo ? `Reply to ${replyTo.name}…` : 'Write a comment…'}
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
              onKeyDown={(e) => e.key === 'Escape' && replyTo && setReplyTo(null)}
              maxLength={1000}
              aria-label={replyTo ? `Reply to ${replyTo.name}` : 'Write a comment'}
            />
            <Button type="submit" size="sm" loading={busy} disabled={!commentText.trim()}>
              Post
            </Button>
          </form>

          {!comments.length ? (
            <p className="py-2 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
              No comments yet — be the first.
            </p>
          ) : (
            <ul className="flex flex-col gap-2.5">
              {threads.map(({ comment: c, replies }, i) => (
                <li key={c._id ?? i}>
                  {renderComment(c, false)}
                  {replies.length > 0 && (
                    <ul className="ml-10 mt-2 flex flex-col gap-2" aria-label={`Replies to ${c.name ?? 'this comment'}`}>
                      {replies.map((r) => (
                        <li key={r._id}>{renderComment(r, true)}</li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </GlassCard>
  );
}
