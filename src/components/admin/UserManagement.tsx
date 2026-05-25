import React, { useState, useEffect } from 'react';
import { db } from '../../lib/firebase';
import { collection, query, getDocs, orderBy, where, deleteDoc, doc } from 'firebase/firestore';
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

export default function UserManagement() {
  const [users, setUsers] = useState<any[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [loading, setLoading] = useState(true);
  const { impersonate, roomId } = useAuth();
  const navigate = useNavigate();

  const fetchUsers = async () => {
    if (!roomId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const snap = await getDocs(query(collection(db, 'users'), where('roomId', '==', roomId)));
      const fetchedUsers = snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      // Sort in memory by lastSeen desc (handling Firestore timestamp)
      fetchedUsers.sort((a: any, b: any) => {
        const aTime = a.lastSeen?.toDate ? a.lastSeen.toDate().getTime() : (a.lastSeen ? new Date(a.lastSeen).getTime() : 0);
        const bTime = b.lastSeen?.toDate ? b.lastSeen.toDate().getTime() : (b.lastSeen ? new Date(b.lastSeen).getTime() : 0);
        return bTime - aTime;
      });
      setUsers(fetchedUsers);
    } catch (err) {
      console.error('Error fetching users:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchUsers();
  }, [roomId]);

  const handleDeleteUser = async (userId: string, userDisplayName: string) => {
    if (window.confirm(`Are you sure you want to delete "${userDisplayName}" from this room? This cannot be undone.`)) {
      try {
        await deleteDoc(doc(db, 'users', userId));
        fetchUsers();
      } catch (err) {
        console.error("Error deleting user:", err);
        alert("Failed to delete user document: Access denied.");
      }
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
        </div>
      </header>

      {/* Mobile Card View (hidden on Desktop) */}
      <div className="md:hidden space-y-3 mb-10">
        {filteredUsers.map((user) => (
          <div key={user.id} className="bg-[var(--bg-secondary)] p-4 rounded-xl border border-[var(--border-subtle)] space-y-4">
            <div className="flex items-center gap-3">
              <img src={user.photoURL} className="w-10 h-10 rounded-full object-cover border-2 border-[#5865F2]/20" />
              <div className="min-w-0">
                <div className="font-bold text-sm text-[var(--text-normal)] truncate">{user.displayName}</div>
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
                onClick={() => handleDeleteUser(user.id, user.displayName)}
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
                        <div className="font-bold text-[var(--text-normal)] text-xs md:text-sm group-hover:text-[var(--header-primary)] truncate">{user.displayName}</div>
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
                        onClick={() => handleDeleteUser(user.id, user.displayName)}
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
    </div>
  );
}
