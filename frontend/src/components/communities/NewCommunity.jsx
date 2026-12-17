import { Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { GlassCard } from '../ui/Glass';
import CommunityForm from './CommunityForm';

/** Start a community. Needs a verified email, like posting. */
export default function NewCommunity() {
  const navigate = useNavigate();
  const { user } = useAuth();
  if (user && !user.isAccountVerified) return <Navigate to="/communities" replace />;

  return (
    <div className="mx-auto max-w-2xl animate-fade-in-up">
      <GlassCard variant="glass-strong" className="p-5 sm:p-8">
        <h1 className="text-2xl font-bold tracking-tight">New community</h1>
        <p className="mb-6 mt-1 text-sm" style={{ color: 'var(--text-dim)' }}>
          You’ll be its owner. You can appoint moderators and change these settings later.
        </p>
        <CommunityForm onSaved={(c) => navigate(`/c/${c.slug}`, { replace: true })} onCancel={() => navigate('/communities')} />
      </GlassCard>
    </div>
  );
}
