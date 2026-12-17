import { useEffect, useState } from 'react';
import Icon from './Icon';

/**
 * Shared glassmorphism primitives.
 *
 * These exist so panels, buttons and inputs stay visually consistent — the
 * previous components each inlined their own `style={{ background: ... }}`
 * blobs plus onMouseEnter/onFocus handlers that mutated element styles
 * directly, which meant every page drifted a little from every other.
 */

const cx = (...parts) => parts.filter(Boolean).join(' ');

export function GlassCard({ variant = 'glass', hover = false, ring = false, className = '', children, ...rest }) {
  return (
    <div
      className={cx(variant, hover && 'glass-hover', ring && 'glass-ring', className)}
      {...rest}
    >
      {children}
    </div>
  );
}

export function Button({ variant = 'primary', size, className = '', loading = false, disabled, children, ...rest }) {
  return (
    <button
      className={cx(
        'gl-btn',
        variant === 'ghost' && 'gl-btn--ghost',
        variant === 'danger' && 'gl-btn--danger',
        variant === 'text' && 'gl-btn--text',
        size === 'sm' && 'gl-btn--sm',
        className
      )}
      disabled={disabled || loading}
      {...rest}
    >
      {loading && <span className="gl-spinner" aria-hidden="true" />}
      {children}
    </button>
  );
}

export function Field({ label, error, id, className = '', type, ...rest }) {
  const describedBy = error ? `${id}-error` : undefined;
  const isPassword = type === 'password';
  // Password fields get a show/hide toggle so people can check what they
  // typed (the commonest cause of "it says wrong password but it's right").
  const [visible, setVisible] = useState(false);
  const input = (
    <input
      id={id}
      className={isPassword ? 'gl-input !pr-12' : 'gl-input'}
      aria-invalid={error ? 'true' : undefined}
      aria-describedby={describedBy}
      type={isPassword && visible ? 'text' : type}
      {...rest}
    />
  );
  return (
    <div className={className}>
      {label && (
        <label className="gl-label" htmlFor={id}>
          {label}
        </label>
      )}
      {isPassword ? (
        <div className="relative">
          {input}
          <button
            type="button"
            className="touch-target absolute inset-y-0 right-1 my-auto flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-[var(--surface-hover)]"
            style={{ color: 'var(--text-muted)' }}
            aria-label={visible ? 'Hide password' : 'Show password'}
            aria-pressed={visible}
            aria-controls={id}
            onClick={() => setVisible((v) => !v)}
          >
            <Icon name={visible ? 'eyeOff' : 'eye'} size={20} />
          </button>
        </div>
      ) : (
        input
      )}
      {error && (
        <p id={describedBy} className="mt-1.5 text-xs" style={{ color: 'var(--danger)' }}>
          {error}
        </p>
      )}
    </div>
  );
}

export function TextArea({ label, error, id, className = '', ...rest }) {
  const describedBy = error ? `${id}-error` : undefined;
  return (
    <div className={className}>
      {label && (
        <label className="gl-label" htmlFor={id}>
          {label}
        </label>
      )}
      <textarea
        id={id}
        className="gl-input"
        style={{ resize: 'vertical', minHeight: '7rem' }}
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={describedBy}
        {...rest}
      />
      {error && (
        <p id={describedBy} className="mt-1.5 text-xs" style={{ color: 'var(--danger)' }}>
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * Inline status banner. Replaces the `alert()` calls the app used for errors,
 * which blocked the page and could not be styled.
 */
export function Banner({ tone = 'error', children, onDismiss }) {
  if (!children) return null;
  const tones = {
    error: { bg: 'var(--danger-soft)', border: '#fecdd3', fg: 'var(--danger-fg)', icon: 'info' },
    success: { bg: 'var(--success-soft)', border: '#a7f3d0', fg: 'var(--success-fg)', icon: 'check' },
    info: { bg: 'var(--accent-soft)', border: '#c7d2fe', fg: 'var(--accent-fg)', icon: 'info' },
    warning: { bg: 'var(--warning-soft)', border: '#fde68a', fg: 'var(--warning-fg)', icon: 'info' },
  };
  const t = tones[tone] ?? tones.error;

  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className="mb-4 flex items-start gap-3 rounded-xl px-4 py-3 text-sm animate-fade-in"
      style={{ background: t.bg, border: `1px solid ${t.border}`, color: t.fg }}
    >
      <Icon name={t.icon} size={18} className="mt-px" />
      <span className="flex-1">{children}</span>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss"
          className="-m-1 cursor-pointer rounded-md p-1 opacity-70 transition-opacity hover:opacity-100"
        >
          <Icon name="x" size={16} />
        </button>
      )}
    </div>
  );
}

/**
 * The User schema's old default `pic`. It points at an iconarchive.com
 * *download page*, not an image — and the host never responds, so the request
 * hangs rather than erroring. onError therefore never fires and the avatar
 * stays permanently blank. Every account created before the schema default was
 * changed still carries this value, so it is filtered out here rather than
 * requiring a data migration.
 */
const LEGACY_PLACEHOLDER_PIC =
  'https://iconarchive.com/download/i107272/Flat-UI-Icons/User-Interface/user.ico';

const usablePic = (src) => (src && src !== LEGACY_PLACEHOLDER_PIC ? src : null);

/** Circular avatar that falls back to the user's initial. */
export function Avatar({ src, name = '?', size = 40, className = '', ...rest }) {
  const [failed, setFailed] = useState(false);
  const initial = (name || '?').trim().charAt(0).toUpperCase();
  const style = { width: size, height: size, fontSize: size * 0.4 };
  const resolved = usablePic(src);

  // Reset when the picture changes, so a new URL gets a fresh attempt.
  useEffect(() => setFailed(false), [src]);

  if (resolved && !failed) {
    return (
      <img
        src={resolved}
        alt={name}
        loading="lazy"
        onError={() => setFailed(true)}
        className={cx('shrink-0 rounded-full object-cover', className)}
        style={{ ...style, border: '1px solid var(--glass-border)' }}
        {...rest}
      />
    );
  }

  return (
    <div
      aria-hidden="true"
      className={cx('flex shrink-0 items-center justify-center rounded-full font-semibold text-white', className)}
      style={{ ...style, background: 'var(--accent-gradient)' }}
      {...rest}
    >
      {initial}
    </div>
  );
}

/** Shimmering placeholder used while content loads. */
export function Skeleton({ className = '', style, ...rest }) {
  return <div className={cx('gl-skeleton', className)} style={style} {...rest} />;
}

/** Centred empty-state block. */
export function EmptyState({ icon = 'info', title, children, action }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center animate-fade-in">
      <div
        className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl"
        style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
      >
        {typeof icon === 'string' && /^[a-z]+$/.test(icon) ? <Icon name={icon} size={26} /> : <span aria-hidden="true" className="text-2xl">{icon}</span>}
      </div>
      <h3 className="mb-1.5 text-lg font-semibold" style={{ color: 'var(--text)' }}>
        {title}
      </h3>
      {children && (
        <p className="max-w-sm text-sm" style={{ color: 'var(--text-muted)' }}>
          {children}
        </p>
      )}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
