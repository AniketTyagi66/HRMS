import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Toaster } from 'sonner';
import { AuthProvider, useAuth } from './lib/auth';
import AppLayout from './components/layout/AppLayout';
import { Spinner } from './components/ui';
import Login from './pages/Login';

const Overview = lazy(() => import('./pages/Overview'));
const Assistant = lazy(() => import('./pages/Assistant'));
const QuickChat = lazy(() => import('./pages/QuickChat'));
const Agents = lazy(() => import('./pages/Agents'));
const Knowledge = lazy(() => import('./pages/Knowledge'));
const McpPlayground = lazy(() => import('./pages/McpPlayground'));
const Meetings = lazy(() => import('./pages/Meetings'));
const People = lazy(() => import('./pages/People'));
const Departments = lazy(() => import('./pages/Departments'));
const Attendance = lazy(() => import('./pages/Attendance'));
const Leave = lazy(() => import('./pages/Leave'));
const Payroll = lazy(() => import('./pages/Payroll'));
const Recruitment = lazy(() => import('./pages/Recruitment'));
const Performance = lazy(() => import('./pages/Performance'));
const Announcements = lazy(() => import('./pages/Announcements'));

function FullScreenLoader() {
  return (
    <div className="grid min-h-[100dvh] place-items-center bg-ink-950">
      <Spinner />
    </div>
  );
}

function RequireAuth({ children }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <FullScreenLoader />;
  if (!user) return <Navigate to="/login" replace state={{ from: location }} />;
  return children;
}

function PublicOnly({ children }) {
  const { user, loading } = useAuth();
  if (loading) return <FullScreenLoader />;
  return user ? <Navigate to="/" replace /> : children;
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <Suspense fallback={<FullScreenLoader />}>
          <Routes>
            <Route path="/login" element={<PublicOnly><Login /></PublicOnly>} />
            <Route element={<RequireAuth><AppLayout /></RequireAuth>}>
              <Route index element={<Overview />} />
              <Route path="assistant" element={<Assistant />} />
              <Route path="quick-chat" element={<QuickChat />} />
              <Route path="agents" element={<Agents />} />
              <Route path="knowledge" element={<Knowledge />} />
              <Route path="mcp" element={<McpPlayground />} />
              <Route path="meetings" element={<Meetings />} />
              <Route path="people" element={<People />} />
              <Route path="departments" element={<Departments />} />
              <Route path="attendance" element={<Attendance />} />
              <Route path="leave" element={<Leave />} />
              <Route path="payroll" element={<Payroll />} />
              <Route path="recruitment" element={<Recruitment />} />
              <Route path="performance" element={<Performance />} />
              <Route path="announcements" element={<Announcements />} />
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </BrowserRouter>
      <Toaster
        theme="dark"
        position="bottom-right"
        toastOptions={{
          classNames: {
            toast: '!bg-ink-850 !ring-1 !ring-slate-900/[0.08] !border-0 !rounded-2xl !text-zinc-200',
            description: '!text-zinc-500',
          },
        }}
      />
    </AuthProvider>
  );
}
