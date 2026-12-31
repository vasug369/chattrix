import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import api, { errorMessage, fieldErrors } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { Avatar, Banner, Button } from './ui/Glass';
import Icon from './ui/Icon';

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const ALLOWED_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
const TITLE_MAX = 120;
const CONTENT_MAX = 5000;

/**
 * Unsent text survives a refresh, a tab switch, or moving between the inline
 * composer and the full-screen one (same key). One draft per destination:
 * the feed, or each community.
 */
const draftKey = (userId, communityId) =>
  `chattrix:draft:${userId}${communityId ? `:c:${communityId}` : ''}`;
const readDraft = (key) => {
  try {
    return JSON.parse(sessionStorage.getItem(key) || 'null') ?? {};
  } catch {
    return {};
  }
};

/**
 * The post composer, shared by the full-screen page (phones) and the inline
 * composer at the top of the feed or a community (larger screens).
 *
 * variant   'page' renders open; 'inline' starts as a one-line prompt and
 *           expands in place when focused.
 * community { _id, name, visibility } to post inside a community.
 * onPosted  called with the created post.
 * onCancel  page variant: leave the page (after confirming a discard).
 */
/**
 * `verifyNotice={false}` when the page already shows a "verify your email"
 * banner (the feed does), so the two don't stack. The disabled Post button
 * still explains why in its hint.
 */
export default function PostComposer({ variant = 'inline', community = null, onPosted, onCancel, startOpen = false, verifyNotice = true }) {
  const { user } = useAuth();
  const verified = Boolean(user?.isAccountVerified);
  const key = draftKey(user?.id, community?._id);
  const inline = variant === 'inline';

  const [draft] = useState(() => readDraft(key));
  const [open, setOpen] = useState(!inline || startOpen || Boolean(draft.content || draft.title));
  const [title, setTitle] = useState(draft.title ?? '');
  const [showTitle, setShowTitle] = useState(Boolean(draft.title));
  const [content, setContent] = useState(draft.content ?? '');
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [errors, setErrors] = useState({});
  const [banner, setBanner] = useState(null);
  const [loading, setLoading] = useState(false);
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);
  const fileRef = useRef(null);
  const formRef = useRef(null);
  const contentRef = useRef(null);
  const titleRef = useRef(null);
  // After the inline composer closes (posted, cancelled), put focus back on
  // its prompt instead of dropping it on <body>.
  const promptRef = useRef(null);
  const refocusPrompt = useRef(false);
  useEffect(() => {
    if (!open && refocusPrompt.current) {
      refocusPrompt.current = false;
      promptRef.current?.focus();
    }
  }, [open]);
  const collapse = () => {
    refocusPrompt.current = true;
    setOpen(false);
  };

  // Object URLs leak until revoked; do it whenever the preview changes.
  useEffect(() => {
    if (!file) {
      setPreview(null);
      return undefined;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  // Autosave the text, lightly debounced, and once more on the way out: the
  // debounce alone lost whatever was typed in the last 300 ms before leaving.
  const latest = useRef({ title, content, key, uid: user?.id });
  latest.current = { title, content, key, uid: user?.id };
  useEffect(
    () => () => {
      const d = latest.current;
      if (!d.uid) return;
      if (d.title || d.content) sessionStorage.setItem(d.key, JSON.stringify({ title: d.title, content: d.content }));
      else sessionStorage.removeItem(d.key);
    },
    []
  );

  // A restored draft: put the caret after the text, not in front of it.
  const focusAtEnd = () => {
    const el = contentRef.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  };
  useEffect(() => {
    if (document.activeElement === contentRef.current) focusAtEnd();
  }, []);

  useEffect(() => {
    if (!user?.id) return undefined;
    const t = setTimeout(() => {
      if (title || content) sessionStorage.setItem(key, JSON.stringify({ title, content }));
      else sessionStorage.removeItem(key);
    }, 300);
    return () => clearTimeout(t);
  }, [title, content, key, user?.id]);

  const expand = () => {
    setOpen(true);
    requestAnimationFrame(focusAtEnd);
  };

  const pickFile = (e) => {
    const chosen = e.target.files?.[0];
    setErrors((prev) => ({ ...prev, pic: undefined }));
    if (!chosen) return;
    // Checked here as well as on the server: rejecting a 40MB file before it
    // is uploaded is much kinder than after.
    if (!ALLOWED_TYPES.includes(chosen.type)) {
      setErrors((prev) => ({ ...prev, pic: 'Choose a JPEG, PNG or WebP image' }));
      e.target.value = '';
      return;
    }
    if (chosen.size > MAX_IMAGE_BYTES) {
      setErrors((prev) => ({ ...prev, pic: 'That image is over the 5MB limit' }));
      e.target.value = '';
      return;
    }
    setFile(chosen);
  };

  const clearFile = () => {
    setFile(null);
    if (fileRef.current) fileRef.current.value = '';
  };

  const reset = () => {
    sessionStorage.removeItem(key);
    latest.current = { ...latest.current, title: '', content: '' };
    setTitle('');
    setShowTitle(false);
    setContent('');
    clearFile();
    setErrors({});
    setBanner(null);
    setConfirmingDiscard(false);
  };

  const canPublish = verified && content.trim().length > 0;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!canPublish || loading) return;
    setErrors({});
    setBanner(null);
    setLoading(true);
    try {
      const form = new FormData();
      if (title.trim()) form.append('title', title);
      form.append('content', content);
      if (community?._id) form.append('community', community._id);
      if (file) form.append('pic', file);
      // Let the browser set the multipart Content-Type (with its boundary).
      const { data } = await api.post('/post/create', form);
      reset();
      if (inline) collapse();
      onPosted?.(data.data);
    } catch (err) {
      const fields = fieldErrors(err);
      if (fields) {
        setErrors(fields);
        if (fields.title) setShowTitle(true);
        requestAnimationFrame(() => formRef.current?.querySelector('[aria-invalid="true"]')?.focus());
      } else {
        // The text is still here (and saved), so trying again is one tap.
        setBanner(errorMessage(err, 'Could not publish your post. Your text is saved, so try again.'));
      }
    } finally {
      setLoading(false);
    }
  };

  const dirty = Boolean(title.trim() || content.trim() || file);
  const cancel = () => {
    if (dirty) setConfirmingDiscard(true);
    else if (inline) collapse();
    else onCancel?.();
  };
  const discard = () => {
    reset();
    if (inline) collapse();
    else onCancel?.();
  };

  const audience = community
    ? community.visibility === 'private'
      ? { icon: 'lock', text: `Only members of ${community.name} can see this.` }
      : { icon: 'people', text: `Posted in ${community.name}. Anyone signed in can see it; members get it in their feed.` }
    : { icon: 'globe', text: 'Anyone signed in to Chattrix can see this, except people you’ve blocked.' };

  const placeholder = community ? `Post to ${community.name}` : 'What’s on your mind?';

  /* ---------- Collapsed inline prompt ---------- */
  if (inline && !open) {
    return (
      <div className="glass flex items-center gap-3 p-3 sm:p-4" id="composer">
        <Avatar src={user?.pic} name={user?.name} size={40} />
        <button
          type="button"
          id="composer-prompt"
          ref={promptRef}
          onClick={expand}
          className="min-h-11 flex-1 cursor-text rounded-xl px-4 text-left text-[15px] transition-colors hover:bg-[var(--surface-hover)]"
          style={{ background: 'var(--surface-sunken)', color: 'var(--text-muted)' }}
        >
          {placeholder}
        </button>
        <button
          type="button"
          onClick={() => {
            expand();
            requestAnimationFrame(() => fileRef.current?.click());
          }}
          aria-label="Add a photo"
          className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-xl transition-colors hover:bg-[var(--surface-hover)]"
          style={{ color: 'var(--accent)' }}
        >
          <Icon name="image" size={22} />
        </button>
        <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" onChange={pickFile} className="sr-only" tabIndex={-1} aria-hidden="true" />
      </div>
    );
  }

  const counter = (value, max) => (
    <span className="text-[11px] tabular-nums" style={{ color: value.length > max * 0.9 ? 'var(--warning-fg)' : 'var(--text-muted)' }}>
      {value.length}/{max}
    </span>
  );

  const hint = !verified ? 'Verify your email to publish.' : !content.trim() ? 'Write something to publish.' : '';

  /* ---------- Open composer (inline expanded, or the page) ---------- */
  return (
    <div
      id="composer"
      className={inline ? 'glass-strong p-4 sm:p-5 animate-fade-in' : ''}
      style={inline ? { boxShadow: 'var(--shadow-lifted)' } : undefined}
    >
      {!verified && verifyNotice && (
        <Banner tone="warning">
          Verify your email before you post. Your draft is kept while you do.{' '}
          <Link to="/verify-email" state={{ email: user?.email, autoSend: true }} className="font-semibold underline underline-offset-2">
            Verify now
          </Link>
        </Banner>
      )}
      {banner && <Banner tone="error" onDismiss={() => setBanner(null)}>{banner}</Banner>}

      <form
        ref={formRef}
        onSubmit={handleSubmit}
        onKeyDown={(e) => {
          // Ctrl/Cmd+Enter publishes; Escape closes an empty inline composer.
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) handleSubmit(e);
          if (e.key === 'Escape' && inline && !dirty) collapse();
        }}
        className="flex flex-col gap-3"
        noValidate
        aria-label={community ? `New post in ${community.name}` : 'New post'}
      >
        <div className="flex gap-3">
          {inline && <Avatar src={user?.pic} name={user?.name} size={40} className="hidden sm:flex" />}
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            {showTitle && (
              <div>
                <label htmlFor={`${variant}-title`} className="sr-only">Title (optional)</label>
                <input
                  ref={titleRef}
                  id={`${variant}-title`}
                  className="gl-input text-base font-semibold"
                  placeholder="Title (optional)"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={TITLE_MAX}
                  aria-invalid={errors.title ? 'true' : undefined}
                  aria-describedby={errors.title ? `${variant}-title-error` : undefined}
                />
                {errors.title && (
                  <p id={`${variant}-title-error`} className="mt-1 text-xs" style={{ color: 'var(--danger)' }}>{errors.title}</p>
                )}
              </div>
            )}
            <div>
              <label htmlFor={`${variant}-content`} className="sr-only">Post</label>
              <textarea
                ref={contentRef}
                id={`${variant}-content`}
                autoFocus={!inline || open}
                className="gl-input"
                style={{ resize: 'vertical', minHeight: inline ? '6rem' : '10rem', fontSize: 15 }}
                placeholder={placeholder}
                value={content}
                onChange={(e) => setContent(e.target.value)}
                maxLength={CONTENT_MAX}
                aria-invalid={errors.content ? 'true' : undefined}
                aria-describedby={errors.content ? `${variant}-content-error` : hint ? `${variant}-hint` : undefined}
              />
              {errors.content && (
                <p id={`${variant}-content-error`} className="mt-1 text-xs" style={{ color: 'var(--danger)' }}>{errors.content}</p>
              )}
            </div>

            {preview && (
              <div className="relative">
                <img src={preview} alt="Selected" className="w-full rounded-xl object-cover" style={{ maxHeight: 320, border: '1px solid var(--glass-border)' }} />
                <button
                  type="button"
                  onClick={clearFile}
                  aria-label="Remove image"
                  className="absolute right-3 top-3 flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg"
                  style={{ background: 'rgba(255,255,255,0.92)', border: '1px solid var(--glass-border)', color: 'var(--text)' }}
                >
                  <Icon name="x" size={16} />
                </button>
              </div>
            )}
            {errors.pic && <p className="text-xs" role="alert" style={{ color: 'var(--danger)' }}>{errors.pic}</p>}

            <div className="flex flex-wrap items-center gap-1">
              <label
                htmlFor={`${variant}-pic`}
                className="flex min-h-10 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium transition-colors hover:bg-[var(--surface-hover)]"
                style={{ color: 'var(--accent)' }}
              >
                <Icon name="image" size={18} />
                {file ? 'Change photo' : 'Photo'}
              </label>
              <input ref={fileRef} id={`${variant}-pic`} type="file" accept="image/jpeg,image/png,image/webp" onChange={pickFile} className="sr-only" />
              {!showTitle && (
                <button
                  type="button"
                  onClick={() => {
                    setShowTitle(true);
                    requestAnimationFrame(() => titleRef.current?.focus());
                  }}
                  className="flex min-h-10 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium transition-colors hover:bg-[var(--surface-hover)]"
                  style={{ color: 'var(--text-dim)' }}
                >
                  <Icon name="edit" size={16} />
                  Add a title
                </button>
              )}
              <span className="ml-auto">{counter(content, CONTENT_MAX)}</span>
            </div>

            <p className="flex items-start gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
              <Icon name={audience.icon} size={15} className="mt-px shrink-0" />
              {audience.text}
            </p>
          </div>
        </div>

        {confirmingDiscard ? (
          <div
            role="alertdialog"
            aria-labelledby={`${variant}-discard`}
            className="flex flex-wrap items-center gap-3 rounded-xl px-4 py-3"
            style={{ background: 'var(--surface-sunken)', border: '1px solid var(--glass-border)' }}
          >
            <p id={`${variant}-discard`} className="w-full text-sm font-medium sm:w-auto sm:flex-1">Discard this post?</p>
            {/* "Keep editing" takes the place Cancel was in, so a second tap
                on the same spot keeps the draft instead of throwing it away. */}
            <div className={`flex gap-2 ${inline ? '' : 'w-full sm:w-auto'}`}>
              {!inline && <Button type="button" size="sm" variant="danger" onClick={discard} className="flex-1 sm:flex-none">Discard</Button>}
              <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmingDiscard(false)} autoFocus>Keep editing</Button>
              {inline && <Button type="button" size="sm" variant="danger" onClick={discard}>Discard</Button>}
            </div>
          </div>
        ) : (
          /* On the phone page the bar sticks to the bottom so Post stays in
             reach above the keyboard; the tab bar is hidden there. */
          <div
            className={inline ? 'flex flex-col gap-1.5' : 'sticky bottom-0 -mx-5 flex flex-col gap-2 px-5 pt-3 sm:static sm:mx-0 sm:px-0'}
            style={inline ? undefined : { paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))', background: 'var(--glass-fill-solid)' }}
          >
            <div className={`flex gap-2 ${inline ? 'justify-end' : ''}`}>
              {inline && <Button type="button" variant="ghost" onClick={cancel}>Cancel</Button>}
              <Button
                type="submit"
                id={`${variant}-publish`}
                loading={loading}
                disabled={!canPublish}
                className={inline ? 'min-w-28' : 'flex-1'}
              >
                {loading ? (file ? 'Uploading…' : 'Posting…') : community ? `Post to ${community.name}` : 'Post'}
              </Button>
              {!inline && <Button type="button" variant="ghost" onClick={cancel}>Cancel</Button>}
            </div>
            {hint && (
              <p id={`${variant}-hint`} className={`text-xs ${inline ? 'text-right' : ''}`} style={{ color: 'var(--text-muted)' }}>
                {hint}
              </p>
            )}
          </div>
        )}
      </form>
    </div>
  );
}
