import React, { useState, useEffect, useLayoutEffect, useRef, useCallback } from 'react';
import { db, auth, handleFirebaseError, OperationType } from '../../lib/firebase';
import { 
  collection, 
  addDoc, 
  serverTimestamp,
  doc,
  getDoc,
  onSnapshot
} from 'firebase/firestore';
import { uploadToImgBB } from '../../lib/upload-service';
import { Channel, Message, UserProfile } from '../../types';
import ChatMessage from './ChatMessage';
import EmojiPicker from './EmojiPicker';
import { Hash, PlusCircle, Send, Image as ImageIcon, Video, X, Sparkles, ShieldAlert, Loader2, Smile } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { filterContent } from '../../lib/profanity-filter';
import { useNavigate } from 'react-router-dom';
import { useNotificationContext } from '../../context/NotificationContext';
import { soundService, SOUNDS } from '../../lib/audio';
import { useAuth } from '../../context/AuthContext';
import { triggerPushNotification } from '../../lib/push-trigger';
import { getApiUrl, fetchWithTimeout, safeReadJson } from '../../lib/api';

interface ChatAreaProps {
  channel: Channel | null;
  messages: Message[];
  hasMore?: boolean;
  isLoadingOlder?: boolean;
  isInitialLoading?: boolean;
  onLoadOlder?: () => Promise<void> | void;
  isGeminiOpen: boolean;
  onToggleGemini: () => void;
}

const NEAR_BOTTOM_THRESHOLD_PX = 150;
const LOAD_OLDER_THRESHOLD_PX = 350;

export default function ChatArea({
  channel,
  messages,
  hasMore = false,
  isLoadingOlder = false,
  isInitialLoading = false,
  onLoadOlder,
  isGeminiOpen,
  onToggleGemini,
}: ChatAreaProps) {
  const navigate = useNavigate();
  const { markAsRead } = useNotificationContext();
  const { user: authUser, impersonatedUser, roomId } = useAuth();
  const user = impersonatedUser || authUser;
  const isImpersonating = !!impersonatedUser;
  
  const [inputText, setInputText] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [replyingTo, setReplyingTo] = useState<Message | null>(null);
  const [stagedFile, setStagedFile] = useState<File | null>(null);
  const [stagedImagePreview, setStagedImagePreview] = useState<string | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [highlightedMessageId, setHighlightedMessageId] = useState<string | null>(null);
  const [isBotTyping, setIsBotTyping] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [safeDirectMessaging, setSafeDirectMessaging] = useState(true);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const topSentinelRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const messageInputRef = useRef<HTMLInputElement>(null);
  const emojiButtonRef = useRef<HTMLButtonElement>(null);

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

  const lastMessage = messages.length > 0 ? messages[messages.length - 1] : null;
  const lastMessageId = lastMessage?.id;
  const lastMessageCreatedAt =
    lastMessage?.createdAt && typeof (lastMessage.createdAt as any).toMillis === 'function'
      ? (lastMessage.createdAt as any).toMillis()
      : undefined;

  useEffect(() => {
    if (!channel || !user) return;
    markAsRead(channel.id, lastMessageId, lastMessageCreatedAt);
  }, [channel?.id, lastMessageId, lastMessageCreatedAt, user?.uid, markAsRead]);

  useEffect(() => {
    if (!channel || !user) return;
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        markAsRead(channel.id, lastMessageId, lastMessageCreatedAt);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [channel?.id, lastMessageId, lastMessageCreatedAt, user?.uid, markAsRead]);

  useEffect(() => {
    if (!channel || !roomId) return;
    const typingDocRef = doc(db, 'rooms', roomId, 'channels', channel.id, 'typing', 'bot-solution-hero');
    const unsubscribe = onSnapshot(typingDocRef, (snapshot) => {
      if (snapshot.exists()) {
        setIsBotTyping(snapshot.data().isTyping || false);
      } else {
        setIsBotTyping(false);
      }
    }, (err) => {
      console.error("Error listening to solution hero typing state:", err);
    });
    return () => unsubscribe();
  }, [channel?.id, roomId]);

  const triggerLoadOlder = useCallback(() => {
    const el = scrollContainerRef.current;
    if (
      !el ||
      !onLoadOlder ||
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

    Promise.resolve(onLoadOlder()).catch(() => {
      pendingPrependRef.current = null;
    });
  }, [onLoadOlder]);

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

  // Clear pending prepend snapshot if fetch finished without changing the first message
  useEffect(() => {
    if (!isLoadingOlder && pendingPrependRef.current) {
      pendingPrependRef.current = null;
    }
  }, [isLoadingOlder]);

  // Instant bottom-anchor on initial load / channel switch, exact scroll lock on prepend,
  // and smart auto-scroll for new incoming or user-sent messages.
  useLayoutEffect(() => {
    const el = scrollContainerRef.current;
    if (!el || !channel) return;

    if (prevChannelIdRef.current !== channel.id) {
      prevChannelIdRef.current = channel.id;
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

    // 1. First paint for this channel: snap instantly to the newest message (no smooth scroll)
    if (!didInitialScrollRef.current) {
      el.scrollTop = el.scrollHeight;
      didInitialScrollRef.current = true;
      wasNearBottomRef.current = true;
      prevFirstMsgIdRef.current = firstId;
      prevLastMsgIdRef.current = lastId;
      pendingPrependRef.current = null;
      return;
    }

    // 2. Older messages were prepended: preserve exact viewport offset (zero jump)
    if (pendingPrependRef.current && firstId !== prevFirstMsgIdRef.current) {
      const { prevScrollHeight, prevScrollTop } = pendingPrependRef.current;
      el.scrollTop = el.scrollHeight - prevScrollHeight + prevScrollTop;
      pendingPrependRef.current = null;
      prevFirstMsgIdRef.current = firstId;
      prevLastMsgIdRef.current = lastId;
      return;
    }

    // 3. New message arrived at the bottom: auto-scroll only if user sent it or is near bottom
    if (lastId !== prevLastMsgIdRef.current) {
      if (justSentRef.current || wasNearBottomRef.current) {
        el.scrollTop = el.scrollHeight;
        wasNearBottomRef.current = true;
      }
      justSentRef.current = false;
      prevLastMsgIdRef.current = lastId;
    }

    prevFirstMsgIdRef.current = firstId;
  }, [messages, channel?.id, isInitialLoading]);

  // Pre-fetch older messages seamlessly when nearing the top via IntersectionObserver
  useEffect(() => {
    const root = scrollContainerRef.current;
    const sentinel = topSentinelRef.current;
    if (!root || !sentinel || !hasMore || isInitialLoading || !onLoadOlder) return;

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
  }, [channel?.id, hasMore, isInitialLoading, onLoadOlder, triggerLoadOlder, messages.length]);

  useLayoutEffect(() => {
    const el = scrollContainerRef.current;
    if (isBotTyping && el && didInitialScrollRef.current && wasNearBottomRef.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [isBotTyping]);

  const handleJumpToMessage = (messageId: string) => {
    const element = document.getElementById(`msg-${messageId}`);
    if (element) {
      element.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setHighlightedMessageId(messageId);
      setTimeout(() => setHighlightedMessageId(null), 2000);
    }
  };

  useEffect(() => {
    if (!roomId) {
      setSafeDirectMessaging(true);
      return;
    }

    const safetyDocRef = doc(db, 'rooms', roomId, 'config', 'safety');
    const unsubscribe = onSnapshot(
      safetyDocRef,
      (snapshot) => {
        if (snapshot.exists() && typeof snapshot.data()?.safeDirectMessaging === 'boolean') {
          setSafeDirectMessaging(snapshot.data().safeDirectMessaging);
        } else {
          // Safe Direct Messaging defaults to ON unless room admin disables it
          setSafeDirectMessaging(true);
        }
      },
      (err) => {
        console.warn('[ChatArea] Error listening to room safety config:', err);
        setSafeDirectMessaging(true);
      }
    );

    return () => unsubscribe();
  }, [roomId]);

  useEffect(() => {
    if (!user) return;
    
    const unsubscribe = onSnapshot(doc(db, 'users', user.uid), (snapshot) => {
      if (snapshot.exists()) {
        setUserProfile(snapshot.data() as UserProfile);
      }
    }, (err) => {
      console.error("Error listening to user profile:", err);
    });

    return () => unsubscribe();
  }, [user?.uid]);

  const handleSendMessage = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (isImpersonating) return;
    
    const hasText = !!inputText.trim();
    if ((!hasText && !stagedFile) || !channel || !auth.currentUser) return;

    let textPayload = inputText;

    // Apply room-wide Safe Direct Messaging filter (enabled by default; room admin controls it)
    if (safeDirectMessaging) {
      const { content } = filterContent(textPayload);
      textPayload = content;
    }

    const replyPayload = replyingTo ? {
      id: replyingTo.id!,
      content: replyingTo.content,
      senderName: replyingTo.senderName
    } : undefined;
    
    setInputText('');
    setReplyingTo(null);
    setShowEmojiPicker(false);
    justSentRef.current = true;
    soundService.play(SOUNDS.CLICK);

    const path = `rooms/${roomId}/channels/${channel.id}/messages`;
    
    try {
      const senderName = auth.currentUser.displayName || auth.currentUser.email?.split('@')[0] || 'User';
      const senderPhotoURL = auth.currentUser.photoURL || `https://api.dicebear.com/7.x/avataaars/svg?seed=${auth.currentUser.uid}`;

      const isAIHeroTrigger = textPayload.toLowerCase().includes('@solution hero');

      if (stagedFile) {
        setUploading(true);
        setUploadProgress(0);
        setError(null);
        
        console.log(`[STORAGE] Starting upload for staged file: ${stagedFile.name}, type: ${stagedFile.type}`);
        console.log('[IMGBB] Starting upload...');
        const downloadURL = await uploadToImgBB(stagedFile);
        console.log('[IMGBB] Upload success, URL obtained');

        const docRef = await addDoc(collection(db, path), {
          content: downloadURL,
          type: 'image',
          senderId: auth.currentUser.uid,
          senderName: senderName,
          senderPhotoURL: senderPhotoURL,
          createdAt: serverTimestamp(),
          fileName: stagedFile.name,
          fileSize: stagedFile.size,
          ...(textPayload.trim() && { caption: textPayload }),
          ...(replyPayload && { replyTo: replyPayload })
        });
        
        clearStagedFile();

        // Trigger client-initiated push notifications via FCM
        triggerPushNotification(roomId || 'global', {
  type: 'message',
  channelId: channel.id,
  messageId: docRef.id
});

        if (isAIHeroTrigger) {
          setIsBotTyping(true);
          const heroUrl = getApiUrl('/api/messages/solution-hero');
          fetchWithTimeout(
            heroUrl,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json'
              },
              body: JSON.stringify({
                roomId: roomId,
                channelId: channel.id,
                text: textPayload,
                imageUrl: downloadURL,
                replyTo: replyPayload
              })
            },
            45000
          )
            .then(async (res) => {
              if (!res.ok) {
                const errData = await safeReadJson<{ error?: string }>(res);
                throw new Error(errData?.error || `Solution Hero request failed (${res.status}).`);
              }
            })
            .catch(apiErr => {
              console.error(`[ChatArea] Solution Hero (multimodal) failed at ${heroUrl}:`, apiErr);
              setIsBotTyping(false);
              setError(`Solution Hero: ${apiErr.message || 'Could not generate a response right now.'}`);
            });
        }
      } else {
        const docRef = await addDoc(collection(db, path), {
          content: textPayload,
          type: 'text',
          senderId: auth.currentUser.uid,
          senderName: senderName,
          senderPhotoURL: senderPhotoURL,
          createdAt: serverTimestamp(),
          ...(replyPayload && { replyTo: replyPayload })
        });

        // Trigger client-initiated push notifications via FCM
        triggerPushNotification(roomId || 'global', {
  type: 'message',
  channelId: channel.id,
  messageId: docRef.id
});

        if (isAIHeroTrigger) {
          setIsBotTyping(true);
          const heroUrl = getApiUrl('/api/messages/solution-hero');
          fetchWithTimeout(
            heroUrl,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json'
              },
              body: JSON.stringify({
                roomId: roomId,
                channelId: channel.id,
                text: textPayload,
                replyTo: replyPayload
              })
            },
            45000
          )
            .then(async (res) => {
              if (!res.ok) {
                const errData = await safeReadJson<{ error?: string }>(res);
                throw new Error(errData?.error || `Solution Hero request failed (${res.status}).`);
              }
            })
            .catch(apiErr => {
              console.error(`[ChatArea] Solution Hero (text-only) failed at ${heroUrl}:`, apiErr);
              setIsBotTyping(false);
              setError(`Solution Hero: ${apiErr.message || 'Could not generate a response right now.'}`);
            });
        }
      }
    } catch (err: any) {
      console.error('[SEND_FLOW] Failed:', err);
      let errorMessage = 'Failed to send message.';
      if (err.message) {
        errorMessage = `Failed: ${err.message}`;
      }
      setError(errorMessage);
      
      // Handle Firebase errors
      if (err.code?.startsWith('firestore/') || err.code?.startsWith('storage/')) {
        handleFirebaseError(err, OperationType.CREATE, path);
      }
    } finally {
      setUploading(false);
      setUploadProgress(0);
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (isImpersonating || !file || !channel || !auth.currentUser) return;

    // 10MB limit as per previous logic
    const MAX_SIZE = 10 * 1024 * 1024;
    if (file.size > MAX_SIZE) {
      setError(`File size too large. Max size is ${MAX_SIZE / (1024 * 1024)}MB`);
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    if (!file.type.startsWith('image/')) {
      setError('Currently only image uploads are supported.');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    setStagedFile(file);
    setError(null);

    const reader = new FileReader();
    reader.onloadend = () => {
      setStagedImagePreview(reader.result as string);
    };
    reader.readAsDataURL(file);
  };

  const clearStagedFile = () => {
    setStagedFile(null);
    setStagedImagePreview(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  if (!channel) {
    return (
      <div className="flex-1 flex items-center justify-center bg-[var(--bg-primary)] text-[var(--text-muted)]">
        Select a channel to start chatting
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col bg-[var(--bg-primary)] relative min-w-0 h-full min-h-0 overflow-hidden">
      {/* Clean Header */}
      <header className="hidden md:flex h-14 px-6 items-center border-b border-[var(--border-subtle)] justify-between shrink-0 bg-[var(--bg-primary)]">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="text-[var(--text-muted)]/60 text-lg">#</span>
          <h3 className="font-semibold text-[15px] text-[var(--header-primary)] truncate">{channel.name}</h3>
          {roomId && (
            <>
              <span className="text-[var(--text-muted)]/40" aria-hidden="true">·</span>
              <span className="text-[12px] font-mono text-[var(--text-muted)] truncate">
                {roomId}
              </span>
            </>
          )}
          {channel.description && !isGeminiOpen && (
            <>
              <span className="hidden lg:inline text-[var(--text-muted)]/40" aria-hidden="true">·</span>
              <p className="hidden lg:block text-[13px] text-[var(--text-muted)] truncate max-w-md">{channel.description}</p>
            </>
          )}
        </div>
        <div className="flex items-center gap-3 text-[var(--text-muted)]">
          <button 
            onClick={onToggleGemini}
            className="h-9 px-3.5 rounded-full bg-[var(--header-primary)]/[0.06] hover:bg-[var(--header-primary)]/[0.1] text-[var(--header-primary)] text-[12px] font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            title="Assistant"
          >
            <Sparkles className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span>Assistant</span>
          </button>
        </div>
      </header>

      {/* Messages Area */}
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto custom-scrollbar overscroll-contain"
      >
        <div className="flex flex-col justify-end min-h-full py-4 px-2 md:px-4">
          {/* Upward pagination sentinel & compact loading indicator */}
          <div ref={topSentinelRef} className="h-px w-full pointer-events-none" aria-hidden="true" />
          {isLoadingOlder && (
            <div className="flex items-center justify-center py-2.5 mb-2">
              <div className="flex items-center gap-2 px-3 py-1 rounded-full bg-[var(--bg-secondary)] border border-[var(--border-subtle)] text-[11px] font-medium text-[var(--text-muted)]">
                <Loader2 className="w-3 h-3 text-[var(--accent)] animate-spin" />
                <span>Loading older messages...</span>
              </div>
            </div>
          )}

          {!hasMore && !isInitialLoading && (
            <div className="mb-8 px-2">
              <h1 className="text-[24px] md:text-[28px] font-semibold tracking-tight text-[var(--header-primary)] mb-1">
                #{channel.name}
              </h1>
              <p className="text-[var(--text-muted)] text-[14px]">
                {channel.description || `This is the start of the #${channel.name} channel.`}
              </p>
              <div className="h-[1px] bg-[var(--border-subtle)] w-full mt-6" />
            </div>
          )}

          {isInitialLoading && messages.length === 0 ? (
            <div className="flex-1 flex items-center justify-center py-12">
              <Loader2 className="w-5 h-5 text-[var(--accent)] animate-spin" />
            </div>
          ) : (
          <div className="space-y-1.5 md:space-y-3 pb-4">
            {messages.map((message, index) => (
              <ChatMessage 
                key={message.id} 
                message={message} 
                channelId={channel.id}
                isFirst={index === 0 || messages[index-1].senderId !== message.senderId || !!message.replyTo}
                onReply={() => setReplyingTo(message)}
                isProfanityFilterEnabled={safeDirectMessaging}
                onJump={handleJumpToMessage}
                isHighlighted={highlightedMessageId === message.id}
              />
            ))}
            
            {isBotTyping && (
              <motion.div 
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 6 }}
                className="flex items-center gap-2 pl-12 py-2 text-[12px] text-[var(--text-muted)]"
              >
                <Loader2 className="w-3.5 h-3.5 text-[var(--accent)] animate-spin" />
                <span>Solution Hero is thinking…</span>
              </motion.div>
            )}

            <div ref={scrollRef} />
          </div>
          )}
        </div>
      </div>

      {/* Input Area */}
      <div className="px-2 md:px-4 pb-4 md:pb-6">
        <AnimatePresence>
          {error && (
            <motion.div 
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="mb-2 px-4 py-2 bg-[#F23F43]/10 text-[#F23F43] rounded text-sm flex items-center justify-between"
            >
              <span>{error}</span>
              <button onClick={() => setError(null)}><X className="w-4 h-4" /></button>
            </motion.div>
          )}
          {replyingTo && (
            <motion.div 
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 10 }}
              className="bg-[var(--bg-secondary)] px-4 py-2 rounded-t-lg border-x border-t border-[var(--border-subtle)] flex items-center justify-between"
            >
              <div className="flex items-center gap-2 text-xs truncate">
                <span className="text-[var(--text-muted)]">Replying to</span>
                <span className="font-bold text-[var(--header-primary)] truncate">{replyingTo.senderName}</span>
                <span className="text-[var(--text-muted)] truncate italic">"{replyingTo.content.slice(0, 50)}{replyingTo.content.length > 50 ? '...' : ''}"</span>
              </div>
              <button 
                onClick={() => setReplyingTo(null)}
                className="text-[var(--text-muted)] hover:text-[var(--header-primary)] transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </motion.div>
          )}
          {stagedImagePreview && (
            <motion.div 
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 10 }}
              className={`bg-[var(--bg-secondary)] p-3 rounded-t-lg border-x border-t border-[var(--border-subtle)] flex items-center justify-between gap-4 ${replyingTo ? 'border-t-0' : ''}`}
            >
              <div className="flex items-center gap-3">
                <div className="relative w-16 h-16 rounded overflow-hidden border border-[var(--border-subtle)] bg-[var(--bg-tertiary)] flex-shrink-0">
                  <img src={stagedImagePreview} alt="Staged upload preview" className="w-full h-full object-cover" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-[var(--header-primary)] truncate">{stagedFile?.name}</p>
                  <p className="text-[10px] text-[var(--text-muted)]">Image staged. Add a caption below!</p>
                </div>
              </div>
              <button 
                onClick={clearStagedFile}
                className="text-[var(--text-muted)] hover:text-[var(--header-primary)] transition-colors p-1 hover:bg-[var(--bg-modifier-selected)] rounded-full"
                title="Cancel upload"
              >
                <X className="w-4 h-4" />
              </button>
            </motion.div>
          )}
        </AnimatePresence>
        <div className={`relative bg-[var(--chat-input-bg)] border border-[var(--border-subtle)] ${(replyingTo || stagedImagePreview) ? 'rounded-b-2xl' : 'rounded-full'} flex items-center px-3 md:px-4 py-2 transition-colors ${isImpersonating ? 'opacity-50 cursor-not-allowed' : ''}`}>
          <AnimatePresence>
            {showEmojiPicker && !isImpersonating && (
              <EmojiPicker
                triggerRef={emojiButtonRef}
                onClose={() => setShowEmojiPicker(false)}
                onSelect={(emoji) => {
                  const input = messageInputRef.current;
                  if (input) {
                    const start = input.selectionStart ?? inputText.length;
                    const end = input.selectionEnd ?? inputText.length;
                    const nextText = inputText.slice(0, start) + emoji + inputText.slice(end);
                    setInputText(nextText);
                    const nextCursor = start + emoji.length;
                    requestAnimationFrame(() => {
                      input.focus();
                      input.setSelectionRange(nextCursor, nextCursor);
                    });
                  } else {
                    setInputText((prev) => prev + emoji);
                  }
                }}
              />
            )}
          </AnimatePresence>

          <button 
            onClick={() => !isImpersonating && fileInputRef.current?.click()}
            className="w-8 h-8 rounded-full flex items-center justify-center text-[var(--text-muted)] mr-1.5 hover:text-[var(--header-primary)] hover:bg-[var(--header-primary)]/[0.06] cursor-pointer disabled:opacity-50 transition-colors shrink-0"
            disabled={uploading || isImpersonating}
            title="Upload image"
          >
            <PlusCircle className="w-5 h-5" />
          </button>
          
          <input 
            type="file" 
            ref={fileInputRef}
            onChange={handleFileSelect}
            className="hidden"
            accept="image/*"
            disabled={isImpersonating}
          />

          <form onSubmit={handleSendMessage} className="flex-1 flex items-center min-w-0">
            <input 
              ref={messageInputRef}
              type="text" 
              value={isImpersonating ? "Messaging disabled in view-only mode" : inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder={isImpersonating ? "View-only restricted mode" : stagedFile ? "Add a caption..." : `Message #${channel.name}`}
              disabled={isImpersonating}
              className="studyeco-message-input w-full min-w-0 bg-transparent text-[var(--header-primary)] outline-none focus-visible:outline-none placeholder:text-[var(--text-muted)]/60 py-1 text-[14px]"
            />
            {!isImpersonating && (
              <button
                ref={emojiButtonRef}
                type="button"
                onClick={() => {
                  soundService.play(SOUNDS.CLICK);
                  setShowEmojiPicker((prev) => !prev);
                }}
                disabled={uploading}
                title="Insert emoji"
                aria-label="Insert emoji"
                aria-expanded={showEmojiPicker}
                className={`ml-1 flex items-center justify-center rounded-full p-1.5 transition-colors cursor-pointer shrink-0 disabled:opacity-30 ${
                  showEmojiPicker
                    ? 'text-[var(--accent)] bg-[var(--accent-soft)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--header-primary)] hover:bg-[var(--header-primary)]/[0.06]'
                }`}
              >
                <Smile className="w-5 h-5" />
              </button>
            )}
            <button 
              type="submit" 
              disabled={(!inputText.trim() && !stagedFile) || uploading || isImpersonating}
              className={`ml-1.5 w-8 h-8 rounded-full flex items-center justify-center transition-colors shrink-0 cursor-pointer disabled:opacity-30 ${
                (inputText.trim() || stagedFile)
                  ? 'bg-[var(--accent)] text-[var(--accent-text-on)] hover:bg-[var(--accent-hover)]'
                  : 'text-[var(--text-muted)]'
              }`}
            >
              {isImpersonating ? (
                <ShieldAlert className="w-4 h-4 text-rose-500" />
              ) : uploading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
