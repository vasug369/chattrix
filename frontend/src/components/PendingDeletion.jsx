import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api, { errorMessage } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import YourData from './YourData';
import { deletionDate } from '../lib/time';
import { Banner, Button, GlassCard } from './ui/Glass';
import Footer from './ui/Footer';

/**
 * Shown instead of the app while an account is in its 30-day deletion grace
 * period. The server refuses everything else for such an account, so this is
 * the whole product for them: keep the account, take a copy, or leave.
 */
export default function PendingDeletion() {
  const { user, refresh, logout } = useAuth();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const when = deletionDate(user.deletionScheduledFor);

  const keep = async () => {
    setBusy(true);
    setError('');
    try {
      await api.post('/user/me/deletion/cancel');
      // Shown once on the feed, so it's clear the account is back.
      sessionStorage.setItem('chattrix:restored', '1');
      await refresh();
      window.scrollTo(0, 0);
    } catch (err) {
      setError(errorMessage(err, 'Could not cancel the deletion'));
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col px-4">
      <main id="main" className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center gap-5 py-12 animate-fade-in-up">
        <img src="/favicon.svg" alt="" width="40" height="40" className="h-10 w-10" aria-hidden="true" />
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Your account is scheduled for deletion</h1>
          <p className="mt-2 text-[15px] leading-relaxed" style={{ color: 'var(--text-dim)' }}>
            Hi {user.name}. On <strong style={{ color: 'var(--text)' }}>{when}</strong> we’ll permanently erase your
            profile, photos, posts, comments, likes, messages, follows and community memberships. Communities you
            own pass to a moderator or member, or are deleted if nobody is left. Until then your account is hidden
            from everyone and nobody can find or message you.
          </p>
        </div>

        {error && <Banner tone="error" onDismiss={() => setError('')}>{error}</Banner>}

        <GlassCard className="flex flex-col gap-3 p-5">
          <h2 className="font-semibold">Changed your mind?</h2>
          <p className="text-sm" style={{ color: 'var(--text-dim)' }}>
            Keep your account and everything comes back exactly as it was.
          </p>
          <div>
            <Button id="btn-keep-account" onClick={keep} loading={busy}>Keep my account</Button>
          </div>
        </GlassCard>

        <GlassCard className="p-5">
          <YourData embedded />
        </GlassCard>

        <div>
          <Button
            variant="ghost"
            onClick={async () => {
              await logout().catch(() => {});
              navigate('/', { replace: true });
            }}
          >
            Sign out
          </Button>
        </div>
      </main>
      <Footer />
    </div>
  );
}
