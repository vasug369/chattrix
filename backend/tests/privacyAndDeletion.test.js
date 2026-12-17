import { afterEach, describe, expect, it, vi } from 'vitest';
import * as googleClient from '../src/config/googleClient.js';
import User from '../src/models/user.model.js';
import Post from '../src/models/post.model.js';
import { purgeDueAccounts } from '../src/services/deletionService.js';
import { hashOtp } from '../src/utils/otp.js';
import { CONSENT, VALID_PASSWORD, app, createPost, createUser, request } from './helpers.js';

const DAY = 24 * 60 * 60 * 1000;
const newSignup = (overrides = {}) => ({
  name: 'New Person',
  email: `new-${Math.random().toString(36).slice(2)}@example.com`,
  password: VALID_PASSWORD,
  ...CONSENT,
  ...overrides,
});

describe('legal documents and sign-up consent', () => {
  const saved = { terms: process.env.TERMS_VERSION, privacy: process.env.PRIVACY_VERSION };
  afterEach(() => {
    process.env.TERMS_VERSION = saved.terms;
    process.env.PRIVACY_VERSION = saved.privacy;
    vi.restoreAllMocks();
  });

  it('publishes versions, the minimum age and whether sign-ups are open', async () => {
    const res = await request(app).get('/api/v1/legal').expect(200);
    expect(res.body.data).toMatchObject({
      minAge: 18,
      terms: { version: 'terms-test-1', published: true },
      privacy: { version: 'privacy-test-1', published: true },
      registrationOpen: true,
    });
  });

  it('records age confirmation and document versions with timestamps', async () => {
    const body = newSignup();
    await request(app).post('/api/auth/register').send(body).expect(201);
    const user = await User.findOne({ email: body.email }).lean();
    expect(user.consent).toMatchObject({ minAge: 18, termsVersion: 'terms-test-1', privacyVersion: 'privacy-test-1' });
    expect(user.consent.ageConfirmedAt).toBeInstanceOf(Date);
    expect(user.consent.termsAcceptedAt).toBeInstanceOf(Date);
    expect(user.consent.privacyAcceptedAt).toBeInstanceOf(Date);
  });

  it('refuses a sign-up without age confirmation', async () => {
    await request(app).post('/api/auth/register').send(newSignup({ ageConfirmed: false })).expect(422);
    const { ageConfirmed, ...noAge } = newSignup();
    expect(ageConfirmed).toBe(true);
    await request(app).post('/api/auth/register').send(noAge).expect(422);
  });

  it('refuses consent to an out-of-date document', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send(newSignup({ termsVersion: 'terms-old' }))
      .expect(409);
    expect(res.body.details.code).toBe('CONSENT_OUTDATED');
  });

  it('keeps sign-ups closed while a document is unpublished, but existing users can sign in', async () => {
    const existing = await createUser();
    delete process.env.TERMS_VERSION;

    const legal = await request(app).get('/api/v1/legal').expect(200);
    expect(legal.body.data.registrationOpen).toBe(false);

    const res = await request(app).post('/api/auth/register').send(newSignup()).expect(403);
    expect(res.body.details.code).toBe('REGISTRATION_CLOSED');
    // Even an empty form gets "closed", not a list of missing fields.
    const empty = await request(app).post('/api/auth/register').send({}).expect(403);
    expect(empty.body.details.code).toBe('REGISTRATION_CLOSED');

    await request(app)
      .post('/api/auth/login')
      .send({ email: existing.payload.email, password: VALID_PASSWORD })
      .expect(200);
  });

  it('needs consent before Google can create a new account, and not for an existing one', async () => {
    vi.spyOn(googleClient, 'verifyGoogleIdToken').mockResolvedValue({
      sub: 'g-consent-1',
      email: 'gconsent@example.com',
      email_verified: true,
      name: 'G Person',
    });
    const credential = ['a'.repeat(20), 'b'.repeat(20), 'c'.repeat(20)].join('.');

    const refused = await request(app).post('/api/auth/google').send({ credential }).expect(400);
    expect(refused.body.details.code).toBe('CONSENT_REQUIRED');
    expect(await User.countDocuments({ email: 'gconsent@example.com' })).toBe(0);

    await request(app).post('/api/auth/google').send({ credential, consent: CONSENT }).expect(201);
    // Second sign-in: the account exists, so no consent is needed.
    await request(app).post('/api/auth/google').send({ credential }).expect(200);
  });
});

describe('people search and profiles expose no personal lists', () => {
  it('searches display names only, never email addresses', async () => {
    const me = await createUser();
    await createUser({ name: 'Priya Nair', email: 'priya@campus.example.edu' });

    const byName = await me.agent.get('/api/user/search').query({ q: 'priya' }).expect(200);
    expect(byName.body.items.map((u) => u.name)).toContain('Priya Nair');

    // One letter would list nearly everyone.
    await me.agent.get('/api/user/search').query({ q: 'p' }).expect(422);
    await me.agent.get('/api/user/search').query({ q: ' p ' }).expect(422);
    const byDomain = await me.agent.get('/api/user/search').query({ q: 'campus.example' }).expect(200);
    expect(byDomain.body.items).toHaveLength(0);
  });

  it('returns counts and isFollowing instead of follower lists', async () => {
    const me = await createUser();
    const them = await createUser({ name: 'Counted Person' });
    await me.agent.put(`/api/user/${them.id}/follow`).expect(200);

    const lists = [
      (await me.agent.get('/api/user/search').query({ q: 'Counted' }).expect(200)).body.items[0],
      (await me.agent.get(`/api/user/${them.id}`).expect(200)).body.data,
      (await me.agent.get('/api/user/getAllUsers').expect(200)).body.items.find((u) => u._id === them.id),
    ];
    for (const u of lists) {
      expect(u).not.toHaveProperty('followers');
      expect(u).not.toHaveProperty('following');
      expect(u).not.toHaveProperty('email');
      expect(u).toMatchObject({ followerCount: 1, isFollowing: true });
    }
  });
});

describe('account deletion with a 30-day grace period', () => {
  it('requires the password and refuses a wrong one', async () => {
    const user = await createUser();
    const missing = await user.agent.delete('/api/user/me').send({}).expect(400);
    expect(missing.body.details).toMatchObject({ code: 'REAUTH_REQUIRED', method: 'password' });
    await user.agent.delete('/api/user/me').send({ password: 'Wrong-password-1' }).expect(403);
    expect((await User.findById(user.id)).deletionScheduledFor).toBeNull();
  });

  it('schedules deletion, signs out everywhere and hides the account', async () => {
    const user = await createUser({ name: 'Leaving Person' });
    const other = await createUser();
    const res = await user.agent.delete('/api/user/me').send({ password: VALID_PASSWORD }).expect(200);

    const when = new Date(res.body.data.scheduledFor).getTime();
    expect(when - Date.now()).toBeGreaterThan(29 * DAY);
    expect(when - Date.now()).toBeLessThanOrEqual(30 * DAY);

    // Every session was revoked.
    await user.agent.get('/api/user/me').expect(401);

    // Hidden from everyone else.
    const search = await other.agent.get('/api/user/search').query({ q: 'Leaving' }).expect(200);
    expect(search.body.items).toHaveLength(0);
    await other.agent.get(`/api/user/${user.id}`).expect(404);
    await other.agent.post(`/api/messages/send/${user.id}`).send({ message: 'hi' }).expect(403);
  });

  it('only allows cancelling while pending, and cancelling restores the account', async () => {
    const user = await createUser();
    await user.agent.delete('/api/user/me').send({ password: VALID_PASSWORD }).expect(200);

    const again = request.agent(app);
    await again.post('/api/auth/login').send({ email: user.payload.email, password: VALID_PASSWORD }).expect(200);
    const me = await again.get('/api/user/me').expect(200);
    expect(me.body.data.deletionScheduledFor).toBeTruthy();

    const blocked = await again.get('/api/post/feed').expect(403);
    expect(blocked.body.details.code).toBe('ACCOUNT_PENDING_DELETION');

    await again.post('/api/user/me/deletion/cancel').expect(200);
    await again.get('/api/post/feed').expect(200);
    expect((await User.findById(user.id)).deletionScheduledFor).toBeNull();
  });

  it('erases the account only once the grace period has ended', async () => {
    const user = await createUser();
    await createPost(user.agent, { title: 'Will go' });
    await user.agent.delete('/api/user/me').send({ password: VALID_PASSWORD }).expect(200);

    expect(await purgeDueAccounts(new Date())).toBe(0);
    expect(await User.exists({ _id: user.id })).toBeTruthy();

    expect(await purgeDueAccounts(new Date(Date.now() + 31 * DAY))).toBe(1);
    expect(await User.exists({ _id: user.id })).toBeNull();
    expect(await Post.countDocuments({ author: user.id })).toBe(0);
  });

  it('confirms with an emailed code for accounts without a password', async () => {
    const user = await createUser();
    await User.updateOne({ _id: user.id }, { $unset: { password: 1 }, $set: { googleId: 'g-del-1', authProviders: ['google'] } });

    const me = await user.agent.get('/api/user/me').expect(200);
    expect(me.body.data.deletionMethod).toBe('code');

    await user.agent.post('/api/user/me/deletion/code').expect(200);
    await user.agent.delete('/api/user/me').send({ code: '000000' }).expect(403);

    await User.updateOne(
      { _id: user.id },
      { $set: { deleteOtp: await hashOtp('123456'), deleteOtpExpiry: new Date(Date.now() + 60000) } }
    );
    await user.agent.delete('/api/user/me').send({ code: '123456' }).expect(200);
    expect((await User.findById(user.id)).deletionScheduledFor).toBeTruthy();
  });
});
