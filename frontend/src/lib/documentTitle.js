import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

/**
 * Browser tab titles: "Feed · Chattrix", "Test Robotics Lab · Chattrix".
 * <RouteTitle> in App sets one per route from the table below; pages with a
 * better name (a community, a person, a chat) override it with
 * useDocumentTitle once they know it.
 */
const SUFFIX = 'Chattrix';
const DEFAULT = 'Chattrix — Real-time messaging and a shared feed';

const TABLE = [
  [/^\/$/, 'Sign in'],
  [/^\/verify-email/, 'Verify your email'],
  [/^\/forgot-password/, 'Reset your password'],
  [/^\/terms/, 'Terms of Service'],
  [/^\/privacy/, 'Privacy Policy'],
  [/^\/dashboard/, 'Feed'],
  [/^\/search/, 'Search people'],
  [/^\/create-post/, 'New post'],
  [/^\/profile\/?$/, 'Your profile'],
  [/^\/profile\//, 'Profile'],
  [/^\/messages/, 'Messages'],
  [/^\/communities\/new/, 'New community'],
  [/^\/communities/, 'Communities'],
  [/^\/c\//, 'Community'],
  [/^\/settings\/privacy/, 'Privacy & safety · Settings'],
  [/^\/settings\/data/, 'Your data · Settings'],
  [/^\/settings\/devices/, 'Devices · Settings'],
  [/^\/settings/, 'Settings'],
  [/^\/admin/, 'Admin'],
];

export const titleFor = (pathname) => {
  const hit = TABLE.find(([re]) => re.test(pathname));
  return hit ? `${hit[1]} · ${SUFFIX}` : `Page not found · ${SUFFIX}`;
};

export function useDocumentTitle(title) {
  const { pathname } = useLocation();
  useEffect(() => {
    // Falls back to the route's title, e.g. after closing a chat.
    document.title = title ? `${title} · ${SUFFIX}` : titleFor(pathname);
  }, [title, pathname]);
}

export function useRouteTitle() {
  const { pathname } = useLocation();
  useEffect(() => {
    document.title = titleFor(pathname);
    return () => {
      document.title = DEFAULT;
    };
  }, [pathname]);
}
