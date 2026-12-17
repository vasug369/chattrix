import { useEffect, useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import api from '../lib/api';
import { GlassCard } from './ui/Glass';
import Icon from './ui/Icon';
import PostComposer from './PostComposer';
import useWideScreen from '../lib/useWideScreen';

/**
 * The full-screen composer, for phones. On larger screens the feed (or the
 * community page) hosts the composer inline, so this page sends you there
 * with it open; the autosaved draft follows because both use the same key.
 *
 * ?community=<slug> posts inside that community.
 */
export default function CreatePost() {
  const navigate = useNavigate();
  const wide = useWideScreen();
  const [params] = useSearchParams();
  const slug = params.get('community');
  const [community, setCommunity] = useState(null);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    if (!slug) return;
    api
      .get(`/communities/${slug}`)
      .then(({ data }) => setCommunity(data.data))
      .catch(() => setLoadError(true));
  }, [slug]);

  const back = slug ? `/c/${slug}` : '/dashboard';
  if (wide) return <Navigate to={back} replace state={{ compose: true }} />;
  if (slug && !community && !loadError) {
    return (
      <div className="flex justify-center py-16">
        <div className="gl-spinner" style={{ width: 28, height: 28 }} />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl">
      <GlassCard variant="glass-strong" className="p-5 animate-fade-in-up sm:p-8">
        <header className="mb-5 flex items-start gap-2">
          <button
            type="button"
            onClick={() => navigate(back)}
            aria-label="Close composer"
            className="-ml-2 flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-lg hover:bg-[var(--surface-hover)]"
          >
            <Icon name="x" size={20} />
          </button>
          <div className="min-w-0">
            <h1 className="text-xl font-bold sm:text-2xl">{community ? `Post to ${community.name}` : 'New post'}</h1>
            <p className="mt-1 text-sm" style={{ color: 'var(--text-dim)' }}>
              {community ? 'Share something with the members.' : 'Share something with the people who follow you.'}
            </p>
          </div>
        </header>

        {slug && (loadError || !community?.permissions?.canPost) ? (
          <p className="text-sm" style={{ color: 'var(--text-dim)' }}>
            {loadError ? 'That community couldn’t be found.' : 'Join this community to post in it.'}
          </p>
        ) : (
        <PostComposer
          variant="page"
          community={community}
          onPosted={() => navigate(back, { state: { posted: true } })}
          onCancel={() => navigate(back)}
        />
        )}
      </GlassCard>
    </div>
  );
}
