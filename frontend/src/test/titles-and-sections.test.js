import { describe, expect, it } from 'vitest';
import { sectionFor } from '../lib/navSections.js';
import { titleFor } from '../lib/documentTitle.js';

describe('nav section for each page', () => {
  it.each([
    ['/dashboard', '', '/dashboard'],
    ['/create-post', '', '/dashboard'],
    ['/create-post', '?community=robotics', '/communities'],
    ['/communities/new', '', '/communities'],
    ['/c/robotics', '', '/communities'],
    ['/c/robotics/members', '', '/communities'],
    ['/messages', '', '/messages'],
    ['/search', '', '/search'],
    ['/profile', '', '/profile'],
    ['/profile/u1', '', '/profile'],
  ])('%s%s -> %s', (path, search, expected) => {
    expect(sectionFor(path, search, 'u1')).toBe(expected);
  });

  it("leaves other people's profiles and settings to the caller", () => {
    expect(sectionFor('/profile/someone-else', '', 'u1')).toBeNull();
    expect(sectionFor('/settings/data', '', 'u1')).toBeNull();
  });
});

describe('browser tab titles', () => {
  it('names every main page instead of one generic title', () => {
    const titles = ['/dashboard', '/communities', '/c/x', '/search', '/messages', '/profile', '/settings/data', '/terms', '/privacy', '/'].map(titleFor);
    expect(new Set(titles).size).toBe(titles.length);
    expect(titleFor('/dashboard')).toBe('Feed · Chattrix');
    expect(titleFor('/settings/data')).toBe('Your data · Settings · Chattrix');
    expect(titleFor('/nope')).toBe('Page not found · Chattrix');
  });
});
