import { useState } from 'react';
import api, { V2, errorMessage } from '../lib/api';
import { Banner, Button, GlassCard } from './ui/Glass';
import Icon from './ui/Icon';

/**
 * Settings › Your data: download everything you have put into Chattrix.
 * Free for everyone, always (product rule 3).
 */
export default function YourData({ embedded = false }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  const download = async () => {
    setBusy(true);
    setError('');
    setDone('');
    try {
      const { data } = await api.get('/me/export', V2);
      const file = new Blob([JSON.stringify(data.data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(file);
      const link = document.createElement('a');
      link.href = url;
      link.download = `chattrix-export-${data.data.exportedAt.slice(0, 10)}.json`;
      link.click();
      URL.revokeObjectURL(url);
      const d = data.data;
      setDone(`Downloaded ${d.posts.length} posts, ${d.comments.length} comments and ${d.messagesSent.length} messages.`);
    } catch (err) {
      setError(errorMessage(err, 'Could not prepare your export'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={embedded ? 'flex flex-col gap-4' : 'mx-auto flex max-w-2xl flex-col gap-5 animate-fade-in-up'}>
      <header>
        {embedded ? (
          <h2 className="text-lg font-semibold">Your data</h2>
        ) : (
          <h1 className="text-2xl font-bold">Your data</h1>
        )}
        <p className="mt-1 text-sm" style={{ color: 'var(--text-muted)' }}>
          Your profile, posts, comments and the messages you sent. Free to download any time.
        </p>
      </header>

      {error && <Banner tone="error" onDismiss={() => setError('')}>{error}</Banner>}
      {done && <Banner tone="success" onDismiss={() => setDone('')}>{done}</Banner>}

      <GlassCard className="gl-setting p-5">
        <div className="min-w-0 flex-1 basis-64">
          <h3 className="font-semibold">Export my data</h3>
          <p className="mt-0.5 text-sm" style={{ color: 'var(--text-muted)' }}>
            A JSON file. Other people’s messages and comments are theirs, so they aren’t included.
          </p>
        </div>
        <Button variant="ghost" onClick={download} loading={busy} disabled={busy}>
          <Icon name="download" size={16} />
          {busy ? 'Preparing…' : 'Download my data (JSON)'}
        </Button>
      </GlassCard>
    </div>
  );
}
