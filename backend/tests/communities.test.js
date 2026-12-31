import { describe, expect, it } from 'vitest';
import Community from '../src/models/community.model.js';
import Membership from '../src/models/membership.model.js';
import { purgeDueAccounts } from '../src/services/deletionService.js';
import { VALID_PASSWORD, createUser } from './helpers.js';

const make = async (owner, body = {}) =>
  (await owner.agent.post('/api/communities').send({ name: 'Robotics Club', ...body }).expect(201)).body.data;

const post = (user, community, content = 'Hello community') =>
  user.agent.post('/api/post/create').send({ content, community: community._id });

describe('private community metadata', () => {
  it('does not reveal the owner to non-members, but does to members', async () => {
    const owner = await createUser({ name: 'Owner Meta' });
    const outsider = await createUser({ name: 'Outsider Meta' });
    await owner.agent.post('/api/communities').send({ name: 'Quiet Room', visibility: 'private' }).expect(201);
    const seen = await outsider.agent.get('/api/communities/quiet-room').expect(200);
    expect(seen.body.data.createdBy).toBeUndefined();
    expect(JSON.stringify(seen.body)).not.toContain(owner.id);
    const listed = await outsider.agent.get('/api/communities').query({ q: 'quiet' }).expect(200);
    expect(JSON.stringify(listed.body)).not.toContain(owner.id);
    const own = await owner.agent.get('/api/communities/quiet-room').expect(200);
    expect(own.body.data.createdBy).toBeDefined();
  });
});

describe('communities: create and discover', () => {
  it('creates a community with the creator as owner and a readable link', async () => {
    const owner = await createUser();
    const c = await make(owner, { description: 'We build robots' });
    expect(c).toMatchObject({ name: 'Robotics Club', slug: 'robotics-club', memberCount: 1 });
    expect(c.membership).toEqual({ status: 'active', role: 'owner' });
    expect(c.permissions).toMatchObject({ canPost: true, canModerate: true, canManage: true });

    const again = await make(owner);
    expect(again.slug).toBe('robotics-club-2');
  });

  it('makes private communities approval-only', async () => {
    const owner = await createUser();
    const c = await make(owner, { visibility: 'private', joinPolicy: 'open' });
    expect(c.joinPolicy).toBe('approval');
  });

  it('finds communities by name and shows the viewer membership', async () => {
    const owner = await createUser();
    const other = await createUser();
    await make(owner, { name: 'Chess Society' });
    const res = await other.agent.get('/api/communities').query({ q: 'chess' }).expect(200);
    expect(res.body.items).toHaveLength(1);
    expect(res.body.items[0]).toMatchObject({ name: 'Chess Society', membership: null });
  });
});

describe('communities: joining, leaving and requests', () => {
  it('joins an open community at once and can leave it', async () => {
    const owner = await createUser();
    const member = await createUser();
    const c = await make(owner);

    const joined = await member.agent.post(`/api/communities/${c.slug}/join`).expect(200);
    expect(joined.body.data).toMatchObject({ memberCount: 2, membership: { status: 'active', role: 'member' } });

    const left = await member.agent.post(`/api/communities/${c.slug}/leave`).expect(200);
    expect(left.body.data).toMatchObject({ memberCount: 1, membership: null });
  });

  it('owners cannot leave without handing over', async () => {
    const owner = await createUser();
    const c = await make(owner);
    await owner.agent.post(`/api/communities/${c.slug}/leave`).expect(400);
  });

  it('queues requests for approval-only communities; moderators approve or decline', async () => {
    const owner = await createUser();
    const a = await createUser({ name: 'Asker One' });
    const b = await createUser({ name: 'Asker Two' });
    const c = await make(owner, { joinPolicy: 'approval' });

    const pending = await a.agent.post(`/api/communities/${c.slug}/join`).expect(200);
    expect(pending.body.data.membership.status).toBe('pending');
    await b.agent.post(`/api/communities/${c.slug}/join`).expect(200);

    // A pending person can't see the request queue or post.
    await a.agent.get(`/api/communities/${c.slug}/requests`).expect(403);
    await post(a, c).expect(403);

    const queue = await owner.agent.get(`/api/communities/${c.slug}/requests`).expect(200);
    expect(queue.body.items.map((p) => p.name).sort()).toEqual(['Asker One', 'Asker Two']);

    await owner.agent.post(`/api/communities/${c.slug}/requests/${a.id}`).send({ approve: true }).expect(200);
    await owner.agent.post(`/api/communities/${c.slug}/requests/${b.id}`).send({ approve: false }).expect(200);

    expect((await Community.findById(c._id)).memberCount).toBe(2);
    expect(await Membership.exists({ community: c._id, user: b.id })).toBeNull();
    await post(a, c).expect(201);
  });
});

describe('communities: roles and permissions', () => {
  it('lets the owner appoint moderators, who can remove members but not other moderators', async () => {
    const owner = await createUser();
    const mod = await createUser();
    const mod2 = await createUser();
    const member = await createUser();
    const c = await make(owner);
    for (const u of [mod, mod2, member]) await u.agent.post(`/api/communities/${c.slug}/join`).expect(200);

    await member.agent.patch(`/api/communities/${c.slug}/members/${mod.id}/role`).send({ role: 'moderator' }).expect(403);
    await owner.agent.patch(`/api/communities/${c.slug}/members/${mod.id}/role`).send({ role: 'moderator' }).expect(200);
    await owner.agent.patch(`/api/communities/${c.slug}/members/${mod2.id}/role`).send({ role: 'moderator' }).expect(200);

    await mod.agent.delete(`/api/communities/${c.slug}/members/${mod2.id}`).expect(403);
    await mod.agent.delete(`/api/communities/${c.slug}/members/${owner.id}`).expect(403);
    await mod.agent.delete(`/api/communities/${c.slug}/members/${member.id}`).expect(200);
    expect((await Community.findById(c._id)).memberCount).toBe(3);
  });

  it('only the owner edits settings or deletes; moderators can remove posts', async () => {
    const owner = await createUser();
    const mod = await createUser();
    const member = await createUser();
    const c = await make(owner);
    await mod.agent.post(`/api/communities/${c.slug}/join`).expect(200);
    await member.agent.post(`/api/communities/${c.slug}/join`).expect(200);
    await owner.agent.patch(`/api/communities/${c.slug}/members/${mod.id}/role`).send({ role: 'moderator' }).expect(200);

    await mod.agent.patch(`/api/communities/${c.slug}`).send({ description: 'x' }).expect(403);
    const edited = await owner.agent.patch(`/api/communities/${c.slug}`).send({ description: 'Updated' }).expect(200);
    expect(edited.body.data.description).toBe('Updated');

    const p = (await post(member, c).expect(201)).body.data;
    await mod.agent.delete(`/api/post/${p._id}`).expect(200);

    await mod.agent.delete(`/api/communities/${c.slug}`).expect(403);
    await owner.agent.delete(`/api/communities/${c.slug}`).expect(200);
    expect(await Membership.countDocuments({ community: c._id })).toBe(0);
  });

  it('handing over ownership keeps the previous owner as a moderator', async () => {
    const owner = await createUser();
    const heir = await createUser();
    const c = await make(owner);
    await heir.agent.post(`/api/communities/${c.slug}/join`).expect(200);
    await owner.agent.patch(`/api/communities/${c.slug}/members/${heir.id}/role`).send({ role: 'owner' }).expect(200);

    const view = await owner.agent.get(`/api/communities/${c.slug}`).expect(200);
    expect(view.body.data.membership.role).toBe('moderator');
    await owner.agent.post(`/api/communities/${c.slug}/leave`).expect(200);
  });
});

describe('communities: posts and privacy', () => {
  it('only members post; community posts reach members feeds', async () => {
    const owner = await createUser();
    const member = await createUser();
    const outsider = await createUser();
    const c = await make(owner);
    await member.agent.post(`/api/communities/${c.slug}/join`).expect(200);

    await post(outsider, c).expect(403);
    const created = (await post(owner, c, 'Meeting at 5').expect(201)).body.data;
    expect(created.community).toMatchObject({ name: 'Robotics Club', slug: c.slug });

    const feed = await member.agent.get('/api/post/feed').expect(200);
    expect(feed.body.items.map((p) => p.content)).toContain('Meeting at 5');

    const list = await outsider.agent.get(`/api/communities/${c.slug}/posts`).expect(200);
    expect(list.body.items).toHaveLength(1);
  });

  it('hides private community posts and members from non-members everywhere', async () => {
    const owner = await createUser({ name: 'Private Owner' });
    const outsider = await createUser();
    const c = await make(owner, { name: 'Secret Lab', visibility: 'private' });
    const p = (await post(owner, c, 'members only zebra').expect(201)).body.data;
    // The outsider follows the owner, so the feed would otherwise show it.
    await outsider.agent.put(`/api/user/${owner.id}/follow`).expect(200);

    // The community itself can be found, but not its contents.
    const found = await outsider.agent.get('/api/communities').query({ q: 'secret' }).expect(200);
    expect(found.body.items).toHaveLength(1);
    expect(found.body.items[0].permissions.canRead).toBe(false);

    await outsider.agent.get(`/api/communities/${c.slug}/posts`).expect(403);
    await outsider.agent.get(`/api/communities/${c.slug}/members`).expect(403);
    await outsider.agent.get(`/api/post/${p._id}`).expect(404);
    await outsider.agent.put(`/api/post/${p._id}/like`).expect(404);

    const feed = await outsider.agent.get('/api/post/feed').expect(200);
    expect(feed.body.items.map((x) => x.content)).not.toContain('members only zebra');
    const all = await outsider.agent.get('/api/post').expect(200);
    expect(all.body.items.map((x) => x.content)).not.toContain('members only zebra');
    const search = await outsider.agent.get('/api/post/search').query({ q: 'zebra' }).expect(200);
    expect(search.body.items).toHaveLength(0);
    const profile = await outsider.agent.get(`/api/post/getUserPosts/${owner.id}`).expect(200);
    expect(profile.body.items).toHaveLength(0);

    await outsider.agent
      .post(`/api/messages/send/${owner.id}`)
      .send({ message: 'about your post', replyToPostId: p._id })
      .expect(400);
  });

  it('passes ownership on when the owner account is erased, or deletes an empty community', async () => {
    const owner = await createUser();
    const member = await createUser();
    const kept = await make(owner, { name: 'Kept Club' });
    const empty = await make(owner, { name: 'Empty Club' });
    await member.agent.post(`/api/communities/${kept.slug}/join`).expect(200);

    await owner.agent.delete('/api/user/me').send({ password: VALID_PASSWORD }).expect(200);
    await purgeDueAccounts(new Date(Date.now() + 31 * 24 * 60 * 60 * 1000));

    const view = await member.agent.get(`/api/communities/${kept.slug}`).expect(200);
    expect(view.body.data).toMatchObject({ memberCount: 1, membership: { role: 'owner' } });
    expect(await Community.exists({ _id: empty._id })).toBeNull();
  });
});

describe('optional post titles', () => {
  it('accepts a post without a title and labels notifications from its text', async () => {
    const author = await createUser();
    const fan = await createUser();
    const res = await author.agent.post('/api/post/create').send({ content: 'Just a quick thought' }).expect(201);
    expect(res.body.data.title).toBe('');

    await fan.agent.put(`/api/post/${res.body.data._id}/like`).expect(200);
    const notes = await author.agent.get('/api/notifications').expect(200);
    expect(notes.body.items[0].preview).toBe('Just a quick thought');
  });
});
