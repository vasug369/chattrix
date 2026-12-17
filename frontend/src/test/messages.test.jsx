import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { api, auth, routes, USER } from './mocks.js';

vi.mock('../lib/api', async () => (await import('./mocks.js')).apiModule());
vi.mock('../context/AuthContext', async () => (await import('./mocks.js')).authModule());
vi.mock('../context/SocketContext', async () => (await import('./mocks.js')).socketModule());

const { default: Messages } = await import('../components/Messages.jsx');

const KABIR = { _id: 'k1', name: 'Kabir Singh', unreadCount: 0, lastMessage: { text: 'See you', createdAt: '2026-12-14T10:00:00Z', fromMe: false } };
const ROHAN = { _id: 'r1', name: 'Rohan Mehta', unreadCount: 0, lastMessage: { text: 'Kits are on us', createdAt: '2026-12-14T09:00:00Z', fromMe: false } };

beforeEach(() => {
  auth.user = USER;
  routes.get = {
    '/messages/users': { items: [KABIR, ROHAN] },
    '/user/search': ({ params }) => ({
      items: [
        { _id: 'r1', name: 'Rohan Mehta' },
        { _id: 'm1', name: 'Meera Iyer' },
        { _id: 'u1', name: 'Aanya Sharma' },
      ].filter((p) => p.name.toLowerCase().includes(params.q.toLowerCase())),
    }),
    '/messages/m1': { items: [] },
  };
});

const renderInbox = () =>
  render(
    <MemoryRouter initialEntries={['/messages']}>
      <Messages />
    </MemoryRouter>
  );

describe('inbox search', () => {
  it('has no separate "who do you want to message" step', async () => {
    renderInbox();
    await screen.findByText('Kabir Singh');
    expect(screen.queryByPlaceholderText(/who do you want to message/i)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'New message' }));
    expect(document.activeElement).toBe(screen.getByRole('searchbox', { name: /search conversations or find someone/i }));
    expect(screen.queryByPlaceholderText(/who do you want to message/i)).toBeNull();
  });

  it('filters conversations and lists new people from the same box', async () => {
    renderInbox();
    await screen.findByText('Kabir Singh');
    await userEvent.type(screen.getByRole('searchbox'), 'me');
    expect(await screen.findByText('Meera Iyer')).toBeTruthy();
    expect(screen.getByText('Conversations')).toBeTruthy();
    expect(screen.getByText('People')).toBeTruthy();
    // Rohan already has a conversation: listed once, not again under People.
    expect(screen.getAllByText('Rohan Mehta')).toHaveLength(1);
    expect(screen.queryByText('Kabir Singh')).toBeNull();
  });

  it('does not search people for one letter', async () => {
    renderInbox();
    await screen.findByText('Kabir Singh');
    await userEvent.type(screen.getByRole('searchbox'), 'm');
    await new Promise((r) => setTimeout(r, 350));
    expect(api.get.mock.calls.some(([p]) => p === '/user/search')).toBe(false);
  });

  it('opens a new conversation with someone never messaged before', async () => {
    renderInbox();
    await screen.findByText('Kabir Singh');
    await userEvent.type(screen.getByRole('searchbox'), 'meera');
    await userEvent.click(await screen.findByText('Meera Iyer'));
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/messages/m1', expect.anything()));
    expect(await screen.findByText(/no messages yet/i)).toBeTruthy();
    expect(screen.getByRole('searchbox').value).toBe('');
    // Ready to type straight away.
    await waitFor(() => expect(document.activeElement.getAttribute('placeholder')).toMatch(/type a message/i));
  });

  it('never offers yourself', async () => {
    renderInbox();
    await screen.findByText('Kabir Singh');
    await userEvent.type(screen.getByRole('searchbox'), 'aanya');
    await screen.findByText(/no one found/i);
    expect(screen.queryByText('Aanya Sharma')).toBeNull();
  });
});
