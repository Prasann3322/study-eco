import React, { useState, useEffect } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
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
  Terminal
} from 'lucide-react';
import { auth, db } from '../../lib/firebase';
import { signOut } from 'firebase/auth';
import { useAuth } from '../../context/AuthContext';
import { collection, getDocs } from 'firebase/firestore';

interface AdminLayoutProps {
  children: React.ReactNode;
}

export default function AdminLayout({ children }: AdminLayoutProps) {
  const navigate = useNavigate();
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const { roomId, isSuperAdmin, userRole, adminRoomId, setRoomId } = useAuth();
  const [rooms, setRooms] = useState<string[]>([]);
  const [isLightMode, setIsLightMode] = useState(() => {
    return localStorage.getItem('admin-theme') === 'light';
  });

  // Guard Condition: If logged-in user is NOT Super Admin AND their profile's adminRoomId !== active state roomId, block view and show overlay.
  const isAuthorized = isSuperAdmin || (userRole === 'admin' && adminRoomId === roomId);

  useEffect(() => {
    if (isSuperAdmin) {
      const fetchRooms = async () => {
        try {
          const snap = await getDocs(collection(db, 'rooms'));
          const rList = snap.docs.map(doc => doc.id);
          if (!rList.includes('global')) rList.unshift('global');
          setRooms(rList);
        } catch (err) {
          console.error("Error fetching rooms for super admin selector:", err);
        }
      };
      fetchRooms();
    }
  }, [isSuperAdmin]);

  useEffect(() => {
    if (isLightMode) {
      localStorage.setItem('admin-theme', 'light');
    } else {
      localStorage.setItem('admin-theme', 'dark');
    }
  }, [isLightMode]);

  const handleLogout = async () => {
    await signOut(auth);
    navigate('/login');
  };

  const toggleSidebar = () => setIsSidebarOpen(!isSidebarOpen);

  if (!isAuthorized) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen bg-[#1E1F22] text-white p-6">
        <div className="max-w-md w-full bg-[#2B2D31] p-8 rounded-2xl border border-[#ED4245]/30 shadow-2xl text-center">
          <div className="w-16 h-16 bg-[#ED4245]/10 text-[#ED4245] rounded-full flex items-center justify-center mx-auto mb-6">
            <ShieldCheck className="w-8 h-8" />
          </div>
          <h2 className="text-xl font-bold text-[#ED4245] mb-3">Unauthorized Access</h2>
          <p className="text-sm text-[#B5BAC1] mb-6">
            You do not have permission to manage this room.
          </p>
          <div className="text-xs font-mono bg-[#1E1F22] p-4 rounded-xl text-[#949BA4] mb-8 border border-[#3f4147] text-left space-y-1">
            <div><span className="text-[#5865F2] font-bold">Active Room ID:</span> <span className="text-white">{roomId || 'N/A'}</span></div>
            <div><span className="text-[#5865F2] font-bold">Your Designated Room:</span> <span className="text-white">{adminRoomId || 'None'}</span></div>
          </div>
          <button 
            onClick={handleLogout}
            className="w-full py-3 bg-[#5865F2] hover:bg-[#4752C4] text-white rounded-xl font-bold text-sm transition-colors shadow-lg"
          >
            Logout session
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={`flex h-screen bg-[var(--bg-primary)] text-[var(--text-normal)] font-sans overflow-hidden transition-colors duration-300 ${isLightMode ? 'light' : ''}`}>
      {/* Mobile Header */}
      <div className="lg:hidden fixed top-0 left-0 right-0 h-16 bg-[var(--bg-secondary)] border-b border-[var(--border-subtle)] flex items-center justify-between px-4 z-40">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 bg-[#5865F2] rounded-lg flex items-center justify-center">
            <ShieldCheck className="w-5 h-5 text-white" />
          </div>
          <span className="font-bold text-lg tracking-tight text-[var(--header-primary)]">Admin<span className="text-[#5865F2]">Suite</span></span>
        </div>
        <div className="flex items-center gap-2">
          <button 
            onClick={() => setIsLightMode(!isLightMode)}
            className="p-2 text-[var(--text-muted)] hover:text-[var(--text-normal)] transition-colors"
          >
            {isLightMode ? <Moon className="w-5 h-5" /> : <Sun className="w-5 h-5" />}
          </button>
          <button 
            onClick={toggleSidebar}
            className="p-2 text-[var(--text-muted)] hover:text-[var(--text-normal)] transition-colors"
          >
            {isSidebarOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
          </button>
        </div>
      </div>

      {/* Sidebar Overlay */}
      {isSidebarOpen && (
        <div 
          className="lg:hidden fixed inset-0 bg-black/50 backdrop-blur-sm z-40 transition-opacity"
          onClick={() => setIsSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside className={`
        fixed lg:static inset-y-0 left-0 w-64 bg-[var(--bg-secondary)] border-r border-[var(--border-subtle)] flex flex-col shadow-2xl z-50 transition-transform duration-300 lg:translate-x-0
        ${isSidebarOpen ? 'translate-x-0' : '-translate-x-full'}
      `}>
        <div className="p-6">
          <div className="hidden lg:flex items-center gap-3 mb-8 px-2">
            <div className="w-8 h-8 bg-[#5865F2] rounded-lg flex items-center justify-center">
              <ShieldCheck className="w-5 h-5 text-white" />
            </div>
            <span className="font-bold text-xl tracking-tight text-[var(--header-primary)]">Admin<span className="text-[#5865F2]">Suite</span></span>
          </div>

          {/* Active Room ID and Super Admin Swapper */}
          {isSuperAdmin ? (
            <div className="mx-2 mb-6 bg-[var(--bg-tertiary)] p-3 rounded-xl border border-[var(--border-subtle)]">
              <span className="text-[9px] font-black text-[#5865F2] uppercase tracking-wider block mb-2">👑 Super Admin Workspace</span>
              <select 
                value={roomId || ''} 
                onChange={(e) => setRoomId(e.target.value || null)}
                className="w-full bg-[var(--bg-secondary)] border border-[var(--border-subtle)] rounded-lg text-xs font-bold font-mono py-1.5 px-2 text-[var(--text-normal)] focus:outline-none focus:border-[#5865F2] transition-colors"
              >
                {rooms.map(r => (
                  <option key={r} value={r} className="font-mono">{r}</option>
                ))}
              </select>
            </div>
          ) : (
            <div className="mx-2 mb-6 px-4 py-3 bg-[var(--bg-tertiary)] rounded-xl border border-[var(--border-subtle)] flex flex-col gap-1">
              <span className="text-[8px] font-black text-[var(--text-muted)] uppercase tracking-widest leading-none">Active Room ID</span>
              <span className="text-xs font-bold text-[var(--text-normal)] font-mono truncate">{roomId || 'N/A'}</span>
            </div>
          )}

          <nav className="space-y-1 mt-12 lg:mt-0">
            <div className="hidden lg:flex items-center justify-between px-4 mb-4">
              <span className="text-[10px] font-black text-[var(--text-muted)] uppercase tracking-widest">Theme</span>
              <button 
                onClick={() => setIsLightMode(!isLightMode)}
                className="p-1.5 bg-[var(--bg-modifier-hover)] rounded-lg text-[var(--text-muted)] hover:text-[#5865F2] transition-all"
                title={isLightMode ? "Switch to Dark Mode" : "Switch to Light Mode"}
              >
                {isLightMode ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
              </button>
            </div>
            <AdminNavLink to="/admin" end onClick={() => setIsSidebarOpen(false)}>
              <LayoutDashboard className="w-5 h-5" />
              Overview
            </AdminNavLink>
            {isSuperAdmin && (
              <>
                <AdminNavLink to="/admin/feedbacks" onClick={() => setIsSidebarOpen(false)}>
                  <MessageSquare className="w-5 h-5" />
                  User Feedbacks
                </AdminNavLink>
                <AdminNavLink to="/admin/registry" onClick={() => setIsSidebarOpen(false)}>
                  <ShieldCheck className="w-5 h-5 text-amber-500" />
                  User Registry
                </AdminNavLink>
              </>
            )}
            <AdminNavLink to="/admin/metrics" onClick={() => setIsSidebarOpen(false)}>
              <FolderOpen className="w-5 h-5" />
              Metrics Config
            </AdminNavLink>
            <AdminNavLink to="/admin/users" onClick={() => setIsSidebarOpen(false)}>
              <Users className="w-5 h-5" />
              Users
            </AdminNavLink>
            <AdminNavLink to="/admin/announcements" onClick={() => setIsSidebarOpen(false)}>
              <Megaphone className="w-5 h-5" />
              Announcements
            </AdminNavLink>
            <AdminNavLink to="/admin/monitoring" onClick={() => setIsSidebarOpen(false)}>
              <MessageSquare className="w-5 h-5" />
              Monitoring
            </AdminNavLink>
            <AdminNavLink to="/admin/leaderboard" onClick={() => setIsSidebarOpen(false)}>
              <Trophy className="w-5 h-5" />
              Leaderboard
            </AdminNavLink>
          </nav>
        </div>

        <div className="mt-auto p-6 border-t border-[var(--border-subtle)] flex flex-col gap-2">
          <button 
            onClick={handleLogout}
            className="flex items-center gap-3 px-4 py-2.5 w-full rounded-xl text-white bg-[#ED4245] hover:bg-[#C03537] transition-all text-sm font-bold shadow-md shadow-[#ED4245]/10"
          >
            <LogOut className="w-5 h-5" />
            Logout
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 overflow-y-auto bg-[var(--bg-primary)] relative custom-scrollbar pt-16 lg:pt-0 w-full">
        <div className="max-w-[1920px] mx-auto">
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
        flex items-center gap-3 px-4 py-3 rounded-xl transition-all text-sm font-medium
        ${isActive 
          ? 'bg-[#5865F2] text-white shadow-lg shadow-[#5865F2]/20' 
          : 'text-[var(--text-muted)] hover:text-[var(--text-normal)] hover:bg-[var(--bg-modifier-hover)]'}
      `}
    >
      {children}
    </NavLink>
  );
}
