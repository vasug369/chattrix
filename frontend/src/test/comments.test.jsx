import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { api, routes, USER } from './mocks.js';

vi.mock('../lib/api', async () => (await import('./mocks.js')).apiModule());

const { default: PostCard } = await import('../components/PostCard.jsx');

const POST = {
  _id: 'p1',
  title: '',
  content: 'Robot parts',
  author: { _id: 'a1', name: 'Rohan Mehta' },
  createdAt: '2026-12-14T10:00:00Z',
  likes: ['r1', 'u1'],
  comments: [
    { _id: 'c1', author: 'r1', name: 'Rohan Mehta', content: 'loved it', likes: ['k1'], parent: null, createdAt: '2026-12-14T10:01:00Z' },
    { _id: 'c2', author: 'k1', name: 'Kabir Singh', content: 'same here', likes: [], parent: 'c1', createdAt: '2026-12-14T10:02:00Z' },
  ],
};

function Harness() {
  const [post, setPost] = useState(POST);
  return (
    <MemoryRouter>
      <PostCard post={post} currentUserId={USER._id} onChange={setPost} onDelete={() => {}} />
    </MemoryRouter>
  );
}

beforeEach(() => {
  api.post.mockReset();
  api.put.mockReset();
  routes.get = {
    '/post/p1/likes': { success: true, data: [{ _id: 'r1', name: 'Rohan Mehta' }, { _id: 'u1', name: 'Aanya Sharma' }] },
  };
});

const openComments = async (user) => user.click(screen.getByRole('button', { name: /show comments/i }));

describe('comment threads', () => {
  it('shows a reply nested under its comment', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await openComments(user);
    const replies = screen.getByRole('list', { name: 'Replies to Rohan Mehta' });
    expect(within(replies).getByText('same here')).toBeTruthy();
  });

  it('replies to a comment, sending its id, and a reply to a reply goes to the top comment', async () => {
    const user = userEvent.setup();
    api.post.mockResolvedValue({ data: { data: POST } });
    render(<Harness />);
    await openComments(user);

    await user.click(screen.getByRole('button', { name: 'Reply to Kabir Singh' }));
    const box = screen.getByRole('textbox', { name: 'Reply to Kabir Singh' });
    expect(document.activeElement).toBe(box);
    await user.type(box, 'thanks');
    await user.click(screen.getByRole('button', { name: 'Post' }));
    expect(api.post).toHaveBeenCalledWith('/post/p1/comment', { content: 'thanks', parentId: 'c1' });
    expect(screen.getByRole('textbox', { name: 'Write a comment' })).toBeTruthy();
  });

  it('likes a comment optimistically', async () => {
    const user = userEvent.setup();
    api.put.mockResolvedValue({ data: { data: { likes: ['k1', 'u1'] } } });
    render(<Harness />);
    await openComments(user);
    const heart = screen.getByRole('button', { name: 'Like Rohan Mehta’s comment' });
    await user.click(heart);
    expect(api.put).toHaveBeenCalledWith('/post/p1/comments/c1/like');
    expect(screen.getByRole('button', { name: 'Remove like from Rohan Mehta’s comment' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: /see who liked rohan mehta’s comment \(2\)/i })).toBeTruthy();
  });
});

describe('who liked', () => {
  it('opens the list of people who liked the post, and closes on Escape', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'See who liked this post (2)' }));
    const dialog = screen.getByRole('dialog', { name: 'Likes' });
    expect(await within(dialog).findByText('Aanya Sharma')).toBeTruthy();
    expect(within(dialog).getByRole('link', { name: /rohan mehta/i }).getAttribute('href')).toBe('/profile/r1');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
