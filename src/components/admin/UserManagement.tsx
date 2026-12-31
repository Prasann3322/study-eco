import React, { useState, useEffect } from 'react';
import { db } from '../../lib/firebase';
import { collection, query, getDocs, where, deleteDoc, doc, onSnapshot } from 'firebase/firestore';
import { Search, User, Trash2 } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { Link, useNavigate } from 'react-router-dom';
import { format } from 'date-fns';
import { useAuth } from '../../context/AuthContext';
import { ADMIN_EMAILS } from '../../lib/admin';
import { getApiUrl, fetchWithTimeout } from '../../lib/api';

export default function UserManagement() {
  const [users, setUsers] = useState<any[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [loading, setLoading] = useState(true);
  const [isWiping, setIsWiping] = useState(false);
  const { impersonate, roomId, isSuperAdmin } = useAuth();
  const navigate = useNavigate();

  const [userToDelete, setUserToDelete] = useState<{ id: string; name: string } | null>(null);
  const [wipeConfirmOpen, setWipeConfirmOpen] = useState(false);
  const [wipeType, setWipeType] = useState<'room' | 'global'>('room');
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

  useEffect(() => {
    if (!roomId) {
      setLoading(false);
      return;
    }
    setLoading(true);

    let userQuery;
    if (roomId === 'global') {
      userQuery = collection(db, 'users');
    } else {
      userQuery = query(collection(db, 'users'), where('roomId', '==', roomId));
    }

    const unsubscribe = onSnapshot(
      userQuery,
      (snap) => {
        let fetchedUsers = snap.docs.map(doc => ({ id: doc.id, ...(doc.data() as any) }));

        if (roomId === 'global') {
          fetchedUsers = fetchedUsers.filter((u: any) => !u.roomId || u.roomId === 'global');
        }

        fetchedUsers = fetchedUsers.map((u: any) => {
          const emailLower = (u.email || '').toLowerCase();
          const isSuper = ADMIN_EMAILS.includes(emailLower);
          return {
            ...u,
            isSuperAdminUser: isSuper,
            isActuallyAdmin: isSuper || u.role === 'admin',
          };
        });

        fetchedUsers.sort((a: any, b: any) => {
          const aTime = a.lastSeen?.toDate ? a.lastSeen.toDate().getTime() : (a.lastSeen ? new Date(a.lastSeen).getTime() : 0);
          const bTime = b.lastSeen?.toDate ? b.lastSeen.toDate().getTime() : (b.lastSeen ? new Date(b.lastSeen).getTime() : 0);
          return bTime - aTime;
        });

        setUsers(fetchedUsers);
        setLoading(false);
      },
      (err) => {
        console.error('Error listening to users:', err);
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [roomId]);

  const isProtectedSuperAdmin = (u: any): boolean => {
    const emailLower = (u?.email || '').toLowerCase();
    return ADMIN_EMAILS.includes(emailLower);
  };

  const canDeleteUser = (u: any): boolean => {
    if (!u || isProtectedSuperAdmin(u)) return false;
    if (isSuperAdmin) return true;
    const userRoom = u.roomId || 'global';
    const activeRoom = roomId || 'global';
    return u.role !== 'admin' && userRoom === activeRoom;
  };

  const executeWipeUsers = async (isGlobalWipe: boolean) => {
    setIsWiping(true);
    setWipeConfirmOpen(false);
    try {
      let snap;
      let usersToDelete: any[] = [];

      if (isGlobalWipe && isSuperAdmin) {
        snap = await getDocs(collection(db, 'users'));
        usersToDelete = snap.docs
          .map(doc => ({ id: doc.id, ...(doc.data() as any) }))
          .filter((u: any) => !isProtectedSuperAdmin(u) && u.role !== 'admin');
      } else {
        if (roomId === 'global') {
          const allSnap = await getDocs(collection(db, 'users'));
          usersToDelete = allSnap.docs
            .map(doc => ({ id: doc.id, ...(doc.data() as any) }))
            .filter((u: any) =>
              (!u.roomId || u.roomId === 'global') &&
              !isProtectedSuperAdmin(u) &&
              u.role !== 'admin'
            );
        } else {
          snap = await getDocs(query(collection(db, 'users'), where('roomId', '==', roomId)));
          usersToDelete = snap.docs
            .map(doc => ({ id: doc.id, ...(doc.data() as any) }))
            .filter((u: any) => !isProtectedSuperAdmin(u) && u.role !== 'admin');
        }
      }

      if (usersToDelete.length === 0) {
        showToast('No users found to remove.', 'error');
        return;
      }

      let activeRoomsList: string[] = [];
      if (isSuperAdmin) {
        const roomsSnap = await getDocs(collection(db, 'rooms'));
        activeRoomsList = roomsSnap.docs.map(d => d.id);
      } else if (roomId) {
        activeRoomsList = [roomId];
      }

      let deletedCount = 0;
      for (const u of usersToDelete) {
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

        deletedCount++;
      }

      showToast(`Removed ${deletedCount} user accounts and their data.`, 'success');
    } catch (err: any) {
      console.error('Error wiping users:', err);
      const errorMessage = err.code === 'permission-denied'
        ? 'You do not have permission to remove these records.'
        : (err.message || 'An unexpected error occurred.');
      showToast(errorMessage, 'error');
    } finally {
      setIsWiping(false);
    }
  };

  const executeDeleteUser = async (userId: string) => {
    setUserToDelete(null);
    const targetUser = users.find((u) => u.id === userId);
    if (!targetUser || !canDeleteUser(targetUser)) {
      showToast('This account is protected and cannot be removed.', 'error');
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

      let activeRoomsList: string[] = [];
      if (isSuperAdmin) {
        const roomsSnap = await getDocs(collection(db, 'rooms'));
        activeRoomsList = roomsSnap.docs.map(d => d.id);
      } else if (roomId) {
        activeRoomsList = [roomId];
      }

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

      showToast('User profile and data removed.', 'success');
    } catch (err: any) {
      console.error('Error deleting user:', err);
      const errMsg = err.code === 'permission-denied'
        ? 'Access denied. Unable to delete user.'
        : (err.message || 'Operation failed.');
      showToast(errMsg, 'error');
    }
  };

  const handleImpersonate = (user: any) => {
    impersonate({
      uid: user.id,
      displayName: user.displayName,
      email: user.email,
      photoURL: user.photoURL,
    });
    navigate('/');
  };

  const filteredUsers = users.filter(u =>
    u.displayName?.toLowerCase().includes(searchTerm.toLowerCase()) ||
    u.email?.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const getEffectiveStatus = (user: any) => {
    if (!user || user.status === 'offline' || !user.lastSeen) return 'offline';
    const lastSeenDate = typeof user.lastSeen.toDate === 'function' ? user.lastSeen.toDate() : new Date(user.lastSeen);
    const diff = (new Date().getTime() - lastSeenDate.getTime()) / 1000;
    if (diff > 60) return 'offline';
    return user.status || 'online';
  };

  const statusColor = (status: string) => {
    if (status === 'online') return 'bg-[var(--accent)]';
    if (status === 'idle') return 'bg-amber-400';
    if (status === 'busy') return 'bg-rose-500';
    return 'bg-[var(--text-muted)]/50';
  };

  return (
    <div className="px-5 py-8 md:px-10 md:py-10 space-y-8">
      <header className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 pb-6 border-b border-[var(--border-subtle)]">
        <div className="space-y-1">
          <h2 className="text-2xl md:text-3xl font-semibold text-[var(--header-primary)] tracking-tight">Users</h2>
          <p className="text-sm text-[var(--text-muted)]">{users.length} registered members in this room.</p>
        </div>

        <div className="flex items-center gap-4">
          <div className="relative flex-1 lg:w-64">
            <Search className="absolute left-0 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--text-muted)] pointer-events-none" />
            <input
              type="text"
              placeholder="Search members..."
              className="w-full h-10 pl-7 pr-2 bg-transparent text-[var(--header-primary)] placeholder:text-[var(--text-muted)]/60 border-0 border-b border-[var(--border-subtle)] focus:border-[var(--accent)] focus:outline-none rounded-none transition-colors text-sm"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
          <button
            type="button"
            disabled={isWiping}
            onClick={() => setWipeConfirmOpen(true)}
            className="rounded-full bg-rose-500/10 hover:bg-rose-500 text-rose-500 hover:text-white px-4 h-9 text-xs font-medium transition-colors flex items-center gap-1.5 shrink-0 disabled:opacity-50 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{isWiping ? 'Clearing...' : 'Remove all'}</span>
            <span className="sm:hidden">{isWiping ? '...' : 'Clear'}</span>
          </button>
        </div>
      </header>

      {/* Mobile Rows */}
      <div className="md:hidden divide-y divide-[var(--border-subtle)] border-b border-[var(--border-subtle)]">
        {filteredUsers.map((user) => {
          const status = getEffectiveStatus(user);
          return (
            <div key={user.id} className="py-4 space-y-3">
              <div className="flex items-center gap-3">
                <div className="relative shrink-0">
                  {user.photoURL ? (
                    <img src={user.photoURL} alt={user.displayName} className="w-10 h-10 rounded-full object-cover border border-[var(--border-subtle)]" />
                  ) : (
                    <div className="w-10 h-10 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-sm font-semibold flex items-center justify-center">
                      {(user.displayName || 'U')[0].toUpperCase()}
                    </div>
                  )}
                  <span className={`absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full border-2 border-[var(--bg-primary)] ${statusColor(status)}`} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="font-medium text-sm text-[var(--header-primary)] truncate flex items-center gap-2">
                    {user.displayName}
                    {user.isSuperAdminUser ? (
                      <span className="text-[11px] text-[var(--accent)] font-normal">Super admin</span>
                    ) : user.isActuallyAdmin ? (
                      <span className="text-[11px] text-amber-500 font-normal">Admin</span>
                    ) : null}
                  </div>
                  <div className="text-xs text-[var(--text-muted)] truncate">{user.email}</div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => handleImpersonate(user)}
                  className="eco-btn-soft flex-1 py-1.5 text-xs"
                >
                  View as
                </button>
                <Link
                  to={`/admin/user/${user.id}`}
                  className="eco-btn-soft flex-1 py-1.5 text-xs text-center"
                >
                  Manage
                </Link>
                {canDeleteUser(user) && (
                  <button
                    onClick={() => setUserToDelete({ id: user.id, name: user.displayName })}
                    className="p-2 rounded-full text-[var(--text-muted)] hover:text-rose-500 hover:bg-rose-500/10 transition-colors cursor-pointer"
                    aria-label="Delete user"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Desktop Hairline Table */}
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="text-[var(--text-muted)] text-xs font-medium border-b border-[var(--border-subtle)]">
              <th className="py-3 pr-4 font-medium">Member</th>
              <th className="py-3 px-4 font-medium">Status</th>
              <th className="py-3 px-4 font-medium">Last active</th>
              <th className="py-3 px-4 font-medium">Joined</th>
              <th className="py-3 pl-4 font-medium text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-subtle)] border-b border-[var(--border-subtle)]">
            {filteredUsers.map((user) => {
              const status = getEffectiveStatus(user);
              return (
                <tr key={user.id} className="hover:bg-[var(--header-primary)]/[0.02] transition-colors group">
                  <td className="py-4 pr-4">
                    <div className="flex items-center gap-3.5 min-w-[200px]">
                      {user.photoURL ? (
                        <img src={user.photoURL} alt={user.displayName} className="w-9 h-9 rounded-full object-cover border border-[var(--border-subtle)] shrink-0" />
                      ) : (
                        <div className="w-9 h-9 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-semibold flex items-center justify-center shrink-0">
                          {(user.displayName || 'U')[0].toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="font-medium text-sm text-[var(--header-primary)] truncate flex items-center gap-2">
                          {user.displayName}
                          {user.isSuperAdminUser ? (
                            <span className="text-xs text-[var(--accent)] font-normal">Super admin</span>
                          ) : user.isActuallyAdmin ? (
                            <span className="text-xs text-amber-500 font-normal">Admin</span>
                          ) : null}
                        </div>
                        <div className="text-xs text-[var(--text-muted)] truncate">{user.email}</div>
                      </div>
                    </div>
                  </td>
                  <td className="py-4 px-4">
                    <span className="inline-flex items-center gap-2 text-xs text-[var(--text-normal)] capitalize whitespace-nowrap">
                      <span className={`w-1.5 h-1.5 rounded-full ${statusColor(status)}`} />
                      {status}
                    </span>
                  </td>
                  <td className="py-4 px-4 whitespace-nowrap text-xs font-mono text-[var(--text-muted)]">
                    {user.lastSeen ? format(user.lastSeen.toDate(), 'MMM d, HH:mm') : 'N/A'}
                  </td>
                  <td className="py-4 px-4 whitespace-nowrap text-xs text-[var(--text-muted)]">
                    {user.createdAt ? format(user.createdAt.toDate(), 'MMM yyyy') : '—'}
                  </td>
                  <td className="py-4 pl-4 text-right">
                    <div className="flex items-center justify-end gap-2 whitespace-nowrap">
                      <button
                        onClick={() => handleImpersonate(user)}
                        className="eco-btn-soft px-3 py-1.5 text-xs"
                      >
                        View as
                      </button>
                      <Link
                        to={`/admin/user/${user.id}`}
                        className="eco-btn-soft px-3 py-1.5 text-xs"
                      >
                        Manage
                      </Link>
                      {canDeleteUser(user) && (
                        <button
                          onClick={() => setUserToDelete({ id: user.id, name: user.displayName })}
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
      </div>

      {!loading && filteredUsers.length === 0 && (
        <div className="py-16 text-center text-[var(--text-muted)] space-y-2">
          <User className="w-8 h-8 mx-auto opacity-30" />
          <p className="text-sm">No users found matching "{searchTerm}".</p>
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

      {/* Delete User Modal */}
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
                  This permanently deletes <strong className="text-[var(--header-primary)]">{userToDelete.name}</strong> and all of their data across rooms.
                </p>
              </div>
              <div className="flex items-center justify-end gap-2.5">
                <button type="button" onClick={() => setUserToDelete(null)} className="eco-btn-soft px-4 py-2 text-xs">
                  Cancel
                </button>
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

      {/* Wipe All Users Modal */}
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
                <h3 className="text-lg font-semibold text-[var(--header-primary)]">Remove all members?</h3>
                <p className="text-sm text-[var(--text-muted)] leading-relaxed">
                  This removes non-admin accounts and their records. Admin accounts are preserved.
                </p>
              </div>

              {isSuperAdmin && (
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setWipeType('room')}
                    className={`flex-1 py-2 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                      wipeType === 'room'
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'bg-[var(--header-primary)]/[0.05] text-[var(--text-muted)]'
                    }`}
                  >
                    Room only
                  </button>
                  <button
                    type="button"
                    onClick={() => setWipeType('global')}
                    className={`flex-1 py-2 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                      wipeType === 'global'
                        ? 'bg-rose-500/15 text-rose-500'
                        : 'bg-[var(--header-primary)]/[0.05] text-[var(--text-muted)]'
                    }`}
                  >
                    All rooms
                  </button>
                </div>
              )}

              <p className="text-xs text-[var(--text-muted)] py-3 border-t border-b border-[var(--border-subtle)]">
                {wipeType === 'global'
                  ? 'Every non-admin user across all rooms will be permanently deleted.'
                  : `Every non-admin user in room "${roomId || 'global'}" will be permanently deleted.`}
              </p>

              <div className="flex items-center justify-end gap-2.5">
                <button type="button" onClick={() => setWipeConfirmOpen(false)} className="eco-btn-soft px-4 py-2 text-xs">
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => executeWipeUsers(isSuperAdmin && wipeType === 'global')}
                  className="rounded-full bg-rose-500 hover:bg-rose-600 text-white px-4 py-2 text-xs font-medium transition-colors cursor-pointer"
                >
                  Confirm removal
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
