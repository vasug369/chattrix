import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Navigate, useNavigate, useParams } from 'react-router-dom';
import api, { errorMessage } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import BlockedUsers from './BlockedUsers';
import Sessions from './Sessions';
import YourData from './YourData';
import { Banner, Button, GlassCard } from './ui/Glass';
import Icon from './ui/Icon';
import { deletionDate } from '../lib/time';

const SECTIONS = [
  { id: 'account', label: 'Account', icon: 'account' },
  { id: 'privacy', label: 'Privacy & safety', icon: 'shield' },
  { id: 'data', label: 'Your data', icon: 'download' },
  { id: 'devices', label: 'Devices', icon: 'devices' },
];

function AccountSection() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  return (
    <div className="flex flex-col gap-4">
      <header>
        <h2 className="text-lg font-semibold">Account</h2>
        <p className="mt-1 text-sm" style={{ color: 'var(--text-muted)' }}>
          The basics of how you sign in.
        </p>
      </header>

      <GlassCard className="divide-y divide-[var(--glass-border)]">
        <div className="gl-setting p-5">
          <div className="min-w-0">
            <h3 className="text-sm font-medium" style={{ color: 'var(--text-muted)' }}>Name</h3>
            <p className="truncate font-medium">{user?.name}</p>
          </div>
          <Link to="/profile" state={{ edit: true }} className="gl-btn gl-btn--ghost gl-btn--sm">
            Edit profile
          </Link>
        </div>

        <div className="gl-setting p-5">
          <div className="min-w-0">
            <h3 className="text-sm font-medium" style={{ color: 'var(--text-muted)' }}>Email</h3>
            <p className="flex flex-wrap items-center gap-2 break-all font-medium">
              {user?.email}
              {user?.isAccountVerified ? (
                <span className="gl-pill gl-pill--success"><Icon name="check" size={12} strokeWidth={2.5} />Verified</span>
              ) : (
                <span className="gl-pill gl-pill--warning">Not verified</span>
              )}
            </p>
          </div>
          {!user?.isAccountVerified && (
            <Link
              to="/verify-email"
              state={{ email: user?.email, autoSend: true }}
              className="gl-btn gl-btn--sm"
            >
              Verify email
            </Link>
          )}
        </div>

        <div className="gl-setting p-5">
          <div className="min-w-0">
            <h3 className="font-medium">Sign out</h3>
            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
              Signs out this device only. Sign out others from Devices.
            </p>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={async () => {
              await logout();
              navigate('/');
            }}
          >
            <Icon name="logout" size={16} />
            Sign out
          </Button>
        </div>
      </GlassCard>
    </div>
  );
}

/**
 * Figma 16 lists "Private account" and "Who can message you" for launch.
 * Neither exists on the server yet, and the product rules for them are still
 * open, so the controls are shown switched off and labelled honestly rather
 * than pretending to save a setting.
 */
function PrivacyCard() {
  return (
    <GlassCard className="p-5">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-semibold">Privacy</h2>
        <span className="gl-pill">Coming soon</span>
      </div>

      <div className="flex flex-col gap-5">
        <div className="gl-setting">
          <label htmlFor="private-account" className="min-w-0 flex-1 basis-60">
            <span className="block font-medium">Private account</span>
            <span className="block text-sm" style={{ color: 'var(--text-muted)' }}>
              Only approved followers see your posts. Free for everyone.
            </span>
          </label>
          <input id="private-account" type="checkbox" role="switch" className="gl-switch" disabled aria-describedby="privacy-note" />
        </div>

        <fieldset className="gl-setting" disabled aria-describedby="privacy-note">
          <legend className="sr-only">Who can message you</legend>
          <div className="min-w-0 flex-1 basis-60" aria-hidden="true">
            <span className="block font-medium">Who can message you</span>
            <span className="block text-sm" style={{ color: 'var(--text-muted)' }}>
              People you don’t follow can’t start a chat unless you allow it.
            </span>
          </div>
          <div className="gl-segmented" role="radiogroup" aria-label="Who can message you" aria-disabled="true">
            {['Everyone', 'People I follow', 'No one'].map((opt) => (
              <label key={opt}>
                <input type="radio" name="dm-policy" value={opt} defaultChecked={opt === 'Everyone'} />
                {opt}
              </label>
            ))}
          </div>
        </fieldset>
      </div>

      <p
        id="privacy-note"
        className="mt-5 flex items-start gap-2 rounded-xl px-3 py-2.5 text-sm"
        style={{ background: 'var(--surface-sunken)', color: 'var(--text-dim)' }}
      >
        <Icon name="info" size={16} className="mt-0.5" />
        <span>
          These controls aren’t switched on yet. Until they are, anyone signed in can see your posts and message you.
          Blocking works today.
        </span>
      </p>
    </GlassCard>
  );
}

/**
 * Deleting an account: re-authenticate (password, or an emailed code for
 * Google-only accounts), then a 30-day grace period. No native dialogs.
 */
function DeleteAccountCard() {
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const method = user?.deletionMethod ?? 'password';
  const [open, setOpen] = useState(false);
  const [secret, setSecret] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Cancel returns focus to the button that opened the panel, instead of
  // dropping it on <body> when the panel unmounts.
  const openerRef = useRef(null);
  const restoreFocus = useRef(false);
  useEffect(() => {
    if (!open && restoreFocus.current) {
      restoreFocus.current = false;
      openerRef.current?.focus();
    }
  }, [open]);

  const close = () => {
    restoreFocus.current = true;
    setOpen(false);
    setSecret('');
    setCodeSent(false);
    setError('');
  };

  const sendCode = async () => {
    setBusy(true);
    setError('');
    try {
      await api.post('/user/me/deletion/code');
      setCodeSent(true);
    } catch (err) {
      setError(errorMessage(err, 'Could not send the code'));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (e) => {
    e.preventDefault();
    if (!secret.trim()) return;
    setBusy(true);
    setError('');
    try {
      const { data } = await api.delete('/user/me', {
        data: method === 'password' ? { password: secret } : { code: secret.trim() },
      });
      // Shown once on the sign-in page. Router state doesn't survive the
      // signed-out redirect, so it goes through sessionStorage.
      sessionStorage.setItem(
        'chattrix:notice',
        `Your account will be deleted on ${deletionDate(data.data.scheduledFor)}. Sign in before then if you change your mind.`
      );
      // Every session was revoked on the server; clear this one locally too.
      await logout().catch(() => {});
      navigate('/', { replace: true });
    } catch (err) {
      setError(errorMessage(err, 'Could not delete your account'));
      setBusy(false);
    }
  };

  return (
    <GlassCard className="p-5" style={open ? { borderColor: '#fecdd3' } : undefined}>
      <div className="gl-setting">
        <div className="min-w-0 flex-1 basis-64">
          <h3 className="font-semibold">Delete account</h3>
          <p className="mt-0.5 text-sm" style={{ color: 'var(--text-muted)' }}>
            Erases your profile, posts, comments, messages and photos after a 30-day grace period.
          </p>
        </div>
        {!open && (
          <Button ref={openerRef} variant="danger" onClick={() => setOpen(true)}>
            <Icon name="trash" size={16} />
            Delete account
          </Button>
        )}
      </div>

      {open && (
        <form onSubmit={remove} className="mt-4 flex flex-col gap-4 animate-fade-in">
          {error && <Banner tone="error" onDismiss={() => setError('')}>{error}</Banner>}

          <div className="rounded-xl px-4 py-3 text-sm" style={{ background: 'var(--surface-sunken)', color: 'var(--text-dim)' }}>
            <p className="font-medium" style={{ color: 'var(--text)' }}>What happens next</p>
            <ol className="mt-2 flex list-decimal flex-col gap-1.5 pl-5">
              <li>You’re signed out on every device, and your account is hidden from everyone at once.</li>
              <li>For 30 days you can sign in and choose <strong>Keep my account</strong> to undo it.</li>
              <li>
                After that, your profile, photos, posts, comments, likes, messages, follows and community memberships
                are erased for good. Communities you own pass to a moderator or member, or are deleted if nobody is left.
              </li>
            </ol>
            <p className="mt-2">
              Reports other people made about your account, and moderators’ records of decisions, are kept for safety.
              Download your data above first if you want a copy.
            </p>
          </div>

          {method === 'password' ? (
            <div>
              <label htmlFor="confirm-delete" className="gl-label">Enter your password to confirm</label>
              <input
                id="confirm-delete"
                type="password"
                autoFocus
                className="gl-input"
                value={secret}
                onChange={(e) => setSecret(e.target.value)}
                autoComplete="current-password"
              />
            </div>
          ) : !codeSent ? (
            <div className="flex flex-col gap-2">
              <p className="text-sm" style={{ color: 'var(--text-dim)' }}>
                You sign in with Google, so we’ll email a code to {user?.email} to confirm it’s you.
              </p>
              <div>
                <Button type="button" variant="ghost" onClick={sendCode} loading={busy}>Email me a code</Button>
              </div>
            </div>
          ) : (
            <div>
              <label htmlFor="confirm-delete" className="gl-label">Enter the 6-digit code we emailed you</label>
              <input
                id="confirm-delete"
                autoFocus
                inputMode="numeric"
                maxLength={6}
                className="gl-input"
                value={secret}
                onChange={(e) => setSecret(e.target.value.replace(/\D/g, ''))}
                autoComplete="one-time-code"
              />
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            {(method === 'password' || codeSent) && (
              <Button type="submit" variant="danger" loading={busy} disabled={!secret.trim() || busy}>
                Delete my account
              </Button>
            )}
            <Button type="button" variant="ghost" onClick={close}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </GlassCard>
  );
}

const CONTENT = {
  account: () => <AccountSection />,
  privacy: () => (
    <div className="flex flex-col gap-5">
      {/* What already works comes first; the not-yet-built controls after. */}
      <p className="flex items-center gap-2 text-sm" style={{ color: 'var(--text-dim)' }}>
        <Icon name="shield" size={16} />
        No ads. Export or delete your data any time.
      </p>
      <GlassCard className="p-5">
        <BlockedUsers embedded />
      </GlassCard>
      <PrivacyCard />
    </div>
  ),
  data: () => (
    <div className="flex flex-col gap-5">
      <YourData embedded />
      <DeleteAccountCard />
    </div>
  ),
  devices: () => <Sessions embedded />,
};

/** Settings (Figma 16): one place for account, privacy, data and devices. */
export default function Settings() {
  const { section = 'privacy' } = useParams();
  if (!CONTENT[section]) return <Navigate to="/settings" replace />;

  const tabClass = ({ isActive }) =>
    [
      'flex shrink-0 items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors',
      isActive
        ? 'bg-[var(--accent-soft)] text-[var(--accent-fg)]'
        : 'text-[var(--text-dim)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]',
    ].join(' ');

  return (
    <div className="mx-auto max-w-5xl animate-fade-in">
      <h1 className="mb-5 text-2xl font-bold">Settings</h1>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 md:grid-cols-[240px_minmax(0,1fr)] md:items-start">
        <GlassCard className="md:sticky md:top-24">
          <nav aria-label="Settings sections" className="grid grid-cols-2 gap-1 p-2 md:flex md:flex-col">
            {SECTIONS.map((s) => (
              <NavLink
                key={s.id}
                to={`/settings/${s.id}`}
                className={({ isActive }) => tabClass({ isActive: isActive || (s.id === 'privacy' && section === 'privacy') })}
              >
                <Icon name={s.icon} size={17} />
                {s.label}
              </NavLink>
            ))}
          </nav>
        </GlassCard>

        <section aria-label={SECTIONS.find((s) => s.id === section)?.label}>{CONTENT[section]()}</section>
      </div>
    </div>
  );
}
