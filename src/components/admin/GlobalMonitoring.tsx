import React, { useState, useEffect } from 'react';
import { db, auth } from '../../lib/firebase';
import { collection, query, getDocs, orderBy, limit, onSnapshot, deleteDoc, doc, addDoc, serverTimestamp } from 'firebase/firestore';
import { 
  MessageSquare, 
  Hash, 
  User, 
  Clock,
  Eye,
  AlertTriangle,
  Trash2,
  Loader2,
  Send
} from 'lucide-react';
import { format } from 'date-fns';
import { handleFirebaseError, OperationType } from '../../lib/firebase';
import { useAuth } from '../../context/AuthContext';
import { triggerPushNotification } from '../../lib/push-trigger';

export default function GlobalMonitoring() {
  const [channels, setChannels] = useState<any[]>([]);
  const [selectedChannel, setSelectedChannel] = useState<string | null>(null);
  const [messages, setMessages] = useState<any[]>([]);
  const [inputText, setInputText] = useState('');
  const [sending, setSending] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<{ id: string, senderName: string } | null>(null);
  const [isClearing, setIsClearing] = useState(false);
  const [confirmClear, setConfirmClear] = useState<boolean>(false);
  const [confirmDeleteChannel, setConfirmDeleteChannel] = useState<boolean>(false);
  const { roomId } = useAuth();

  useEffect(() => {
    const fetchChannels = async () => {
      if (!roomId) return;
      try {
        const snap = await getDocs(collection(db, 'rooms', roomId, 'channels'));
        setChannels(snap.docs.map(doc => ({ id: doc.id, ...doc.data() })));
        if (snap.docs.length > 0) setSelectedChannel(snap.docs[0].id);
      } catch (error) {
        console.error('Error fetching channels:', error);
      }
    };
    fetchChannels();
  }, [roomId]);

  useEffect(() => {
    if (!selectedChannel || !roomId) return;

    const q = query(
      collection(db, 'rooms', roomId, 'channels', selectedChannel, 'messages'),
      orderBy('createdAt', 'desc'),
      limit(50)
    );
    const unsubscribe = onSnapshot(q, (snap) => {
      setMessages(snap.docs.map(doc => ({ id: doc.id, ...doc.data() })));
    }, (error) => {
      console.error('Error in message snapshot:', error);
    });
    return () => unsubscribe();
  }, [selectedChannel, roomId]);

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedChannel || !inputText.trim() || !auth.currentUser || !roomId) return;

    setSending(true);
    const path = `rooms/${roomId}/channels/${selectedChannel}/messages`;
    
    try {
      const senderName = auth.currentUser.displayName || auth.currentUser.email?.split('@')[0] || 'System Admin';
      const senderPhotoURL = auth.currentUser.photoURL || `https://api.dicebear.com/7.x/avataaars/svg?seed=${auth.currentUser.uid}`;

      await addDoc(collection(db, path), {
        content: inputText,
        type: 'text',
        senderId: auth.currentUser.uid,
        senderName: senderName,
        senderPhotoURL: senderPhotoURL,
        createdAt: serverTimestamp(),
        isAdminMessage: true // Special flag for highlighting
      });

      const targetCh = channels.find(c => c.id === selectedChannel);
      const chName = targetCh ? targetCh.name : 'general';

      // Trigger client-initiated push notifications via FCM
      triggerPushNotification(roomId, {
        title: `${senderName} in #${chName}`,
        body: inputText,
        url: `/channel/${selectedChannel}`
      });

      setInputText('');
    } catch (error) {
      console.error('Error sending admin message:', error);
      alert('Failed to send message.');
    } finally {
      setSending(false);
    }
  };

  const handleDeleteMessage = async () => {
    if (!selectedChannel || !confirmDelete || !roomId) return;

    const { id: messageId } = confirmDelete;
    console.log(`[Admin] Confirmed deletion for: ${messageId}`);
    
    setDeletingId(messageId);
    setConfirmDelete(null); // Close modal
    
    try {
      const messageRef = doc(db, 'rooms', roomId, 'channels', selectedChannel, 'messages', messageId);
      await deleteDoc(messageRef);
      console.log('[Admin] Message successfully purged from Firestore');
    } catch (error: any) {
      console.error('[Admin] Firestore Delete Error:', error);
      alert(`Critical Deletion Error: ${error.message || 'Permission Denied'}`);
      handleFirebaseError(error, OperationType.DELETE, `rooms/${roomId}/channels/${selectedChannel}/messages/${messageId}`);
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
      
      const deletePromises = snap.docs.map(messageDoc => 
        deleteDoc(doc(db, 'rooms', roomId, 'channels', selectedChannel, 'messages', messageDoc.id))
      );
      
      await Promise.all(deletePromises);
      console.log(`[Admin] Cleared ${snap.docs.length} messages from channel: ${selectedChannel}`);
    } catch (error) {
      console.error('[Admin] Error clearing messages:', error);
      alert('Failed to clear all messages.');
    } finally {
      setIsClearing(false);
    }
  };

  const handleDeleteChannel = async () => {
    if (!selectedChannel || !roomId) return;
    setConfirmDeleteChannel(false);

    try {
      await deleteDoc(doc(db, 'rooms', roomId, 'channels', selectedChannel));
      console.log(`[Admin] Deleted channel: ${selectedChannel}`);
      setSelectedChannel(null);
      // Refresh list
      const snap = await getDocs(collection(db, 'rooms', roomId, 'channels'));
      setChannels(snap.docs.map(doc => ({ id: doc.id, ...doc.data() })));
    } catch (error) {
      console.error('[Admin] Error deleting channel:', error);
      alert('Failed to delete channel. Make sure it is empty or check permissions.');
    }
  };

  return (
    <div className="flex h-full flex-col relative overflow-hidden">
      {/* Confirmation Modal */}
      {confirmDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in transition-all">
          <div className="bg-[var(--bg-secondary)] border border-[var(--border-subtle)] rounded-2xl p-6 max-w-sm w-full shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="flex items-center gap-3 text-[#ED4245] mb-4">
              <AlertTriangle className="w-6 h-6" />
              <h3 className="text-lg font-bold">Delete Message?</h3>
            </div>
            <p className="text-[var(--text-normal)] text-sm mb-6 leading-relaxed">
              Are you sure you want to delete the message from <span className="font-bold text-[var(--text-header)]">"{confirmDelete.senderName}"</span>? 
              This action is permanent and will remove it from all users' chat history instantly.
            </p>
            <div className="flex gap-3 justify-end">
              <button 
                onClick={() => setConfirmDelete(null)}
                className="px-4 py-2 text-sm font-medium text-[var(--text-muted)] hover:text-[var(--text-normal)] transition-colors"
                disabled={deletingId !== null}
              >
                Cancel
              </button>
              <button 
                onClick={handleDeleteMessage}
                className="px-6 py-2 bg-[#ED4245] hover:bg-[#C03537] text-white text-sm font-bold rounded-xl shadow-lg shadow-[#ED4245]/20 transition-all active:scale-95"
                disabled={deletingId !== null}
              >
                Delete Forever
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Clear All Confirmation */}
      {confirmClear && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in transition-all">
          <div className="bg-[var(--bg-secondary)] border border-[var(--border-subtle)] rounded-2xl p-6 max-w-sm w-full shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="flex items-center gap-3 text-[#ED4245] mb-4">
              <AlertTriangle className="w-6 h-6" />
              <h3 className="text-lg font-bold">Clear All Chats?</h3>
            </div>
            <p className="text-[var(--text-normal)] text-sm mb-6 leading-relaxed">
              Are you sure you want to clear <span className="font-bold text-[var(--header-primary)]">every single message</span> in this channel? This action cannot be undone.
            </p>
            <div className="flex gap-3 justify-end">
              <button onClick={() => setConfirmClear(false)} className="px-4 py-2 text-sm font-medium text-[var(--text-muted)] hover:text-[var(--text-normal)] transition-colors">Cancel</button>
              <button 
                onClick={handleClearAllMessages}
                className="px-6 py-2 bg-[#ED4245] hover:bg-[#C03537] text-white text-sm font-bold rounded-xl shadow-lg shadow-[#ED4245]/20 transition-all active:scale-95"
              >
                Clear Everything
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Channel Confirmation */}
      {confirmDeleteChannel && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in transition-all">
          <div className="bg-[var(--bg-secondary)] border border-[var(--border-subtle)] rounded-2xl p-6 max-w-sm w-full shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="flex items-center gap-3 text-[#ED4245] mb-4">
              <AlertTriangle className="w-6 h-6" />
              <h3 className="text-lg font-bold">Delete Channel?</h3>
            </div>
            <p className="text-[var(--text-normal)] text-sm mb-6 leading-relaxed">
              Deleting this channel will remove it for all users. All history within it will be inaccessible. Proceed?
            </p>
            <div className="flex gap-3 justify-end">
              <button onClick={() => setConfirmDeleteChannel(false)} className="px-4 py-2 text-sm font-medium text-[var(--text-muted)] hover:text-[var(--text-normal)] transition-colors">Cancel</button>
              <button 
                onClick={handleDeleteChannel}
                className="px-6 py-2 bg-[#ED4245] hover:bg-[#C03537] text-white text-sm font-bold rounded-xl shadow-lg shadow-[#ED4245]/20 transition-all active:scale-95"
              >
                Delete Channel
              </button>
            </div>
          </div>
        </div>
      )}

      <header className="p-4 md:p-8 border-b border-[var(--border-subtle)] bg-[var(--bg-tertiary)]/50">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="text-xl md:text-3xl font-bold text-[var(--header-primary)] mb-1 md:mb-2">Global Monitoring</h2>
            <p className="text-xs md:text-sm text-[var(--text-muted)]">Real-time visibility into public communication channels.</p>
          </div>
          <div className="flex items-center gap-2 self-start md:self-auto px-3 py-1.5 bg-[#ED4245]/10 text-[#ED4245] border border-[#ED4245]/20 rounded-xl">
            <AlertTriangle className="w-3 h-3 md:w-4 md:h-4" />
            <span className="text-[10px] font-black uppercase tracking-widest">Live Audit Mode</span>
          </div>
        </div>
      </header>

      <div className="flex-1 flex flex-col md:flex-row overflow-hidden">
        {/* Channel Selector - Responsive */}
        <div className="md:w-72 border-b md:border-b-0 md:border-r border-[var(--border-subtle)] p-2 md:p-4 space-y-2 overflow-y-auto custom-scrollbar flex md:block">
          <h4 className="hidden md:block px-4 text-[10px] font-black text-[var(--text-muted)] uppercase tracking-widest mb-4">Select Channel</h4>
          <div className="flex md:block gap-2 w-full overflow-x-auto md:overflow-x-visible pb-2 md:pb-0 scrollbar-hide">
            {channels.map(ch => (
              <button 
                key={ch.id}
                onClick={() => setSelectedChannel(ch.id)}
                className={`flex-shrink-0 md:w-full flex items-center gap-2 md:gap-3 px-3 md:px-4 py-2 md:py-3 rounded-lg md:rounded-xl transition-all whitespace-nowrap ${
                  selectedChannel === ch.id 
                    ? 'bg-[var(--bg-modifier-selected)] text-[var(--header-primary)] border border-[var(--border-subtle)] md:shadow-md' 
                    : 'text-[var(--text-muted)] hover:bg-[var(--bg-modifier-hover)] hover:text-[var(--text-normal)]'
                }`}
              >
                <Hash className="w-3 h-3 md:w-4 md:h-4 opacity-50" />
                <span className="font-bold text-xs md:text-sm truncate">{ch.name}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Message Feed */}
        <div className="flex-1 flex flex-col bg-[var(--bg-primary)]">
          {selectedChannel && (
            <div className="px-4 md:px-8 py-3 border-b border-[var(--border-subtle)] bg-[var(--bg-secondary)]/30 flex items-center justify-between gap-4">
              <div className="flex items-center gap-2 min-w-0">
                <Hash className="w-3 h-3 md:w-4 md:h-4 text-[var(--text-muted)]" />
                <span className="font-bold text-xs md:text-sm text-[var(--text-normal)] truncate">
                  {channels.find(c => c.id === selectedChannel)?.name}
                </span>
              </div>
              <div className="flex items-center gap-1 md:gap-2 shrink-0">
                <button 
                  onClick={() => setConfirmClear(true)}
                  disabled={isClearing || messages.length === 0}
                  className="px-2 md:px-3 py-1.5 text-[8px] md:text-[10px] font-black uppercase tracking-wider text-[var(--text-muted)] hover:text-[#ED4245] hover:bg-[#ED4245]/10 rounded-lg transition-all disabled:opacity-30 whitespace-nowrap"
                >
                  {isClearing ? 'Clearing...' : 'Clear All'}
                </button>
                <div className="w-px h-4 bg-[var(--border-subtle)] mx-0.5 md:mx-1" />
                <button 
                  onClick={() => setConfirmDeleteChannel(true)}
                  className="px-2 md:px-3 py-1.5 text-[8px] md:text-[10px] font-black uppercase tracking-wider text-[#ED4245] hover:bg-[#ED4245]/10 rounded-lg transition-all whitespace-nowrap"
                >
                  Delete
                </button>
              </div>
            </div>
          )}

          <div className="flex-1 overflow-y-auto p-4 md:p-8 custom-scrollbar space-y-4 md:space-y-6">
            {messages.map((msg, i) => (
              <div key={msg.id} className="flex gap-2 md:gap-4 group">
                <img src={msg.senderPhotoURL} className="w-8 h-8 md:w-10 md:h-10 rounded-full object-cover shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1 flex-wrap">
                    <span className="font-bold text-[var(--header-primary)] text-xs md:text-sm group-hover:text-[#5865F2]">
                      {msg.senderName}
                      {msg.isAdminMessage && (
                        <span className="ml-2 px-1 py-0.5 bg-[#5865F2] text-white text-[8px] md:text-[9px] font-black uppercase tracking-widest rounded-md shadow-sm shadow-[#5865F2]/30">
                          Admin
                        </span>
                      )}
                    </span>
                    <span className="text-[9px] md:text-[10px] text-[var(--text-muted)]">
                      {msg.createdAt ? format(msg.createdAt.toDate(), 'HH:mm:ss') : 'Just now'}
                    </span>
                    <span className="hidden md:inline-block opacity-0 group-hover:opacity-100 px-1.5 py-0.5 bg-[var(--bg-modifier-hover)] text-[9px] font-bold text-[var(--text-muted)] rounded uppercase tracking-tighter shrink-0 transition-opacity">
                      UID: {msg.senderId.slice(0, 8)}...
                    </span>
                    <button 
                      onClick={(e) => {
                        e.stopPropagation();
                        setConfirmDelete({ id: msg.id, senderName: msg.senderName });
                      }}
                      disabled={deletingId === msg.id}
                      className="ml-auto opacity-100 md:opacity-0 group-hover:opacity-100 p-1.5 md:p-2 hover:bg-[#ED4245]/20 hover:text-[#ED4245] text-[#ED4245] bg-[var(--bg-modifier-hover)]/30 rounded-lg transition-all disabled:opacity-50 flex items-center gap-2 border border-transparent hover:border-[#ED4245]/30 shadow-sm"
                      title="Delete Message Permanently"
                    >
                      {deletingId === msg.id ? (
                        <Loader2 className="w-3 h-3 md:w-4 md:h-4 animate-spin" />
                      ) : (
                        <>
                          <Trash2 className="w-3 h-3 md:w-4 md:h-4" />
                          <span className="text-[8px] md:text-[10px] font-black uppercase tracking-wider pr-0.5 md:pr-1">Delete</span>
                        </>
                      )}
                    </button>
                  </div>
                  <div className={`text-[var(--text-normal)] text-[11px] md:text-sm p-2 md:p-3 rounded-xl md:rounded-2xl rounded-tl-none border inline-block max-w-full ${
                    msg.isAdminMessage 
                      ? 'bg-[#5865F2]/10 border-[#5865F2]/30 ring-1 ring-[#5865F2]/20' 
                      : 'bg-[var(--bg-secondary)] border-[var(--border-subtle)]'
                  }`}>
                    {msg.type === 'text' ? (
                      msg.content
                    ) : msg.type === 'image' ? (
                      <img src={msg.content} className="max-h-64 rounded-lg cursor-zoom-in" />
                    ) : (
                      <div className="flex items-center gap-2 text-[#5865F2]">
                        <Clock className="w-4 h-4" /> Message type: {msg.type}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ))}
            {messages.length === 0 && (
              <div className="h-full flex flex-col items-center justify-center text-[var(--text-muted)]">
                <MessageSquare className="w-16 h-16 opacity-5 mb-4" />
                <p className="italic">Waiting for channel activity...</p>
              </div>
            )}
          </div>

          {/* Admin Message Sender */}
          {selectedChannel && (
            <div className="p-4 bg-[var(--bg-secondary)] border-t border-[var(--border-subtle)]">
              <form onSubmit={handleSendMessage} className="flex items-center gap-4 bg-[var(--bg-primary)] p-2 rounded-2xl border border-[var(--border-subtle)] shadow-inner">
                <div className="px-3 py-1 bg-[#5865F2]/10 text-[#5865F2] rounded-lg text-[10px] font-black uppercase tracking-widest border border-[#5865F2]/20">
                  Admin
                </div>
                <input 
                  type="text" 
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  placeholder={`Broadcast to #${channels.find(c => c.id === selectedChannel)?.name}...`}
                  className="flex-1 bg-transparent border-none outline-none text-sm text-[var(--text-normal)] py-2"
                />
                <button 
                  type="submit"
                  disabled={!inputText.trim() || sending}
                  className="p-3 bg-[#5865F2] hover:bg-[#4752C4] text-white rounded-xl shadow-lg shadow-[#5865F2]/20 transition-all active:scale-95 disabled:opacity-50 disabled:scale-100"
                >
                  {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
