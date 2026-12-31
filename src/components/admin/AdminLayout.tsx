import React, { useState, useEffect, useRef } from 'react';
import { NavLink, Link, useNavigate } from 'react-router-dom';
import { signOutStudyEco } from '../../lib/sign-out';
import {
  Users,
  ShieldCheck,
  LogOut,
  LayoutDashboard,
  MessageSquare,
  Megaphone,
  Trophy,
  Menu,
  X,
  Sun,
  Moon,
  FolderOpen,
  Bell,
  UserPlus,
} from 'lucide-react';
import { auth, db } from '../../lib/firebase';
import { signOut } from 'firebase/auth';
import { useAuth } from '../../context/AuthContext';
import { collection, doc, getDocs, limit, onSnapshot, orderBy, query, setDoc } from 'firebase/firestore';
import { soundService, SOUNDS } from '../../lib/audio';

interface AdminLayoutProps {
  children: React.ReactNode;
}

export default function AdminLayout({ children }: AdminLayoutProps) {
  const navigate = useNavigate();
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const { user, roomId, isSuperAdmin, userRole, adminRoomId, setRoomId } = useAuth();
  const [rooms, setRooms] = useState<string[]>([]);
  const [isLightMode, setIsLightMode] = useState(() =>
    document.documentElement.classList.contains('light')
  );
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [liveAlert, setLiveAlert] = useState<{ id: string; displayName: string; roomId: string } | null>(null);
  const notifInitializedRef = useRef(false);
  const seenNotifIdsRef = useRef<Set<string>>(new Set());
  const alertTimerRef = useRef<number | null>(null);

  const isAuthorized = isSuperAdmin || (userRole === 'admin' && adminRoomId === roomId);
  const activeRoomId = roomId || adminRoomId;

  useEffect(() => {
    if (isSuperAdmin) {
      const fetchRooms = async () => {
        try {
          const snap = await getDocs(collection(db, 'rooms'));
          const rList = snap.docs.map(doc => doc.id);
          if (!rList.includes('global')) rList.unshift('global');
          setRooms(rList);
        } catch (err) {
          console.error('Error fetching rooms for super admin selector:', err);
        }
      };
      fetchRooms();
    }
  }, [isSuperAdmin]);

  useEffect(() => {
    notifInitializedRef.current = false;
    seenNotifIdsRef.current = new Set();
    setUnreadNotifications(0);
    setLiveAlert(null);

    if (!isAuthorized || !activeRoomId) return;

    const notifQuery = query(
      collection(db, 'rooms', activeRoomId, 'adminNotifications'),
      orderBy('createdAt', 'desc'),
      limit(50)
    );

    const unsubscribe = onSnapshot(
      notifQuery,
      (snapshot) => {
        let unread = 0;
        let newestUnseen: { id: string; displayName: string; roomId: string } | null = null;

        snapshot.docs.forEach((docSnap) => {
          const data = docSnap.data();
          const isRead = Boolean(data.read);
          if (!isRead) unread += 1;

          if (!seenNotifIdsRef.current.has(docSnap.id)) {
            seenNotifIdsRef.current.add(docSnap.id);
            if (notifInitializedRef.current && !isRead && !newestUnseen) {
              newestUnseen = {
                id: docSnap.id,
                displayName: data.displayName || 'New member',
                roomId: data.roomId || activeRoomId,
              };
            }
          }
        });

        setUnreadNotifications(unread);
        notifInitializedRef.current = true;

        if (newestUnseen) {
          setLiveAlert(newestUnseen);
          soundService.play(SOUNDS.MESSAGE);
          if (alertTimerRef.current) window.clearTimeout(alertTimerRef.current);
          alertTimerRef.current = window.setTimeout(() => {
            setLiveAlert(null);
          }, 6000);
        }
      },
      (err) => {
        console.warn('[AdminLayout] Notification badge listener warning:', err);
      }
    );

    return () => {
      unsubscribe();
      if (alertTimerRef.current) {
        window.clearTimeout(alertTimerRef.current);
        alertTimerRef.current = null;
      }
    };
  }, [isAuthorized, activeRoomId]);

  useEffect(() => {
    const syncTheme = () => {
      setIsLightMode(document.documentElement.classList.contains('light'));
    };

    syncTheme();
    const observer = new MutationObserver(syncTheme);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    });

    return () => observer.disconnect();
  }, []);

  const handleToggleTheme = async () => {
    const nextIsLight = !document.documentElement.classList.contains('light');
    const nextTheme: 'dark' | 'light' = nextIsLight ? 'light' : 'dark';

    document.documentElement.classList.toggle('light', nextIsLight);
    setIsLightMode(nextIsLight);
    localStorage.setItem('admin-theme', nextTheme);

    if (user?.uid) {
      try {
        await setDoc(doc(db, 'users', user.uid), { theme: nextTheme }, { merge: true });
      } catch (err) {
        console.warn('[AdminLayout] Failed to persist theme preference:', err);
      }
    }
  };

  const handleLogout = async () => {
    await signOut(auth);
    navigate('/login');
  };

  if (!isAuthorized) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen bg-[var(--bg-primary)] text-[var(--text-normal)] p-6">
        <div className="max-w-sm w-full text-center space-y-6">
          <div className="w-12 h-12 rounded-full bg-rose-500/10 text-rose-500 flex items-center justify-center mx-auto">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div className="space-y-2">
            <h2 className="text-xl font-semibold text-[var(--header-primary)] tracking-tight">Unauthorized access</h2>
            <p className="text-sm text-[var(--text-muted)] leading-relaxed">
              You do not have permission to manage this room.
            </p>
          </div>
          <div className="py-4 border-t border-b border-[var(--border-subtle)] text-left space-y-2 text-xs">
            <div className="flex justify-between gap-4">
              <span className="text-[var(--text-muted)]">Active room</span>
              <span className="font-mono text-[var(--header-primary)]">{roomId || 'N/A'}</span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-[var(--text-muted)]">Your room</span>
              <span className="font-mono text-[var(--header-primary)]">{adminRoomId || 'None'}</span>
            </div>
          </div>
          <button
            onClick={handleLogout}
            className="eco-btn-primary w-full py-2.5 text-sm"
          >
            Sign out
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen bg-[var(--bg-primary)] text-[var(--text-normal)] font-sans overflow-hidden transition-colors duration-200">
      {/* Mobile Header */}
      <div className="lg:hidden fixed top-0 left-0 right-0 h-14 bg-[var(--bg-primary)]/95 backdrop-blur-md border-b border-[var(--border-subtle)] flex items-center justify-between px-4 z-40">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 bg-[var(--accent-soft)] text-[var(--accent)] rounded-full flex items-center justify-center">
            <ShieldCheck className="w-4 h-4" />
          </div>
          <span className="font-semibold text-[15px] tracking-tight text-[var(--header-primary)]">
            Study Eco <span className="text-[var(--text-muted)] font-normal">Admin</span>
          </span>
        </div>
        <div className="flex items-center gap-1">
          <Link
            to="/admin/notifications"
            className="relative p-2 rounded-full text-[var(--text-muted)] hover:text-[var(--header-primary)] hover:bg-[var(--header-primary)]/[0.05] transition-colors"
            aria-label="Notifications"
          >
            <Bell className="w-4 h-4" />
            {unreadNotifications > 0 && (
              <span className="absolute top-1 right-1 min-w-[16px] h-4 px-1 rounded-full bg-[var(--accent)] text-[var(--accent-text-on)] text-[10px] font-semibold flex items-center justify-center leading-none">
                {unreadNotifications > 99 ? '99+' : unreadNotifications}
              </span>
            )}
          </Link>
          <button
            type="button"
            onClick={handleToggleTheme}
            className="p-2 rounded-full text-[var(--text-muted)] hover:text-[var(--header-primary)] hover:bg-[var(--header-primary)]/[0.05] transition-colors cursor-pointer"
            aria-label={isLightMode ? 'Switch to dark mode' : 'Switch to light mode'}
          >
            {isLightMode ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
          </button>
          <button
            onClick={() => setIsSidebarOpen(!isSidebarOpen)}
            className="p-2 rounded-full text-[var(--text-muted)] hover:text-[var(--header-primary)] hover:bg-[var(--header-primary)]/[0.05] transition-colors cursor-pointer"
            aria-label="Toggle navigation"
          >
            {isSidebarOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Sidebar Overlay */}
      {isSidebarOpen && (
        <div
          className="lg:hidden fixed inset-0 bg-black/50 backdrop-blur-[2px] z-40"
          onClick={() => setIsSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside className={`
        fixed lg:static inset-y-0 left-0 w-64 bg-[var(--bg-secondary)] border-r border-[var(--border-subtle)] flex flex-col z-50 transition-transform duration-300 lg:translate-x-0 shrink-0
        ${isSidebarOpen ? 'translate-x-0' : '-translate-x-full'}
      `}>
        <div className="px-5 pt-6 pb-4 flex flex-col flex-1 overflow-y-auto custom-scrollbar">
          <div className="hidden lg:flex items-center justify-between mb-6 px-1">
            <div className="flex items-center gap-2.5">
              <div className="w-7 h-7 bg-[var(--accent-soft)] text-[var(--accent)] rounded-full flex items-center justify-center">
                <ShieldCheck className="w-4 h-4" />
              </div>
              <span className="font-semibold text-[15px] tracking-tight text-[var(--header-primary)]">
                Study Eco <span className="text-[var(--text-muted)] font-normal">Admin</span>
              </span>
            </div>
            <button
              type="button"
              onClick={handleToggleTheme}
              className="p-1.5 rounded-full text-[var(--text-muted)] hover:text-[var(--header-primary)] hover:bg-[var(--header-primary)]/[0.06] transition-colors cursor-pointer"
              title={isLightMode ? 'Switch to dark mode' : 'Switch to light mode'}
              aria-label={isLightMode ? 'Switch to dark mode' : 'Switch to light mode'}
            >
              {isLightMode ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </button>
          </div>

          {/* Room Context */}
          <div className="mb-6 pb-5 border-b border-[var(--border-subtle)] px-1 mt-12 lg:mt-0">
            {isSuperAdmin ? (
              <div className="space-y-1.5">
                <span className="text-xs text-[var(--accent)] font-medium block">Super admin workspace</span>
                <select
                  value={roomId || ''}
                  onChange={(e) => setRoomId(e.target.value || null)}
                  className="w-full bg-transparent border-0 border-b border-[var(--border-subtle)] focus:border-[var(--accent)] py-2 px-0 text-sm font-mono text-[var(--header-primary)] focus:outline-none transition-colors cursor-pointer"
                >
                  {rooms.map(r => (
                    <option key={r} value={r} className="bg-[var(--bg-secondary)] text-[var(--header-primary)] font-mono">
                      {r}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="space-y-1">
                <span className="text-xs text-[var(--text-muted)] block">Active room</span>
                <span className="text-sm font-medium font-mono text-[var(--header-primary)] truncate block">{roomId || 'N/A'}</span>
              </div>
            )}
          </div>

          <nav className="space-y-0.5">
            <AdminNavLink to="/admin" end onClick={() => setIsSidebarOpen(false)}>
              <LayoutDashboard className="w-4 h-4" />
              Overview
            </AdminNavLink>
            {isSuperAdmin && (
              <>
                <AdminNavLink to="/admin/feedbacks" onClick={() => setIsSidebarOpen(false)}>
                  <MessageSquare className="w-4 h-4" />
                  Feedbacks
                </AdminNavLink>
                <AdminNavLink to="/admin/registry" onClick={() => setIsSidebarOpen(false)}>
                  <ShieldCheck className="w-4 h-4" />
                  User registry
                </AdminNavLink>
              </>
            )}
            <AdminNavLink to="/admin/metrics" onClick={() => setIsSidebarOpen(false)}>
              <FolderOpen className="w-4 h-4" />
              Metrics
            </AdminNavLink>
            <AdminNavLink to="/admin/users" onClick={() => setIsSidebarOpen(false)}>
              <Users className="w-4 h-4" />
              Users
            </AdminNavLink>
            <AdminNavLink to="/admin/notifications" onClick={() => setIsSidebarOpen(false)}>
              <Bell className="w-4 h-4 shrink-0" />
              <span className="flex-1 text-left">Notifications</span>
              {unreadNotifications > 0 && (
                <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-[var(--accent)] text-[var(--accent-text-on)] text-[11px] font-semibold flex items-center justify-center leading-none">
                  {unreadNotifications > 99 ? '99+' : unreadNotifications}
                </span>
              )}
            </AdminNavLink>
            <AdminNavLink to="/admin/announcements" onClick={() => setIsSidebarOpen(false)}>
              <Megaphone className="w-4 h-4" />
              Announcements
            </AdminNavLink>
            <AdminNavLink to="/admin/monitoring" onClick={() => setIsSidebarOpen(false)}>
              <MessageSquare className="w-4 h-4" />
              Monitoring
            </AdminNavLink>
            <AdminNavLink to="/admin/leaderboard" onClick={() => setIsSidebarOpen(false)}>
              <Trophy className="w-4 h-4" />
              Leaderboard
            </AdminNavLink>
          </nav>
        </div>

        <div className="p-5 border-t border-[var(--border-subtle)]">
          <button
            onClick={handleLogout}
            className="flex items-center justify-between px-3.5 py-2 w-full rounded-full text-rose-500 hover:bg-rose-500/10 transition-colors text-sm font-medium cursor-pointer"
          >
            <span>Log out</span>
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </aside>

      {/* Live New Member Toast */}
      {liveAlert && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-16 lg:top-5 right-4 lg:right-6 z-50 w-[min(340px,calc(100vw-2rem))] rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-subtle)] shadow-xl p-3.5 flex items-start gap-3"
        >
          <div className="w-9 h-9 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
            <UserPlus className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex-1 space-y-1">
            <p className="text-sm font-medium text-[var(--header-primary)] leading-snug">
              New member joined
            </p>
            <p className="text-xs text-[var(--text-muted)] leading-snug">
              <span className="font-medium text-[var(--header-primary)]">{liveAlert.displayName}</span>{' '}
              joined room <span className="font-mono">{liveAlert.roomId}</span>.
            </p>
            <Link
              to="/admin/notifications"
              onClick={() => setLiveAlert(null)}
              className="inline-block pt-0.5 text-xs font-medium text-[var(--accent)] hover:underline underline-offset-2"
            >
              View notifications
            </Link>
          </div>
          <button
            type="button"
            onClick={() => setLiveAlert(null)}
            className="p-1 rounded-full text-[var(--text-muted)] hover:text-[var(--header-primary)] transition-colors cursor-pointer"
            aria-label="Dismiss alert"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 overflow-y-auto bg-[var(--bg-primary)] relative custom-scrollbar pt-14 lg:pt-0 w-full">
        <div className="max-w-[1600px] mx-auto">
          {children}
        </div>
      </main>
    </div>
  );
}

function AdminNavLink({ to, children, end = false, onClick }: { to: string, children: React.ReactNode, end?: boolean, onClick?: () => void }) {
  return (
    <NavLink
      to={to}
      end={end}
      onClick={onClick}
      className={({ isActive }) => `
        flex items-center gap-2.5 px-3.5 py-2 rounded-full transition-colors text-sm touch-manipulation select-none [&>*]:pointer-events-none
        ${isActive
          ? 'bg-[var(--header-primary)]/[0.08] text-[var(--header-primary)] font-medium'
          : 'text-[var(--text-muted)] hover:text-[var(--header-primary)] hover:bg-[var(--header-primary)]/[0.04]'}
      `}
    >
      {children}
    </NavLink>
  );
}
