import { useState, useEffect } from 'react';
import { 
  BrowserRouter as Router, 
  Routes, 
  Route, 
  Navigate,
  useLocation
} from 'react-router-dom';
import { auth, db } from './lib/firebase';
import { doc, setDoc, serverTimestamp, onSnapshot } from 'firebase/firestore';
import AuthPage from './components/auth/AuthPage';
import DiscordLayout from './components/layout/DiscordLayout';
import ProfilePage from './components/profile/ProfilePage';
import AdminLayout from './components/admin/AdminLayout';
import AdminDashboard from './components/admin/AdminDashboard';
import MetricsManager from './components/admin/MetricsManager';
import UserManagement from './components/admin/UserManagement';
import UserDetail from './components/admin/UserDetail';
import GlobalMonitoring from './components/admin/GlobalMonitoring';
import AnnouncementManager from './components/admin/AnnouncementManager';
import FeedbackTerminal from './components/admin/FeedbackTerminal';
import GlobalUserRegistry from './components/admin/GlobalUserRegistry';
import Leaderboard from './components/leaderboard/Leaderboard';
import { Loader2 } from 'lucide-react';
import { NotificationProvider } from './context/NotificationContext';
import { AuthProvider, useAuth } from './context/AuthContext';

function AppContent() {
  const { user, isAdmin, isSuperAdmin, loading, impersonatedUser } = useAuth();
  const location = useLocation();

  // Dynamic document title syncing for overall router actions
  useEffect(() => {
    const path = location.pathname;
    if (path === '/login') {
      document.title = 'login';
    } else if (path === '/profile') {
      document.title = 'profile';
    } else if (path === '/admin') {
      document.title = 'overview';
    } else if (path === '/admin/metrics') {
      document.title = 'metrics config';
    } else if (path === '/admin/users') {
      document.title = 'users';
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
  useEffect(() => {
    if (!user || impersonatedUser) return;

    const userRef = doc(db, 'users', user.uid);
    let offlineTimeout: NodeJS.Timeout;
    
    const updateStatus = async (status?: 'online' | 'offline' | 'idle') => {
      try {
        await setDoc(userRef, { 
          status: status || 'online', 
          lastSeen: serverTimestamp() 
        }, { merge: true });
      } catch (err) {
        // Silent fail for presence
      }
    };

    updateStatus('online');

    const heartbeat = setInterval(() => {
      if (document.visibilityState === 'visible' && document.hasFocus()) {
        updateStatus('online');
      }
    }, 45000);

    const handlePresenceChange = () => {
      if (document.visibilityState === 'visible' && document.hasFocus()) {
        if (offlineTimeout) clearTimeout(offlineTimeout);
        updateStatus('online');
      } else {
        if (offlineTimeout) clearTimeout(offlineTimeout);
        offlineTimeout = setTimeout(() => {
          updateStatus('offline');
        }, 45000);
      }
    };

    const handleUnload = () => {
      updateStatus('offline');
    };

    document.addEventListener('visibilitychange', handlePresenceChange);
    window.addEventListener('focus', handlePresenceChange);
    window.addEventListener('blur', handlePresenceChange);
    window.addEventListener('beforeunload', handleUnload);

    return () => {
      clearInterval(heartbeat);
      if (offlineTimeout) clearTimeout(offlineTimeout);
      document.removeEventListener('visibilitychange', handlePresenceChange);
      window.removeEventListener('focus', handlePresenceChange);
      window.removeEventListener('blur', handlePresenceChange);
      window.removeEventListener('beforeunload', handleUnload);
    };
  }, [user]);

  // Theme Listener
  useEffect(() => {
    if (!user) return;
    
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
      <div className="h-screen w-screen flex items-center justify-center bg-[#313338] text-white">
        <Loader2 className="w-12 h-12 animate-spin text-[#5865F2]" />
      </div>
    );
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
      <NotificationProvider>
        <Router>
          <AppContent />
        </Router>
      </NotificationProvider>
    </AuthProvider>
  );
}
