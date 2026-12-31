import React, { useState, useEffect } from 'react';
import { db } from '../../lib/firebase';
import { collection, getDocs, deleteDoc, doc } from 'firebase/firestore';
import { Search, ExternalLink, Trash2, Shield } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { Link } from 'react-router-dom';
import { format } from 'date-fns';
import { useAuth } from '../../context/AuthContext';
import { ADMIN_EMAILS } from '../../lib/admin';
import { getApiUrl, fetchWithTimeout } from '../../lib/api';

export default function GlobalUserRegistry() {
  const [users, setUsers] = useState<any[]>([]);
  const [rooms, setRooms] = useState<string[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [loading, setLoading] = useState(true);
  const [filterRoom, setFilterRoom] = useState('all');
  const [filterRole, setFilterRole] = useState('all');
  const { isSuperAdmin } = useAuth();

  const [userToDelete, setUserToDelete] = useState<{ id: string; name: string } | null>(null);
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
      const roomsSnap = await getDocs(collection(db, 'rooms'));
      const rList = roomsSnap.docs.map(doc => doc.id);
      if (!rList.includes('global')) rList.unshift('global');
      setRooms(rList);

      const usersSnap = await getDocs(collection(db, 'users'));
      const fetchedUsers = usersSnap.docs.map(doc => ({ id: doc.id, ...(doc.data() as any) }));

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
    const targetUser = users.find((u) => u.id === userId);
    if (targetUser && (ADMIN_EMAILS.includes((targetUser.email || '').toLowerCase()) || targetUser.role === 'admin')) {
      showToast('Admin accounts are protected and cannot be removed.', 'error');
      return;
    }
    try {
      const subcolNames = ['todos', 'dailyStats', 'lastRead', 'mentions'];
      for (const sub of subcolNames) {
        try {
          const tempSnap = await getDocs(collection(db, 'users', userId, sub));
          await Promise.all(tempSnap.docs.map(d => deleteDoc(d.ref)));
        } catch (e) {}
      }

      const roomsSnap = await getDocs(collection(db, 'rooms'));
      const activeRoomsList = roomsSnap.docs.map(d => d.id);

      for (const rid of activeRoomsList) {
        try {
          const roomTodos = await getDocs(collection(db, 'rooms', rid, 'users', userId, 'todos'));
          await Promise.all(roomTodos.docs.map(d => deleteDoc(d.ref)));

          const roomStats = await getDocs(collection(db, 'rooms', rid, 'users', userId, 'dailyStats'));
          await Promise.all(roomStats.docs.map(d => deleteDoc(d.ref)));
        } catch (e) {}
      }

      await deleteDoc(doc(db, 'users', userId));

      try {
        await fetchWithTimeout(getApiUrl('/api/admin/delete-user'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ uid: userId }),
        });
      } catch (apiErr) {
        console.error('Failed to delete user from Auth database:', apiErr);
      }

      setUsers(prev => prev.filter(u => u.id !== userId));
      showToast('User and all records removed.', 'success');
    } catch (err: any) {
      console.error('Error deleting user:', err);
      const errMsg = err.code === 'permission-denied'
        ? 'Access denied. Super admin privileges required.'
        : (err.message || 'An unexpected error occurred.');
      showToast(errMsg, 'error');
    }
  };

  const executeWipeTestData = async () => {
    setWipeConfirmOpen(false);
    setLoading(true);
    try {
      const nonAdmins = users.filter(
        u => !ADMIN_EMAILS.includes((u.email || '').toLowerCase()) && u.role !== 'admin'
      );
      if (nonAdmins.length === 0) {
        showToast('No regular user accounts found to remove.', 'error');
        setLoading(false);
        return;
      }

      const roomsSnap = await getDocs(collection(db, 'rooms'));
      const activeRoomsList = roomsSnap.docs.map(d => d.id);

      let count = 0;
      for (const u of nonAdmins) {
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

        try {
          await fetchWithTimeout(getApiUrl('/api/admin/delete-user'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ uid: u.id }),
          });
        } catch (apiErr) {
          console.error('Failed to delete user from Auth database:', apiErr);
        }

        count++;
      }

      setUsers(prev => prev.filter(u => ADMIN_EMAILS.includes(u.email) || u.role === 'admin'));
      showToast(`Removed ${count} user accounts across all rooms.`, 'success');
    } catch (err: any) {
      console.error('Error during global wipe:', err);
      const errMsg = err.code === 'permission-denied'
        ? 'Access denied. Super admin privileges required.'
        : (err.message || 'Global reset failed.');
      showToast(errMsg, 'error');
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
    const matchesRole =
      filterRole === 'all' ||
      (filterRole === 'admin' && isActuallyAdmin) ||
      (filterRole === 'user' && !isActuallyAdmin);

    return matchesSearch && matchesRoom && matchesRole;
  });

  if (!isSuperAdmin) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] text-center p-10 space-y-3">
        <Shield className="w-10 h-10 text-rose-500 opacity-50" />
        <h2 className="text-lg font-semibold text-[var(--header-primary)]">Super admin access only</h2>
        <p className="text-sm text-[var(--text-muted)]">You need elevated privileges to view the global user registry.</p>
      </div>
    );
  }

  return (
    <div className="px-5 py-8 md:px-10 md:py-10 space-y-8">
      <header className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 pb-6 border-b border-[var(--border-subtle)]">
        <div className="space-y-1">
          <h2 className="text-2xl md:text-3xl font-semibold text-[var(--header-primary)] tracking-tight">User registry</h2>
          <p className="text-sm text-[var(--text-muted)]">{users.length} accounts across all rooms.</p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={fetchFullData}
            disabled={loading}
            className="eco-btn-soft px-4 py-2 text-xs"
          >
            Refresh
          </button>
          <button
            onClick={() => setWipeConfirmOpen(true)}
            disabled={loading}
            className="rounded-full bg-rose-500/10 hover:bg-rose-500 text-rose-500 hover:text-white px-4 py-2 text-xs font-medium transition-colors flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Global reset
          </button>
        </div>
      </header>

      {/* Open Filters */}
      <div className="grid grid-cols-1 md:grid-cols-[1.6fr_1fr_1fr] gap-6">
        <div className="relative">
          <Search className="absolute left-0 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--text-muted)] pointer-events-none" />
          <input
            type="text"
            placeholder="Search by name or email..."
            className="w-full h-11 pl-7 pr-2 bg-transparent text-[var(--header-primary)] placeholder:text-[var(--text-muted)]/60 border-0 border-b border-[var(--border-subtle)] focus:border-[var(--accent)] focus:outline-none rounded-none transition-colors text-sm"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>
        <select
          value={filterRoom}
          onChange={(e) => setFilterRoom(e.target.value)}
          className="eco-field text-sm cursor-pointer"
        >
          <option value="all" className="bg-[var(--bg-secondary)]">All rooms</option>
          {rooms.map(r => (
            <option key={r} value={r} className="bg-[var(--bg-secondary)] font-mono">{r}</option>
          ))}
        </select>
        <select
          value={filterRole}
          onChange={(e) => setFilterRole(e.target.value)}
          className="eco-field text-sm cursor-pointer"
        >
          <option value="all" className="bg-[var(--bg-secondary)]">All roles</option>
          <option value="user" className="bg-[var(--bg-secondary)]">User</option>
          <option value="admin" className="bg-[var(--bg-secondary)]">Admin</option>
        </select>
      </div>

      {loading ? (
        <div className="py-20 flex flex-col items-center justify-center gap-3">
          <div className="w-7 h-7 border-2 border-[var(--accent)] border-t-transparent rounded-full animate-spin" />
          <p className="text-xs text-[var(--text-muted)]">Loading registry...</p>
        </div>
      ) : (
        <div className="overflow-x-auto custom-scrollbar">
          <table className="w-full text-left border-collapse min-w-[720px]">
            <thead>
              <tr className="text-[var(--text-muted)] text-xs font-medium border-b border-[var(--border-subtle)]">
                <th className="py-3 pr-4 font-medium">Member</th>
                <th className="py-3 px-4 font-medium">Room</th>
                <th className="py-3 px-4 font-medium">Role</th>
                <th className="py-3 px-4 font-medium">Last active</th>
                <th className="py-3 pl-4 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)] border-b border-[var(--border-subtle)]">
              {filteredUsers.map((u) => {
                const isAdmin = ADMIN_EMAILS.includes(u.email) || u.role === 'admin';
                return (
                  <tr key={u.id} className="hover:bg-[var(--header-primary)]/[0.02] transition-colors group">
                    <td className="py-4 pr-4">
                      <div className="flex items-center gap-3.5">
                        {u.photoURL ? (
                          <img src={u.photoURL} alt={u.displayName} className="w-9 h-9 rounded-full object-cover border border-[var(--border-subtle)] shrink-0" />
                        ) : (
                          <div className="w-9 h-9 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-semibold flex items-center justify-center shrink-0">
                            {(u.displayName || 'U')[0].toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="font-medium text-sm text-[var(--header-primary)] truncate">{u.displayName}</div>
                          <div className="text-xs text-[var(--text-muted)] truncate">{u.email}</div>
                        </div>
                      </div>
                    </td>
                    <td className="py-4 px-4">
                      <span className="text-xs font-mono text-[var(--text-normal)]">{u.roomId || 'global'}</span>
                    </td>
                    <td className="py-4 px-4">
                      <span className={`text-xs ${isAdmin ? 'text-amber-500' : 'text-[var(--accent)]'}`}>
                        {isAdmin ? (ADMIN_EMAILS.includes(u.email) ? 'Super admin' : 'Room admin') : 'User'}
                      </span>
                    </td>
                    <td className="py-4 px-4 whitespace-nowrap text-xs font-mono text-[var(--text-muted)]">
                      {u.lastSeen ? format(u.lastSeen.toDate ? u.lastSeen.toDate() : new Date(u.lastSeen), 'MMM d, HH:mm') : 'Inactive'}
                    </td>
                    <td className="py-4 pl-4 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <Link
                          to={`/admin/user/${u.id}`}
                          className="p-2 rounded-full text-[var(--text-muted)] hover:text-[var(--accent)] hover:bg-[var(--accent-soft)] transition-colors"
                          title="Inspect profile"
                        >
                          <ExternalLink className="w-4 h-4" />
                        </Link>
                        {!isAdmin && (
                          <button
                            onClick={() => setUserToDelete({ id: u.id, name: u.displayName })}
                            className="p-2 rounded-full text-[var(--text-muted)] hover:text-rose-500 hover:bg-rose-500/10 transition-colors cursor-pointer"
                            title="Delete user"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          {filteredUsers.length === 0 && (
            <div className="py-16 text-center space-y-2">
              <p className="text-sm text-[var(--text-muted)]">No matching users found.</p>
              <button
                onClick={() => {
                  setSearchTerm('');
                  setFilterRoom('all');
                  setFilterRole('all');
                }}
                className="text-xs font-medium text-[var(--accent)] hover:opacity-80 cursor-pointer"
              >
                Clear filters
              </button>
            </div>
          )}
        </div>
      )}

      {/* Toast */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: -16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -16 }}
            className={`fixed top-5 right-5 z-[999] flex items-center gap-2 px-4 py-2.5 rounded-full border text-xs font-medium bg-[var(--bg-floating)] ${
              toast.type === 'success'
                ? 'text-[var(--accent)] border-[var(--accent)]/30'
                : 'text-rose-500 border-rose-500/30'
            }`}
          >
            <div className={`w-1.5 h-1.5 rounded-full ${toast.type === 'success' ? 'bg-[var(--accent)]' : 'bg-rose-500'}`} />
            {toast.message}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Delete Modal */}
      <AnimatePresence>
        {userToDelete && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-4">
            <motion.div
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              className="bg-[var(--bg-floating)] border border-[var(--border-subtle)] rounded-2xl max-w-md w-full p-6 space-y-5"
            >
              <div className="space-y-2">
                <h3 className="text-lg font-semibold text-[var(--header-primary)]">Remove user?</h3>
                <p className="text-sm text-[var(--text-muted)] leading-relaxed">
                  This permanently deletes <strong className="text-[var(--header-primary)]">{userToDelete.name}</strong> and all associated data.
                </p>
              </div>
              <div className="flex items-center justify-end gap-2.5">
                <button type="button" onClick={() => setUserToDelete(null)} className="eco-btn-soft px-4 py-2 text-xs">Cancel</button>
                <button
                  type="button"
                  onClick={() => executeDeleteUser(userToDelete.id)}
                  className="rounded-full bg-rose-500 hover:bg-rose-600 text-white px-4 py-2 text-xs font-medium transition-colors cursor-pointer"
                >
                  Delete permanently
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Global Wipe Modal */}
      <AnimatePresence>
        {wipeConfirmOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-4">
            <motion.div
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              className="bg-[var(--bg-floating)] border border-[var(--border-subtle)] rounded-2xl max-w-md w-full p-6 space-y-5"
            >
              <div className="space-y-2">
                <h3 className="text-lg font-semibold text-[var(--header-primary)]">Global reset?</h3>
                <p className="text-sm text-[var(--text-muted)] leading-relaxed">
                  This permanently deletes every non-admin user account and activity record across all rooms. This cannot be undone.
                </p>
              </div>
              <div className="flex items-center justify-end gap-2.5">
                <button type="button" onClick={() => setWipeConfirmOpen(false)} className="eco-btn-soft px-4 py-2 text-xs">Cancel</button>
                <button
                  type="button"
                  onClick={executeWipeTestData}
                  className="rounded-full bg-rose-500 hover:bg-rose-600 text-white px-4 py-2 text-xs font-medium transition-colors cursor-pointer"
                >
                  Authorize reset
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
