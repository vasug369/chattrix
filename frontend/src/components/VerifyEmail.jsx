import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import api, { errorMessage, fieldErrors } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { Banner, Button, Field } from './ui/Glass';
import Icon from './ui/Icon';

const RESEND_COOLDOWN = 60;

/**
 * Email verification.
 *
 * Reached three ways, and the page has to be honest about each:
 *
 * 1. Straight after registration (`state.email`). The server already sent a
 *    code, so "we sent a code" is true and the cursor goes to the code box.
 * 2. From the dashboard's "Verify now" (`state.email` + `state.autoSend`). The
 *    user is signed in and no code has been sent yet, so the page sends one on
 *    arrival instead of claiming it already did.
 * 3. By typing the URL. If the user is signed in we know their address; if not
 *    they type it. Either way nothing has been sent until they ask.
 *
 * The previous version always said "We sent a 6-digit code to your inbox" and
 * always asked for the email, so case 2 showed a signed-in user an empty
 * address field and a claim that was false.
 */
export default function VerifyEmail() {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, isAuthenticated, refresh } = useAuth();

  const fromState = location.state?.email ?? '';
  const autoSend = Boolean(location.state?.autoSend);
  // A signed-in, unverified user can only verify their own address.
  const signedInEmail = isAuthenticated && user && !user.isAccountVerified ? user.email : '';

  const [email, setEmail] = useState(fromState);
  const [editingEmail, setEditingEmail] = useState(!fromState);
  // True only when we know a code is on its way: registration sent one, or
  // this page sent one. Drives the wording, so the page never claims a send
  // that did not happen.
  const [codeSent, setCodeSent] = useState(Boolean(fromState) && !autoSend);
  const [sending, setSending] = useState(false);
  const [otp, setOtp] = useState('');
  const [errors, setErrors] = useState({});
  const [banner, setBanner] = useState(null);
  const [loading, setLoading] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const otpRef = useRef(null);
  // StrictMode mounts effects twice in development; without this guard the
  // auto-send would fire two codes and burn two of the five allowed per hour.
  const autoSent = useRef(false);

  // Signed in but arrived without state (typed the URL, refreshed the page):
  // fill in and lock their own address once auth has loaded.
  useEffect(() => {
    if (signedInEmail && !email) {
      setEmail(signedInEmail);
      setEditingEmail(false);
    }
  }, [signedInEmail, email]);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const sendCode = async (address) => {
    setBanner(null);
    setSending(true);
    try {
      await api.post('/auth/send-verify-otp', { email: address });
      setCodeSent(true);
      setCooldown(RESEND_COOLDOWN);
      otpRef.current?.focus();
    } catch (err) {
      setBanner({ tone: 'error', text: errorMessage(err, 'Could not send a code') });
    } finally {
      setSending(false);
    }
  };

  // Case 2: arrived from "Verify now". Send once, then let the user type.
  useEffect(() => {
    if (autoSend && fromState && !autoSent.current) {
      autoSent.current = true;
      sendCode(fromState);
    }
    // The ref, not the dependency list, is what makes this run once.
  }, [autoSend, fromState]);

  // Case 1: the code is already in the inbox, so start where the typing is.
  useEffect(() => {
    if (fromState && !autoSend) otpRef.current?.focus();
  }, [fromState, autoSend]);

  const handleVerify = async (e) => {
    e.preventDefault();
    setErrors({});
    setBanner(null);
    setLoading(true);
    try {
      await api.post('/auth/verify-email', { email, otp });
      if (isAuthenticated) {
        // Reload the user so the dashboard banner disappears and the
        // write-guarded actions unlock without a manual refresh.
        await refresh();
        setBanner({ tone: 'success', text: 'Email verified. Taking you back…' });
        setTimeout(() => navigate('/dashboard', { replace: true }), 1000);
      } else {
        setBanner({ tone: 'success', text: 'Email verified. Redirecting you to sign in…' });
        setTimeout(() => navigate('/', { replace: true }), 1200);
      }
    } catch (err) {
      const fields = fieldErrors(err);
      if (fields) setErrors(fields);
      else setBanner({ tone: 'error', text: errorMessage(err, 'Verification failed') });
    } finally {
      setLoading(false);
    }
  };

  // Already verified and signed in: nothing to do here.
  if (isAuthenticated && user?.isAccountVerified) {
    return (
      <Frame title="Email verified" subtitle={<>Your email <b>{user.email}</b> is already verified.</>}>
        <Link to="/dashboard" className="block">
          <Button className="w-full">Go to your feed</Button>
        </Link>
      </Frame>
    );
  }

  let subtitle;
  if (sending) subtitle = <>Sending a code to <b>{email}</b>…</>;
  else if (codeSent) {
    subtitle = (
      <>
        We sent a 6-digit code to <b>{email}</b>. It expires in 10 minutes.
      </>
    );
  } else if (email && !editingEmail) subtitle = <>We&apos;ll send a 6-digit code to <b>{email}</b>.</>;
  else subtitle = <>Enter your email and we&apos;ll send you a 6-digit code.</>;

  const emailLocked = Boolean(signedInEmail) || !editingEmail;

  return (
    <Frame title="Verify your email" subtitle={subtitle}>
      {banner && (
        <Banner tone={banner.tone} onDismiss={() => setBanner(null)}>
          {banner.text}
        </Banner>
      )}

      <form onSubmit={handleVerify} className="flex flex-col gap-4" noValidate>
        {emailLocked ? (
          // The address is known: show it, don't ask for it. Only a signed-out
          // visitor (fresh from registration) may correct a typo.
          !signedInEmail && (
            <button
              type="button"
              onClick={() => setEditingEmail(true)}
              className="cursor-pointer self-center text-xs underline"
              style={{ color: 'var(--text-muted)' }}
            >
              Not your email? Change it
            </button>
          )
        ) : (
          <Field
            id="input-verify-email"
            label="Email address"
            type="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              setCodeSent(false);
            }}
            error={errors.email}
            autoComplete="email"
            required
          />
        )}

        <div>
          <label className="gl-label" htmlFor="input-otp">
            Verification code
          </label>
          <input
            ref={otpRef}
            id="input-otp"
            className="gl-input text-center"
            style={{ letterSpacing: '0.6em', fontSize: '1.35rem', fontWeight: 600 }}
            type="text"
            inputMode="numeric"
            // Six boxes look nicer but break paste-from-email, which is how
            // most people actually enter these.
            autoComplete="one-time-code"
            maxLength={6}
            value={otp}
            onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
            aria-invalid={errors.otp ? 'true' : undefined}
            required
          />
          {errors.otp && (
            <p className="mt-1.5 text-xs" style={{ color: 'var(--danger)' }}>
              {errors.otp}
            </p>
          )}
        </div>

        <Button type="submit" loading={loading} disabled={otp.length !== 6 || !email} className="mt-2 w-full">
          Verify email
        </Button>
      </form>

      <div className="mt-6 flex flex-col items-center gap-3 text-sm">
        <div className="flex w-full items-center justify-between gap-3">
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
            {codeSent ? 'No email? Check your spam folder.' : ' '}
          </span>
          <button
            type="button"
            onClick={() => sendCode(email)}
            disabled={cooldown > 0 || !email || sending}
            className="cursor-pointer transition-opacity disabled:cursor-not-allowed disabled:opacity-50"
            style={{ color: 'var(--accent)' }}
          >
            {cooldown > 0 ? `Resend code in ${cooldown}s` : codeSent ? 'Resend code' : 'Send code'}
          </button>
        </div>

        {isAuthenticated ? (
          <>
            <p className="text-center text-xs" style={{ color: 'var(--text-muted)' }}>
              You can skip for now and read everything. Posting, commenting and messaging wait until you verify.
            </p>
            <Link to="/dashboard" className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Skip for now
            </Link>
          </>
        ) : (
          <Link to="/" className="text-xs" style={{ color: 'var(--text-muted)' }}>
            Back to sign in
          </Link>
        )}
      </div>
    </Frame>
  );
}

function Frame({ title, subtitle, children }) {
  return (
    <div className="flex min-h-screen w-full items-center justify-center px-4 py-10">
      <div className="glass-strong w-full max-w-[440px] p-8 sm:p-10 animate-fade-in-up">
        <div className="mb-8 text-center">
          <div
            className="mb-5 inline-flex h-14 w-14 items-center justify-center rounded-2xl"
            style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
            aria-hidden="true"
          >
            <Icon name="mail" size={26} />
          </div>
          <h1 className="text-2xl font-bold sm:text-3xl">{title}</h1>
          <p className="mt-2 text-sm" style={{ color: 'var(--text-dim)' }}>
            {subtitle}
          </p>
        </div>
        {children}
      </div>
    </div>
  );
}
