import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import NotificationBell from './NotificationBell';
import { Avatar } from './ui/Glass';
import Icon from './ui/Icon';
import { sectionFor } from '../lib/navSections';

/**
 * The same five destinations on every screen size. There is no "Post" item:
 * writing starts from the "What's on your mind?" composer at the top of the
 * feed (and on each community page), which expands inline on wide screens
 * and opens the full-screen composer on phones.
 */
const LINKS = [
  { to: '/dashboard', label: 'Feed', icon: 'home' },
  { to: '/communities', label: 'Communities', icon: 'people' },
  { to: '/search', label: 'Search', icon: 'search' },
  { to: '/messages', label: 'Messages', icon: 'chat' },
  { to: '/profile', label: 'Profile', icon: 'user' },
];


function Logo() {
  return (
    <Link to="/dashboard" className="flex shrink-0 items-center gap-2.5" aria-label="Chattrix, go to your feed">
      <img src="/favicon.svg" alt="" width="32" height="32" className="h-8 w-8" aria-hidden="true" />
      <span className="text-lg font-bold tracking-tight gl-gradient-text">Chattrix</span>
    </Link>
  );
}

/**
 * Avatar button with the account menu. Account actions only: Profile is
 * already in the main navigation, so the menu doesn't repeat it.
 */
function AccountMenu({ user, onLogout, active }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const location = useLocation();

  const items = () => [...(menuRef.current?.querySelectorAll('[role="menuitem"]') ?? [])];
  const close = (refocus) => {
    setOpen(false);
    if (refocus) triggerRef.current?.focus();
  };

  // Menu keyboard behaviour (WAI-ARIA menu button): focus the first item on
  // open, arrows/Home/End move, Escape closes back to the button, Tab leaves.
  useEffect(() => {
    if (open) items()[0]?.focus();
  }, [open]);
  const onMenuKey = (e) => {
    const list = items();
    const i = list.indexOf(document.activeElement);
    const go = (n) => {
      e.preventDefault();
      list[(n + list.length) % list.length]?.focus();
    };
    if (e.key === 'ArrowDown') go(i + 1);
    else if (e.key === 'ArrowUp') go(i - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(list.length - 1);
    else if (e.key === 'Tab') close(false);
  };

  useEffect(() => setOpen(false), [location.pathname]);

  useEffect(() => {
    if (!open) return undefined;
    const onPointer = (e) => !ref.current?.contains(e.target) && setOpen(false);
    const onKey = (e) => e.key === 'Escape' && close(true);
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const item =
    'flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm transition-colors hover:bg-[var(--surface-hover)]';

  return (
    <div className="relative" ref={ref}>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && !open) {
            e.preventDefault();
            setOpen(true);
          }
        }}
        aria-label="Account menu"
        aria-haspopup="menu"
        aria-expanded={open}
        className="touch-target flex cursor-pointer items-center justify-center rounded-full"
        // Settings and Admin live in this menu: ring the avatar while on them.
        style={active ? { boxShadow: '0 0 0 2px var(--canvas), 0 0 0 4px var(--accent)' } : undefined}
        title={active ? 'You are in your account settings' : undefined}
      >
        <Avatar src={user?.pic} name={user?.name} size={38} />
      </button>
      {open && (
        <div role="menu" ref={menuRef} aria-label="Account" onKeyDown={onMenuKey} className="glass-panel absolute right-0 top-full z-50 mt-2 w-60 p-2 animate-scale-in" style={{ transformOrigin: 'top right' }}>
          <div className="px-3 pb-2 pt-1">
            <p className="truncate text-sm font-semibold">{user?.name}</p>
            <p className="truncate text-xs" style={{ color: 'var(--text-muted)' }}>{user?.email}</p>
          </div>
          <div className="my-1 h-px" style={{ background: 'var(--glass-border)' }} />
          <Link role="menuitem" to="/settings" className={item}><Icon name="settings" size={16} />Settings</Link>
          <Link role="menuitem" to="/settings/privacy" className={item}><Icon name="shield" size={16} />Privacy &amp; safety</Link>
          <Link role="menuitem" to="/settings/data" className={item}><Icon name="download" size={16} />Your data &amp; account</Link>
          {user?.role === 'admin' && (
            <Link role="menuitem" to="/admin" className={item}><Icon name="flag" size={16} />Admin</Link>
          )}
          <div className="my-1 h-px" style={{ background: 'var(--glass-border)' }} />
          <button role="menuitem" type="button" onClick={onLogout} className={item}>
            <Icon name="logout" size={16} />Sign out
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * Shared chrome for signed-in pages: a top bar everywhere, plus a bottom tab
 * bar under 768px where the top bar keeps only the logo and quick actions.
 */
export default function NavBar() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const current = sectionFor(pathname, search, user?.id);
  // Someone else's profile: keep the section they were opened from lit.
  const lastSection = useRef('/dashboard');
  useEffect(() => {
    if (current) lastSection.current = current;
  }, [current]);
  const active = current ?? (pathname.startsWith('/profile/') ? lastSection.current : null);
  const inAccount = pathname.startsWith('/settings') || pathname.startsWith('/admin');

  const handleLogout = async () => {
    await logout();
    navigate('/');
  };

  const hideTabs = pathname === '/create-post';

  const linkClass = (isActive) =>
    [
      'flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium transition-colors duration-150',
      isActive
        ? 'bg-[var(--accent-soft)] text-[var(--accent-fg)]'
        : 'text-[var(--text-dim)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]',
    ].join(' ');

  return (
    <>
      <header
        className="sticky top-0 z-40"
        style={{ background: 'rgba(255,255,255,0.94)', borderBottom: '1px solid var(--glass-border)', backdropFilter: 'blur(12px)', WebkitBackdropFilter: 'blur(12px)' }}
      >
        <nav aria-label="Main" className="mx-auto flex h-16 max-w-6xl items-center gap-3 px-4">
          <Logo />

          <div className="hidden flex-1 items-center justify-center gap-1 md:flex">
            {LINKS.map((l) => (
              <Link key={l.to} to={l.to} className={linkClass(active === l.to)} aria-current={active === l.to ? 'page' : undefined}>
                <Icon name={l.icon} size={17} />
                {l.label}
              </Link>
            ))}
          </div>

          <div className="ml-auto flex items-center gap-2">
            <NotificationBell />
            <AccountMenu user={user} onLogout={handleLogout} active={inAccount} />
          </div>
        </nav>
      </header>

      {/* Hidden while writing a post: the composer's own Post/Cancel bar
          sits at the bottom of the screen instead. */}
      {!hideTabs && (
      <nav aria-label="Tabs" className="tabbar md:hidden">
        {LINKS.map((t) => (
          <Link key={t.to} to={t.to} aria-current={active === t.to ? 'page' : undefined}>
            <Icon name={t.icon} size={22} />
            {t.label}
          </Link>
        ))}
      </nav>
      )}
    </>
  );
}
