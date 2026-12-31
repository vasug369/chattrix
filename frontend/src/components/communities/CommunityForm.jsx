import { useState } from 'react';
import api, { errorMessage, fieldErrors } from '../../lib/api';
import { Banner, Button, Field, TextArea } from '../ui/Glass';

const DEFAULTS = { name: '', description: '', visibility: 'public', joinPolicy: 'open' };

function Choice({ name, value, current, onChange, title, children }) {
  const id = `${name}-${value}`;
  return (
    <label
      htmlFor={id}
      className="flex cursor-pointer items-start gap-3 rounded-xl p-3 transition-colors hover:bg-[var(--surface-hover)]"
      style={{ border: `1px solid ${current === value ? 'var(--accent)' : 'var(--glass-border)'}` }}
    >
      <input id={id} type="radio" name={name} value={value} checked={current === value} onChange={() => onChange(value)} className="mt-1" />
      <span>
        <span className="block text-sm font-medium">{title}</span>
        <span className="block text-xs" style={{ color: 'var(--text-muted)' }}>{children}</span>
      </span>
    </label>
  );
}

/**
 * Create (no `community`) or edit a community's name, description and
 * privacy. Private communities always need approval to join.
 */
export default function CommunityForm({ community, onSaved, onCancel }) {
  const [form, setForm] = useState(() => (community ? { ...DEFAULTS, ...community } : DEFAULTS));
  const [errors, setErrors] = useState({});
  const [banner, setBanner] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v?.target ? v.target.value : v }));

  const submit = async (e) => {
    e.preventDefault();
    const formEl = e.currentTarget;
    setBusy(true);
    setErrors({});
    setBanner('');
    const body = {
      name: form.name,
      description: form.description,
      visibility: form.visibility,
      joinPolicy: form.visibility === 'private' ? 'approval' : form.joinPolicy,
    };
    try {
      const { data } = community
        ? await api.patch(`/communities/${community.slug}`, body)
        : await api.post('/communities', body);
      onSaved(data.data);
    } catch (err) {
      const fields = fieldErrors(err);
      if (fields) {
        setErrors(fields);
        // Take the person to the first problem; on a short screen it can be
        // well above the button they pressed.
        requestAnimationFrame(() => {
          const bad = formEl?.querySelector('[aria-invalid="true"]');
          bad?.scrollIntoView({ block: 'center' });
          bad?.focus();
        });
      } else setBanner(errorMessage(err, 'Could not save the community'));
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-5" noValidate>
      {banner && <Banner tone="error" onDismiss={() => setBanner('')}>{banner}</Banner>}
      <Field id="community-name" label="Name" value={form.name} onChange={set('name')} error={errors.name} maxLength={50} required placeholder="e.g. Robotics Club" />
      <TextArea
        id="community-description"
        label="What’s it about? (optional)"
        value={form.description}
        onChange={set('description')}
        error={errors.description}
        maxLength={300}
        style={{ minHeight: '5rem' }}
        placeholder="Who it’s for and what you post here"
      />

      <fieldset className="flex flex-col gap-2">
        <legend className="gl-label">Who can see posts and members</legend>
        <Choice name="visibility" value="public" current={form.visibility} onChange={set('visibility')} title="Public">
          Anyone signed in can read posts and see who’s in it.
        </Choice>
        <Choice name="visibility" value="private" current={form.visibility} onChange={set('visibility')} title="Private">
          Anyone can find its name and description. Only members see posts and members.
        </Choice>
      </fieldset>

      {form.visibility === 'public' ? (
        <fieldset className="flex flex-col gap-2">
          <legend className="gl-label">How people join</legend>
          <Choice name="joinPolicy" value="open" current={form.joinPolicy} onChange={set('joinPolicy')} title="Anyone can join">
            Joining is instant.
          </Choice>
          <Choice name="joinPolicy" value="approval" current={form.joinPolicy} onChange={set('joinPolicy')} title="Approval needed">
            People ask to join; you or a moderator approves them.
          </Choice>
        </fieldset>
      ) : (
        <p className="text-sm" style={{ color: 'var(--text-dim)' }}>Private communities always need approval to join.</p>
      )}

      <div className="flex flex-wrap gap-2">
        <Button type="submit" loading={busy}>{community ? 'Save changes' : 'Create community'}</Button>
        <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}
