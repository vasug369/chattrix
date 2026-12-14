import { describe, it, expect } from 'vitest';
import { anonAgent, createUser } from './helpers.js';

describe('API versioning', () => {
  it('serves the same v1 contract at /api and /api/v1, labelled v1', async () => {
    const { agent, id } = await createUser();
    for (const base of ['/api', '/api/v1']) {
      const res = await agent.get(`${base}/user/me`).expect(200);
      expect(res.headers['api-version']).toBe('1');
      expect(res.body.data._id ?? res.body.data.id).toBe(id);
    }
  });

  it('v2 inherits every v1 route unchanged, labelled v2', async () => {
    const { agent, id } = await createUser();
    const v1 = await agent.get('/api/v1/user/me').expect(200);
    const v2 = await agent.get('/api/v2/user/me').expect(200);
    expect(v2.headers['api-version']).toBe('2');
    expect(v2.body).toEqual(v1.body);
    expect(v2.body.data._id ?? v2.body.data.id).toBe(id);
  });

  it('v2-only routes do not exist in v1', async () => {
    const { agent } = await createUser();
    await agent.get('/api/v2/me/export').expect(200);
    await agent.get('/api/v1/me/export').expect(404);
    await agent.get('/api/me/export').expect(404);
  });

  it('auth works on every version: a v1 login is a v2 session', async () => {
    const { agent } = await createUser();
    await agent.get('/api/v2/notifications/unread-count').expect(200);
    await anonAgent().get('/api/v2/user/me').expect(401);
    await anonAgent().get('/api/v1/user/me').expect(401);
  });

  it('unknown versioned paths are 404 within their own version', async () => {
    const { agent } = await createUser();
    const res = await agent.get('/api/v2/nope').expect(404);
    expect(res.headers['api-version']).toBe('2');
    expect(res.body.success).toBe(false);
  });

  it('the origin check guards v2 writes like v1', async () => {
    const { agent } = await createUser();
    await agent
      .post('/api/v2/post/create')
      .set('Origin', 'https://evil.example')
      .send({ title: 'A test post title', content: 'body' })
      .expect(403);
  });
});

describe('API version header over CORS', () => {
  it('is exposed to allow-listed browser origins', async () => {
    const { agent } = await createUser();
    const res = await agent.get('/api/v2/user/me').set('Origin', 'http://localhost:5173').expect(200);
    expect(res.headers['access-control-expose-headers']).toMatch(/API-Version/);
  });
});
