import { useState, useEffect } from 'react';
import { db } from '../../lib/firebase';
import { collection, query, onSnapshot, limit } from 'firebase/firestore';
import { UserProfile } from '../../types';
import { X } from 'lucide-react';

interface UserListProps {
  onClose?: () => void;
}

export default function UserList({ onClose }: UserListProps) {
  const [users, setUsers] = useState<UserProfile[]>([]);

  useEffect(() => {
    const q = query(collection(db, 'users'), limit(50));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const userData = snapshot.docs.map(doc => ({
        ...doc.data()
      })) as UserProfile[];
      setUsers(userData);
    }, (err) => {
      console.warn('[UserList] Error subscribing to global users list:', err);
    });

    return () => unsubscribe();
  }, []);

  const onlineUsers = users.filter(u => {
    if (u.status === 'offline' || u.status === 'busy') return false;
    if (!u.lastSeen) return false; 
    
    // Keep both active and idle open tabs visible within heartbeat tolerance
    const lastSeenDate = (u.lastSeen as any)?.toDate?.() || new Date(u.lastSeen as any);
    const diff = (new Date().getTime() - lastSeenDate.getTime()) / 1000;
    return diff < 120;
  });

  const getEffectiveStatus = (user: UserProfile) => {
    if (user.status === 'offline' || user.status === 'busy') return 'busy';
    if (!user.lastSeen) return 'busy';

    const lastSeenDate = (user.lastSeen as any)?.toDate?.() || new Date(user.lastSeen as any);
    const diff = (new Date().getTime() - lastSeenDate.getTime()) / 1000;
    
    if (diff > 120) return 'busy';
    return user.status || 'online';
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'online': return 'bg-[var(--accent)]';
      case 'busy': return 'bg-rose-500';
      case 'idle': return 'bg-amber-400';
      default: return 'bg-[var(--text-muted)]';
    }
  };

  return (
    <aside className="w-60 bg-[var(--bg-secondary)] flex flex-col h-full overflow-hidden border-l border-[var(--border-subtle)] shadow-[-8px_0_16px_rgba(0,0,0,0.1)] md:shadow-none">
      <div className="h-12 border-b border-[var(--border-subtle)] flex items-center justify-between px-4 md:hidden">
        <span className="text-[var(--header-primary)] font-bold">Members</span>
        <button 
          onClick={onClose}
          className="text-[var(--text-muted)] hover:text-[var(--header-primary)] transition-colors"
        >
          <X className="w-6 h-6" />
        </button>
      </div>
      <div className="p-3 overflow-y-auto custom-scrollbar flex-1">
        <h4 className="text-[var(--text-muted)] text-[12px] font-bold uppercase tracking-wide mb-4 sticky top-0 bg-[var(--bg-secondary)] py-1">
          Online — {onlineUsers.length}
        </h4>

        <div className="space-y-1">
          {users.map((user) => {
            const effectiveStatus = getEffectiveStatus(user);
            return (
              <div key={user.uid} className={`flex items-center gap-2 py-1 px-2 rounded hover:bg-[var(--bg-modifier-hover)] cursor-pointer group transition-colors ${effectiveStatus === 'busy' ? 'opacity-50' : ''}`}>
                <div className="relative shrink-0">
                  {user.photoURL ? (
                    <img 
                      src={user.photoURL} 
                      alt={user.displayName} 
                      className="w-8 h-8 rounded-full bg-[var(--bg-tertiary)]"
                    />
                  ) : (
                    <div className="w-8 h-8 rounded-full bg-[var(--bg-tertiary)] flex items-center justify-center text-xs font-bold text-[var(--text-muted)] border border-[var(--border-subtle)]">
                      {user.displayName?.slice(0, 2).toUpperCase()}
                    </div>
                  )}
                  <div className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 ${getStatusColor(effectiveStatus)} border-2 border-[var(--bg-secondary)] rounded-full`} />
                </div>
                <span className="text-sm font-medium text-[var(--text-muted)] group-hover:text-[var(--text-normal)] truncate transition-colors">
                  {user.displayName}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </aside>
  );
}
