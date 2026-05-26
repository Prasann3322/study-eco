import React, { useState, useEffect, useRef } from 'react';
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
import { Hash, PlusCircle, Send, Image as ImageIcon, Video, X, Sparkles, ShieldAlert } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { filterContent } from '../../lib/profanity-filter';
import { useNavigate } from 'react-router-dom';
import { useNotificationContext } from '../../context/NotificationContext';
import { soundService, SOUNDS } from '../../lib/audio';
import { useAuth } from '../../context/AuthContext';
import { triggerPushNotification } from '../../lib/push-trigger';

interface ChatAreaProps {
  channel: Channel | null;
  messages: Message[];
  isGeminiOpen: boolean;
  onToggleGemini: () => void;
}

export default function ChatArea({ channel, messages, isGeminiOpen, onToggleGemini }: ChatAreaProps) {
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
  const scrollRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (channel) {
      markAsRead(channel.id);
    }
  }, [channel?.id]);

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

  useEffect(() => {
    if (messages.length > 0) {
      setTimeout(scrollToBottom, 100);
    }
  }, [messages.length]);

  useEffect(() => {
    if (isBotTyping) {
      setTimeout(scrollToBottom, 50);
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
    if (!user) return;
    
    // Use onSnapshot for real-time profile data (e.g. profanity filter toggle)
    const unsubscribe = onSnapshot(doc(db, 'users', user.uid), (snapshot) => {
      if (snapshot.exists()) {
        setUserProfile(snapshot.data() as UserProfile);
      }
    }, (err) => {
      console.error("Error listening to user profile:", err);
    });

    return () => unsubscribe();
  }, [user?.uid]);

  const scrollToBottom = () => {
    scrollRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  const handleSendMessage = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (isImpersonating) return;
    
    const hasText = !!inputText.trim();
    if ((!hasText && !stagedFile) || !channel || !auth.currentUser) return;

    let textPayload = inputText;

    // Apply profanity filter if enabled
    if (userProfile?.profanityFilterEnabled) {
      console.log("Profanity filter active, filtering message...");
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
          title: `${senderName} in #${channel.name}`,
          body: textPayload.trim() ? `[Image] ${textPayload}` : '[Sent an image]',
          url: `/channel/${channel.id}`
        });

        if (isAIHeroTrigger) {
          setIsBotTyping(true);
          fetch('/api/messages/solution-hero', {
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
          }).catch(apiErr => {
            console.error("Failed to trigger solution hero companion response (multimodal):", apiErr);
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
          title: `${senderName} in #${channel.name}`,
          body: textPayload,
          url: `/channel/${channel.id}`
        });

        if (isAIHeroTrigger) {
          setIsBotTyping(true);
          fetch('/api/messages/solution-hero', {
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
          }).catch(apiErr => {
            console.error("Failed to trigger solution hero companion response (text-only):", apiErr);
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
      {/* Header */}
      <header className="hidden md:flex h-12 px-4 items-center border-b border-[var(--border-subtle)] justify-between shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[#80848E] font-light text-2xl">#</span>
          <h3 className="font-bold text-[var(--header-primary)] truncate">{channel.name}</h3>
          {roomId && (
            <span className="text-[9.5px] font-black font-mono text-[#5865F2] uppercase bg-[#5865F2]/10 border border-[#5865F2]/20 px-1.5 py-0.5 rounded leading-none">
              Room: {roomId}
            </span>
          )}
          {channel.description && !isGeminiOpen && (
            <>
              <div className="hidden lg:block h-4 w-[1px] bg-[var(--border-subtle)] mx-2 shrink-0" />
              <p className="hidden lg:block text-sm text-[var(--text-muted)] truncate max-w-md">{channel.description}</p>
            </>
          )}
        </div>
        <div className="flex items-center gap-4 text-[var(--text-muted)]">
          <div className="bg-[var(--bg-tertiary)] rounded px-2 py-0.5 text-xs flex items-center w-36 focus-within:w-64 transition-all duration-300">
            <input type="text" placeholder="Search" className="bg-transparent outline-none w-full py-1 text-[var(--text-normal)] placeholder-[var(--text-muted)]" />
            <svg className="w-4 h-4 text-[var(--text-muted)]" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"/></svg>
          </div>
          <button 
            onClick={onToggleGemini}
            className="hover:text-[var(--header-primary)] transition-colors cursor-pointer text-[#5865F2] hover:bg-[#5865F2]/10 p-1 rounded transition-all"
            title="Gemini Assistant"
          >
            <Sparkles className="w-6 h-6 outline-none" />
          </button>
        </div>
      </header>

      {/* Messages Area */}
      <div className="flex-1 overflow-y-auto custom-scrollbar overscroll-contain">
        <div className="flex flex-col justify-end min-h-full py-4 px-2 md:px-4">
          <div className="mb-8">
            <h1 className="text-2xl md:text-3xl font-extrabold text-[var(--header-primary)] mb-2">Welcome to #{channel.name}!</h1>
            <p className="text-[var(--text-muted)] text-sm md:text-base">This is the start of the #{channel.name} channel.</p>
            <div className="h-[1px] bg-[var(--border-subtle)] w-full mt-6" />
          </div>

          <div className="space-y-2 md:space-y-4 pb-4">
            {messages.map((message, index) => (
              <ChatMessage 
                key={message.id} 
                message={message} 
                channelId={channel.id}
                isFirst={index === 0 || messages[index-1].senderId !== message.senderId || !!message.replyTo}
                onReply={() => setReplyingTo(message)}
                isProfanityFilterEnabled={userProfile?.profanityFilterEnabled || false}
                onJump={handleJumpToMessage}
                isHighlighted={highlightedMessageId === message.id}
              />
            ))}
            
            {isBotTyping && (
              <motion.div 
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 10 }}
                className="flex items-center gap-3 pl-10 md:pl-12 py-2"
              >
                <div className="flex gap-2 items-center bg-[#5865F2]/10 border border-[#5865F2]/20 rounded-full px-4 py-1.5 shadow-sm text-xs text-[var(--text-normal)] select-none">
                  <span className="animate-bounce">🦸‍♂️</span>
                  <span className="font-semibold text-[#5865F2]">Solution Hero</span> 
                  <span className="text-[var(--text-muted)]">is thinking</span>
                  <div className="flex gap-1 items-center ml-1">
                    <span className="w-1.5 h-1.5 bg-[#5865F2] rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
                    <span className="w-1.5 h-1.5 bg-[#5865F2] rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
                    <span className="w-1.5 h-1.5 bg-[#5865F2] rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
                  </div>
                </div>
              </motion.div>
            )}

            <div ref={scrollRef} />
          </div>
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
        <div className={`bg-[var(--chat-input-bg)] ${(replyingTo || stagedImagePreview) ? 'rounded-b-lg' : 'rounded-lg'} flex items-center px-3 md:px-4 py-2 md:py-2.5 group focus-within:shadow-[0_4px_20px_rgba(0,0,0,0.2)] transition-all ${isImpersonating ? 'opacity-50 cursor-not-allowed' : ''}`}>
          <button 
            onClick={() => !isImpersonating && fileInputRef.current?.click()}
            className="w-8 h-8 md:w-6 md:h-6 bg-[var(--text-muted)] rounded-full flex items-center justify-center text-[var(--bg-primary)] mr-2 md:mr-4 hover:bg-[var(--header-primary)] cursor-pointer disabled:opacity-50 transition-colors shrink-0"
            disabled={uploading || isImpersonating}
            title="Upload"
          >
            <PlusCircle className="w-6 h-6 md:w-5 md:h-5" />
          </button>
          
          <input 
            type="file" 
            ref={fileInputRef}
            onChange={handleFileSelect}
            className="hidden"
            accept="image/*"
            disabled={isImpersonating}
          />

          <form onSubmit={handleSendMessage} className="flex-1 flex items-center">
            <input 
              type="text" 
              value={isImpersonating ? "Messaging disabled in view-only mode" : inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder={isImpersonating ? "View-only restricted mode" : stagedFile ? "Add an image caption..." : `Message #${channel.name}`}
              disabled={isImpersonating}
              className="w-full bg-transparent text-[var(--text-normal)] outline-none placeholder-[var(--text-muted)] py-1 md:py-1 text-sm md:text-sm italic"
            />
            <button 
              type="submit" 
              disabled={(!inputText.trim() && !stagedFile) || uploading || isImpersonating}
              className={`ml-2 md:ml-4 flex items-center justify-center transition-all ${(inputText.trim() || stagedFile) ? 'text-[#5865F2]' : 'text-[var(--text-muted)]'} hover:text-[var(--header-primary)] disabled:opacity-30 p-1 md:p-0`}
            >
              {isImpersonating ? (
                <ShieldAlert className="w-5 h-5 text-[#ED4245]" />
              ) : uploading ? (
                <div className="w-5 h-5 border-2 border-current border-t-transparent rounded-full animate-spin" />
              ) : (
                <Send className="w-5 h-5" />
              )}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
