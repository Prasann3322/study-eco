import React, { useState } from 'react';
import { Hash, Settings, Mic, Headphones, LogOut, Plus, X, Edit2, Check, Bell, ChevronRight } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { auth, db, handleFirebaseError, OperationType } from '../../lib/firebase';
import { Channel } from '../../types';
import { collection, addDoc, serverTimestamp, doc, onSnapshot, updateDoc } from 'firebase/firestore';
import { motion, AnimatePresence } from 'motion/react';
import { useNotificationContext } from '../../context/NotificationContext';
import { soundService, SOUNDS } from '../../lib/audio';
import { useAuth } from '../../context/AuthContext';

interface SidebarProps {
  channels: Channel[];
  activeChannelId?: string;
  onChannelSelect?: (channelId: string) => void;
  onBrandClick?: () => void;
}

export default function Sidebar({ channels, activeChannelId, onChannelSelect, onBrandClick }: SidebarProps) {
  const navigate = useNavigate();
  const { user: authUser, impersonatedUser, roomId } = useAuth();
  const user = impersonatedUser || authUser;
  const { unreadCounts, mentions, markAsRead, requestPermission, notificationsEnabled } = useNotificationContext();
  const [currentUserProfile, setCurrentUserProfile] = useState<any>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [newChannelName, setNewChannelName] = useState('');
  const [newChannelDesc, setNewChannelDesc] = useState('');
  const [loading, setLoading] = useState(false);
  const [editingChannelId, setEditingChannelId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');

  React.useEffect(() => {
    if (!user) return;
    const userRef = doc(db, 'users', user.uid);
    const unsubscribe = onSnapshot(userRef, (doc) => {
      if (doc.exists()) {
        setCurrentUserProfile(doc.data());
      }
    }, (error) => {
      handleFirebaseError(error, OperationType.GET, `users/${user?.uid}`);
    });
    return () => unsubscribe();
  }, [user]);

  const getEffectiveStatus = (profile: any) => {
    if (!profile) return 'busy';
    if (profile.status === 'offline' || profile.status === 'busy') return 'busy';
    if (!profile.lastSeen) return 'busy';

    const lastSeenDate = (profile.lastSeen as any)?.toDate?.() || new Date(profile.lastSeen as any);
    const diff = (new Date().getTime() - lastSeenDate.getTime()) / 1000;
    
    if (diff > 120) return 'busy';
    return profile.status || 'online';
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'online': return 'bg-[var(--accent)]';
      case 'busy': return 'bg-rose-500';
      case 'idle': return 'bg-amber-400';
      default: return 'bg-[var(--text-muted)]';
    }
  };

  const effectiveStatus = getEffectiveStatus(currentUserProfile);

  const handleCreateChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newChannelName.trim() || !roomId) return;

    setLoading(true);
    const path = `rooms/${roomId}/channels`;
    try {
      const docRef = await addDoc(collection(db, path), {
        name: newChannelName.toLowerCase().replace(/\s+/g, '-'),
        description: newChannelDesc,
        createdAt: serverTimestamp()
      });
      setNewChannelName('');
      setNewChannelDesc('');
      setIsModalOpen(false);
      navigate(`/channel/${docRef.id}`);
    } catch (error) {
      handleFirebaseError(error, OperationType.CREATE, path);
    } finally {
      setLoading(false);
    }
  };

  const handleUpdateChannelName = async (channelId: string) => {
    if (!editingName.trim() || !roomId) {
      setEditingChannelId(null);
      return;
    }

    const path = `rooms/${roomId}/channels/${channelId}`;
    try {
      await updateDoc(doc(db, path), {
        name: editingName.toLowerCase().replace(/\s+/g, '-'),
      });
      setEditingChannelId(null);
    } catch (error) {
      handleFirebaseError(error, OperationType.UPDATE, path);
    }
  };

  const startEditing = (e: React.MouseEvent, channel: Channel) => {
    e.stopPropagation();
    setEditingChannelId(channel.id);
    setEditingName(channel.name);
  };

  return (
    <>
      <div className="w-full md:w-60 bg-[var(--bg-secondary)] flex flex-col h-full flex-shrink-0">
        <header
          onClick={onBrandClick}
          title={onBrandClick ? 'Back to Study Timer' : undefined}
          className="h-14 px-5 flex items-center border-b border-[var(--border-subtle)] justify-between cursor-pointer hover:bg-[var(--bg-modifier-hover)] transition-colors"
        >
          <div className="min-w-0">
            <span className="block truncate text-[15px] font-semibold tracking-tight text-[var(--header-primary)] leading-tight">Study Eco</span>
            <span className="block text-[11px] font-mono text-[var(--text-muted)] truncate mt-0.5">
              {roomId || 'Unassigned'}
            </span>
          </div>
          <ChevronRight className="w-4 h-4 text-[var(--text-muted)] shrink-0 rotate-90 opacity-60" />
        </header>

        <div className="flex-1 overflow-y-auto px-3 py-5 custom-scrollbar">
          <div className="text-[var(--text-muted)] text-[12px] font-medium px-2 pb-2 flex items-center justify-between">
            <span>Channels</span>
            <button 
              onClick={() => setIsModalOpen(true)}
              className="text-[var(--text-muted)] hover:text-[var(--header-primary)] transition-colors cursor-pointer w-7 h-7 flex items-center justify-center rounded-full hover:bg-[var(--bg-modifier-hover)]"
              title="Create channel"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

        <div className="space-y-0.5">
          {channels.map((channel) => (
            <div
              key={channel.id}
              className={`group flex items-center px-3 py-2.5 md:py-2 rounded-lg cursor-pointer transition-colors ${
                activeChannelId === channel.id 
                  ? 'bg-[var(--accent-soft)] text-[var(--header-primary)]' 
                  : 'text-[var(--text-muted)] hover:bg-[var(--bg-modifier-hover)] hover:text-[var(--header-primary)]'
              }`}
              onClick={() => {
                if (editingChannelId !== channel.id) {
                  soundService.play(SOUNDS.CLICK);
                  if (onChannelSelect) onChannelSelect(channel.id);
                  else navigate(`/channel/${channel.id}`);
                  markAsRead(channel.id);
                }
              }}
            >
              <div className="relative mr-2 flex items-center justify-center w-4">
                 <span className={`text-[16px] font-normal shrink-0 ${activeChannelId === channel.id ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]/60'}`}>#</span>
              </div>
              
              {editingChannelId === channel.id ? (
                <div className="flex-1 flex items-center min-w-0" onClick={(e) => e.stopPropagation()}>
                  <input
                    type="text"
                    value={editingName}
                    onChange={(e) => setEditingName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleUpdateChannelName(channel.id);
                      if (e.key === 'Escape') setEditingChannelId(null);
                    }}
                    autoFocus
                    className="flex-1 bg-[var(--bg-tertiary)] border border-[var(--accent)] rounded px-1.5 py-0.5 text-sm outline-none text-[var(--text-normal)]"
                  />
                  <div className="flex ml-1">
                    <button 
                      onClick={() => handleUpdateChannelName(channel.id)}
                      className="p-1 hover:text-[var(--accent)] transition-colors"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                    <button 
                      onClick={() => setEditingChannelId(null)}
                      className="p-1 hover:text-[#F23F43] transition-colors"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="flex flex-col flex-1 min-w-0">
                    <span className={`text-[14px] font-medium truncate ${unreadCounts[channel.id] > 0 && activeChannelId !== channel.id ? 'text-[var(--header-primary)] font-semibold' : ''}`}>
                      {channel.name}
                    </span>
                    <span className="md:hidden text-[12px] text-[var(--text-muted)] truncate mt-0.5">
                      {channel.description || 'Room channel'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    {unreadCounts[channel.id] > 0 && activeChannelId !== channel.id && (
                      <div className="w-2 h-2 bg-rose-500 rounded-full shrink-0" />
                    )}
                    {mentions[channel.id] > 0 && activeChannelId !== channel.id && (
                      <div className="bg-rose-500 text-white text-[10px] font-semibold px-1.5 py-0.5 rounded-full min-w-[18px] text-center">
                        {mentions[channel.id]}
                      </div>
                    )}
                    <button
                      onClick={(e) => startEditing(e, channel)}
                      className="hidden group-hover:block p-1 text-[var(--text-muted)] hover:text-[var(--header-primary)] transition-colors rounded-full"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                    <ChevronRight className="md:hidden w-4 h-4 text-[var(--text-muted)] opacity-40" />
                  </div>
                </>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* User Panel */}
      <footer className="hidden md:flex h-14 bg-[var(--bg-secondary)] px-3 items-center justify-between border-t border-[var(--border-subtle)]">
        <div 
          onClick={() => navigate('/profile')}
          className="flex items-center gap-2.5 hover:bg-[var(--bg-modifier-hover)] p-1.5 rounded-lg cursor-pointer flex-1 min-w-0 mr-1 transition-colors"
          title="My Profile"
        >
          <div className="relative shrink-0">
            {currentUserProfile?.photoURL ? (
              <img 
                src={currentUserProfile.photoURL} 
                alt="Avatar" 
                className="w-8 h-8 rounded-full bg-[var(--bg-tertiary)] object-cover"
              />
            ) : (
              <div className="w-8 h-8 rounded-full bg-[var(--accent)] flex items-center justify-center font-semibold text-xs text-[var(--accent-text-on)] uppercase">
                {(currentUserProfile?.displayName || user?.displayName)?.slice(0, 2)}
              </div>
            )}
            <div className={`absolute bottom-0 right-0 w-2.5 h-2.5 ${getStatusColor(effectiveStatus)} border-2 border-[var(--bg-secondary)] rounded-full`} />
          </div>
          <div className="text-[13px] leading-tight overflow-hidden">
            <div className="font-medium text-[var(--header-primary)] truncate">
              {currentUserProfile?.displayName || user?.displayName}
            </div>
            <div className="text-[var(--text-muted)] text-[11px] capitalize">
              {effectiveStatus}
            </div>
          </div>
        </div>

        <div className="flex text-[var(--text-muted)] gap-0.5">
          <button 
            onClick={() => {
              soundService.play(SOUNDS.CLICK);
              requestPermission();
            }}
            className={`p-1.5 hover:bg-[var(--bg-modifier-hover)] rounded-full cursor-pointer transition-colors ${notificationsEnabled ? 'text-[var(--accent)]' : ''}`}
            title={notificationsEnabled ? "Notifications Enabled" : "Enable Notifications"}
          >
            <Bell className="w-4 h-4" />
          </button>
          <button 
            onClick={() => {
              soundService.play(SOUNDS.CLICK);
              navigate('/profile');
            }}
            className="p-1.5 hover:bg-[var(--bg-modifier-hover)] rounded-full cursor-pointer transition-colors"
            title="User Settings"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </footer>
      </div>

      {/* Create Channel Modal */}
      <AnimatePresence>
        {isModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsModalOpen(false)}
              className="absolute inset-0 bg-black/60 backdrop-blur-sm"
            />
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="relative w-full max-w-[420px] bg-[var(--bg-primary)] border border-[var(--border-subtle)] rounded-2xl overflow-hidden"
            >
              <div className="p-7">
                <div className="flex items-center justify-between mb-2">
                  <h2 className="text-[20px] font-semibold tracking-tight text-[var(--header-primary)]">Create channel</h2>
                  <button 
                    onClick={() => setIsModalOpen(false)}
                    className="h-8 w-8 rounded-full flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--header-primary)] hover:bg-[var(--header-primary)]/[0.06] transition-colors cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <p className="text-[var(--text-muted)] text-[13px] mb-7">
                  Organize discussions around a subject or study topic.
                </p>

                <form onSubmit={handleCreateChannel} className="space-y-6">
                  <div>
                    <label className="block text-[12px] font-medium text-[var(--text-muted)] mb-1">Channel name</label>
                    <div className="relative">
                      <span className="absolute left-0 top-1/2 -translate-y-1/2 text-[var(--text-muted)] text-[15px]">#</span>
                      <input 
                        type="text" 
                        value={newChannelName}
                        onChange={(e) => setNewChannelName(e.target.value)}
                        placeholder="organic-chemistry"
                        autoFocus
                        className="eco-field pl-5"
                        required
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[12px] font-medium text-[var(--text-muted)] mb-1">Description (optional)</label>
                    <textarea 
                      value={newChannelDesc}
                      onChange={(e) => setNewChannelDesc(e.target.value)}
                      placeholder="What is this channel about?"
                      className="w-full bg-transparent text-[var(--header-primary)] placeholder:text-[var(--text-muted)]/60 border-0 border-b border-[var(--border-subtle)] focus:border-[var(--accent)] focus:outline-none py-2.5 text-[14px] resize-none h-20 transition-colors"
                    />
                  </div>

                  <div className="flex items-center justify-end gap-3 pt-2">
                    <button 
                      type="button"
                      onClick={() => setIsModalOpen(false)}
                      className="eco-btn-soft h-10 px-5 text-[13px]"
                    >
                      Cancel
                    </button>
                    <button 
                      type="submit" 
                      disabled={loading || !newChannelName.trim()}
                      className="eco-btn-primary h-10 px-6 text-[13px]"
                    >
                      {loading ? 'Creating...' : 'Create'}
                    </button>
                  </div>
                </form>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}
