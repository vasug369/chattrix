import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import api, { errorMessage, fieldErrors } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { Banner, Button, Field } from './ui/Glass';
import Footer from './ui/Footer';
import GoogleSignInButton, { googleSignInAvailable } from './GoogleSignInButton';

const EMPTY = { name: '', email: '', password: '', confirmPassword: '' };

/* Figma 02 hero tags: the three things that set Chattrix apart. */
const TAGS = [
  { label: 'Chronological feed', tone: 'accent' },
  { label: 'Real-time DMs', tone: 'accent' },
  { label: 'No ads, ever', tone: 'success' },
];

export default function Login() {
  const [mode, setMode] = useState('signin');
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [banner, setBanner] = useState(null);
  const [loading, setLoading] = useState(false);
  // Sign-up only: 18+ and Terms/Privacy confirmation. The server records it
  // with the document versions it was given, so the versions come from it too.
  const [agreed, setAgreed] = useState(false);
  // { minAge, terms, privacy, registrationOpen } from GET /legal; null until
  // loaded (or if it fails, in which case the server still enforces it).
  const [legal, setLegal] = useState(null);
  const loadLegal = () =>
    api
      .get('/legal')
      .then(({ data }) => setLegal(data.data))
      .catch(() => {});
  useEffect(() => {
    loadLegal();
  }, []);
  const minAge = legal?.minAge ?? 18;
  const signupsClosed = legal ? !legal.registrationOpen : false;
  const consent = () => ({
    ageConfirmed: true,
    termsVersion: legal?.terms?.version ?? '',
    privacyVersion: legal?.privacy?.version ?? '',
  });

  /** Turn the server's consent/sign-up refusals into a clear next step. */
  const consentProblem = (err) => {
    const code = err?.response?.data?.details?.code;
    if (code === 'REGISTRATION_CLOSED') {
      setLegal((l) => (l ? { ...l, registrationOpen: false } : l));
      return 'New sign-ups aren’t open yet. If you already have an account, sign in with it.';
    }
    if (code === 'CONSENT_REQUIRED') {
      setMode('signup');
      return `No Chattrix account uses that Google address yet. To create one, confirm you’re ${minAge} or older and accept the Terms and Privacy Policy below, then continue with Google again.`;
    }
    if (code === 'CONSENT_OUTDATED') {
      setAgreed(false);
      loadLegal();
      return 'Our Terms or Privacy Policy changed while this page was open. Please read and accept the current versions.';
    }
    return null;
  };

  const navigate = useNavigate();
  const location = useLocation();
  const { login, loginWithGoogle, isAuthenticated, isLoading, likelySignedIn } = useAuth();

  // Where to go after signing in. A saved "from" inside Settings › Your data
  // is dropped: after deleting an account, the next sign-in used to land
  // straight back on the delete page.
  const savedFrom = location.state?.from;
  const destination = savedFrom && !String(savedFrom).startsWith('/settings/data') ? savedFrom : '/dashboard';
  // A one-time message left by the previous screen (e.g. account deleted).
  const [notice] = useState(() => {
    const n = sessionStorage.getItem('chattrix:notice');
    if (n) sessionStorage.removeItem('chattrix:notice');
    return n;
  });

  // Set while a brand-new account is being signed in, so the redirect below
  // doesn't race the hand-off to the verify-email screen.
  const registering = useRef(false);
  const formRef = useRef(null);
  const focusFirstError = () =>
    requestAnimationFrame(() => formRef.current?.querySelector('[aria-invalid="true"]')?.focus());

  // Someone who is already signed in has no business on the login screen.
  useEffect(() => {
    if (isAuthenticated && !registering.current) navigate(destination, { replace: true });
  }, [isAuthenticated, navigate, destination]);

  /**
   * Google hands us a credential; the server turns it into one of our sessions.
   *
   * Ignores `mode` on purpose. Sign in and sign up are the same action here —
   * the server creates the account if the address is new — so bouncing someone
   * to the other tab to click an identical button would be pointless.
   */
  const handleGoogleCredential = async (credential) => {
    setErrors({});
    setBanner(null);
    setLoading(true);
    try {
      // Consent goes along only if it was given; an existing account never
      // needs it, and a new one is refused without it (handled below).
      await loginWithGoogle(credential, mode === 'signup' && agreed && !signupsClosed ? consent() : undefined);
      navigate(destination, { replace: true });
    } catch (err) {
      setBanner({ tone: 'error', text: consentProblem(err) ?? errorMessage(err, 'Google sign-in failed') });
    } finally {
      setLoading(false);
    }
  };

  const set = (key) => (e) => {
    setForm((f) => ({ ...f, [key]: e.target.value }));
    setErrors((prev) => (prev[key] ? { ...prev, [key]: undefined } : prev));
  };

  const switchMode = () => {
    setMode((m) => (m === 'signin' ? 'signup' : 'signin'));
    setErrors({});
    setBanner(null);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrors({});
    setBanner(null);

    if (mode === 'signup') {
      const next = {};
      if (form.password !== form.confirmPassword) next.confirmPassword = 'Passwords do not match';
      if (!agreed) next.agreed = `Please confirm you’re ${minAge} or older and accept the Terms and Privacy Policy`;
      if (Object.keys(next).length) {
        setErrors(next);
        focusFirstError();
        return;
      }
    }

    setLoading(true);
    try {
      if (mode === 'signin') {
        await login({ email: form.email, password: form.password });
        navigate(destination, { replace: true });
      } else {
        await api.post('/auth/register', {
          name: form.name,
          email: form.email,
          password: form.password,
          ...consent(),
        });
        // Sign the new account in straight away (same credentials), then hand
        // over to the screen that takes the verification code. Before, a new
        // user verified and was then asked to sign in all over again.
        registering.current = true;
        try {
          await login({ email: form.email, password: form.password });
        } catch {
          // Signing in can fail here (e.g. rate limits); verifying still works
          // signed out, as before.
        }
        navigate('/verify-email', { state: { email: form.email } });
      }
    } catch (err) {
      // Surface per-field messages from the server's Zod errors inline, so the
      // user sees "Password must contain a number" under the password box.
      registering.current = false;
      const problem = consentProblem(err);
      const fields = problem ? null : fieldErrors(err);
      if (problem) setBanner({ tone: 'error', text: problem });
      else if (fields) {
        setErrors(fields);
        focusFirstError();
      } else setBanner({ tone: 'error', text: errorMessage(err, 'Something went wrong') });
    } finally {
      setLoading(false);
    }
  };

  // Only a visitor we have reason to believe is already signed in should wait
  // here. For everyone else — every first-time visitor included — the form
  // needs no answer from /user/me to be useful, and blocking on it meant
  // staring at a spinner for the length of a cold start (~10s on Render's free
  // tier) before a request that was always going to 401 came back.
  //
  // Rendering the form unconditionally instead would flash a login screen at
  // returning users mid-redirect, which reads as "you were signed out".
  if (isLoading && likelySignedIn) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="gl-spinner" style={{ width: 32, height: 32 }} />
      </div>
    );
  }

  const isSignup = mode === 'signup';

  return (
    <div className="flex min-h-screen w-full flex-col px-4 pt-8 sm:pt-12">
      <div className="mx-auto grid w-full max-w-6xl flex-1 items-center gap-8 lg:grid-cols-[1fr_440px] lg:gap-16">
        <section aria-label="About Chattrix" className="animate-fade-in">
          <div className="mb-6 flex items-center gap-3 lg:mb-8">
            <img src="/favicon.svg" alt="" width="40" height="40" className="h-10 w-10" aria-hidden="true" />
            <span className="text-2xl font-bold tracking-tight gl-gradient-text">Chattrix</span>
          </div>
          <h1 className="text-4xl font-bold leading-[1.02] tracking-[-0.04em] sm:text-5xl lg:text-6xl xl:text-7xl">
            Your people.
            <br />
            In order.
          </h1>
          <p className="mt-4 max-w-xl text-[15px] leading-relaxed lg:mt-6 lg:text-lg" style={{ color: 'var(--text-dim)' }}>
            A chronological feed of the people you follow, and real-time messages with them. No algorithm
            deciding what you see. No ads, ever.
          </p>
          <p className="mt-2 max-w-xl text-sm font-medium" style={{ color: 'var(--text)' }}>
            For friend circles, clubs and campus groups.
          </p>
          <ul className="mt-5 flex flex-wrap gap-2">
            {TAGS.map((t) => (
              <li key={t.label} className={`gl-pill gl-pill--${t.tone}`}>{t.label}</li>
            ))}
          </ul>
        </section>

        <div className="glass-strong w-full p-6 sm:p-9 animate-fade-in-up" style={{ boxShadow: 'var(--shadow-lifted)' }}>
          <div className="mb-6">
            <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
              {isSignup ? 'Create your account' : 'Welcome back'}
            </h2>
            <p className="mt-1.5 text-sm" style={{ color: 'var(--text-dim)' }}>
              {isSignup ? 'Free forever. Messaging is never paywalled.' : 'Sign in to see what your people have been up to.'}
            </p>
          </div>

          {notice && !banner && <Banner tone="success">{notice}</Banner>}
          {banner && (
            <Banner tone={banner.tone} onDismiss={() => setBanner(null)}>
              {banner.text}
            </Banner>
          )}

          {isSignup && signupsClosed ? (
            <div id="signups-closed" className="flex flex-col gap-3 text-sm" style={{ color: 'var(--text-dim)' }}>
              <Banner tone="info">New sign-ups open soon.</Banner>
              <p>
                We’re finishing our <Link to="/terms" className="gl-link">Terms of Service</Link> and{' '}
                <Link to="/privacy" className="gl-link">Privacy Policy</Link>. Accounts open once they’re
                published, for people {minAge} and older.
              </p>
              <p>Already have an account? Sign in as usual.</p>
            </div>
          ) : (
          <form ref={formRef} onSubmit={handleSubmit} className="flex flex-col gap-4 stagger-children" noValidate>
            {isSignup && (
              <Field
                id="input-name"
                label="Full name"
                type="text"
                placeholder="Your name"
                value={form.name}
                onChange={set('name')}
                error={errors.name}
                autoComplete="name"
                required
                className="animate-fade-in-up"
              />
            )}

            <Field
              id="input-email"
              label="Email address"
              type="email"
              placeholder="you@example.com"
              value={form.email}
              onChange={set('email')}
              error={errors.email}
              autoComplete="email"
              required
              className="animate-fade-in-up"
            />

            <Field
              id="input-password"
              label="Password"
              type="password"
              placeholder="••••••••"
              value={form.password}
              onChange={set('password')}
              error={errors.password}
              autoComplete={isSignup ? 'new-password' : 'current-password'}
              required
              className="animate-fade-in-up"
            />

            {isSignup && (
              <>
                <Field
                  id="input-confirm-password"
                  label="Confirm password"
                  type="password"
                  placeholder="••••••••"
                  value={form.confirmPassword}
                  onChange={set('confirmPassword')}
                  error={errors.confirmPassword}
                  autoComplete="new-password"
                  required
                  className="animate-fade-in-up"
                />
                <p className="-mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                  At least 8 characters, with an uppercase letter, a lowercase letter and a number.
                </p>
                <div>
                  <label htmlFor="input-agree" className="flex cursor-pointer items-start gap-2.5 text-sm" style={{ color: 'var(--text-dim)' }}>
                    <input
                      id="input-agree"
                      type="checkbox"
                      className="gl-check mt-0.5"
                      checked={agreed}
                      onChange={(e) => {
                        setAgreed(e.target.checked);
                        setErrors((prev) => ({ ...prev, agreed: undefined }));
                      }}
                      aria-invalid={errors.agreed ? 'true' : undefined}
                      aria-describedby={errors.agreed ? 'agree-error' : undefined}
                      required
                    />
                    <span>
                      I’m {minAge} or older and agree to the{' '}
                      <Link to="/terms" target="_blank" rel="noopener" className="gl-link">Terms</Link> &amp;{' '}
                      <Link to="/privacy" target="_blank" rel="noopener" className="gl-link">Privacy Policy</Link>
                    </span>
                  </label>
                  {errors.agreed && (
                    <p id="agree-error" className="mt-1.5 text-xs" style={{ color: 'var(--danger)' }}>{errors.agreed}</p>
                  )}
                </div>
              </>
            )}

            {!isSignup && (
              <div className="-mt-1 text-right">
                <Link
                  to="/forgot-password"
                  className="text-xs transition-opacity hover:opacity-80"
                  style={{ color: 'var(--accent)' }}
                >
                  Forgot your password?
                </Link>
              </div>
            )}

            <Button id="btn-submit" type="submit" loading={loading} className="mt-2 w-full">
              {isSignup ? 'Create account' : 'Sign in'}
            </Button>
          </form>
          )}

          {googleSignInAvailable && !(isSignup && signupsClosed) && (
            <>
              <div className="my-6 flex items-center gap-4">
                <div className="h-px flex-1" style={{ background: 'var(--glass-border)' }} />
                <span className="text-xs" style={{ color: 'var(--text-muted)' }}>or</span>
                <div className="h-px flex-1" style={{ background: 'var(--glass-border)' }} />
              </div>

              <GoogleSignInButton
                disabled={loading}
                onCredential={handleGoogleCredential}
                onError={() =>
                  setBanner({ tone: 'error', text: 'Could not load Google sign-in.' })
                }
              />
              {isSignup && (
                <p className="mt-3 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                  New to Chattrix? Tick the box above first: Google sign-up needs the same {minAge}+ confirmation.
                </p>
              )}
            </>
          )}

          {signupsClosed && !isSignup ? (
            // Nothing to switch to while sign-ups are closed: say so here
            // instead of offering a "Sign up" button that leads nowhere.
            <p id="signups-closed-note" className="mt-6 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
              New accounts open soon.
            </p>
          ) : (
            <>
              {/* Only one rule above the mode switch, and only when there are
                  two real alternatives: the Google block brings its own, and
                  the closed sign-up panel has nothing to be "or" to. */}
              {!googleSignInAvailable && !signupsClosed && (
                <div className="my-6 flex items-center gap-4">
                  <div className="h-px flex-1" style={{ background: 'var(--glass-border)' }} />
                  <span className="text-xs" style={{ color: 'var(--text-muted)' }}>or</span>
                  <div className="h-px flex-1" style={{ background: 'var(--glass-border)' }} />
                </div>
              )}

              <Button
                id="btn-toggle-mode"
                type="button"
                variant={isSignup && signupsClosed ? 'primary' : 'ghost'}
                onClick={switchMode}
                className={googleSignInAvailable || signupsClosed ? 'mt-6 w-full' : 'w-full'}
              >
                {isSignup ? (signupsClosed ? 'Sign in' : 'Already have an account? Sign in') : "Don't have an account? Sign up"}
              </Button>
            </>
          )}
        </div>
      </div>

      <Footer />
    </div>
  );
}
