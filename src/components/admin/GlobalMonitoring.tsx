import React, { useState, useEffect, useLayoutEffect, useRef, useCallback } from 'react';
import { db, auth } from '../../lib/firebase';
import {
  collection,
  query,
  getDocs,
  onSnapshot,
  deleteDoc,
  doc,
  addDoc,
  serverTimestamp,
} from 'firebase/firestore';
import {
  MessageSquare,
  Hash,
  Clock,
  Trash2,
  Loader2,
  Send,
  Plus,
  X,
  ArrowUp,
  CornerDownRight,
} from 'lucide-react';
import { format } from 'date-fns';
import Markdown from 'react-markdown';
import { motion, AnimatePresence } from 'motion/react';
import { useAuth } from '../../context/AuthContext';
import { triggerPushNotification } from '../../lib/push-trigger';
import { useChannelMessages } from '../../hooks/useChannelMessages';
import { Message } from '../../types';

const NEAR_BOTTOM_THRESHOLD_PX = 150;
const LOAD_OLDER_THRESHOLD_PX = 260;

function formatMessageTime(ts: any): string {
  if (!ts) return '';
  try {
    const date = typeof ts.toDate === 'function' ? ts.toDate() : new Date(ts);
    if (Number.isNaN(date.getTime())) return '';
    return format(date, 'HH:mm');
  } catch {
    return '';
  }
}

export default function GlobalMonitoring() {
  const { roomId } = useAuth();
  const [channels, setChannels] = useState<any[]>([]);
  const [selectedChannel, setSelectedChannel] = useState<string | null>(null);
  const [inputText, setInputText] = useState('');
  const [sending, setSending] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<{ id: string; senderName: string } | null>(null);
  const [isClearing, setIsClearing] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmDeleteChannel, setConfirmDeleteChannel] = useState(false);
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);

  // Add channel modal state
  const [addChannelOpen, setAddChannelOpen] = useState(false);
  const [newChannelName, setNewChannelName] = useState('');
  const [newChannelDesc, setNewChannelDesc] = useState('');
  const [creatingChannel, setCreatingChannel] = useState(false);
  const [channelError, setChannelError] = useState('');

  // Inline toast (no window.alert)
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
  const showToast = useCallback((message: string, type: 'success' | 'error' = 'error') => {
    setToast({ message, type });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  // Same reverse cursor-based pagination + chronological sorting as normal user chat
  const {
    messages,
    hasMore,
    isLoadingOlder,
    isInitialLoading,
    loadOlderMessages,
  } = useChannelMessages(roomId, selectedChannel);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const topSentinelRef = useRef<HTMLDivElement>(null);
  const prevChannelIdRef = useRef<string | null>(null);
  const didInitialScrollRef = useRef(false);
  const wasNearBottomRef = useRef(true);
  const justSentRef = useRef(false);
  const pendingPrependRef = useRef<{ prevScrollHeight: number; prevScrollTop: number } | null>(null);
  const prevFirstMsgIdRef = useRef<string | null>(null);
  const prevLastMsgIdRef = useRef<string | null>(null);
  const isLoadingOlderRef = useRef(isLoadingOlder);
  isLoadingOlderRef.current = isLoadingOlder;
  const hasMoreRef = useRef(hasMore);
  hasMoreRef.current = hasMore;

  // Live channel subscription
  useEffect(() => {
    if (!roomId) {
      setChannels([]);
      setSelectedChannel(null);
      return;
    }

    const unsubscribe = onSnapshot(
      collection(db, 'rooms', roomId, 'channels'),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as any) }))
          .sort((a, b) => {
            const aMs = a.createdAt?.toMillis?.() ?? 0;
            const bMs = b.createdAt?.toMillis?.() ?? 0;
            if (aMs !== bMs) return aMs - bMs;
            return (a.name || '').localeCompare(b.name || '');
          });
        setChannels(list);
        setSelectedChannel((prev) => {
          if (prev && list.some((c) => c.id === prev)) return prev;
          return list.length > 0 ? list[0].id : null;
        });
      },
      (error) => {
        console.error('Error fetching channels:', error);
        showToast('Failed to load channels.');
      }
    );

    return () => unsubscribe();
  }, [roomId, showToast]);

  const triggerLoadOlder = useCallback(() => {
    const el = scrollContainerRef.current;
    if (
      !el ||
      !didInitialScrollRef.current ||
      !hasMoreRef.current ||
      isLoadingOlderRef.current
    ) {
      return;
    }

    pendingPrependRef.current = {
      prevScrollHeight: el.scrollHeight,
      prevScrollTop: el.scrollTop,
    };

    loadOlderMessages().catch(() => {
      pendingPrependRef.current = null;
    });
  }, [loadOlderMessages]);

  const handleScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;

    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    wasNearBottomRef.current = distanceFromBottom < NEAR_BOTTOM_THRESHOLD_PX;

    if (
      didInitialScrollRef.current &&
      el.scrollTop < LOAD_OLDER_THRESHOLD_PX &&
      hasMoreRef.current &&
      !isLoadingOlderRef.current
    ) {
      triggerLoadOlder();
    }
  }, [triggerLoadOlder]);

  useEffect(() => {
    if (!isLoadingOlder && pendingPrependRef.current) {
      pendingPrependRef.current = null;
    }
  }, [isLoadingOlder]);

  // Snap to bottom on initial load/channel switch, preserve scroll on prepend,
  // and auto-scroll on new messages when near bottom or just sent.
  useLayoutEffect(() => {
    const el = scrollContainerRef.current;
    if (!el || !selectedChannel) return;

    if (prevChannelIdRef.current !== selectedChannel) {
      prevChannelIdRef.current = selectedChannel;
      didInitialScrollRef.current = false;
      wasNearBottomRef.current = true;
      justSentRef.current = false;
      pendingPrependRef.current = null;
      prevFirstMsgIdRef.current = null;
      prevLastMsgIdRef.current = null;
    }

    if (isInitialLoading || messages.length === 0) {
      return;
    }

    const firstId = messages[0]?.id ?? null;
    const lastId = messages[messages.length - 1]?.id ?? null;

    if (!didInitialScrollRef.current) {
      el.scrollTop = el.scrollHeight;
      didInitialScrollRef.current = true;
      wasNearBottomRef.current = true;
      prevFirstMsgIdRef.current = firstId;
      prevLastMsgIdRef.current = lastId;
      pendingPrependRef.current = null;
      return;
    }

    if (pendingPrependRef.current && firstId !== prevFirstMsgIdRef.current) {
      const { prevScrollHeight, prevScrollTop } = pendingPrependRef.current;
      el.scrollTop = el.scrollHeight - prevScrollHeight + prevScrollTop;
      pendingPrependRef.current = null;
      prevFirstMsgIdRef.current = firstId;
      prevLastMsgIdRef.current = lastId;
      return;
    }

    if (lastId !== prevLastMsgIdRef.current) {
      if (justSentRef.current || wasNearBottomRef.current) {
        el.scrollTop = el.scrollHeight;
        wasNearBottomRef.current = true;
      }
      justSentRef.current = false;
      prevLastMsgIdRef.current = lastId;
    }

    prevFirstMsgIdRef.current = firstId;
  }, [messages, selectedChannel, isInitialLoading]);

  // Seamless scroll-up pagination observer
  useEffect(() => {
    const root = scrollContainerRef.current;
    const sentinel = topSentinelRef.current;
    if (!root || !sentinel || !hasMore || isInitialLoading) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          triggerLoadOlder();
        }
      },
      {
        root,
        rootMargin: `${LOAD_OLDER_THRESHOLD_PX}px 0px 0px 0px`,
        threshold: 0,
      }
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [selectedChannel, hasMore, isInitialLoading, triggerLoadOlder, messages.length]);

  const handleCreateChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!roomId) return;

    const cleanedName = newChannelName
      .trim()
      .toLowerCase()
      .replace(/\s+/g, '-')
      .replace(/[^a-z0-9_-]/g, '');

    if (!cleanedName) {
      setChannelError('Please enter a valid channel name.');
      return;
    }
    if (cleanedName.length > 100) {
      setChannelError('Channel name must be 100 characters or fewer.');
      return;
    }
    if (channels.some((c) => (c.name || '').toLowerCase() === cleanedName)) {
      setChannelError(`#${cleanedName} already exists.`);
      return;
    }

    setCreatingChannel(true);
    setChannelError('');
    try {
      const docRef = await addDoc(collection(db, 'rooms', roomId, 'channels'), {
        name: cleanedName,
        description: newChannelDesc.trim(),
        createdAt: serverTimestamp(),
      });
      setSelectedChannel(docRef.id);
      setNewChannelName('');
      setNewChannelDesc('');
      setAddChannelOpen(false);
      showToast(`Created #${cleanedName}`, 'success');
    } catch (error: any) {
      console.error('[Admin] Error creating channel:', error);
      setChannelError(error?.message || 'Failed to create channel.');
    } finally {
      setCreatingChannel(false);
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    const content = inputText.trim();
    if (!selectedChannel || !content || !auth.currentUser || !roomId) return;

    setSending(true);
    justSentRef.current = true;
    const path = `rooms/${roomId}/channels/${selectedChannel}/messages`;

    try {
      const senderName =
        auth.currentUser.displayName || auth.currentUser.email?.split('@')[0] || 'System Admin';
      const senderPhotoURL =
        auth.currentUser.photoURL ||
        `https://api.dicebear.com/7.x/avataaars/svg?seed=${auth.currentUser.uid}`;

      const docRef = await addDoc(collection(db, path), {
        content,
        type: 'text',
        senderId: auth.currentUser.uid,
        senderName,
        senderPhotoURL,
        createdAt: serverTimestamp(),
        isAdminMessage: true,
      });

      const targetCh = channels.find((c) => c.id === selectedChannel);
      const chName = targetCh ? targetCh.name : 'general';

      triggerPushNotification(roomId, {
  type: 'message',
  channelId: selectedChannel,
  messageId: docRef.id
});

      setInputText('');
    } catch (error: any) {
      justSentRef.current = false;
      console.error('Error sending admin message:', error);
      showToast(error?.message || 'Failed to send message.');
    } finally {
      setSending(false);
    }
  };

  const handleDeleteMessage = async () => {
    if (!selectedChannel || !confirmDelete || !roomId) return;
    const { id: messageId } = confirmDelete;
    setDeletingId(messageId);
    setConfirmDelete(null);

    try {
      await deleteDoc(
        doc(db, 'rooms', roomId, 'channels', selectedChannel, 'messages', messageId)
      );
      showToast('Message deleted.', 'success');
    } catch (error: any) {
      console.error('[Admin] Firestore Delete Error:', error);
      showToast(`Failed to delete message: ${error.message || 'Permission denied'}`);
    } finally {
      setDeletingId(null);
    }
  };

  const handleClearAllMessages = async () => {
    if (!selectedChannel || !roomId) return;
    setIsClearing(true);
    setConfirmClear(false);

    try {
      const q = query(collection(db, 'rooms', roomId, 'channels', selectedChannel, 'messages'));
      const snap = await getDocs(q);
      await Promise.all(
        snap.docs.map((messageDoc) =>
          deleteDoc(
            doc(db, 'rooms', roomId, 'channels', selectedChannel, 'messages', messageDoc.id)
          )
        )
      );
      showToast('Channel cleared.', 'success');
    } catch (error: any) {
      console.error('[Admin] Error clearing messages:', error);
      showToast(error?.message || 'Failed to clear all messages.');
    } finally {
      setIsClearing(false);
    }
  };

  const handleDeleteChannel = async () => {
    if (!selectedChannel || !roomId) return;
    const targetId = selectedChannel;
    setConfirmDeleteChannel(false);

    try {
      // Remove messages inside the channel as well so no orphaned docs remain
      try {
        const msgSnap = await getDocs(
          collection(db, 'rooms', roomId, 'channels', targetId, 'messages')
        );
        await Promise.all(msgSnap.docs.map((d) => deleteDoc(d.ref)));
      } catch {
        // Continue deleting channel doc even if empty/already cleared
      }

      await deleteDoc(doc(db, 'rooms', roomId, 'channels', targetId));
      setSelectedChannel(null);
      showToast('Channel deleted.', 'success');
    } catch (error: any) {
      console.error('[Admin] Error deleting channel:', error);
      showToast(error?.message || 'Failed to delete channel.');
    }
  };

  const currentChannel = channels.find((c) => c.id === selectedChannel);
  const currentUid = auth.currentUser?.uid;

  return (
    <div className="flex h-[calc(100vh-3.5rem)] lg:h-screen flex-col relative overflow-hidden">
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
            <div
              className={`w-1.5 h-1.5 rounded-full ${
                toast.type === 'success' ? 'bg-[var(--accent)]' : 'bg-rose-500'
              }`}
            />
            {toast.message}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Image Preview Modal */}
      <AnimatePresence>
        {previewImageUrl && (
          <div
            onClick={() => setPreviewImageUrl(null)}
            className="fixed inset-0 z-[100] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          >
            <button
              type="button"
              onClick={() => setPreviewImageUrl(null)}
              className="absolute top-4 right-4 p-2 rounded-full bg-white/10 text-white hover:bg-white/20 transition-colors cursor-pointer"
              aria-label="Close preview"
            >
              <X className="w-5 h-5" />
            </button>
            <img
              src={previewImageUrl}
              alt="Preview"
              onClick={(e) => e.stopPropagation()}
              className="max-w-full max-h-[90vh] rounded-xl object-contain"
            />
          </div>
        )}
      </AnimatePresence>

      {/* Add Channel Modal */}
      <AnimatePresence>
        {addChannelOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-[2px]">
            <motion.form
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              onSubmit={handleCreateChannel}
              className="bg-[var(--bg-floating)] border border-[var(--border-subtle)] rounded-2xl p-6 max-w-sm w-full space-y-5"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <h3 className="text-lg font-semibold text-[var(--header-primary)]">
                    New channel
                  </h3>
                  <p className="text-xs text-[var(--text-muted)]">
                    Create a chat channel for members in this room.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setAddChannelOpen(false);
                    setChannelError('');
                  }}
                  className="p-1.5 rounded-full text-[var(--text-muted)] hover:text-[var(--header-primary)] transition-colors cursor-pointer"
                  aria-label="Close"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-4">
                <div className="space-y-1">
                  <label className="text-xs text-[var(--text-muted)] block">Channel name</label>
                  <div className="relative">
                    <Hash className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-0 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      autoFocus
                      value={newChannelName}
                      onChange={(e) => {
                        setNewChannelName(e.target.value);
                        setChannelError('');
                      }}
                      placeholder="e.g. physics-doubts"
                      className="w-full h-10 pl-5 pr-2 bg-transparent border-0 border-b border-[var(--border-subtle)] focus:border-[var(--accent)] focus:outline-none text-sm text-[var(--header-primary)] placeholder:text-[var(--text-muted)]/60"
                      required
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-xs text-[var(--text-muted)] block">
                    Description (optional)
                  </label>
                  <input
                    type="text"
                    value={newChannelDesc}
                    onChange={(e) => setNewChannelDesc(e.target.value)}
                    placeholder="What is this channel for?"
                    className="eco-field h-10 text-sm"
                  />
                </div>

                {channelError && (
                  <p className="text-xs text-rose-500">{channelError}</p>
                )}
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setAddChannelOpen(false);
                    setChannelError('');
                  }}
                  className="eco-btn-soft px-4 py-2 text-xs"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creatingChannel || !newChannelName.trim()}
                  className="eco-btn-primary px-4 py-2 text-xs"
                >
                  {creatingChannel ? 'Creating...' : 'Create channel'}
                </button>
              </div>
            </motion.form>
          </div>
        )}
      </AnimatePresence>

      {/* Confirm Delete Message */}
      {confirmDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-[2px]">
          <div className="bg-[var(--bg-floating)] border border-[var(--border-subtle)] rounded-2xl p-6 max-w-sm w-full space-y-5">
            <div className="space-y-2">
              <h3 className="text-lg font-semibold text-[var(--header-primary)]">Delete message?</h3>
              <p className="text-sm text-[var(--text-muted)] leading-relaxed">
                This permanently removes the message from{' '}
                <strong className="text-[var(--header-primary)]">{confirmDelete.senderName}</strong>{' '}
                for everyone.
              </p>
            </div>
            <div className="flex gap-2.5 justify-end">
              <button
                onClick={() => setConfirmDelete(null)}
                className="eco-btn-soft px-4 py-2 text-xs"
                disabled={deletingId !== null}
              >
                Cancel
              </button>
              <button
                onClick={handleDeleteMessage}
                className="px-4 py-2 bg-rose-500 hover:bg-rose-600 text-white text-xs font-medium rounded-full transition-colors cursor-pointer"
                disabled={deletingId !== null}
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Clear All */}
      {confirmClear && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-[2px]">
          <div className="bg-[var(--bg-floating)] border border-[var(--border-subtle)] rounded-2xl p-6 max-w-sm w-full space-y-5">
            <div className="space-y-2">
              <h3 className="text-lg font-semibold text-[var(--header-primary)]">
                Clear all messages?
              </h3>
              <p className="text-sm text-[var(--text-muted)] leading-relaxed">
                Every message in this channel will be permanently removed.
              </p>
            </div>
            <div className="flex gap-2.5 justify-end">
              <button onClick={() => setConfirmClear(false)} className="eco-btn-soft px-4 py-2 text-xs">
                Cancel
              </button>
              <button
                onClick={handleClearAllMessages}
                className="px-4 py-2 bg-rose-500 hover:bg-rose-600 text-white text-xs font-medium rounded-full transition-colors cursor-pointer"
              >
                Clear channel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Delete Channel */}
      {confirmDeleteChannel && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-[2px]">
          <div className="bg-[var(--bg-floating)] border border-[var(--border-subtle)] rounded-2xl p-6 max-w-sm w-full space-y-5">
            <div className="space-y-2">
              <h3 className="text-lg font-semibold text-[var(--header-primary)]">
                Delete channel?
              </h3>
              <p className="text-sm text-[var(--text-muted)] leading-relaxed">
                This removes #{currentChannel?.name} and all its messages for everyone in the room.
              </p>
            </div>
            <div className="flex gap-2.5 justify-end">
              <button
                onClick={() => setConfirmDeleteChannel(false)}
                className="eco-btn-soft px-4 py-2 text-xs"
              >
                Cancel
              </button>
              <button
                onClick={handleDeleteChannel}
                className="px-4 py-2 bg-rose-500 hover:bg-rose-600 text-white text-xs font-medium rounded-full transition-colors cursor-pointer"
              >
                Delete channel
              </button>
            </div>
          </div>
        </div>
      )}

      <header className="px-5 py-6 md:px-10 md:py-7 border-b border-[var(--border-subtle)] shrink-0">
        <h2 className="text-2xl md:text-3xl font-semibold text-[var(--header-primary)] tracking-tight">
          Monitoring
        </h2>
        <p className="text-sm text-[var(--text-muted)] mt-1">
          Review, moderate, and manage room chat channels in real time.
        </p>
      </header>

      <div className="flex-1 flex flex-col md:flex-row overflow-hidden min-h-0">
        {/* Channel Selector */}
        <aside className="md:w-64 border-b md:border-b-0 md:border-r border-[var(--border-subtle)] p-3 md:p-5 overflow-y-auto custom-scrollbar shrink-0">
          <div className="hidden md:flex items-center justify-between px-2 mb-2.5">
            <p className="text-xs font-medium text-[var(--text-muted)]">Channels</p>
            <button
              type="button"
              onClick={() => {
                setChannelError('');
                setAddChannelOpen(true);
              }}
              className="p-1 rounded-full text-[var(--text-muted)] hover:text-[var(--accent)] hover:bg-[var(--accent-soft)] transition-colors cursor-pointer"
              title="Add channel"
              aria-label="Add channel"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
          <div className="flex md:flex-col gap-1 overflow-x-auto md:overflow-x-visible scrollbar-none items-stretch">
            {channels.map((ch) => (
              <button
                key={ch.id}
                type="button"
                onClick={() => setSelectedChannel(ch.id)}
                className={`shrink-0 md:w-full flex items-center gap-2 px-3 py-2 rounded-full text-sm transition-colors whitespace-nowrap cursor-pointer ${
                  selectedChannel === ch.id
                    ? 'bg-[var(--header-primary)]/[0.08] text-[var(--header-primary)] font-medium'
                    : 'text-[var(--text-muted)] hover:bg-[var(--header-primary)]/[0.04] hover:text-[var(--header-primary)]'
                }`}
              >
                <Hash className="w-3.5 h-3.5 opacity-60 shrink-0" />
                <span className="truncate">{ch.name}</span>
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                setChannelError('');
                setAddChannelOpen(true);
              }}
              className="md:hidden shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-full text-sm text-[var(--accent)] bg-[var(--accent-soft)] whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" />
              <span>New</span>
            </button>
          </div>
        </aside>

        {/* Message Feed — matches normal user chat (oldest top -> newest bottom + cursor pagination) */}
        <div className="flex-1 flex flex-col min-w-0 min-h-0 bg-[var(--bg-primary)]">
          {selectedChannel && (
            <div className="px-5 md:px-8 h-12 border-b border-[var(--border-subtle)] flex items-center justify-between gap-4 shrink-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <Hash className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                <span className="font-medium text-sm text-[var(--header-primary)] truncate">
                  {currentChannel?.name}
                </span>
                {currentChannel?.description && (
                  <>
                    <span className="hidden lg:inline text-[var(--text-muted)]/40">·</span>
                    <span className="hidden lg:inline text-xs text-[var(--text-muted)] truncate max-w-xs">
                      {currentChannel.description}
                    </span>
                  </>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  disabled={isClearing || messages.length === 0}
                  className="eco-btn-soft px-3 py-1 text-xs"
                >
                  {isClearing ? 'Clearing...' : 'Clear all'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteChannel(true)}
                  className="px-3 py-1 rounded-full text-xs font-medium text-rose-500 hover:bg-rose-500/10 transition-colors cursor-pointer"
                >
                  Delete channel
                </button>
              </div>
            </div>
          )}

          <div
            ref={scrollContainerRef}
            onScroll={handleScroll}
            className="flex-1 overflow-y-auto px-4 md:px-8 custom-scrollbar overscroll-contain"
          >
            {!selectedChannel ? (
              <div className="h-full flex flex-col items-center justify-center text-[var(--text-muted)] gap-3 py-16">
                <MessageSquare className="w-8 h-8 opacity-30" />
                <p className="text-sm">No channels in this room yet.</p>
                <button
                  type="button"
                  onClick={() => {
                    setChannelError('');
                    setAddChannelOpen(true);
                  }}
                  className="eco-btn-primary px-4 py-2 text-xs flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Create first channel
                </button>
              </div>
            ) : (
              <div className="flex flex-col justify-end min-h-full py-4">
                <div ref={topSentinelRef} className="h-px w-full pointer-events-none" aria-hidden="true" />

                {/* Pagination controls */}
                {hasMore && !isInitialLoading && (
                  <div className="flex items-center justify-center py-2.5 mb-2">
                    <button
                      type="button"
                      onClick={triggerLoadOlder}
                      disabled={isLoadingOlder}
                      className="flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[var(--bg-secondary)] border border-[var(--border-subtle)] text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--header-primary)] transition-colors cursor-pointer disabled:opacity-60"
                    >
                      {isLoadingOlder ? (
                        <>
                          <Loader2 className="w-3 h-3 text-[var(--accent)] animate-spin" />
                          <span>Loading older messages...</span>
                        </>
                      ) : (
                        <>
                          <ArrowUp className="w-3 h-3 text-[var(--accent)]" />
                          <span>Load older messages</span>
                        </>
                      )}
                    </button>
                  </div>
                )}

                {/* Channel start header when all history is loaded */}
                {!hasMore && !isInitialLoading && (
                  <div className="mb-6 px-1">
                    <h3 className="text-xl md:text-2xl font-semibold tracking-tight text-[var(--header-primary)] mb-1">
                      #{currentChannel?.name}
                    </h3>
                    <p className="text-sm text-[var(--text-muted)]">
                      {currentChannel?.description ||
                        `This is the start of the #${currentChannel?.name} channel.`}
                    </p>
                    <div className="h-px bg-[var(--border-subtle)] w-full mt-5" />
                  </div>
                )}

                {isInitialLoading && messages.length === 0 ? (
                  <div className="flex-1 flex items-center justify-center py-12">
                    <Loader2 className="w-5 h-5 text-[var(--accent)] animate-spin" />
                  </div>
                ) : messages.length === 0 ? (
                  <div className="flex flex-col items-center justify-center text-[var(--text-muted)] gap-2 py-12">
                    <MessageSquare className="w-7 h-7 opacity-30" />
                    <p className="text-sm">No messages in this channel yet.</p>
                  </div>
                ) : (
                  <div className="space-y-1.5 md:space-y-2.5 pb-2">
                    {messages.map((msg: Message, index: number) => {
                      const isMe = !!currentUid && msg.senderId === currentUid;
                      const isFirst =
                        index === 0 ||
                        messages[index - 1].senderId !== msg.senderId ||
                        !!msg.replyTo;
                      const timeStr = formatMessageTime(msg.createdAt);

                      return (
                        <div
                          key={msg.id}
                          className={`group flex w-full ${
                            isMe ? 'justify-end' : 'justify-start'
                          } ${isFirst ? 'mt-3 first:mt-0' : 'mt-0.5'}`}
                        >
                          <div
                            className={`flex max-w-[85%] md:max-w-[75%] items-start gap-2.5 ${
                              isMe ? 'flex-row-reverse' : 'flex-row'
                            }`}
                          >
                            {/* Avatar (shown on first message of a group) */}
                            {!isMe && (
                              <div className="w-8 shrink-0">
                                {isFirst &&
                                  (msg.senderPhotoURL ? (
                                    <img
                                      src={msg.senderPhotoURL}
                                      alt={msg.senderName}
                                      className="w-8 h-8 rounded-full object-cover border border-[var(--border-subtle)]"
                                    />
                                  ) : (
                                    <div className="w-8 h-8 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-semibold flex items-center justify-center">
                                      {(msg.senderName || 'U')[0].toUpperCase()}
                                    </div>
                                  ))}
                              </div>
                            )}

                            <div className={`flex flex-col min-w-0 ${isMe ? 'items-end' : 'items-start'}`}>
                              {isFirst && (
                                <div
                                  className={`flex items-center gap-2 mb-1 px-1 ${
                                    isMe ? 'flex-row-reverse' : 'flex-row'
                                  }`}
                                >
                                  <span className="text-xs font-semibold text-[var(--header-primary)]">
                                    {msg.senderName}
                                  </span>
                                  {msg.isAdminMessage && (
                                    <span className="text-[10px] font-medium text-[var(--accent)]">
                                      Admin
                                    </span>
                                  )}
                                  {timeStr && (
                                    <span className="text-[10px] font-mono text-[var(--text-muted)]">
                                      {timeStr}
                                    </span>
                                  )}
                                </div>
                              )}

                              {msg.replyTo && (
                                <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)] mb-1 px-2 max-w-full truncate">
                                  <CornerDownRight className="w-3 h-3 shrink-0 opacity-60" />
                                  <span className="font-medium shrink-0">
                                    {msg.replyTo.senderName}:
                                  </span>
                                  <span className="truncate opacity-80">{msg.replyTo.content}</span>
                                </div>
                              )}

                              <div
                                className={`flex items-center gap-1.5 ${
                                  isMe ? 'flex-row-reverse' : 'flex-row'
                                }`}
                              >
                                <div
                                  className={`px-3.5 py-2.5 text-sm md:text-[15px] leading-normal break-words ${
                                    isMe
                                      ? 'bg-[var(--chat-bubble-me-bg)] text-[var(--chat-bubble-me-text)] border border-[var(--chat-bubble-me-border)] rounded-2xl rounded-tr-sm'
                                      : msg.isBot || msg.isAdminMessage
                                        ? 'bg-[var(--accent-soft)] text-[var(--chat-bubble-text)] border border-[var(--border-subtle)] rounded-2xl rounded-tl-sm'
                                        : 'bg-[var(--chat-bubble-bg)] text-[var(--chat-bubble-text)] rounded-2xl rounded-tl-sm'
                                  }`}
                                >
                                  {msg.type === 'image' ? (
                                    <div className="flex flex-col gap-1.5">
                                      <img
                                        src={msg.content}
                                        alt="attachment"
                                        onClick={() => setPreviewImageUrl(msg.content)}
                                        className="max-h-72 max-w-xs sm:max-w-sm rounded-xl object-contain cursor-pointer hover:opacity-90 transition-opacity"
                                      />
                                      {msg.caption && (
                                        <p className="text-sm">{msg.caption}</p>
                                      )}
                                    </div>
                                  ) : msg.type === 'video' ? (
                                    <video
                                      src={msg.content}
                                      controls
                                      className="max-h-72 max-w-xs sm:max-w-sm rounded-xl"
                                    />
                                  ) : msg.type === 'text' ? (
                                    <div className="markdown-body font-sans">
                                      <Markdown
                                        components={{
                                          p: ({ children }) => (
                                            <p className="mb-1.5 last:mb-0 leading-normal">
                                              {children}
                                            </p>
                                          ),
                                          ul: ({ children }) => (
                                            <ul className="list-disc pl-4 my-1 space-y-0.5">
                                              {children}
                                            </ul>
                                          ),
                                          ol: ({ children }) => (
                                            <ol className="list-decimal pl-4 my-1 space-y-0.5">
                                              {children}
                                            </ol>
                                          ),
                                          code: ({ children }) => (
                                            <code className="bg-black/20 px-1.5 py-0.5 rounded font-mono text-xs">
                                              {children}
                                            </code>
                                          ),
                                        }}
                                      >
                                        {msg.content}
                                      </Markdown>
                                    </div>
                                  ) : (
                                    <div className="flex items-center gap-1.5 text-[var(--accent)] text-xs">
                                      <Clock className="w-3.5 h-3.5" /> {msg.type}
                                    </div>
                                  )}

                                  {msg.reactions &&
                                    Object.entries(msg.reactions).some(
                                      ([, ids]) => Array.isArray(ids) && ids.length > 0
                                    ) && (
                                      <div
                                        className={`flex flex-wrap gap-1 mt-1.5 ${
                                          isMe ? 'justify-end' : 'justify-start'
                                        }`}
                                      >
                                        {Object.entries(msg.reactions).map(([emoji, ids]) => {
                                          if (!Array.isArray(ids) || ids.length === 0) return null;
                                          return (
                                            <span
                                              key={emoji}
                                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-[var(--bg-primary)]/40 border border-[var(--border-subtle)] text-[11px]"
                                            >
                                              <span>{emoji}</span>
                                              <span className="font-mono text-[10px] opacity-80">
                                                {ids.length}
                                              </span>
                                            </span>
                                          );
                                        })}
                                      </div>
                                    )}
                                </div>

                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setConfirmDelete({
                                      id: msg.id,
                                      senderName: msg.senderName,
                                    });
                                  }}
                                  disabled={deletingId === msg.id}
                                  className="shrink-0 opacity-60 md:opacity-0 group-hover:opacity-100 p-1.5 text-[var(--text-muted)] hover:text-rose-500 hover:bg-rose-500/10 rounded-full transition-all disabled:opacity-50 cursor-pointer"
                                  title="Delete message"
                                  aria-label="Delete message"
                                >
                                  {deletingId === msg.id ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <Trash2 className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          {selectedChannel && (
            <div className="px-4 py-3.5 md:px-8 md:py-4 border-t border-[var(--border-subtle)] bg-[var(--bg-primary)] shrink-0">
              <form
                onSubmit={handleSendMessage}
                className="flex items-center gap-3 bg-[var(--bg-secondary)] px-4 h-12 rounded-full border border-[var(--border-subtle)] focus-within:border-[var(--accent)] transition-colors"
              >
                <span className="text-xs font-medium text-[var(--accent)] shrink-0">Admin</span>
                <input
                  type="text"
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  placeholder={`Message #${currentChannel?.name}...`}
                  className="flex-1 bg-transparent border-none outline-none text-sm text-[var(--header-primary)] placeholder:text-[var(--text-muted)]/60"
                />
                <button
                  type="submit"
                  disabled={!inputText.trim() || sending}
                  className="eco-btn-primary h-8 w-8 flex items-center justify-center shrink-0"
                  aria-label="Send message"
                >
                  {sending ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
