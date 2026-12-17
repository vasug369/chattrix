import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import api, { errorMessage } from '../lib/api';
import { Avatar, Banner, Skeleton } from './ui/Glass';
import Icon from './ui/Icon';

/**
 * "Liked by": the people who liked a post or one of its comments.
 *
 * url: the API path that lists them. Blocked accounts are already left out
 * by the server.
 */
export default function LikersDialog({ url, title = 'Likes', onClose }) {
  const [people, setPeople] = useState(null);
  const [error, setError] = useState('');
  const closeRef = useRef(null);
  // Kept in a ref so a new onClose each render doesn't re-run the focus effect.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const opener = document.activeElement;
    closeRef.current?.focus();
    const onKey = (e) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      // Back to the like count that opened it.
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);

  useEffect(() => {
    let live = true;
    api
      .get(url)
      .then(({ data }) => live && setPeople(data.data ?? []))
      .catch((err) => live && setError(errorMessage(err, 'Could not load likes')));
    return () => {
      live = false;
    };
  }, [url]);

  // Portalled for the same reason as ReportDialog: backdrop-filter on the
  // card would trap a fixed overlay inside it.
  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
      <div className="absolute inset-0" style={{ background: 'var(--scrim)' }} onClick={onClose} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="likers-title"
        className="glass-panel relative flex max-h-[80vh] w-full max-w-sm flex-col p-0 animate-scale-in"
      >
        <header className="flex items-center justify-between border-b px-5 py-3" style={{ borderColor: 'var(--glass-border)' }}>
          <h2 id="likers-title" className="text-base font-semibold">{title}</h2>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="touch-target flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg hover:bg-[var(--surface-hover)]"
            style={{ color: 'var(--text-dim)' }}
          >
            <Icon name="x" size={18} />
          </button>
        </header>

        <div className="overflow-y-auto px-2 py-2">
          {error ? (
            <div className="p-3"><Banner>{error}</Banner></div>
          ) : people === null ? (
            <div className="flex flex-col gap-2 p-3" aria-busy="true">
              {[0, 1, 2].map((i) => <Skeleton key={i} className="h-10 w-full rounded-xl" />)}
            </div>
          ) : !people.length ? (
            <p className="px-3 py-6 text-center text-sm" style={{ color: 'var(--text-muted)' }}>No likes yet.</p>
          ) : (
            <ul>
              {people.map((p) => (
                <li key={p._id}>
                  <Link
                    to={`/profile/${p._id}`}
                    onClick={onClose}
                    className="flex min-h-11 items-center gap-3 rounded-xl px-3 py-2 transition-colors hover:bg-[var(--surface-hover)]"
                  >
                    <Avatar src={p.pic} name={p.name} size={36} />
                    <span className="truncate text-sm font-medium">{p.name}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
