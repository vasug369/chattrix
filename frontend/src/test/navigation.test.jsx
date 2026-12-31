import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { auth, USER } from './mocks.js';

vi.mock('../lib/api', async () => (await import('./mocks.js')).apiModule());
vi.mock('../context/AuthContext', async () => (await import('./mocks.js')).authModule());
vi.mock('../components/NotificationBell', () => ({ default: () => null }));

const { default: NavBar } = await import('../components/NavBar.jsx');

const renderAt = (path) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <NavBar />
    </MemoryRouter>
  );

beforeEach(() => {
  auth.user = USER;
});

describe('main navigation', () => {
  it('has the same five destinations on desktop and phone, and no Post item', () => {
    renderAt('/dashboard');
    const main = screen.getByRole('navigation', { name: 'Main' });
    const tabs = screen.getByRole('navigation', { name: 'Tabs' });
    const names = (nav) => within(nav).getAllByRole('link').map((a) => a.getAttribute('href'));
    const expected = ['/dashboard', '/communities', '/search', '/messages', '/profile'];
    expect(names(main)).toEqual(expect.arrayContaining(expected));
    expect(names(tabs)).toEqual(expected);
    expect(screen.queryByRole('link', { name: /^post$/i })).toBeNull();
    expect(document.querySelector('a[href="/create-post"]')).toBeNull();
  });

  it('calls it "Communities" on phones too, and keeps it lit inside a community', () => {
    renderAt('/c/robotics/members');
    const tabs = screen.getByRole('navigation', { name: 'Tabs' });
    const current = within(tabs).getByRole('link', { current: 'page' });
    expect(current.textContent).toBe('Communities');
    expect(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { current: 'page' }).textContent).toBe('Communities');
    expect(screen.queryByText('Groups')).toBeNull();
  });

  it('keeps the section you came from lit on someone else’s profile', async () => {
    function GoToProfile() {
      const navigate = useNavigate();
      return <button type="button" onClick={() => navigate('/profile/someone')}>open profile</button>;
    }
    render(
      <MemoryRouter initialEntries={['/search']}>
        <NavBar />
        <GoToProfile />
      </MemoryRouter>
    );
    const lit = () => within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { current: 'page' }).textContent;
    expect(lit()).toBe('Search');
    await userEvent.click(screen.getByRole('button', { name: 'open profile' }));
    expect(lit()).toBe('Search');
  });

  it('hides the tab bar while the full-screen composer is open', () => {
    renderAt('/create-post');
    expect(screen.queryByRole('navigation', { name: 'Tabs' })).toBeNull();
  });
});

describe('account menu', () => {
  it('holds account actions only, without repeating Profile', async () => {
    renderAt('/dashboard');
    await userEvent.click(screen.getByRole('button', { name: 'Account menu' }));
    const items = screen.getAllByRole('menuitem').map((i) => i.textContent.trim());
    expect(items).toEqual(['Settings', 'Privacy & safety', 'Your data & account', 'Sign out']);
    expect(screen.queryByText('Your profile')).toBeNull();
  });

  it('shows Admin to admins', async () => {
    auth.user = { ...USER, role: 'admin' };
    renderAt('/dashboard');
    await userEvent.click(screen.getByRole('button', { name: 'Account menu' }));
    expect(screen.getByRole('menuitem', { name: 'Admin' })).toBeTruthy();
  });

  it('closes on Escape and returns focus to the button', async () => {
    renderAt('/dashboard');
    await userEvent.click(screen.getByRole('button', { name: 'Account menu' }));
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Account menu' }));
  });

  it('works from the keyboard: opens on the first item, arrows move, wraps around', async () => {
    renderAt('/dashboard');
    screen.getByRole('button', { name: 'Account menu' }).focus();
    await userEvent.keyboard('{Enter}');
    const label = () => document.activeElement.textContent.trim();
    expect(label()).toBe('Settings');
    await userEvent.keyboard('{ArrowDown}');
    expect(label()).toBe('Privacy & safety');
    await userEvent.keyboard('{End}');
    expect(label()).toBe('Sign out');
    await userEvent.keyboard('{ArrowDown}');
    expect(label()).toBe('Settings');
    await userEvent.keyboard('{ArrowUp}');
    expect(label()).toBe('Sign out');
  });
});
