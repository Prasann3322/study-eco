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

interface ChatAreaProps {
  channel: Channel | null;
  messages: Message[];
  isGeminiOpen: boolean;
  onToggleGemini: () => void;
}

export default function ChatArea({ channel, messages, isGeminiOpen, onToggleGemini }: ChatAreaProps) {
  const navigate = useNavigate();
  const { markAsRead } = useNotificationContext();
  const { user: authUser, impersonatedUser } = useAuth();
  const user = impersonatedUser || authUser;
  const isImpersonating = !!impersonatedUser;
  
  const [inputText, setInputText] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [replyingTo, setReplyingTo] = useState<Message | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [highlightedMessageId, setHighlightedMessageId] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (channel) {
      markAsRead(channel.id);
    }
  }, [channel?.id]);

  useEffect(() => {
    if (messages.length > 0) {
      setTimeout(scrollToBottom, 100);
    }
  }, [messages.length]);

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
    if ((!inputText.trim()) || !channel || !auth.currentUser) return;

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

    const path = `channels/${channel.id}/messages`;
    try {
      const senderName = auth.currentUser.displayName || auth.currentUser.email?.split('@')[0] || 'User';
      const senderPhotoURL = auth.currentUser.photoURL || `https://api.dicebear.com/7.x/avataaars/svg?seed=${auth.currentUser.uid}`;

      await addDoc(collection(db, path), {
        content: textPayload,
        type: 'text',
        senderId: auth.currentUser.uid,
        senderName: senderName,
        senderPhotoURL: senderPhotoURL,
        createdAt: serverTimestamp(),
        ...(replyPayload && { replyTo: replyPayload })
      });
    } catch (error) {
      handleFirebaseError(error, OperationType.CREATE, path);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (isImpersonating || !file || !channel || !auth.currentUser) return;

    // 20MB limit for general files, but let's keep it 10MB as per previous logic
    const MAX_SIZE = 10 * 1024 * 1024;
    if (file.size > MAX_SIZE) {
      setError(`File size too large. Max size is ${MAX_SIZE / (1024 * 1024)}MB`);
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    setUploading(true);
    setUploadProgress(0);
    setError(null);
    const path = `channels/${channel.id}/messages`;
    
    console.log(`[STORAGE] Starting upload for file: ${file.name}, type: ${file.type}`);
    
    try {
      // 1. Upload to ImgBB (for images) or show error for others
      if (!file.type.startsWith('image/')) {
        throw new Error('Currently only image uploads are supported via the free tier. Videos require Firebase Storage upgrade.');
      }

      console.log('[IMGBB] Starting upload...');
      const downloadURL = await uploadToImgBB(file);
      console.log('[IMGBB] Upload success, URL obtained');

      // 2. Create message in Firestore
      const type = 'image';
      
      const senderName = auth.currentUser.displayName || auth.currentUser.email?.split('@')[0] || 'User';
      const senderPhotoURL = auth.currentUser.photoURL || `https://api.dicebear.com/7.x/avataaars/svg?seed=${auth.currentUser.uid}`;

      await addDoc(collection(db, path), {
        content: downloadURL,
        type: type,
        senderId: auth.currentUser.uid,
        senderName: senderName,
        senderPhotoURL: senderPhotoURL,
        createdAt: serverTimestamp(),
        fileName: file.name,
        fileSize: file.size
      });

      console.log('[FIRESTORE] Message created with file URL');

      // Clear the input after success
      if (fileInputRef.current) fileInputRef.current.value = '';
    } catch (err: any) {
      console.error('[UPLOAD_FLOW] Failed:', err);
      let errorMessage = 'Failed to upload file.';
      
      if (err.code === 'storage/unauthorized') {
        errorMessage = 'Upload failed: Permission denied. Please ensure you are signed in.';
      } else if (err.code === 'storage/canceled') {
        errorMessage = 'Upload canceled.';
      } else if (err.message) {
        errorMessage = `Upload failed: ${err.message}`;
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
        <div className="flex items-center gap-2">
          <span className="text-[#80848E] font-light text-2xl">#</span>
          <h3 className="font-bold text-[var(--header-primary)]">{channel.name}</h3>
          {channel.description && !isGeminiOpen && (
            <>
              <div className="h-4 w-[1px] bg-[var(--border-subtle)] mx-2" />
              <p className="text-sm text-[var(--text-muted)] truncate max-w-md">{channel.description}</p>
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
        </AnimatePresence>
        <div className={`bg-[var(--chat-input-bg)] ${replyingTo ? 'rounded-b-lg' : 'rounded-lg'} flex items-center px-3 md:px-4 py-2 md:py-2.5 group focus-within:shadow-[0_4px_20px_rgba(0,0,0,0.2)] transition-all ${isImpersonating ? 'opacity-50 cursor-not-allowed' : ''}`}>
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
            onChange={handleFileUpload}
            className="hidden"
            accept="image/*,video/*"
            disabled={isImpersonating}
          />

          <form onSubmit={handleSendMessage} className="flex-1 flex items-center">
            <input 
              type="text" 
              value={isImpersonating ? "Messaging disabled in view-only mode" : inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder={isImpersonating ? "View-only restricted mode" : `Message #${channel.name}`}
              disabled={isImpersonating}
              className="w-full bg-transparent text-[var(--text-normal)] outline-none placeholder-[var(--text-muted)] py-1 md:py-1 text-sm md:text-sm italic"
            />
            <button 
              type="submit" 
              disabled={!inputText.trim() || uploading || isImpersonating}
              className={`ml-2 md:ml-4 flex items-center justify-center transition-all ${inputText.trim() ? 'text-[#5865F2]' : 'text-[var(--text-muted)]'} hover:text-[var(--header-primary)] disabled:opacity-30 p-1 md:p-0`}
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
