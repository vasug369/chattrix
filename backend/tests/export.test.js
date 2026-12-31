import { describe, it, expect } from 'vitest';
import { anonAgent, createPost, createUser } from './helpers.js';

describe('GET /api/v2/me/export', () => {
  it("returns the user's own account, posts, comments and sent messages", async () => {
    const alice = await createUser({ name: 'Alice Export' });
    const bob = await createUser({ name: 'Bob Export' });

    const post = await createPost(alice.agent, { title: 'Alice post title', content: 'alice body' });
    const bobPost = await createPost(bob.agent, { title: 'Bob post title', content: 'bob body' });
    await alice.agent.post(`/api/post/${bobPost._id}/comment`).send({ content: 'alice comment' }).expect(201);
    await bob.agent.post(`/api/post/${post._id}/comment`).send({ content: 'bob comment' }).expect(201);
    await alice.agent.post(`/api/messages/send/${bob.id}`).send({ message: 'hi bob' }).expect(201);
    await bob.agent.post(`/api/messages/send/${alice.id}`).send({ message: 'hi alice' }).expect(201);

    const res = await alice.agent.get('/api/v2/me/export').expect(200);
    expect(res.headers['content-disposition']).toMatch(/attachment; filename="chattrix-export-\d{4}-\d{2}-\d{2}\.json"/);
    expect(res.headers['cache-control']).toBe('no-store');
    const d = res.body.data;

    expect(d.account).toMatchObject({ id: alice.id, name: 'Alice Export', email: alice.payload.email });
    expect(d.posts.map((p) => p.title)).toEqual(['Alice post title']);
    expect(d.posts[0].commentCount).toBe(1);
    expect(d.comments.map((c) => c.content)).toEqual(['alice comment']);
    expect(d.messagesSent).toHaveLength(1);
    expect(d.messagesSent[0]).toMatchObject({ message: 'hi bob', to: { id: bob.id, name: 'Bob Export' } });

    // Nobody else's content, and no secrets.
    const text = JSON.stringify(d);
    expect(text).not.toContain('bob body');
    expect(text).not.toContain('bob comment');
    expect(text).not.toContain('hi alice');
    for (const secret of ['password', 'verifyOtp', 'resetOtp', 'tokenVersion', 'googleId']) {
      expect(text).not.toContain(secret);
    }
  });

  it('includes follows and blocks by name', async () => {
    const alice = await createUser();
    const carol = await createUser({ name: 'Carol Follow' });
    const dave = await createUser({ name: 'Dave Block' });
    await alice.agent.put(`/api/user/${carol.id}/follow`).expect(200);
    await alice.agent.put(`/api/user/${dave.id}/block`).expect(200);

    const d = (await alice.agent.get('/api/v2/me/export').expect(200)).body.data;
    expect(d.following).toEqual([{ id: carol.id, name: 'Carol Follow' }]);
    expect(d.blocked).toEqual([{ id: dave.id, name: 'Dave Block' }]);
  });

  it('works for an unverified account: export is never gated', async () => {
    const { agent } = await createUser({ verified: false });
    await agent.get('/api/v2/me/export').expect(200);
  });

  it('rejects an unsupported format with 422', async () => {
    const { agent } = await createUser();
    const res = await agent.get('/api/v2/me/export?format=xml').expect(422);
    expect(res.body.fields ?? res.body.details?.fields ?? res.body).toBeTruthy();
  });

  it('rejects unknown query parameters with 422', async () => {
    const { agent } = await createUser();
    await agent.get('/api/v2/me/export?userId=someone').expect(422);
  });

  it('requires a session', async () => {
    await anonAgent().get('/api/v2/me/export').expect(401);
  });
});
