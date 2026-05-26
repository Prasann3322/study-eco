import React, { useState, useEffect } from 'react';
import { db } from '../../lib/firebase';
import { collection, query, getDocs, orderBy, where, deleteDoc, doc, setDoc, serverTimestamp } from 'firebase/firestore';
import { 
  Search, 
  User, 
  Mail, 
  Calendar, 
  ExternalLink,
  Filter,
  MoreVertical,
  LogIn,
  Trash2,
  Shield,
  ShieldCheck,
  Building,
  UserCheck
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { Link, useNavigate } from 'react-router-dom';
import { format } from 'date-fns';
import { useAuth } from '../../context/AuthContext';
import { ADMIN_EMAILS } from '../../lib/admin';

export default function GlobalUserRegistry() {
  const [users, setUsers] = useState<any[]>([]);
  const [rooms, setRooms] = useState<string[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [loading, setLoading] = useState(true);
  const [filterRoom, setFilterRoom] = useState('all');
  const [filterRole, setFilterRole] = useState('all');
  const { impersonate, isSuperAdmin } = useAuth();
  const navigate = useNavigate();

  const [userToDelete, setUserToDelete] = useState<{ id: string, name: string } | null>(null);
  const [wipeConfirmOpen, setWipeConfirmOpen] = useState(false);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  const showToast = (message: string, type: 'success' | 'error') => {
    setToast({ message, type });
  };

  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => setToast(null), 4000);
      return () => clearTimeout(timer);
    }
  }, [toast]);

  const fetchFullData = async () => {
    setLoading(true);
    try {
      // Fetch all rooms for filter
      const roomsSnap = await getDocs(collection(db, 'rooms'));
      const rList = roomsSnap.docs.map(doc => doc.id);
      if (!rList.includes('global')) rList.unshift('global');
      setRooms(rList);

      // Fetch all users
      const usersSnap = await getDocs(collection(db, 'users'));
      const fetchedUsers = usersSnap.docs.map(doc => ({ id: doc.id, ...doc.data() as any }));
      
      // Sort by lastSeen desc (handling Firestore timestamp or string)
      fetchedUsers.sort((a: any, b: any) => {
        const aTime = a.lastSeen?.toDate ? a.lastSeen.toDate().getTime() : (a.lastSeen ? new Date(a.lastSeen).getTime() : 0);
        const bTime = b.lastSeen?.toDate ? b.lastSeen.toDate().getTime() : (b.lastSeen ? new Date(b.lastSeen).getTime() : 0);
        return bTime - aTime;
      });
      
      setUsers(fetchedUsers);
    } catch (err) {
      console.error('Error fetching global user registry:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isSuperAdmin) {
      fetchFullData();
    }
  }, [isSuperAdmin]);

  const executeDeleteUser = async (userId: string) => {
    setUserToDelete(null);
    try {
      // 1. Purge user-nested collections
      const subcolNames = ['todos', 'dailyStats', 'lastRead', 'mentions'];
      for (const sub of subcolNames) {
        try {
          const tempSnap = await getDocs(collection(db, 'users', userId, sub));
          await Promise.all(tempSnap.docs.map(d => deleteDoc(d.ref)));
        } catch (e) {
          // Ignore gracefully
        }
      }

      // 2. Fetch all rooms and clear their todos & progress stats
      const roomsSnap = await getDocs(collection(db, 'rooms'));
      const activeRoomsList = roomsSnap.docs.map(d => d.id);
      
      for (const rid of activeRoomsList) {
        try {
          const roomTodos = await getDocs(collection(db, 'rooms', rid, 'users', userId, 'todos'));
          await Promise.all(roomTodos.docs.map(d => deleteDoc(d.ref)));

          const roomStats = await getDocs(collection(db, 'rooms', rid, 'users', userId, 'dailyStats'));
          await Promise.all(roomStats.docs.map(d => deleteDoc(d.ref)));
        } catch (e) {
          // Ignore
        }
      }

      // 3. Purge main user document
      await deleteDoc(doc(db, 'users', userId));

      // 4. Delete user from Firebase Auth via server API
      try {
        await fetch('/api/admin/delete-user', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ uid: userId })
        });
      } catch (apiErr) {
        console.error("Failed to delete user from Auth database:", apiErr);
      }

      setUsers(prev => prev.filter(u => u.id !== userId));
      showToast("Operation successful: User and all progress records entirely purged.", "success");
    } catch (err: any) {
      console.error("Error deleting user:", err);
      const errMsg = err.code === 'permission-denied'
        ? "Delete Failed: Access Denied. Super-admin authorization failed on server."
        : (err.message || "An unexpected error occurred.");
      showToast(errMsg, "error");
    }
  };

  const executeWipeTestData = async () => {
    setWipeConfirmOpen(false);
    setLoading(true);
    try {
      const nonAdmins = users.filter(u => !ADMIN_EMAILS.includes(u.email) && u.role !== 'admin');
      if (nonAdmins.length === 0) {
        showToast("System Check: No regular user accounts found to purge.", "error");
        setLoading(false);
        return;
      }

      // Bulk rooms list
      const roomsSnap = await getDocs(collection(db, 'rooms'));
      const activeRoomsList = roomsSnap.docs.map(d => d.id);

      let count = 0;
      for (const u of nonAdmins) {
        // Clear subcollections
        const subcolNames = ['todos', 'dailyStats', 'lastRead', 'mentions'];
        for (const sub of subcolNames) {
          try {
            const tempSnap = await getDocs(collection(db, 'users', u.id, sub));
            await Promise.all(tempSnap.docs.map(d => deleteDoc(d.ref)));
          } catch (e) {}
        }

        for (const rid of activeRoomsList) {
          try {
            const roomTodos = await getDocs(collection(db, 'rooms', rid, 'users', u.id, 'todos'));
            await Promise.all(roomTodos.docs.map(d => deleteDoc(d.ref)));

            const roomStats = await getDocs(collection(db, 'rooms', rid, 'users', u.id, 'dailyStats'));
            await Promise.all(roomStats.docs.map(d => deleteDoc(d.ref)));
          } catch (e) {}
        }

        await deleteDoc(doc(db, 'users', u.id));

        // Delete user from Firebase Auth via server API
        try {
          await fetch('/api/admin/delete-user', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ uid: u.id })
          });
        } catch (apiErr) {
          console.error("Failed to delete user from Auth database:", apiErr);
        }

        count++;
      }
      
      setUsers(prev => prev.filter(u => ADMIN_EMAILS.includes(u.email) || u.role === 'admin'));
      showToast(`Global Reset Complete: ${count} identities and their data have been completely purged.`, "success");
    } catch (err: any) {
      console.error("Error during global wipe:", err);
      const errMsg = err.code === 'permission-denied'
        ? "Wipe Failed: Access Refused. Global reset requires higher authority credentials."
        : (err.message || "Database synchronization failed during wipe.");
      showToast(errMsg, "error");
    } finally {
      setLoading(false);
    }
  };

  const filteredUsers = users.filter(u => {
    const matchesSearch = 
      u.displayName?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      u.email?.toLowerCase().includes(searchTerm.toLowerCase());
    
    const matchesRoom = filterRoom === 'all' || u.roomId === filterRoom;
    
    const isActuallyAdmin = ADMIN_EMAILS.includes(u.email) || u.role === 'admin';
    const matchesRole = filterRole === 'all' || 
      (filterRole === 'admin' && isActuallyAdmin) ||
      (filterRole === 'user' && !isActuallyAdmin);

    return matchesSearch && matchesRoom && matchesRole;
  });

  if (!isSuperAdmin) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] text-center p-10">
        <Shield className="w-16 h-16 text-[#ED4245] mb-4 opacity-20" />
        <h2 className="text-xl font-bold text-[#ED4245]">Super Admin Access Only</h2>
        <p className="text-[var(--text-muted)] mt-2">This terminal requires system-level privileges to access global user registry.</p>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-8 max-w-[1600px] mx-auto">
      <header className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 mb-8 bg-[var(--bg-secondary)] p-6 rounded-3xl border border-[var(--border-subtle)] shadow-xl">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 md:w-14 md:h-14 bg-[#5865F2]/10 text-[#5865F2] rounded-2xl flex items-center justify-center shadow-lg shadow-[#5865F2]/5">
            <ShieldCheck className="w-7 h-7 md:w-8 md:h-8" />
          </div>
          <div>
            <h2 className="text-2xl md:text-3xl font-black text-[var(--header-primary)] tracking-tight">System Registry</h2>
            <div className="flex items-center gap-2 mt-1">
              <span className="text-[10px] md:text-xs font-bold text-[var(--text-muted)] uppercase tracking-wider">Active Monitoring</span>
              <div className="w-1.5 h-1.5 rounded-full bg-[#23A559] animate-pulse" />
              <span className="text-[10px] md:text-xs font-mono text-[#23A559] font-bold">{users.length} Identities Found</span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
           <button 
                onClick={() => setWipeConfirmOpen(true)}
                disabled={loading}
                className="flex items-center gap-2 px-5 py-2.5 bg-[#ED4245]/10 text-[#ED4245] hover:bg-[#ED4245] hover:text-white rounded-xl text-xs md:text-sm font-black uppercase tracking-widest transition-all shadow-md active:scale-95 disabled:opacity-50"
           >
                <Trash2 className="w-4 h-4 md:w-5 md:h-5" />
                Global Reset
           </button>
           <button 
                onClick={fetchFullData}
                disabled={loading}
                className="px-5 py-2.5 bg-[#5865F2]/10 text-[#5865F2] hover:bg-[#5865F2] hover:text-white rounded-xl text-xs md:text-sm font-black uppercase tracking-widest transition-all shadow-md active:scale-95 disabled:opacity-50"
           >
                Refresh Data
           </button>
        </div>
      </header>

      {/* Control Panel */}
      <div className="bg-[var(--bg-secondary)] p-5 md:p-6 rounded-2xl border border-[var(--border-subtle)] shadow-xl mb-8">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-5">
          <div className="md:col-span-2 relative">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 md:w-5 md:h-5 text-[var(--text-muted)]" />
            <input 
              type="text" 
              placeholder="Filter by name, email, or UID..."
              className="w-full bg-[var(--bg-tertiary)] border border-[var(--border-subtle)] rounded-xl pl-12 pr-4 py-3 text-sm md:text-base focus:outline-none focus:border-[#5865F2] transition-all text-[var(--text-normal)] placeholder:text-[var(--text-muted)]/50"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>

          <div className="flex items-center gap-3 bg-[var(--bg-tertiary)] px-4 py-3 rounded-xl border border-[var(--border-subtle)]">
            <Building className="w-4 h-4 md:w-5 md:h-5 text-[var(--text-muted)] shrink-0" />
            <select 
              value={filterRoom}
              onChange={(e) => setFilterRoom(e.target.value)}
              className="w-full bg-transparent text-sm font-bold focus:outline-none text-[var(--text-normal)]"
            >
              <option value="all">Everywhere</option>
              {rooms.map(r => <option key={r} value={r}>{r}</option>)}
            </select>
          </div>

          <div className="flex items-center gap-3 bg-[var(--bg-tertiary)] px-4 py-3 rounded-xl border border-[var(--border-subtle)]">
            <Filter className="w-4 h-4 md:w-5 md:h-5 text-[var(--text-muted)] shrink-0" />
            <select 
              value={filterRole}
              onChange={(e) => setFilterRole(e.target.value)}
              className="w-full bg-transparent text-sm font-bold focus:outline-none text-[var(--text-normal)]"
            >
              <option value="all">All Roles</option>
              <option value="user">Regular User</option>
              <option value="admin">Admin / Staff</option>
            </select>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="flex flex-col items-center justify-center py-32 space-y-4">
          <div className="animate-spin rounded-full h-16 w-16 border-t-4 border-[#5865F2] border-opacity-20 border-t-[#5865F2]"></div>
          <p className="text-sm font-black text-[#5865F2] uppercase tracking-[0.3em] animate-pulse">Syncing Database...</p>
        </div>
      ) : (
        <div className="bg-[var(--bg-secondary)] rounded-2xl border border-[var(--border-subtle)] shadow-2xl overflow-hidden">
          <div className="overflow-x-auto custom-scrollbar">
            <table className="w-full text-left border-collapse min-w-[1000px]">
              <thead>
                <tr className="bg-[var(--bg-tertiary)]/80 text-[var(--text-muted)] text-[10px] font-black uppercase tracking-widest border-b border-[var(--border-subtle)]">
                  <th className="px-6 py-5">User Profile & Identity</th>
                  <th className="px-6 py-5">Room Assignment</th>
                  <th className="px-6 py-5">Authority Level</th>
                  <th className="px-6 py-5">Pulse / Activity</th>
                  <th className="px-6 py-5 text-right">System Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {filteredUsers.map((u) => {
                  const isAdmin = ADMIN_EMAILS.includes(u.email) || u.role === 'admin';
                  return (
                    <tr key={u.id} className="hover:bg-[var(--bg-modifier-hover)] transition-colors group">
                      <td className="px-6 py-5">
                        <div className="flex items-center gap-4">
                          <div className="relative">
                            <img src={u.photoURL} className="w-11 h-11 rounded-full object-cover border-2 border-[var(--border-subtle)] group-hover:border-[#5865F2]/40 transition-all" />
                            {isAdmin && (
                                <div className="absolute -bottom-1 -right-1 w-5 h-5 bg-amber-500 rounded-full flex items-center justify-center border-2 border-[var(--bg-secondary)]" title="System Administrator">
                                    <Shield className="w-3 h-3 text-white fill-white" />
                                </div>
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="font-bold text-[var(--text-normal)] text-sm md:text-base group-hover:text-[var(--header-primary)] transition-colors truncate">
                                {u.displayName}
                            </div>
                            <div className="text-[10px] md:text-xs text-[var(--text-muted)] flex items-center gap-1 font-medium truncate opacity-70">
                              <Mail className="w-3 h-3 shrink-0" /> {u.email}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-6 py-5">
                        <div className="flex items-center gap-2">
                          <span className="px-2.5 py-1.5 bg-[var(--bg-tertiary)] text-[var(--text-normal)] rounded-lg border border-[var(--border-subtle)] text-[10px] md:text-xs font-mono font-black uppercase tracking-wider group-hover:border-[#5865F2]/30 transition-all">
                            {u.roomId || 'global'}
                          </span>
                        </div>
                      </td>
                      <td className="px-6 py-5">
                        <div className="flex items-center gap-2">
                           <span className={`px-2.5 py-1 rounded-md text-[9px] md:text-[10px] font-black uppercase tracking-widest flex items-center gap-1.5 ${
                                isAdmin 
                                ? 'bg-amber-500/10 text-amber-500 border border-amber-500/20' 
                                : 'bg-[#5865F2]/10 text-[#5865F2] border border-[#5865F2]/20'
                            }`}>
                                {isAdmin ? <ShieldCheck className="w-3 h-3" /> : <UserCheck className="w-3 h-3" />}
                                {isAdmin ? (ADMIN_EMAILS.includes(u.email) ? 'Super Admin' : 'Room Admin') : 'Verified User'}
                            </span>
                        </div>
                      </td>
                      <td className="px-6 py-5 whitespace-nowrap">
                        <div className="space-y-1">
                            <div className="text-[10px] md:text-xs text-[var(--text-normal)] font-bold">
                                {u.lastSeen ? format(u.lastSeen.toDate ? u.lastSeen.toDate() : new Date(u.lastSeen), 'MMM d, yyyy') : 'Inactive'}
                            </div>
                            <div className="text-[9px] md:text-[10px] text-[var(--text-muted)] font-medium uppercase tracking-widest">
                                {u.lastSeen ? format(u.lastSeen.toDate ? u.lastSeen.toDate() : new Date(u.lastSeen), 'HH:mm:ss') : 'No record'}
                            </div>
                        </div>
                      </td>
                      <td className="px-6 py-5 text-right">
                        <div className="flex items-center justify-end gap-2 lg:opacity-0 lg:group-hover:opacity-100 transition-all translate-x-2 lg:group-hover:translate-x-0">
                          {!isAdmin && (
                            <button 
                              onClick={() => setUserToDelete({ id: u.id, name: u.displayName })}
                              className="w-9 h-9 md:w-11 md:h-11 bg-[#ED4245]/10 text-[#ED4245] hover:bg-[#ED4245] hover:text-white rounded-xl transition-all flex items-center justify-center shadow-sm"
                              title="Delete Record"
                            >
                              <Trash2 className="w-4 h-4 md:w-5 md:h-5" />
                            </button>
                          )}
                          <Link 
                            to={`/admin/user/${u.id}`}
                            className="w-9 h-9 md:w-11 md:h-11 bg-[#5865F2]/10 text-[#5865F2] hover:bg-[#5865F2] hover:text-white rounded-xl transition-all flex items-center justify-center shadow-sm"
                            title="Inspect Profile"
                          >
                            <ExternalLink className="w-4 h-4 md:w-5 md:h-5" />
                          </Link>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          
          {filteredUsers.length === 0 && (
            <div className="py-24 text-center">
                <div className="w-20 h-20 bg-[var(--bg-tertiary)] rounded-full flex items-center justify-center mx-auto mb-6 border border-[var(--border-subtle)]">
                    <Search className="w-8 h-8 text-[var(--text-muted)] opacity-20" />
                </div>
                <h3 className="text-lg font-bold text-[var(--header-primary)]">No matching identities found</h3>
                <p className="text-[var(--text-muted)] text-sm max-w-sm mx-auto mt-2 px-6">We couldn't find any users matching your current search parameters and filters.</p>
                <button 
                    onClick={() => { setSearchTerm(''); setFilterRoom('all'); setFilterRole('all'); }}
                    className="mt-6 text-[#5865F2] text-sm font-black uppercase tracking-widest hover:underline"
                >
                    Clear All Filters
                </button>
            </div>
          )}
        </div>
      )}

      {/* Toast Notification */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className={`fixed top-4 right-4 z-[999] flex items-center gap-2 px-4 py-3 rounded-xl shadow-2xl border text-xs font-bold uppercase tracking-wider ${
              toast.type === 'success' 
                ? 'bg-[#23A559]/20 text-[#23A559] border-[#23A559]/40 bg-zinc-950' 
                : 'bg-[#ED4245]/20 text-[#ED4245] border-[#ED4245]/40 bg-zinc-950'
            }`}
          >
            <div className={`w-2 h-2 rounded-full ${toast.type === 'success' ? 'bg-[#23A559]' : 'bg-[#ED4245]'}`} />
            {toast.message}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Delete User Modal */}
      <AnimatePresence>
        {userToDelete && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 text-left">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-[var(--bg-secondary)] border border-[var(--border-subtle)] rounded-2xl max-w-md w-full p-6 shadow-2xl"
            >
              <div className="flex items-center gap-3 text-[#ED4245] mb-4">
                <Trash2 className="w-6 h-6" />
                <h3 className="text-lg font-bold uppercase tracking-wide">Purge User Profile</h3>
              </div>
              <p className="text-sm text-[var(--text-normal)] mb-6 leading-relaxed">
                Are you absolutely sure you want to <span className="text-[#ED4245] font-black underline">PERMANENTLY</span> delete <strong className="text-[var(--header-primary)]">"{userToDelete.name}"</strong>? This will wipe their profile document and all data across all channels/rooms from the database entirely.
              </p>
              <div className="flex items-center justify-end gap-3 font-semibold">
                <button
                  type="button"
                  onClick={() => setUserToDelete(null)}
                  className="px-4 py-2 text-xs bg-[var(--bg-tertiary)] border border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--header-primary)] hover:border-[var(--text-normal)] rounded-xl transition-all uppercase tracking-wider"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => executeDeleteUser(userToDelete.id)}
                  className="px-4 py-2 text-xs bg-[#ED4245] text-white hover:bg-[#c93235] rounded-xl transition-all uppercase tracking-wider"
                >
                  Confirm Delete
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Wipe All Users Modal */}
      <AnimatePresence>
        {wipeConfirmOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 text-left">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-[var(--bg-secondary)] border border-[var(--border-subtle)] rounded-2xl max-w-md w-full p-6 shadow-2xl"
            >
              <div className="flex items-center gap-3 text-[#ED4245] mb-4">
                <Trash2 className="w-6 h-6 animate-bounce" />
                <h3 className="text-lg md:text-xl font-bold uppercase tracking-wide font-black">System Override Wipe</h3>
              </div>
              
              <p className="text-xs md:text-sm text-[var(--text-normal)] mb-6 leading-relaxed">
                You are initiating a global system reset. Every single non-admin user profile along with their activity files will be completely deleted.
              </p>

              <p className="text-xs text-[#ED4245] mb-6 bg-[#ED4245]/10 p-3 rounded-lg border border-[#ED4245]/30">
                SECURITY WARNING: This action is completely irreversible and cannot be canceled once started!
              </p>

              <div className="flex items-center justify-end gap-3 font-semibold">
                <button
                  type="button"
                  onClick={() => setWipeConfirmOpen(false)}
                  className="px-4 py-2 text-xs bg-[var(--bg-tertiary)] border border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--header-primary)] hover:border-[var(--text-normal)] rounded-xl transition-all uppercase tracking-wider"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={executeWipeTestData}
                  className="px-4 py-2 text-xs bg-[#ED4245] text-white hover:bg-[#c93235] rounded-xl transition-all uppercase tracking-wider"
                >
                  Authorize Wipe
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <footer className="mt-8 flex flex-col md:flex-row items-center justify-between gap-4 text-[var(--text-muted)] text-[10px] md:text-sm font-medium px-4">
        <div className="flex items-center gap-4">
            <div className="flex items-center gap-1.5">
                <div className="w-2 h-2 rounded-full bg-amber-500" />
                <span>Super Admin Protected Terminal</span>
            </div>
            <div className="flex items-center gap-1.5">
                <div className="w-2 h-2 rounded-full bg-[#5865F2]" />
                <span>Encrypted Registry Sync</span>
            </div>
        </div>
        <p>© 2026 AdminSuite™ Core • User Database v4.2.0</p>
      </footer>
    </div>
  );
}
