/**
 * Ownership line, shown on the public login page and under every signed-in
 * page.
 *
 * The year is computed rather than written down: a hardcoded one silently
 * becomes wrong every January, and a stale copyright notice on a portfolio
 * project reads as an abandoned one.
 */
import { Link } from 'react-router-dom';

export default function Footer({ className = '' }) {
  return (
    <footer className={`mt-10 pb-6 text-center text-xs ${className}`} style={{ color: 'var(--text-muted)' }}>
      <nav aria-label="Legal" className="mb-2 flex justify-center gap-4">
        <Link to="/terms" className="hover:underline">Terms</Link>
        <Link to="/privacy" className="hover:underline">Privacy</Link>
      </nav>
      <p>
        © {new Date().getFullYear()} Chattrix · Built by{' '}
        <span style={{ color: 'var(--text-dim)' }}>Vasu Gupta</span>
      </p>
    </footer>
  );
}
