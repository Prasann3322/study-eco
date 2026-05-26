import React, { useState, useEffect } from 'react';
import { Message, UserProfile } from '../../types';
import { format } from 'date-fns';
import { Reply, Smile, Trash2, X } from 'lucide-react';
import { auth, db, handleFirebaseError, OperationType } from '../../lib/firebase';
import { doc, updateDoc, onSnapshot, deleteDoc } from 'firebase/firestore';
import { filterContent } from '../../lib/profanity-filter';
import { motion, AnimatePresence } from 'motion/react';
import { useAuth } from '../../context/AuthContext';
import Markdown from 'react-markdown';

interface ChatMessageProps {
  message: Message;
  channelId: string;
  isFirst: boolean;
  onReply: () => void;
  isProfanityFilterEnabled: boolean;
  onJump?: (messageId: string) => void;
  isHighlighted?: boolean;
}

const EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🔥'];

const ChatMessage: React.FC<ChatMessageProps> = ({ 
  message, 
  channelId, 
  isFirst, 
  onReply, 
  isProfanityFilterEnabled,
  onJump,
  isHighlighted
}) => {
  const { user: authUser, impersonatedUser, roomId } = useAuth();
  const user = impersonatedUser || authUser;
  const isImpersonating = !!impersonatedUser;
  
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showConfirmDelete, setShowConfirmDelete] = useState(false);
  const [senderProfile, setSenderProfile] = useState<UserProfile | null>(null);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [isActionBarOpen, setIsActionBarOpen] = useState(false);

  useEffect(() => {
    if (!isActionBarOpen) return;
    const handleGlobalClick = () => {
      setIsActionBarOpen(false);
    };
    window.addEventListener('click', handleGlobalClick);
    return () => window.removeEventListener('click', handleGlobalClick);
  }, [isActionBarOpen]);

  useEffect(() => {
    if (!message.senderId) return;
    const unsubscribe = onSnapshot(doc(db, 'users', message.senderId), (doc) => {
      if (doc.exists()) {
        setSenderProfile(doc.data() as UserProfile);
      }
    }, (err) => {
      console.warn(`[ChatMessage] Error syncing profile for sender "${message.senderId}":`, err);
    });
    return () => unsubscribe();
  }, [message.senderId]);

  const displayContent = isProfanityFilterEnabled && message.type === 'text' 
    ? filterContent(message.content).content 
    : message.content;

  const displayCaption = isProfanityFilterEnabled && message.caption
    ? filterContent(message.caption).content
    : message.caption;

  const displayReplyContent = isProfanityFilterEnabled && message.replyTo
    ? filterContent(message.replyTo.content).content
    : message.replyTo?.content;

  const timeStr = message.createdAt 
    ? format(message.createdAt.toDate(), 'HH:mm') 
    : '';

  const getEffectiveStatus = (profile: UserProfile | null) => {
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
      case 'idle': return 'bg-[#F0B232]';
      default: return 'bg-[#949BA4]';
    }
  };

  const effectiveStatus = getEffectiveStatus(senderProfile);

  const handleReact = async (emoji: string) => {
    if (isImpersonating || !user || !channelId || !message.id) {
      if (isImpersonating) setShowEmojiPicker(false);
      return;
    }
    
    const docPath = roomId ? `rooms/${roomId}/channels/${channelId}/messages/${message.id}` : `channels/${channelId}/messages/${message.id}`;
    const messageRef = doc(db, docPath);
    const currentReactions = message.reactions || {};
    const emojiReactions = (currentReactions[emoji] as string[]) || [];
    
    let newReactions: string[];
    if (emojiReactions.includes(user.uid)) {
      newReactions = emojiReactions.filter(id => id !== user.uid);
    } else {
      newReactions = [...emojiReactions, user.uid];
    }
    
    try {
      await updateDoc(messageRef, {
        [`reactions.${emoji}`]: newReactions
      });
    } catch (error) {
      handleFirebaseError(error, OperationType.UPDATE, docPath);
    } finally {
      setShowEmojiPicker(false);
    }
  };

  const handleDeleteMessage = async () => {
    if (isImpersonating || !user || !channelId || !message.id) return;
    
    const docPath = roomId ? `rooms/${roomId}/channels/${channelId}/messages/${message.id}` : `channels/${channelId}/messages/${message.id}`;
    const messageRef = doc(db, docPath);
    try {
      await deleteDoc(messageRef);
      setShowConfirmDelete(false);
    } catch (error) {
      handleFirebaseError(error, OperationType.DELETE, docPath);
    }
  };

  const isMe = user?.uid === message.senderId;

  return (
    <div 
      id={`msg-${message.id}`}
      className={`group flex flex-col ${isMe ? 'items-end' : 'items-start'} px-3 md:px-4 py-1 transition-colors relative ${isFirst ? 'mt-3' : 'mt-0.5'} ${isHighlighted ? 'bg-[#5865f2]/10 ring-2 ring-[#5865f2]/30 ring-inset rounded-lg px-2' : ''}`}
    >
      {/* Reply Context (WhatsApp style: above the bubble) */}
      {message.replyTo && (
        <div 
          className={`flex items-center gap-2 mb-1 cursor-pointer group/reply max-w-[85%] opacity-80 hover:opacity-100 transition-opacity ${isMe ? 'flex-row-reverse' : 'flex-row ml-10'}`}
          onClick={() => onJump?.(message.replyTo!.id)}
        >
          <Reply className="w-3 h-3 text-[var(--text-muted)]" />
          <div className={`text-[10px] md:text-[11px] bg-[var(--bg-tertiary)] text-[var(--text-normal)]/80 px-2 py-1 rounded-md border-l-2 border-[#5865F2] truncate`}>
            <span className="font-bold mr-1">@{message.replyTo.senderName}</span>
            <span className="italic">{displayReplyContent}</span>
          </div>
        </div>
      )}

      <div className={`flex items-end gap-1.5 md:gap-2 max-w-[92%] md:max-w-[75%] ${isMe ? 'flex-row-reverse' : 'flex-row'}`}>
        {/* Avatar Area */}
        <div className="w-7 md:w-9 flex-shrink-0 relative">
          {(!isMe || (isMe && isFirst)) ? (
            <div className={`relative ${!isFirst && !isMe ? 'invisible' : ''}`}>
              <img 
                src={senderProfile?.photoURL || message.senderPhotoURL || `https://api.dicebear.com/7.x/avataaars/svg?seed=${message.senderId}`} 
                alt="Avatar" 
                className="w-7 h-7 md:w-9 md:h-9 rounded-full cursor-pointer hover:shadow-lg bg-[var(--bg-primary)] border-2 border-[var(--bg-tertiary)] object-cover"
              />
              {senderProfile && isFirst && (
                <div className={`absolute -bottom-0.5 -right-0.5 w-2 h-2 md:w-2.5 md:h-2.5 ${getStatusColor(effectiveStatus)} border-2 border-[var(--bg-primary)] rounded-full z-20`} />
              )}
            </div>
          ) : (
            <div className="w-7 md:w-9" />
          )}
        </div>

        {/* Message Content Container */}
        <div className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}>
          {/* Sender Name (only for others and only on first message) */}
          {!isMe && isFirst && (
            <div className="flex items-center gap-2 mb-1 ml-1">
              <span className="text-xs font-bold text-[var(--text-muted)]">
                {senderProfile?.displayName || message.senderName}
              </span>
              {message.isAdminMessage && (
                <span className="px-1.5 py-0.5 bg-[#5865F2] text-white text-[8px] font-black uppercase tracking-widest rounded-md shadow-sm border border-[#5865F2]/20">
                  Admin
                </span>
              )}
              {message.isBot && (
                <span className="px-1.5 py-0.5 bg-[#5865F2] text-white text-[8px] font-black uppercase tracking-widest rounded-md shadow-sm border border-[#5865F2]/20 font-bold flex items-center gap-0.5 animate-pulse">
                  🤖 AI HERO
                </span>
              )}
            </div>
          )}

          {/* Bubble */}
          <div 
            onClick={(e) => {
              e.stopPropagation();
              setIsActionBarOpen(prev => !prev);
            }}
            className={`relative p-2.5 md:p-3 shadow-sm transition-all group-hover:shadow-md cursor-pointer ${
              isMe 
                ? 'bg-[#5865F2] text-white rounded-xl md:rounded-2xl rounded-tr-none hover:bg-[#4752C4]' 
                : message.isBot
                  ? 'bg-[#5865F2]/10 text-[var(--chat-bubble-text)] rounded-xl md:rounded-2xl rounded-tl-none border border-[#5865F2]/30 shadow-[0_2px_10px_rgba(88,101,242,0.15)] ring-1 ring-[#5865F2]/5'
                  : message.isAdminMessage
                    ? 'bg-[#5865F2]/15 text-[var(--chat-bubble-text)] rounded-xl md:rounded-2xl rounded-tl-none border-2 border-[#5865F2]/40 ring-1 ring-[#5865F2]/10 shadow-[0_0_15px_-5px_rgba(88,101,242,0.4)]'
                    : 'bg-[var(--chat-bubble-bg)] text-[var(--chat-bubble-text)] rounded-xl md:rounded-2xl rounded-tl-none hover:bg-[var(--chat-bubble-bg-hover)]'
            }`}
          >
            {message.isAdminMessage && !isMe && (
              <div className="absolute -top-2.5 left-2 px-2 py-0.5 bg-[#5865F2] text-white text-[9px] font-black uppercase tracking-[0.2em] rounded-full shadow-lg border border-white/20 select-none">
                Admin Broadcast
              </div>
            )}
            {/* Hover/Tap Actions Bar */}
            <div 
              onClick={(e) => e.stopPropagation()}
              className={`absolute ${isMe ? 'right-0 -top-8' : 'left-0 -top-8'} bg-[var(--bg-secondary)] border border-[var(--border-subtle)] rounded-full flex items-center shadow-lg transition-all z-[50] scale-95 md:scale-90 origin-bottom overflow-hidden ${
                isActionBarOpen 
                  ? 'opacity-100 scale-100 pointer-events-auto' 
                  : 'opacity-0 pointer-events-none md:group-hover:opacity-100 md:group-hover:pointer-events-auto'
              }`}
            >
              <button 
                onClick={(e) => {
                  e.stopPropagation();
                  setShowEmojiPicker(!showEmojiPicker);
                  setIsActionBarOpen(false);
                }}
                className="p-2.5 md:p-1.5 hover:bg-[var(--bg-modifier-selected)] text-[var(--text-muted)] hover:text-[var(--header-primary)] transition-colors"
                title="Add Reaction"
              >
                <Smile className="w-5 h-5 md:w-4 md:h-4" />
              </button>
              <button 
                onClick={(e) => {
                  e.stopPropagation();
                  onReply();
                  setIsActionBarOpen(false);
                }}
                className="p-2.5 md:p-1.5 hover:bg-[var(--bg-modifier-selected)] text-[var(--text-muted)] hover:text-[var(--header-primary)] transition-colors"
                title="Reply"
              >
                <Reply className="w-5 h-5 md:w-4 md:h-4" />
              </button>
              {isMe && (
                <button 
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowConfirmDelete(true);
                    setIsActionBarOpen(false);
                  }}
                  className="p-2.5 md:p-1.5 hover:bg-[#F23F43]/10 text-[#F23F43] transition-colors"
                  title="Delete Message"
                >
                  <Trash2 className="w-5 h-5 md:w-4 md:h-4" />
                </button>
              )}
            </div>

            {/* Content Rendering */}
            <div className="break-words text-[15px] selection:bg-white/20">
              {message.type === 'image' ? (
                <div className="flex flex-col gap-2">
                  <div 
                    className="rounded-lg overflow-hidden max-w-sm cursor-pointer border border-white/10"
                    onClick={(e) => {
                      e.stopPropagation();
                      setIsPreviewOpen(true);
                    }}
                  >
                    <img 
                      src={message.content} 
                      alt="Upload" 
                      className="max-h-[300px] w-full object-contain block hover:opacity-90 transition-all"
                    />
                  </div>
                  {displayCaption && (
                    <div className="markdown-body select-text font-sans text-sm md:text-[15px] text-[var(--chat-bubble-text)] mt-1.5 leading-normal">
                      <Markdown
                        components={{
                          p: ({ children }) => <p className="mb-1.5 last:mb-0 leading-normal">{children}</p>,
                          h1: ({ children }) => <h1 className="text-sm font-extrabold mt-2.5 mb-1 block first:mt-0 text-[var(--chat-bubble-text)]">{children}</h1>,
                          h2: ({ children }) => <h2 className="text-xs font-bold mt-2 mb-0.5 block first:mt-0 text-[var(--chat-bubble-text)]">{children}</h2>,
                          h3: ({ children }) => <h3 className="text-xs font-semibold mt-1.5 mb-0.5 block first:mt-0 text-[var(--chat-bubble-text)]/95">{children}</h3>,
                          ul: ({ children }) => <ul className="list-disc pl-4 my-1 space-y-0.5 block">{children}</ul>,
                          ol: ({ children }) => <ol className="list-decimal pl-4 my-1 space-y-0.5 block">{children}</ol>,
                          li: ({ children }) => <li className="leading-normal">{children}</li>,
                          code: ({ children }) => <code className="bg-black/25 px-1.5 py-0.5 rounded font-mono text-xs text-[#E3E5E8]">{children}</code>
                        }}
                      >
                        {displayCaption}
                      </Markdown>
                    </div>
                  )}
                </div>
              ) : message.type === 'video' ? (
                <div className="rounded-lg overflow-hidden max-w-sm bg-black/20">
                  <video src={message.content} controls className="w-full h-auto" />
                </div>
              ) : (
                <div className="markdown-body select-text font-sans text-[15px] text-[var(--chat-bubble-text)] leading-normal">
                  <Markdown
                    components={{
                      p: ({ children }) => <p className="mb-1.5 last:mb-0 leading-normal">{children}</p>,
                      h1: ({ children }) => <h1 className="text-base font-extrabold mt-2.5 mb-1 block first:mt-0 text-[var(--chat-bubble-text)]">{children}</h1>,
                      h2: ({ children }) => <h2 className="text-sm font-bold mt-2 mb-0.5 block first:mt-0 text-[var(--chat-bubble-text)]">{children}</h2>,
                      h3: ({ children }) => <h3 className="text-xs font-bold mt-1.5 mb-0.5 block first:mt-0 text-[var(--chat-bubble-text)]/95">{children}</h3>,
                      ul: ({ children }) => <ul className="list-disc pl-4 my-1 space-y-0.5 block">{children}</ul>,
                      ol: ({ children }) => <ol className="list-decimal pl-4 my-1 space-y-0.5 block">{children}</ol>,
                      li: ({ children }) => <li className="leading-normal">{children}</li>,
                      code: ({ children }) => <code className="bg-black/25 px-1.5 py-0.5 rounded font-mono text-xs text-[#E3E5E8]">{children}</code>
                    }}
                  >
                    {displayContent}
                  </Markdown>
                </div>
              )}
            </div>

            {/* Reactions (aligned bottom) */}
            {message.reactions && Object.entries(message.reactions).some(([_, ids]) => (ids as string[]).length > 0) && (
              <div className={`flex flex-wrap gap-1 mt-2 ${isMe ? 'justify-end' : 'justify-start'}`}>
                {Object.entries(message.reactions).map(([emoji, ids]) => {
                  const reactionsArray = ids as string[];
                  if (reactionsArray.length === 0) return null;
                  const hasReacted = user && reactionsArray.includes(user.uid);
                  return (
                    <button
                      key={emoji}
                      onClick={() => handleReact(emoji)}
                      className={`flex items-center gap-1 px-1.5 py-0.5 rounded-full border text-[10px] transition-colors ${
                        hasReacted 
                          ? 'bg-[#5865F2]/15 border-[#5865F2] text-[#5865F2]' 
                          : 'bg-[var(--bg-modifier-selected)] border-transparent hover:border-[var(--border-subtle)] text-[var(--text-normal)]'
                      }`}
                    >
                      <span>{emoji}</span>
                      <span className="font-bold">{reactionsArray.length}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Timestamp */}
          <div className={`flex items-center gap-1 mt-1 px-1 opacity-50 ${isMe ? 'flex-row-reverse' : ''}`}>
             <span className="text-[10px] font-medium uppercase tracking-wider">{timeStr}</span>
             {isMe && <span className="text-[10px]">✓</span>}
          </div>
        </div>
      </div>

      {/* Delete Confirmation Modal (Simplified) */}
      {showConfirmDelete && (
        <div className="fixed inset-0 bg-black/60 z-[1000] flex items-center justify-center p-4">
          <div className="bg-[var(--bg-primary)] p-6 rounded-xl shadow-2xl max-w-sm w-full border border-[var(--border-subtle)]">
            <h3 className="text-xl font-bold text-[var(--header-primary)] mb-2">Delete Message?</h3>
            <p className="text-[var(--text-muted)] mb-6">Are you sure you want to delete this message? This action cannot be undone.</p>
            <div className="flex gap-3 justify-end">
              <button onClick={() => setShowConfirmDelete(false)} className="px-4 py-2 text-[var(--text-normal)] hover:underline">Cancel</button>
              <button onClick={handleDeleteMessage} className="px-4 py-2 bg-[#F23F43] text-white rounded-lg hover:bg-[#D83A3E] transition-colors">Delete</button>
            </div>
          </div>
        </div>
      )}

      {/* Emoji Picker Popover (Simplified) */}
      {showEmojiPicker && (
        <div 
          className="fixed inset-0 z-[1001]" 
          onClick={() => setShowEmojiPicker(false)}
        >
          <div 
            className={`absolute bg-[var(--bg-tertiary)] border border-[var(--border-subtle)] rounded-full shadow-2xl p-1.5 flex gap-1 z-[1002] transition-all`}
            style={{ 
              top: '50%', 
              left: '50%', 
              transform: 'translate(-50%, -50%)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {EMOJIS.map(emoji => (
              <button
                key={emoji}
                onClick={() => handleReact(emoji)}
                className="text-2xl hover:scale-125 transition-transform p-2 rounded-full hover:bg-white/10"
              >
                {emoji}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Full Resolution Preview */}
      <AnimatePresence>
        {isPreviewOpen && message.type === 'image' && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/95 z-[9999] flex items-center justify-center p-4 cursor-zoom-out"
            onClick={() => setIsPreviewOpen(false)}
          >
            <button className="absolute top-6 right-6 p-2 text-white/50 hover:text-white transition-colors">
              <X className="w-8 h-8" />
            </button>
            <motion.img 
              initial={{ scale: 0.8 }}
              animate={{ scale: 1 }}
              src={message.content} 
              className="max-w-full max-h-full object-contain shadow-2xl rounded-lg"
            />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default ChatMessage;
