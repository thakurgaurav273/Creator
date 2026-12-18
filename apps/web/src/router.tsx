import { SharedKitPage } from './shared/SharedKit';
import { useEffect } from 'react';
import { createBrowserRouter, Link, Navigate, useLocation, useNavigate } from 'react-router';
import { Landing } from './landing/Landing';
import { DirectoryApp } from './directory/Directory';
import { WorkspaceRoot } from './workspace/WorkspaceRoot';
import {
  ApplicationConfirmPage,
  ApplicationStatusPage,
  ClaimPage,
  ConfirmEmailChangePage,
  ForgotPasswordPage,
  LoginPage,
  ResetPasswordPage,
} from './auth/AuthPages';

/** Legacy directory hash links: #/c/<slug>, #/shortlist and #/?query keep working. */
function DirectoryEntry() {
  const { hash } = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    if (!hash.startsWith('#/')) return;
    const [path, qs] = hash.slice(1).split('?');
    if (path?.startsWith('/c/')) navigate('/creators/' + path.slice(3), { replace: true });
    else if (path === '/shortlist') navigate('/creators/shortlist', { replace: true });
    else navigate('/creators' + (qs ? '?' + qs : ''), { replace: true });
  }, [hash, navigate]);
  return <DirectoryApp page="list" />;
}

function NotFound() {
  useEffect(() => {
    document.title = 'Page not found · Grovyn';
  }, []);
  return (
    <main style={{ fontFamily: 'system-ui, sans-serif', padding: 32 }}>
      <h1>Page not found</h1>
      <p>
        The page you asked for does not exist. <Link to="/">Go to the Grovyn home page</Link>.
      </p>
    </main>
  );
}

export const router = createBrowserRouter([
  { path: '/', element: <Landing /> },
  { path: '/kit/:token', element: <SharedKitPage /> },
  { path: '/creators', element: <DirectoryEntry /> },
  { path: '/creators/shortlist', element: <DirectoryApp page="shortlist" /> },
  { path: '/creators/:slug', element: <DirectoryApp page="profile" /> },
  { path: '/login', element: <LoginPage /> },
  { path: '/claim', element: <ClaimPage /> },
  { path: '/forgot-password', element: <ForgotPasswordPage /> },
  { path: '/reset-password', element: <ResetPasswordPage /> },
  { path: '/apply', element: <Navigate to="/?apply=1" replace /> },
  { path: '/apply/status', element: <ApplicationStatusPage /> },
  { path: '/apply/confirm', element: <ApplicationConfirmPage /> },
  { path: '/confirm-email', element: <ConfirmEmailChangePage /> },
  { path: '/app', element: <WorkspaceRoot /> },
  { path: '/app/:route', element: <WorkspaceRoot /> },
  { path: '*', element: <NotFound /> },
]);
