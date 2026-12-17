import { describe, expect, it, vi, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { auth, USER } from './mocks.js';

vi.mock('../lib/api', async () => (await import('./mocks.js')).apiModule());
vi.mock('../context/AuthContext', async () => (await import('./mocks.js')).authModule());
vi.mock('../components/YourData', () => ({ default: () => null }));
vi.mock('../components/Sessions', () => ({ default: () => null }));
vi.mock('../components/BlockedUsers', () => ({ default: () => null }));

const { default: Settings } = await import('../components/Settings.jsx');
const { default: PostComposer } = await import('../components/PostComposer.jsx');

beforeEach(() => {
  auth.user = { ...USER, deletionMethod: 'password' };
});

describe('delete account panel', () => {
  it('returns focus to "Delete account" after Cancel', async () => {
    render(
      <MemoryRouter initialEntries={['/settings/data']}>
        <Routes><Route path="/settings/:section" element={<Settings />} /></Routes>
      </MemoryRouter>
    );
    const opener = await screen.findByRole('button', { name: 'Delete account' });
    await userEvent.click(opener);
    expect(document.activeElement.id).toBe('confirm-delete');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Delete account' }));
  });
});

describe('composer verify notice', () => {
  const renderComposer = (props) =>
    render(
      <MemoryRouter>
        <PostComposer startOpen {...props} />
      </MemoryRouter>
    );

  it('shows its own verify banner by default for unverified users', () => {
    auth.user = { ...USER, isAccountVerified: false };
    renderComposer();
    expect(screen.getByText(/verify your email before you post/i)).toBeTruthy();
  });

  it('leaves it to the page when verifyNotice is off (the feed), so banners do not stack', () => {
    auth.user = { ...USER, isAccountVerified: false };
    renderComposer({ verifyNotice: false });
    expect(screen.queryByText(/verify your email before you post/i)).toBeNull();
  });

  it('keeps the title optional', () => {
    renderComposer();
    expect(screen.queryByRole('textbox', { name: /title/i })).toBeNull();
    expect(screen.getByRole('button', { name: /add a title/i })).toBeTruthy();
  });
});

describe('composer drafts and discarding', () => {
  const page = () =>
    render(
      <MemoryRouter>
        <PostComposer variant="page" onCancel={() => {}} />
      </MemoryRouter>
    );

  it('saves what was typed even when you leave within the autosave delay', async () => {
    const { unmount } = page();
    await userEvent.type(screen.getByRole('textbox', { name: 'Post' }), 'last words');
    unmount(); // straight away, before the 300 ms debounce
    const saved = JSON.parse(sessionStorage.getItem('chattrix:draft:u1'));
    expect(saved.content).toBe('last words');
  });

  it('restores a draft with the caret after the text', () => {
    sessionStorage.setItem('chattrix:draft:u1', JSON.stringify({ title: '', content: 'saved text' }));
    page();
    const box = screen.getByRole('textbox', { name: 'Post' });
    expect(box.value).toBe('saved text');
    expect(box.selectionStart).toBe('saved text'.length);
  });

  it('puts "Keep editing" where Cancel was, so a double tap keeps the draft', async () => {
    page();
    await userEvent.type(screen.getByRole('textbox', { name: 'Post' }), 'hello');
    const barButtons = () => [...document.querySelectorAll('form button')].filter((b) => /^(Post|Cancel|Discard|Keep editing)$/.test(b.textContent.trim()));
    const cancelIndex = barButtons().findIndex((b) => b.textContent.trim() === 'Cancel');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(barButtons()[cancelIndex].textContent.trim()).toBe('Keep editing');
    await userEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    expect(screen.getByRole('textbox', { name: 'Post' }).value).toBe('hello');
  });

  it('discarding clears the saved draft for good', async () => {
    const { unmount } = page();
    await userEvent.type(screen.getByRole('textbox', { name: 'Post' }), 'bye');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await userEvent.click(screen.getByRole('button', { name: 'Discard' }));
    unmount();
    expect(sessionStorage.getItem('chattrix:draft:u1')).toBeNull();
  });
});

describe('inline composer focus', () => {
  it('returns focus to the prompt after posting', async () => {
    render(
      <MemoryRouter>
        <PostComposer />
      </MemoryRouter>
    );
    await userEvent.click(screen.getByRole('button', { name: /what’s on your mind/i }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Post' }), 'hello');
    await userEvent.click(screen.getByRole('button', { name: 'Post' }));
    const prompt = await screen.findByRole('button', { name: /what’s on your mind/i });
    expect(document.activeElement).toBe(prompt);
  });
});

describe('search boxes', () => {
  it('hide the browser’s own clear button so only one × shows', () => {
    const css = fs.readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf8');
    expect(css).toMatch(/input\[type='search'\]::-webkit-search-cancel-button[\s\S]*?display:\s*none/);
  });
});
