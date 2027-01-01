import { useState, useEffect, useRef } from 'react';
import { Capacitor } from '@capacitor/core';
import { 
  BrowserRouter as Router, 
  Routes, 
  Route, 
  Navigate,
  useLocation,
  useNavigate
} from 'react-router-dom';
import { auth, db } from './lib/firebase';
import { doc, updateDoc, serverTimestamp, onSnapshot } from 'firebase/firestore';
import AuthPage from './components/auth/AuthPage';
import DiscordLayout from './components/layout/DiscordLayout';
import ProfilePage from './components/profile/ProfilePage';
import StudyTimerPage from './components/timer/StudyTimerPage';
import StudyTimerBanner from './components/timer/StudyTimerBanner';
import AdminLayout from './components/admin/AdminLayout';
import AdminDashboard from './components/admin/AdminDashboard';
import MetricsManager from './components/admin/MetricsManager';
import UserManagement from './components/admin/UserManagement';
import UserDetail from './components/admin/UserDetail';
import GlobalMonitoring from './components/admin/GlobalMonitoring';
import AnnouncementManager from './components/admin/AnnouncementManager';
import FeedbackTerminal from './components/admin/FeedbackTerminal';
import GlobalUserRegistry from './components/admin/GlobalUserRegistry';
import AdminNotifications from './components/admin/AdminNotifications';
import Leaderboard from './components/leaderboard/Leaderboard';
import { Loader2 } from 'lucide-react';
import { NotificationProvider, useNotificationContext } from './context/NotificationContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { StudyTimerProvider } from './context/StudyTimerContext';

function AppContent() {
  const { user, roomId, isAdmin, isSuperAdmin, loading, needsGoogleSetup, impersonatedUser } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const { registerNavigate } = useNotificationContext();
  useEffect(() => {
    registerNavigate(path => {
      // Only app routes may be opened by a push payload.
      if (path === '/?announcements=true' || /^\/channel\/[a-zA-Z0-9_-]+$/.test(path)) navigate(path);
    });
  }, [navigate, registerNavigate]);

  const backRef = useRef<() => void>(() => {});
  backRef.current = () => {
    const event = new Event('studyeco:back', { cancelable: true });
    if (!window.dispatchEvent(event)) return;
    const params = new URLSearchParams(location.search);
    if (location.pathname === '/login' && params.has('forgot')) {
      params.delete('forgot');
      navigate({ pathname: '/login', search: params.toString() }, { replace: true });
    } else if (location.pathname === '/profile' && params.has('section')) {
      navigate('/profile', { replace: true });
    } else if (location.pathname === '/profile' || location.pathname === '/timer' ||
               location.pathname.startsWith('/channel/')) {
      navigate(isAdmin && !impersonatedUser ? '/admin' : '/', { replace: true });
    } else if (location.pathname.startsWith('/admin/')) {
      navigate('/admin', { replace: true });
    } else {
      // At an actual root screen, background the app rather than destroying it.
      void import('@capacitor/app').then(({ App }) => App.minimizeApp()).catch(console.warn);
    }
  };
  useEffect(() => {
    if (!Capacitor.isNativePlatform() || !Capacitor.isPluginAvailable('App')) return;
    let cancelled = false;
    let handle: { remove: () => Promise<void> } | undefined;
    void import('@capacitor/app').then(async ({ App }) => {
      const subscription = await App.addListener('backButton', () => backRef.current());
      if (cancelled) await subscription.remove();
      else handle = subscription;
    }).catch(error => console.warn('Android back listener failed:', error));
    return () => { cancelled = true; void handle?.remove(); };
  }, []);

  // Dynamic document title syncing for overall router actions
  useEffect(() => {
    const path = location.pathname;
    if (path === '/login') {
      document.title = 'login';
    } else if (path === '/profile') {
      document.title = 'profile';
    } else if (path === '/timer') {
      document.title = 'study timer';
    } else if (path === '/admin') {
      document.title = 'overview';
    } else if (path === '/admin/metrics') {
      document.title = 'metrics config';
    } else if (path === '/admin/users') {
      document.title = 'users';
    } else if (path === '/admin/notifications') {
      document.title = 'notifications';
    } else if (path === '/admin/announcements') {
      document.title = 'announcements';
    } else if (path.startsWith('/admin/user/')) {
      document.title = 'user detail';
    } else if (path === '/admin/monitoring') {
      document.title = 'monitoring';
    } else if (path === '/admin/feedbacks') {
      document.title = 'user feedbacks';
    } else if (path === '/admin/registry') {
      document.title = 'user registry';
    } else if (path === '/admin/leaderboard') {
      document.title = 'leaderboard';
    } else if (path === '/') {
      document.title = 'study eco';
    }
  }, [location.pathname]);

  // Presence Heartbeat & Visibility Listeners
  // - Active on this webpage (visible & focused) -> 'online'
  // - Open in browser but on another tab/window -> 'idle'
  // - Closed / left the website -> 'busy'
  useEffect(() => {
    if (!user || !roomId || needsGoogleSetup || impersonatedUser) return;

    const userRef = doc(db, 'users', user.uid);
    let lastStatus: 'online' | 'idle' | 'busy' | null = null;
    let lastWriteAt = 0;

    const computePresence = (): 'online' | 'idle' => {
      if (document.visibilityState === 'visible' && document.hasFocus()) {
        return 'online';
      }
      return 'idle';
    };

    const updateStatus = async (status: 'online' | 'idle' | 'busy', force = false) => {
      const now = Date.now();
      if (!force && lastStatus === status && now - lastWriteAt < 40000) {
        return;
      }
      lastStatus = status;
      lastWriteAt = now;
      try {
        await updateDoc(userRef, {
          status,
          lastSeen: serverTimestamp()
        });
      } catch {
        // Silent fail for presence (never create a partial doc without roomId)
      }
    };

    updateStatus(computePresence(), true);

    const heartbeat = setInterval(() => {
      updateStatus(computePresence(), true);
    }, 45000);

    const handlePresenceChange = () => {
      updateStatus(computePresence());
    };

    const handleUnload = () => {
      updateStatus('busy', true);
    };

    document.addEventListener('visibilitychange', handlePresenceChange);
    window.addEventListener('focus', handlePresenceChange);
    window.addEventListener('blur', handlePresenceChange);
    window.addEventListener('pagehide', handleUnload);
    window.addEventListener('beforeunload', handleUnload);

    return () => {
      clearInterval(heartbeat);
      document.removeEventListener('visibilitychange', handlePresenceChange);
      window.removeEventListener('focus', handlePresenceChange);
      window.removeEventListener('blur', handlePresenceChange);
      window.removeEventListener('pagehide', handleUnload);
      window.removeEventListener('beforeunload', handleUnload);
    };
  }, [user, roomId, needsGoogleSetup, impersonatedUser]);

  // Theme Listener
  useEffect(() => {
    if (!user || needsGoogleSetup) return;
    
    // We can still listen to the theme of the impersonated user if we want the admin to see their theme
    const unsubscribeTheme = onSnapshot(doc(db, 'users', user.uid), (doc) => {
      if (doc.exists()) {
        const theme = doc.data().theme || 'dark';
        if (theme === 'light') {
          document.documentElement.classList.add('light');
        } else {
          document.documentElement.classList.remove('light');
        }
      }
    }, (err) => {
      console.warn('[App] Theme syncing permission error:', err);
    });

    return () => unsubscribeTheme();
  }, [user]);

  if (loading) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-[var(--bg-primary)] text-[var(--header-primary)]">
        <Loader2 className="w-7 h-7 animate-spin text-[var(--accent)]" />
      </div>
    );
  }

  if (user && needsGoogleSetup) {
    return <AuthPage />;
  }

  return (
    <Routes>
      <Route 
        path="/login" 
        element={
          user 
            ? <Navigate to={isAdmin ? "/admin" : "/"} replace /> 
            : <AuthPage />
        } 
      />
      
      {/* User Routes */}
      <Route 
        path="/" 
        element={
          user 
            ? (isAdmin && !impersonatedUser ? <Navigate to="/admin" replace /> : <DiscordLayout />)
            : <Navigate to="/login" />
        } 
      />
      <Route 
        path="/channel/:channelId" 
        element={
          user 
            ? (isAdmin && !impersonatedUser ? <Navigate to="/admin" replace /> : <DiscordLayout />)
            : <Navigate to="/login" />
        } 
      />
      <Route 
        path="/profile" 
        element={
          user 
            ? <ProfilePage />
            : <Navigate to="/login" />
        } 
      />
      <Route 
        path="/timer" 
        element={
          user 
            ? <StudyTimerPage />
            : <Navigate to="/login" />
        } 
      />

      {/* Admin Routes */}
      <Route 
        path="/admin" 
        element={
          user && isAdmin 
            ? <AdminLayout><AdminDashboard /></AdminLayout> 
            : <Navigate to="/login" />
        } 
      />
      <Route 
        path="/admin/metrics" 
        element={
          user && isAdmin 
            ? <AdminLayout><MetricsManager /></AdminLayout> 
            : <Navigate to="/login" />
        } 
      />
      <Route 
        path="/admin/users" 
        element={
          user && isAdmin 
            ? <AdminLayout><UserManagement /></AdminLayout> 
            : <Navigate to="/login" />
        } 
      />
      <Route 
        path="/admin/notifications" 
        element={
          user && isAdmin 
            ? <AdminLayout><AdminNotifications /></AdminLayout> 
            : <Navigate to="/login" />
        } 
      />
      <Route 
        path="/admin/announcements" 
        element={
          user && isAdmin 
            ? <AdminLayout><AnnouncementManager /></AdminLayout> 
            : <Navigate to="/login" />
        } 
      />
      <Route 
        path="/admin/user/:userId" 
        element={
          user && isAdmin 
            ? <AdminLayout><UserDetail /></AdminLayout> 
            : <Navigate to="/login" />
        } 
      />
      <Route 
        path="/admin/monitoring" 
        element={
          user && isAdmin 
            ? <AdminLayout><GlobalMonitoring /></AdminLayout> 
            : <Navigate to="/login" />
        } 
      />
      <Route 
        path="/admin/feedbacks" 
        element={
          user && isSuperAdmin
            ? <AdminLayout><FeedbackTerminal /></AdminLayout> 
            : <Navigate to="/admin" />
        } 
      />
      <Route 
        path="/admin/registry" 
        element={
          user && isSuperAdmin
            ? <AdminLayout><GlobalUserRegistry /></AdminLayout> 
            : <Navigate to="/admin" />
        } 
      />
      <Route 
        path="/admin/leaderboard" 
        element={
          user && isAdmin 
            ? <AdminLayout><Leaderboard /></AdminLayout> 
            : <Navigate to="/login" />
        } 
      />
      {/* Fallback */}
      <Route path="*" element={<Navigate to="/" />} />
    </Routes>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <StudyTimerProvider>
        <NotificationProvider>
          <Router>
            <StudyTimerBanner />
            <AppContent />
          </Router>
        </NotificationProvider>
      </StudyTimerProvider>
    </AuthProvider>
  );
}
