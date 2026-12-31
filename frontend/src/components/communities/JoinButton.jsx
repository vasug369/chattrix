import { useState } from 'react';
import api, { errorMessage } from '../../lib/api';
import { Button } from '../ui/Glass';

/**
 * Join / Request to join / Requested / Joined, for one community.
 * Owners get no button: they can't leave without handing over.
 * onChange gets the updated community from the server.
 */
export default function JoinButton({ community, onChange, onError, size }) {
  const [busy, setBusy] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const m = community.membership;
  if (m?.role === 'owner' && m.status === 'active') return <span className="gl-pill gl-pill--accent">Owner</span>;

  const act = async (path) => {
    setBusy(true);
    try {
      const { data } = await api.post(`/communities/${community.slug}/${path}`);
      setConfirmLeave(false);
      onChange?.(data.data);
    } catch (err) {
      const msg = errorMessage(err, 'Something went wrong');
      if (onError) onError(msg);
    } finally {
      setBusy(false);
    }
  };

  if (!m) {
    const approval = community.joinPolicy === 'approval' || community.visibility === 'private';
    return (
      <Button size={size} loading={busy} onClick={() => act('join')} aria-label={`${approval ? 'Ask to join' : 'Join'} ${community.name}`}>
        {approval ? 'Ask to join' : 'Join'}
      </Button>
    );
  }

  if (m.status === 'pending') {
    return (
      <Button size={size} variant="ghost" loading={busy} onClick={() => act('leave')} aria-label={`Withdraw request to join ${community.name}`}>
        Requested · Withdraw
      </Button>
    );
  }

  if (confirmLeave) {
    return (
      <span className="flex items-center gap-1.5">
        <Button size="sm" variant="danger" loading={busy} onClick={() => act('leave')}>Leave</Button>
        <Button size="sm" variant="ghost" onClick={() => setConfirmLeave(false)} autoFocus>Stay</Button>
      </span>
    );
  }

  return (
    <Button size={size} variant="text" onClick={() => setConfirmLeave(true)} aria-label={`Joined ${community.name}. Leave?`}>
      Joined
    </Button>
  );
}
