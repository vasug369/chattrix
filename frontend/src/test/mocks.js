import { vi } from 'vitest';

/**
 * Shared test doubles. Each test file calls vi.mock for the modules it needs
 * and points the factories here, then sets `auth.user` / `routes` per test.
 */
export const auth = { user: null, logout: vi.fn(async () => {}), login: vi.fn(), register: vi.fn(), loginWithGoogle: vi.fn() };

/** GET responses by path (exact match, or a function of path and params). */
export const routes = { get: {} };

const respond = (table, path, config) => {
  const hit = table[path];
  if (hit === undefined) return Promise.reject(Object.assign(new Error(`No mock for ${path}`), { response: { status: 404 } }));
  const value = typeof hit === 'function' ? hit(config) : hit;
  return value instanceof Error ? Promise.reject(value) : Promise.resolve({ data: value });
};

export const api = {
  get: vi.fn((path, config) => respond(routes.get, path, config)),
  post: vi.fn(() => Promise.resolve({ data: {} })),
  patch: vi.fn(() => Promise.resolve({ data: {} })),
  put: vi.fn(() => Promise.resolve({ data: {} })),
  delete: vi.fn(() => Promise.resolve({ data: {} })),
};

export const apiModule = () => ({
  default: api,
  errorMessage: (err, fallback = 'Something went wrong') => err?.response?.data?.message ?? fallback,
  fieldErrors: () => null,
  BASE_URL: 'http://localhost:3000',
});

export const authModule = () => ({ useAuth: () => auth });
export const socketModule = () => ({ useSocket: () => ({ socket: null, isOnline: () => false }) });

export const USER = { id: 'u1', _id: 'u1', name: 'Aanya Sharma', email: 'aanya@example.test', isAccountVerified: true, role: 'user' };
