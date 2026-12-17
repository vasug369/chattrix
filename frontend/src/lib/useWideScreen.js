import { useEffect, useState } from 'react';

const QUERY = '(min-width: 768px)';

/** True at the md breakpoint and up (where the feed hosts the composer inline). */
export default function useWideScreen() {
  const [wide, setWide] = useState(() => window.matchMedia(QUERY).matches);
  useEffect(() => {
    const mq = window.matchMedia(QUERY);
    const on = () => setWide(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return wide;
}
