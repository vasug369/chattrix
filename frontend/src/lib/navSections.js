/**
 * Which main section a page belongs to, so its nav item stays highlighted on
 * pages below it (a community, a new post, your own profile by id). Other
 * people's profiles return null: they keep whichever section you came from.
 */
export const sectionFor = (pathname, search, myId) => {
  if (pathname.startsWith('/dashboard')) return '/dashboard';
  if (pathname.startsWith('/create-post')) return new URLSearchParams(search).has('community') ? '/communities' : '/dashboard';
  if (pathname.startsWith('/communities') || pathname.startsWith('/c/')) return '/communities';
  if (pathname.startsWith('/search')) return '/search';
  if (pathname.startsWith('/messages')) return '/messages';
  if (pathname === '/profile' || (myId && pathname === `/profile/${myId}`)) return '/profile';
  return null;
};
