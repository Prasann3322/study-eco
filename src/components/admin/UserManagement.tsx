import React, { useState, useEffect } from 'react';
import { db } from '../../lib/firebase';
import { collection, query, getDocs, orderBy, where, deleteDoc, doc, onSnapshot } from 'firebase/firestore';
import { 
  Search, 
  User, 
  Mail, 
  Calendar, 
  ExternalLink,
  Filter,
  MoreVertical,
  LogIn,
  Trash2
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { Link, useNavigate } from 'react-router-dom';
import { format } from 'date-fns';
import { useAuth } from '../../context/AuthContext';
import { ADMIN_EMAILS } from '../../lib/admin';

export default function UserManagement() {
  const [users, setUsers] = useState<any[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [loading, setLoading] = useState(true);
  const [isWiping, setIsWiping] = useState(false);
  const { impersonate, roomId, isSuperAdmin } = useAuth();
  const navigate = useNavigate();

  // Custom modal and notification states to bypass iframe sandbox restrictions
  const [userToDelete, setUserToDelete] = useState<{ id: string, name: string } | null>(null);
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

    const unsubscribe = onSnapshot(userQuery, (snap) => {
      let fetchedUsers = snap.docs.map(doc => ({ id: doc.id, ...doc.data() as any }));
      
      // Secondary filter for global if needed
      if (roomId === 'global') {
        fetchedUsers = fetchedUsers.filter((u: any) => !u.roomId || u.roomId === 'global');
      }

      // Tag admins for visual distinction but keep them in the list as per user request
      fetchedUsers = fetchedUsers.map((u: any) => ({
        ...u,
        isActuallyAdmin: ADMIN_EMAILS.includes(u.email) || u.role === 'admin'
      }));

      // Sort in memory by lastSeen desc
      fetchedUsers.sort((a: any, b: any) => {
        const aTime = a.lastSeen?.toDate ? a.lastSeen.toDate().getTime() : (a.lastSeen ? new Date(a.lastSeen).getTime() : 0);
        const bTime = b.lastSeen?.toDate ? b.lastSeen.toDate().getTime() : (b.lastSeen ? new Date(b.lastSeen).getTime() : 0);
        return bTime - aTime;
      });

      setUsers(fetchedUsers);
      setLoading(false);
    }, (err) => {
      console.error('Error listening to users:', err);
      setLoading(false);
    });

    return () => unsubscribe();
  }, [roomId]);

  const executeWipeUsers = async (isGlobalWipe: boolean) => {
    setIsWiping(true);
    setWipeConfirmOpen(false);
    try {
      // Fetch users to delete
      let snap;
      let usersToDelete: any[] = [];

      if (isGlobalWipe) {
        snap = await getDocs(collection(db, 'users'));
        usersToDelete = snap.docs
          .map(doc => ({ id: doc.id, ...doc.data() as any }))
          .filter((u: any) => !ADMIN_EMAILS.includes(u.email) && u.role !== 'admin');
      } else {
        if (roomId === 'global') {
          const allSnap = await getDocs(collection(db, 'users'));
          usersToDelete = allSnap.docs
            .map(doc => ({ id: doc.id, ...doc.data() as any }))
            .filter((u: any) => 
              (!u.roomId || u.roomId === 'global') && 
              !ADMIN_EMAILS.includes(u.email) && 
              u.role !== 'admin'
            );
        } else {
          snap = await getDocs(query(collection(db, 'users'), where('roomId', '==', roomId)));
          usersToDelete = snap.docs
            .map(doc => ({ id: doc.id, ...doc.data() as any }))
            .filter((u: any) => !ADMIN_EMAILS.includes(u.email) && u.role !== 'admin');
        }
      }

      if (usersToDelete.length === 0) {
        showToast("No users found to purge.", "error");
        return;
      }

      // Fetch all rooms once for bulk deletion
      const roomsSnap = await getDocs(collection(db, 'rooms'));
      const activeRoomsList = roomsSnap.docs.map(d => d.id);

      let deletedCount = 0;
      for (const u of usersToDelete) {
        // 1. Wipe nested subcollections under user profile
        const subcolNames = ['todos', 'dailyStats', 'lastRead', 'mentions'];
        for (const sub of subcolNames) {
          try {
            const tempSnap = await getDocs(collection(db, 'users', u.id, sub));
            await Promise.all(tempSnap.docs.map(d => deleteDoc(d.ref)));
          } catch (e) {
            // Ignore subcol fails gracefully
          }
        }

        // 2. Wipe room-specific subcollections for this user
        for (const rid of activeRoomsList) {
          try {
            const roomTodos = await getDocs(collection(db, 'rooms', rid, 'users', u.id, 'todos'));
            await Promise.all(roomTodos.docs.map(d => deleteDoc(d.ref)));
            
            const roomStats = await getDocs(collection(db, 'rooms', rid, 'users', u.id, 'dailyStats'));
            await Promise.all(roomStats.docs.map(d => deleteDoc(d.ref)));
          } catch (e) {
            // Ignore room subcol fails
          }
        }

        // 3. Delete user document
        await deleteDoc(doc(db, 'users', u.id));
        
        // 4. Delete user from Firebase Auth via server API
        try {
          await fetch('/api/admin/delete-user', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ uid: u.id })
          });
        } catch (apiErr) {
          console.error("Failed to delete user from Auth database:", apiErr);
        }

        deletedCount++;
      }

      showToast(`Success: Purged ${deletedCount} user accounts entirely containing all statistics and history files.`, "success");
    } catch (err: any) {
      console.error("Error wiping users:", err);
      const errorMessage = err.code === 'permission-denied' 
        ? "Access Refused: You do not have sufficient privileges to wipe these records."
        : (err.message || "An unexpected error occurred during the wipe process.");
      showToast(`Wipe Failed: ${errorMessage}`, "error");
    } finally {
      setIsWiping(false);
    }
  };

  const executeDeleteUser = async (userId: string) => {
    setUserToDelete(null);
    try {
      // 1. Purge nested user collections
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

      showToast("Operation successful: User profile and associated storage entirely purged.", "success");
    } catch (err: any) {
      console.error("Error deleting user:", err);
      const errMsg = err.code === 'permission-denied'
        ? "Delete Failed: Access denied. Verification of admin credentials failed on server."
        : (err.message || 'Operation failed.');
      showToast(errMsg, "error");
    }
  };

  const handleImpersonate = (user: any) => {
    impersonate({
      uid: user.id,
      displayName: user.displayName,
      email: user.email,
      photoURL: user.photoURL
    });
    navigate('/');
  };

  const filteredUsers = users.filter(u => 
    u.displayName?.toLowerCase().includes(searchTerm.toLowerCase()) ||
    u.email?.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const getEffectiveStatus = (user: any) => {
    if (!user) return 'offline';
    if (user.status === 'offline') return 'offline';
    if (!user.lastSeen) return 'offline';

    const lastSeenDate = typeof user.lastSeen.toDate === 'function' ? user.lastSeen.toDate() : new Date(user.lastSeen);
    const diff = (new Date().getTime() - lastSeenDate.getTime()) / 1000;
    
    if (diff > 60) return 'offline';
    return user.status || 'online';
  };

  return (
    <div className="p-4 md:p-8">
      <header className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-6 md:mb-10">
        <div>
          <h2 className="text-2xl md:text-3xl font-bold text-[var(--header-primary)] mb-1 md:mb-2">User Management</h2>
          <p className="text-xs md:text-sm text-[var(--text-muted)]">Manage {users.length} registered users across the platform.</p>
        </div>
        
        <div className="flex items-center gap-2 md:gap-3">
          <div className="relative flex-1 lg:flex-none">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3 h-3 md:w-4 md:h-4 text-[var(--text-muted)]" />
            <input 
              type="text" 
              placeholder="Search..."
              className="bg-[var(--bg-tertiary)] border border-[var(--border-subtle)] rounded-xl pl-8 md:pl-10 pr-4 py-2 md:py-2.5 text-xs md:text-sm w-full md:w-64 focus:outline-none focus:border-[#5865F2] transition-all text-[var(--text-normal)] placeholder:text-[var(--text-muted)]/50"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
          <button className="p-2 md:p-2.5 bg-[var(--bg-tertiary)] border border-[var(--border-subtle)] rounded-xl text-[var(--text-muted)] hover:text-[var(--header-primary)] transition-all">
            <Filter className="w-4 h-4 md:w-5 md:h-5" />
          </button>
          <button 
            type="button"
            disabled={isWiping}
            onClick={() => setWipeConfirmOpen(true)}
            className="flex items-center gap-1.5 px-3 md:px-4 py-2 bg-[#ED4245]/10 hover:bg-[#ED4245] border border-transparent rounded-xl text-[#ED4245] hover:text-white transition-all text-xs md:text-sm font-bold uppercase tracking-wider disabled:opacity-50"
          >
            <Trash2 className="w-4 h-4" />
            <span className="hidden sm:inline">{isWiping ? 'Wiping...' : 'Wipe All Users'}</span>
            <span className="sm:hidden">{isWiping ? '...' : 'Wipe'}</span>
          </button>
        </div>
      </header>

      {/* Mobile Card View (hidden on Desktop) */}
      <div className="md:hidden space-y-3 mb-10">
        {filteredUsers.map((user) => (
          <div key={user.id} className="bg-[var(--bg-secondary)] p-4 rounded-xl border border-[var(--border-subtle)] space-y-4">
            <div className="flex items-center gap-3">
              <img src={user.photoURL} className="w-10 h-10 rounded-full object-cover border-2 border-[#5865F2]/20" />
              <div className="min-w-0">
                <div className="font-bold text-sm text-[var(--text-normal)] truncate flex items-center gap-1.5">
                  {user.displayName}
                  {user.isActuallyAdmin && (
                    <span className="px-1.5 py-0.5 bg-amber-500/10 text-amber-500 text-[8px] font-black uppercase tracking-tighter border border-amber-500/20 rounded">Staff</span>
                  )}
                </div>
                <div className="text-[10px] text-[var(--text-muted)] truncate">{user.email}</div>
              </div>
              <div className="ml-auto">
                {(() => {
                  const status = getEffectiveStatus(user);
                  return (
                    <div className={`w-2.5 h-2.5 rounded-full ${
                      status === 'online' ? 'bg-[#23A559]' : 
                      status === 'idle' ? 'bg-[#F0B232]' :
                      status === 'busy' ? 'bg-[#F23F43]' :
                      'bg-[var(--text-muted)]'
                    } shadow-sm border border-[var(--bg-secondary)]`} />
                  );
                })()}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 text-[10px] uppercase font-black tracking-widest text-[var(--text-muted)]">
              <div>
                <p className="mb-0.5 opacity-50">Last Active</p>
                <p className="text-[var(--text-normal)] font-bold">{user.lastSeen ? format(user.lastSeen.toDate(), 'MMM d, HH:mm') : 'N/A'}</p>
              </div>
              <div>
                <p className="mb-0.5 opacity-50">Joined</p>
                <p className="text-[var(--text-normal)] font-bold">{user.createdAt ? format(user.createdAt.toDate(), 'MMM yyyy') : 'May 2026'}</p>
              </div>
            </div>
            <div className="flex gap-2 pt-2 border-t border-[var(--border-subtle)]">
              <button 
                onClick={() => handleImpersonate(user)}
                className="flex-1 py-2 bg-[#23A559]/10 text-[#23A559] rounded-lg text-[10px] font-black uppercase tracking-widest text-center"
              >
                View As
              </button>
              <Link 
                to={`/admin/user/${user.id}`}
                className="flex-1 py-2 bg-[#5865F2]/10 text-[#5865F2] rounded-lg text-[10px] font-black uppercase tracking-widest text-center"
              >
                Manage
              </Link>
              <button 
                onClick={() => setUserToDelete({ id: user.id, name: user.displayName })}
                className="py-2 px-3 bg-[#ED4245]/10 text-[#ED4245] hover:bg-[#ED4245] hover:text-white rounded-lg text-[10px] font-black uppercase tracking-widest text-center transition-all flex items-center justify-center shrink-0"
                title="Delete User"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </div>
        ))}
      </div>

      <div className="hidden md:block bg-[var(--bg-secondary)] rounded-2xl border border-[var(--border-subtle)] shadow-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[var(--bg-tertiary)]/50 text-[var(--text-muted)] text-[10px] font-bold uppercase tracking-widest border-b border-[var(--border-subtle)]">
                <th className="px-4 md:px-6 py-4 font-bold">User</th>
                <th className="px-4 md:px-6 py-4 font-bold">Status</th>
                <th className="px-4 md:px-6 py-4 font-bold">Last Activity</th>
                <th className="px-4 md:px-6 py-4 font-bold">Joined</th>
                <th className="px-4 md:px-6 py-4 font-bold text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {filteredUsers.map((user) => (
                <tr key={user.id} className="hover:bg-[var(--bg-modifier-hover)] transition-colors group">
                  <td className="px-4 md:px-6 py-4">
                    <div className="flex items-center gap-3 min-w-[200px]">
                      <img src={user.photoURL} className="w-8 h-8 md:w-10 md:h-10 rounded-full object-cover border-2 border-[#5865F2]/20 shrink-0" />
                      <div className="min-w-0">
                        <div className="font-bold text-[var(--text-normal)] text-xs md:text-sm group-hover:text-[var(--header-primary)] truncate flex items-center gap-1.5">
                          {user.displayName}
                          {user.isActuallyAdmin && (
                            <span className="px-1.5 py-0.5 bg-amber-500/10 text-amber-500 text-[8px] font-black uppercase tracking-tighter border border-amber-500/20 rounded shadow-sm">Staff</span>
                          )}
                        </div>
                        <div className="text-[10px] md:text-xs text-[var(--text-muted)] flex items-center gap-1 truncate">
                          <Mail className="w-3 h-3 shrink-0" /> {user.email}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 md:px-6 py-4">
                    {(() => {
                      const status = getEffectiveStatus(user);
                      return (
                        <span className={`px-2 py-0.5 md:py-1 rounded-md text-[8px] md:text-[10px] font-black uppercase tracking-tighter whitespace-nowrap ${
                          status === 'online' ? 'bg-[#23A559]/20 text-[#23A559]' : 
                          status === 'idle' ? 'bg-[#D97706]/20 text-[#D97706]' :
                          status === 'busy' ? 'bg-[#ED4245]/20 text-[#ED4245]' :
                          'bg-[var(--text-muted)]/20 text-[var(--text-muted)]'
                        }`}>
                          {status}
                        </span>
                      );
                    })()}
                  </td>
                  <td className="px-4 md:px-6 py-4 whitespace-nowrap">
                    <div className="text-[10px] md:text-xs text-[var(--text-normal)]">
                      {user.lastSeen ? format(user.lastSeen.toDate(), 'MMM d, HH:mm') : 'N/A'}
                    </div>
                  </td>
                  <td className="px-4 md:px-6 py-4 whitespace-nowrap">
                    <div className="text-[10px] md:text-xs text-[var(--text-muted)]">
                      {user.createdAt ? format(user.createdAt.toDate(), 'MMM yyyy') : 'May 2026'}
                    </div>
                  </td>
                  <td className="px-4 md:px-6 py-4 text-right">
                    <div className="flex items-center justify-end gap-2 whitespace-nowrap">
                      <button 
                        onClick={() => handleImpersonate(user)}
                        className="px-2 md:px-3 py-1 md:py-1.5 bg-[#23A559]/10 text-[#23A559] hover:bg-[#23A559] hover:text-white rounded-lg transition-all text-[9px] md:text-[10px] font-black uppercase tracking-wider"
                      >
                        View As
                      </button>
                      <Link 
                        to={`/admin/user/${user.id}`}
                        className="px-2 md:px-3 py-1 md:py-1.5 bg-[#5865F2]/10 text-[#5865F2] hover:bg-[#5865F2] hover:text-white rounded-lg transition-all text-[9px] md:text-[10px] font-black uppercase tracking-wider"
                      >
                        Manage
                      </Link>
                      <button 
                        onClick={() => setUserToDelete({ id: user.id, name: user.displayName })}
                        className="px-2 md:px-3 py-1 md:py-1.5 bg-[#ED4245]/10 text-[#ED4245] hover:bg-[#ED4245] hover:text-white rounded-lg transition-all text-[9px] md:text-[10px] font-black uppercase tracking-wider flex items-center gap-1"
                        title="Delete User"
                      >
                        <Trash2 className="w-3.5 h-3.5 shrink-0" />
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {filteredUsers.length === 0 && (
        <div className="p-10 md:p-20 text-center text-[var(--text-muted)]">
          <User className="w-8 h-8 md:w-12 md:h-12 mx-auto mb-4 opacity-10" />
          <p className="font-medium text-base md:text-lg">No users found matching "{searchTerm}"</p>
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
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-[var(--bg-secondary)] border border-[var(--border-subtle)] rounded-2xl max-w-md w-full p-6 shadow-2xl text-left"
            >
              <div className="flex items-center gap-3 text-[#ED4245] mb-4">
                <Trash2 className="w-6 h-6" />
                <h3 className="text-lg md:text-xl font-bold uppercase tracking-wide">Purge User Profile</h3>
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
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-[var(--bg-secondary)] border border-[var(--border-subtle)] rounded-2xl max-w-md w-full p-6 shadow-2xl text-left"
            >
              <div className="flex items-center gap-3 text-[#ED4245] mb-4">
                <Trash2 className="w-6 h-6" />
                <h3 className="text-lg md:text-xl font-bold uppercase tracking-wide font-black">Wipe Users Registry</h3>
              </div>
              
              <p className="text-xs md:text-sm text-[var(--text-normal)] mb-6 leading-relaxed">
                You are about to purge multiple registered user accounts. Staff/Admin roles are preserved.
              </p>

              {isSuperAdmin && (
                <div className="mb-6 bg-[var(--bg-tertiary)] p-3.5 rounded-xl border border-[var(--border-subtle)]">
                  <span className="text-[10px] font-black uppercase tracking-widest text-[#ED4245] mb-2 block font-black font-semibold">Scope of Purge</span>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setWipeType('room')}
                      className={`py-2 px-3 text-[10px] font-black uppercase tracking-widest text-center rounded-lg border transition-all ${
                        wipeType === 'room'
                          ? 'bg-[#5865F2]/20 border-[#5865F2] text-[#5865F2]'
                          : 'bg-transparent border-[var(--border-subtle)] text-[var(--text-muted)]'
                      }`}
                    >
                      Room Only
                    </button>
                    <button
                      type="button"
                      onClick={() => setWipeType('global')}
                      className={`py-2 px-3 text-[10px] font-black uppercase tracking-widest text-center rounded-lg border transition-all ${
                        wipeType === 'global'
                          ? 'bg-[#ED4245]/20 border-[#ED4245] text-[#ED4245]'
                          : 'bg-transparent border-[var(--border-subtle)] text-[var(--text-muted)]'
                      }`}
                    >
                      GLOBAL DB
                    </button>
                  </div>
                </div>
              )}

              <p className="text-xs text-[var(--text-muted)] mb-6 bg-[var(--bg-tertiary)]/40 p-3 rounded-lg border border-[var(--border-subtle)]">
                {wipeType === 'global' 
                  ? "SECURITY WARNING: This will permanently delete EVERY non-admin user across ALL rooms in the entire system database completely!"
                  : `This will permanently delete every non-admin user registered in the current room (${roomId || 'global'}).`}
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
                  onClick={() => executeWipeUsers(isSuperAdmin && wipeType === 'global')}
                  className="px-4 py-2 text-xs bg-[#ED4245] text-white hover:bg-[#c93235] rounded-xl transition-all uppercase tracking-wider"
                >
                  Confirm Purge List
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
