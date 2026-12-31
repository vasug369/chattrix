import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { documentStatus, legalStatus, misconfiguredVersions, readLegalDocument } from '../src/config/legal.js';
import { CONSENT, VALID_PASSWORD, app, request } from './helpers.js';

/**
 * Sign-ups depend on real, published legal text, not just on two env vars.
 * Each test writes its own legal/ folder and points LEGAL_DIR at it.
 */
const doc = ({ title, version, status = 'published', body = '## Section {#s}\n\nReal text.' }) =>
  `---\ntitle: ${title}\nversion: ${version}\nstatus: ${status}\nupdated: 1 January 2026\n---\n\n${body}\n`;

let dir;
const saved = {};
beforeEach(() => {
  for (const k of ['LEGAL_DIR', 'TERMS_VERSION', 'PRIVACY_VERSION']) saved[k] = process.env[k];
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chattrix-legal-'));
  process.env.LEGAL_DIR = dir;
  process.env.TERMS_VERSION = 't1';
  process.env.PRIVACY_VERSION = 'p1';
  fs.writeFileSync(path.join(dir, 'terms.md'), doc({ title: 'Terms of Service', version: 't1' }));
  fs.writeFileSync(path.join(dir, 'privacy.md'), doc({ title: 'Privacy Policy', version: 'p1' }));
});
afterEach(() => {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  fs.rmSync(dir, { recursive: true, force: true });
});

const signup = (versions = { termsVersion: 't1', privacyVersion: 'p1' }) =>
  request(app)
    .post('/api/auth/register')
    .send({
      name: 'Legal Check',
      email: `legal-${Math.random().toString(36).slice(2)}@example.com`,
      password: VALID_PASSWORD,
      ...CONSENT,
      ...versions,
    });

describe('legal publication safeguard', () => {
  it('opens sign-ups only when both documents are published at the configured versions', async () => {
    expect(legalStatus().registrationOpen).toBe(true);
    await signup().expect(201);
  });

  it('stays closed when a configured version has no document behind it', async () => {
    fs.rmSync(path.join(dir, 'terms.md'));
    expect(legalStatus().registrationOpen).toBe(false);
    expect(documentStatus('terms').blockers.join()).toMatch(/no document/);
    expect(misconfiguredVersions().length).toBeGreaterThan(0);
    const res = await signup().expect(403);
    expect(res.body.details.code).toBe('REGISTRATION_CLOSED');
  });

  it('stays closed for a draft document', async () => {
    fs.writeFileSync(path.join(dir, 'privacy.md'), doc({ title: 'Privacy Policy', version: 'p1', status: 'draft' }));
    expect(legalStatus().registrationOpen).toBe(false);
    expect(documentStatus('privacy').blockers.join()).toMatch(/draft/);
  });

  it('stays closed while a placeholder is unfilled, and names it', async () => {
    fs.writeFileSync(
      path.join(dir, 'privacy.md'),
      doc({ title: 'Privacy Policy', version: 'p1', body: '## Grievance {#g}\n\nOfficer: {{GRIEVANCE_OFFICER_NAME}}.' })
    );
    expect(legalStatus().registrationOpen).toBe(false);
    expect(documentStatus('privacy').blockers.join()).toMatch(/GRIEVANCE_OFFICER_NAME/);
  });

  it('stays closed when the configured version differs from the document', async () => {
    process.env.TERMS_VERSION = 't0';
    expect(legalStatus().registrationOpen).toBe(false);
    expect(documentStatus('terms').blockers.join()).toMatch(/does not match/);
  });

  it('serves the document text that is checked, and 404s a missing one', async () => {
    const res = await request(app).get('/api/v1/legal/privacy').expect(200);
    expect(res.body.data).toMatchObject({ title: 'Privacy Policy', version: 'p1', status: 'published' });
    expect(res.body.data.sections[0]).toMatchObject({ id: 's', title: 'Section', paragraphs: ['Real text.'] });
    fs.rmSync(path.join(dir, 'terms.md'));
    await request(app).get('/api/v1/legal/terms').expect(404);
    await request(app).get('/api/v1/legal/anything-else').expect(404);
  });

  it('does not expose publication blockers publicly', async () => {
    fs.rmSync(path.join(dir, 'terms.md'));
    const res = await request(app).get('/api/v1/legal').expect(200);
    expect(JSON.stringify(res.body)).not.toMatch(/blocker|no document/i);
  });

  it('the repository terms and privacy policy are published with nothing left to fill in', () => {
    process.env.LEGAL_DIR = path.resolve('legal');
    for (const name of ['terms', 'privacy']) {
      const legalDoc = readLegalDocument(name);
      expect(legalDoc.status).toBe('published');
      expect(legalDoc.version).toBe('2026-12-31');
      expect(legalDoc.placeholders).toEqual([]);
    }
  });
});
