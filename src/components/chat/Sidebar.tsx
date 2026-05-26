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
  onChannelSelect?: () => void;
}

export default function Sidebar({ channels, activeChannelId, onChannelSelect }: SidebarProps) {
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
    if (!profile) return 'offline';
    if (profile.status === 'offline') return 'offline';
    if (!profile.lastSeen) return 'offline';

    const lastSeenDate = (profile.lastSeen as any)?.toDate?.() || new Date(profile.lastSeen as any);
    const diff = (new Date().getTime() - lastSeenDate.getTime()) / 1000;
    
    if (diff > 60) return 'offline';
    return profile.status || 'online';
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'online': return 'bg-[#23A559]';
      case 'busy': return 'bg-[#F23F43]';
      case 'idle': return 'bg-[#D97706]';
      default: return 'bg-[#949BA4]';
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
        <header className="h-16 md:h-12 px-6 md:px-4 flex items-center shadow-sm border-b border-[var(--border-subtle)] font-bold text-[var(--header-primary)] justify-between cursor-pointer hover:bg-[var(--bg-modifier-selected)] bg-[var(--bg-tertiary)]/30 backdrop-blur-md">
          <div className="flex flex-col gap-0.5 min-w-0">
            <span className="truncate text-sm md:text-base tracking-tight leading-tight">Study Eco</span>
            <span className="text-[9px] font-black text-[#5865F2] uppercase tracking-[0.1em] leading-none truncate">
              Room: {roomId || 'Global'}
            </span>
          </div>
          <svg className="w-4 h-4 text-[var(--text-muted)] shrink-0" fill="currentColor" viewBox="0 0 20 20"><path d="M5.293 7.293a1 1 0 011.414 0L10 10.586l3.293-3.293a1 1 0 111.414 1.414l-4 4a1 1 0 01-1.414 0l-4-4a1 1 0 010-1.414z"/></svg>
        </header>

        <div className="flex-1 overflow-y-auto px-4 md:px-2 py-6 md:py-3 custom-scrollbar">
          <div className="text-[var(--text-muted)] uppercase text-[10px] md:text-[12px] font-black tracking-widest px-2 py-2 flex items-center justify-between group mb-2">
            <span>Transmission Channels</span>
            <button 
              onClick={() => setIsModalOpen(true)}
              className="text-[var(--text-muted)] hover:text-[#5865F2] transition-colors cursor-pointer w-8 h-8 flex items-center justify-center rounded-lg hover:bg-[var(--bg-modifier-hover)]"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

        <div className="space-y-1.5 md:space-y-[2px] px-2">
          {channels.map((channel) => (
            <div
              key={channel.id}
              className={`group flex items-center px-4 md:px-2 py-3.5 md:py-1.5 rounded-xl md:rounded cursor-pointer transition-all ${
                activeChannelId === channel.id 
                  ? 'bg-[#5865F2]/10 md:bg-[var(--bg-modifier-selected)] text-[#5865F2] md:text-[var(--header-primary)] border border-[#5865F2]/20 md:border-transparent' 
                  : 'text-[var(--text-muted)] hover:bg-[var(--bg-modifier-selected)] hover:text-[var(--text-normal)] border border-transparent'
              }`}
              onClick={() => {
                if (editingChannelId !== channel.id) {
                  soundService.play(SOUNDS.CLICK);
                  navigate(`/channel/${channel.id}`);
                  markAsRead(channel.id);
                  onChannelSelect?.();
                }
              }}
            >
              <div className="relative mr-3 md:mr-1.5 flex items-center justify-center h-6 w-6 md:h-5 md:w-5">
                 {unreadCounts[channel.id] > 0 && activeChannelId !== channel.id && (
                   <div className="absolute -left-4 md:-left-3 w-1 h-3 md:h-2 bg-white rounded-r-full" />
                 )}
                 <span className={`font-light text-2xl md:text-xl shrink-0 ${activeChannelId === channel.id ? 'text-[#5865F2] md:text-[var(--text-normal)]' : 'text-[#80848E]'}`}>#</span>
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
                    className="flex-1 bg-[var(--bg-tertiary)] border border-[#5865F2] rounded px-1.5 py-0.5 text-sm outline-none text-[var(--text-normal)]"
                  />
                  <div className="flex ml-1">
                    <button 
                      onClick={() => handleUpdateChannelName(channel.id)}
                      className="p-1 hover:text-[#23A559] transition-colors"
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
                    <span className={`font-black tracking-tight text-sm md:text-base md:font-medium truncate ${unreadCounts[channel.id] > 0 && activeChannelId !== channel.id ? 'text-[var(--text-normal)]' : ''}`}>
                      {channel.name}
                    </span>
                    <span className="md:hidden text-[9px] font-medium text-[var(--text-muted)] truncate opacity-70">
                      {channel.description || 'No specialized description provided.'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    {unreadCounts[channel.id] > 0 && activeChannelId !== channel.id && (
                      <div className="w-2.5 h-2.5 bg-[#F23F43] rounded-full shrink-0 animate-pulse" />
                    )}
                    {mentions[channel.id] > 0 && activeChannelId !== channel.id && (
                      <div className="bg-[#F23F43] text-white text-[10px] font-bold px-2 py-0.5 rounded-full min-w-[20px] text-center">
                        {mentions[channel.id]}
                      </div>
                    )}
                    <button
                      onClick={(e) => startEditing(e, channel)}
                      className="hidden group-hover:block p-1.5 text-[var(--text-muted)] hover:text-[var(--text-normal)] transition-colors hover:bg-[var(--bg-modifier-hover)] rounded-lg"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                    <ChevronRight className="md:hidden w-4 h-4 text-[var(--text-muted)] opacity-30" />
                  </div>
                </>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* User Panel */}
      <footer className="hidden md:flex h-14 bg-[var(--bg-tertiary)] px-2 items-center justify-between border-t border-[var(--border-subtle)]">
        <div 
          onClick={() => navigate('/profile')}
          className="flex items-center gap-2 hover:bg-[var(--bg-modifier-selected)] p-1 rounded cursor-pointer flex-1 min-w-0 mr-1 transition-colors group/user"
          title="My Profile"
        >
          <div className="relative">
            {currentUserProfile?.photoURL ? (
              <img 
                src={currentUserProfile.photoURL} 
                alt="Avatar" 
                className="w-8 h-8 rounded-full bg-[var(--bg-primary)] object-cover"
              />
            ) : (
              <div className="w-8 h-8 rounded-full bg-[#5865F2] flex items-center justify-center font-bold text-xs text-white uppercase">
                {(currentUserProfile?.displayName || user?.displayName)?.slice(0, 2)}
              </div>
            )}
            <div className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 ${getStatusColor(effectiveStatus)} border-2 border-[var(--bg-tertiary)] rounded-full transition-colors`} />
          </div>
          <div className="text-[13px] leading-tight overflow-hidden">
            <div className="font-bold text-[var(--header-primary)] truncate group-hover/user:text-[var(--text-normal)] transition-colors">
              {currentUserProfile?.displayName || user?.displayName}
            </div>
            <div className="text-[var(--text-muted)] text-[11px] capitalize">
              {effectiveStatus}
            </div>
          </div>
        </div>

        <div className="flex text-[var(--text-muted)] px-1 gap-1">
          <button 
            onClick={() => {
              soundService.play(SOUNDS.CLICK);
              requestPermission();
            }}
            className={`p-1.5 hover:bg-[var(--bg-modifier-selected)] rounded cursor-pointer transition-colors ${notificationsEnabled ? 'text-[#23A559]' : ''}`}
            title={notificationsEnabled ? "Notifications Enabled" : "Enable Notifications"}
          >
            <Bell className="w-4 h-4" />
          </button>
          <button 
            onClick={() => {
              soundService.play(SOUNDS.CLICK);
              navigate('/profile');
            }}
            className="p-1.5 hover:bg-[var(--bg-modifier-selected)] rounded cursor-pointer transition-colors"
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
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="relative w-full max-w-[440px] bg-[var(--bg-primary)] rounded-md shadow-2xl overflow-hidden"
            >
              <div className="p-6">
                <div className="flex items-center justify-between mb-4">
                  <h2 className="text-2xl font-bold text-[var(--header-primary)]">Create Channel</h2>
                  <button 
                    onClick={() => setIsModalOpen(false)}
                    className="text-[var(--text-muted)] hover:text-[var(--header-primary)] transition-colors"
                  >
                    <X className="w-6 h-6" />
                  </button>
                </div>
                <p className="text-[var(--text-muted)] text-sm mb-6">
                  Channels are where your members communicate. They're best when organized around a topic — like #development.
                </p>

                <form onSubmit={handleCreateChannel} className="space-y-6">
                  <div>
                    <label className="block text-xs font-bold text-[var(--text-muted)] uppercase mb-2">Channel Name</label>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[#80848E] font-light text-xl">#</span>
                      <input 
                        type="text" 
                        value={newChannelName}
                        onChange={(e) => setNewChannelName(e.target.value)}
                        placeholder="new-channel"
                        autoFocus
                        className="w-full bg-[var(--bg-tertiary)] text-[var(--text-normal)] p-2.5 pl-8 rounded outline-none focus:ring-1 focus:ring-[#5865F2] transition-colors"
                        required
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[var(--text-muted)] uppercase mb-2">Description (Optional)</label>
                    <textarea 
                      value={newChannelDesc}
                      onChange={(e) => setNewChannelDesc(e.target.value)}
                      placeholder="What is this channel about?"
                      className="w-full bg-[var(--bg-tertiary)] text-[var(--text-normal)] p-2.5 rounded outline-none focus:ring-1 focus:ring-[#5865F2] transition-colors resize-none h-24"
                    />
                  </div>

                  <div className="flex items-center justify-end gap-4 mt-8">
                    <button 
                      type="button"
                      onClick={() => setIsModalOpen(false)}
                      className="text-[var(--text-normal)] hover:underline text-sm font-medium"
                    >
                      Cancel
                    </button>
                    <button 
                      type="submit" 
                      disabled={loading || !newChannelName.trim()}
                      className="bg-[#5865F2] text-white px-6 py-2.5 rounded font-medium hover:bg-[#4752C4] transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {loading ? 'Creating...' : 'Create Channel'}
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
