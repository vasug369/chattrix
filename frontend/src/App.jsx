import { Navigate, BrowserRouter as Router, Route, Routes, useLocation } from 'react-router-dom';

import { AuthProvider, useAuth } from './context/AuthContext';
import { SocketProvider } from './context/SocketContext';

import Aurora from './components/ui/Aurora';
import NavBar from './components/NavBar';
import Footer from './components/ui/Footer';
import ProtectedRoute from './components/ProtectedRoutes';
import Communities from './components/communities/Communities';
import CommunityPage from './components/communities/CommunityPage';
import NewCommunity from './components/communities/NewCommunity';

import Login from './components/Login';
import Dashboard from './components/Dashboard';
import CreatePost from './components/CreatePost';
import Profile from './components/Profile';
import Messages from './components/Messages';
import VerifyEmail from './components/VerifyEmail';
import ForgotPassword from './components/ForgotPassword';
import SearchPeople from './components/SearchPeople';
import Settings from './components/Settings';
import { PrivacyPage, TermsPage } from './components/Legal';
import AdminReports from './components/admin/AdminReports';
import AdminReportDetail from './components/admin/AdminReportDetail';
import AdminUsers from './components/admin/AdminUsers';
import AdminAudit from './components/admin/AdminAudit';
import { useRouteTitle } from './lib/documentTitle';

/** Sets the browser tab title for each route (pages may refine it). */
function RouteTitle() {
  useRouteTitle();
  return null;
}

/** Protected pages share the nav bar; the auth pages deliberately do not. */
function ShellLayout({ children }) {
  const { pathname } = useLocation();
  // Messages is a full-height app screen (the footer would push the thread
  // header off the top); the composer hides the tab bar and needs no room
  // for it.
  const fullHeight = pathname.startsWith('/messages');
  const noTabBar = pathname === '/create-post';
  return (
    /* A column with a growing middle: on a short page the footer is pushed
       to the bottom of the viewport, on a long one it is pushed below the
       fold. Fixed positioning would have covered content on every scroll. */
    <div
      className={`flex min-h-screen flex-col ${noTabBar ? '' : 'pb-[calc(4.5rem+env(safe-area-inset-bottom))]'} md:pb-0`}
    >
      <a
        href="#main"
        className="gl-btn gl-btn--sm sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50"
      >
        Skip to content
      </a>
      <NavBar />
      <main id="main" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-5 outline-none sm:py-8">
        {children}
      </main>
      {!fullHeight && <Footer />}
    </div>
  );
}

const Shell = ({ children }) => (
  <ProtectedRoute>
    <ShellLayout>{children}</ShellLayout>
  </ProtectedRoute>
);

/**
 * Admin pages for admins only. This guard is UX: it keeps the pages out of
 * view; the server refuses every /api/admin request from anyone else.
 */
const AdminOnly = ({ children }) => {
  const { user } = useAuth();
  if (!user) return null;
  return user.role === 'admin' ? children : <Navigate to="/dashboard" replace />;
};

const AdminPage = ({ children }) => (
  <Shell>
    <AdminOnly>{children}</AdminOnly>
  </Shell>
);

function App() {
  return (
    <Router>
      {/* Rendered once outside <Routes> so the drift animation survives
          navigation instead of restarting on every page change. */}
      <Aurora />
      <RouteTitle />

      <AuthProvider>
        <SocketProvider>
          <Routes>
            <Route path="/" element={<Login />} />
            <Route path="/verify-email" element={<VerifyEmail />} />
            <Route path="/forgot-password" element={<ForgotPassword />} />
            <Route path="/terms" element={<TermsPage />} />
            <Route path="/privacy" element={<PrivacyPage />} />

            <Route path="/dashboard" element={<Shell><Dashboard /></Shell>} />
            <Route path="/search" element={<Shell><SearchPeople /></Shell>} />
            <Route path="/create-post" element={<Shell><CreatePost /></Shell>} />
            <Route path="/profile" element={<Shell><Profile /></Shell>} />
            <Route path="/profile/:userId" element={<Shell><Profile /></Shell>} />
            <Route path="/messages" element={<Shell><Messages /></Shell>} />
            <Route path="/communities" element={<Shell><Communities /></Shell>} />
            <Route path="/communities/new" element={<Shell><NewCommunity /></Shell>} />
            <Route path="/c/:slug" element={<Shell><CommunityPage /></Shell>} />
            <Route path="/c/:slug/:tab" element={<Shell><CommunityPage /></Shell>} />
            <Route path="/settings" element={<Shell><Settings /></Shell>} />
            <Route path="/settings/:section" element={<Shell><Settings /></Shell>} />
            {/* Old addresses, kept so bookmarks and emails still land. */}
            <Route path="/settings/blocked" element={<Navigate to="/settings/privacy" replace />} />
            <Route path="/sessions" element={<Navigate to="/settings/devices" replace />} />

            <Route path="/admin" element={<AdminPage><AdminReports /></AdminPage>} />
            <Route path="/admin/reports/:id" element={<AdminPage><AdminReportDetail /></AdminPage>} />
            <Route path="/admin/users" element={<AdminPage><AdminUsers /></AdminPage>} />
            <Route path="/admin/audit" element={<AdminPage><AdminAudit /></AdminPage>} />

            <Route
              path="*"
              element={
                <div className="flex min-h-screen flex-col items-center justify-center gap-3 px-4 text-center">
                  <h1 className="text-6xl font-bold gl-gradient-text">404</h1>
                  <p style={{ color: 'var(--text-dim)' }}>This page doesn&apos;t exist.</p>
                  <a href="/dashboard" className="gl-btn mt-2">Back to the feed</a>
                </div>
              }
            />
          </Routes>
        </SocketProvider>
      </AuthProvider>
    </Router>
  );
}

export default App;
