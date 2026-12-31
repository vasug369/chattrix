import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { auth, routes } from './mocks.js';

vi.mock('../lib/api', async () => (await import('./mocks.js')).apiModule());
vi.mock('../context/AuthContext', async () => (await import('./mocks.js')).authModule());
vi.mock('../components/GoogleSignInButton', () => ({ default: () => null, googleSignInAvailable: false }));

const { default: Login } = await import('../components/Login.jsx');
const { PrivacyPage, TermsPage } = await import('../components/Legal.jsx');

const closed = { minAge: 18, terms: { version: null, published: false }, privacy: { version: null, published: false }, registrationOpen: false };
const open = { minAge: 18, terms: { version: 't1', published: true }, privacy: { version: 'p1', published: true }, registrationOpen: true };

const at = (ui, path = '/') => render(<MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>);

beforeEach(() => {
  auth.user = null;
});

describe('sign-in card while sign-ups are closed', () => {
  it('says accounts open soon instead of offering a dead-end Sign up', async () => {
    routes.get = { '/legal': { success: true, data: closed } };
    at(<Login />);
    expect(await screen.findByText('New accounts open soon.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /sign up/i })).toBeNull();
    // No lone "or" divider with nothing to choose between.
    expect(screen.queryByText(/^or$/)).toBeNull();
  });

  it('offers Sign up once both documents are published', async () => {
    routes.get = { '/legal': { success: true, data: open } };
    at(<Login />);
    expect(await screen.findByRole('button', { name: /don't have an account\? sign up/i })).toBeTruthy();
    expect(screen.queryByText('New accounts open soon.')).toBeNull();
  });
});

describe('legal pages', () => {
  it('renders the served Privacy Policy, marks it as a draft and flags unpublished details', async () => {
    routes.get = {
      '/legal/privacy': { success: true, data: {
        title: 'Privacy Policy', version: 'p1', status: 'draft', updated: '15 December 2026', placeholders: ['GRIEVANCE_OFFICER_NAME'],
        sections: [{ id: 'grievance', title: 'Grievance officer', paragraphs: ['Officer: {{GRIEVANCE_OFFICER_NAME}}. See [your data](/settings/data).'] }],
      } },
    };
    at(<PrivacyPage />, '/privacy');
    expect(await screen.findByRole('heading', { name: 'Grievance officer' })).toBeTruthy();
    expect(screen.getByText(/this is a draft/i)).toBeTruthy();
    expect(screen.getByText('grievance officer name (not yet published)')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'your data' }).getAttribute('href')).toBe('/settings/data');
    expect(document.body.textContent).not.toContain('{{');
  });

  it('says the Terms are not published when the server has none', async () => {
    routes.get = {};
    at(<TermsPage />, '/terms');
    expect(await screen.findByText(/hasn’t been published yet/)).toBeTruthy();
  });
});
