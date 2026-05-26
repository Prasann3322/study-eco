import React, { useState, useEffect } from 'react';
import { db, auth } from '../../lib/firebase';
import { collection, addDoc, serverTimestamp, query, orderBy, getDocs, deleteDoc, doc } from 'firebase/firestore';
import { 
  Megaphone, 
  Send, 
  Trash2, 
  Calendar,
  AlertCircle,
  CheckCircle2,
  Tractor
} from 'lucide-react';
import { format } from 'date-fns';
import { useAuth } from '../../context/AuthContext';
import { triggerPushNotification } from '../../lib/push-trigger';

export default function AnnouncementManager() {
  const [announcements, setAnnouncements] = useState<any[]>([]);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const { roomId } = useAuth();

  useEffect(() => {
    if (roomId) {
      fetchAnnouncements();
    }
  }, [roomId]);

  const fetchAnnouncements = async () => {
    if (!roomId) return;
    try {
      const q = query(collection(db, 'rooms', roomId, 'announcements'), orderBy('createdAt', 'desc'));
      const snap = await getDocs(q);
      setAnnouncements(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    } catch (err) {
      console.error('Error fetching announcements:', err);
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !content.trim() || !roomId) return;

    setLoading(true);
    try {
      await addDoc(collection(db, 'rooms', roomId, 'announcements'), {
        title: title.trim(),
        content: content.trim(),
        authorId: auth.currentUser?.uid,
        authorName: auth.currentUser?.displayName || 'Admin',
        createdAt: serverTimestamp()
      });

      // Trigger client-initiated push notifications via FCM
      triggerPushNotification(roomId, {
        title: `New Announcement: ${title.trim()}`,
        body: content.trim(),
        url: '/?announcements=true'
      });
      setTitle('');
      setContent('');
      setSuccess(true);
      setTimeout(() => setSuccess(false), 3000);
      fetchAnnouncements();
    } catch (err) {
      console.error('Error sending announcement:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!roomId) return;
    try {
      await deleteDoc(doc(db, 'rooms', roomId, 'announcements', id));
      setConfirmDeleteId(null);
      fetchAnnouncements();
    } catch (err) {
      console.error('Error deleting announcement:', err);
    }
  };

  return (
    <div className="p-4 md:p-8">
      <header className="mb-6 md:mb-10">
        <h2 className="text-2xl md:text-3xl font-bold text-[var(--header-primary)] mb-1 md:mb-2">Announcement Hub</h2>
        <p className="text-xs md:text-sm text-[var(--text-muted)]">Broadcast important updates and notifications to all users.</p>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 md:gap-8">
        {/* Composer */}
        <div className="space-y-6">
          <div className="bg-[var(--bg-secondary)] p-5 md:p-8 rounded-2xl border border-[var(--border-subtle)] shadow-xl">
            <div className="flex items-center gap-3 mb-6 md:mb-8">
              <div className="p-2 bg-[#5865F2]/20 rounded-lg">
                <Megaphone className="w-5 h-5 text-[#5865F2]" />
              </div>
              <h3 className="text-base md:text-lg font-bold text-[var(--header-primary)]">Create Announcement</h3>
            </div>

            <form onSubmit={handleSend} className="space-y-4 md:space-y-6">
              <div className="space-y-1.5 md:space-y-2">
                <label className="text-[9px] md:text-[10px] font-bold text-[var(--text-muted)] uppercase tracking-widest ml-1">Title</label>
                <input 
                  type="text" 
                  placeholder="E.g., System Maintenance"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full bg-[var(--bg-tertiary)] text-[var(--text-normal)] p-3 rounded-xl border border-[var(--border-subtle)] focus:border-[#5865F2] outline-none transition-all text-xs md:text-sm font-medium"
                  required
                />
              </div>

              <div className="space-y-1.5 md:space-y-2">
                <label className="text-[9px] md:text-[10px] font-bold text-[var(--text-muted)] uppercase tracking-widest ml-1">Message Content</label>
                <textarea 
                  placeholder="What's happening?"
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  className="w-full bg-[var(--bg-tertiary)] text-[var(--text-normal)] p-3 rounded-xl border border-[var(--border-subtle)] focus:border-[#5865F2] outline-none transition-all text-xs md:text-sm font-medium min-h-[120px] md:min-h-[160px] resize-none"
                  required
                />
              </div>

              <button 
                type="submit"
                disabled={loading}
                className="w-full flex items-center justify-center gap-2 bg-[#5865F2] hover:bg-[#4752C4] text-white py-3 md:py-3.5 rounded-xl text-sm md:text-base font-bold transition-all disabled:opacity-50"
              >
                {loading ? 'Sending...' : (
                  <>
                    <Send className="w-3.5 h-3.5 md:w-4 md:h-4" /> Broadcast Update
                  </>
                )}
              </button>

              {success && (
                <div className="flex items-center gap-2 text-[#23A559] bg-[#23A559]/10 p-3 rounded-lg text-xs font-bold animate-in fade-in slide-in-from-top-1">
                  <CheckCircle2 className="w-3.5 h-3.5 md:w-4 md:h-4" /> Announcement sent successfully!
                </div>
              )}
            </form>
          </div>
        </div>

        {/* History */}
        <div className="space-y-6">
          <div className="bg-[var(--bg-secondary)] p-5 md:p-8 rounded-2xl border border-[var(--border-subtle)] shadow-xl min-h-[400px] md:min-h-[500px]">
             <h3 className="text-base md:text-lg font-bold text-[var(--header-primary)] mb-6 md:mb-8 flex items-center justify-between">
              Recent Broadcasts
              <span className="text-[8px] md:text-[10px] font-black bg-[#5865F2]/10 text-[#5865F2] px-2 py-1 rounded">
                {announcements.length} ARCHIVED
              </span>
            </h3>

            <div className="space-y-3 md:space-y-4">
              {announcements.map((a) => (
                <div key={a.id} className="p-4 md:p-5 bg-[var(--bg-primary)] rounded-xl border border-[var(--border-subtle)] hover:bg-[var(--bg-modifier-hover)] transition-all group">
                  <div className="flex items-start justify-between mb-2 gap-4">
                    <h4 className="font-bold text-sm md:text-base text-[var(--text-normal)] leading-tight">{a.title}</h4>
                    {confirmDeleteId === a.id ? (
                      <div className="flex items-center gap-1.5 shrink-0 animate-fade-in">
                        <button
                          onClick={() => handleDelete(a.id)}
                          className="px-2 py-1 bg-[#ED4245] hover:bg-[#C03537] text-white rounded text-[10px] font-bold transition-all"
                        >
                          Confirm
                        </button>
                        <button
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2 py-1 bg-[var(--bg-secondary)] hover:bg-[var(--bg-tertiary)] text-[var(--text-muted)] border border-[var(--border-subtle)] rounded text-[10px] font-bold transition-all"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button 
                        onClick={() => setConfirmDeleteId(a.id)}
                        className="opacity-100 lg:opacity-0 lg:group-hover:opacity-100 p-1.5 md:p-2 text-[#ED4245] hover:bg-[#ED4245]/10 rounded-lg transition-all shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5 md:w-4 md:h-4" />
                      </button>
                    )}
                  </div>
                  <p className="text-xs md:text-sm text-[var(--text-muted)] mb-3 md:mb-4 line-clamp-3 leading-relaxed">{a.content}</p>
                  <div className="flex items-center justify-between pt-3 md:pt-4 border-t border-[var(--border-subtle)]">
                    <div className="flex items-center gap-1.5 md:gap-2 text-[8px] md:text-[10px] font-bold text-[var(--text-muted)] uppercase">
                      <Calendar className="w-3 h-3" />
                      {a.createdAt ? format(a.createdAt.toDate(), 'MMM d, HH:mm') : 'Just now'}
                    </div>
                    <div className="text-[8px] md:text-[10px] font-bold text-[#5865F2] uppercase truncate max-w-[100px]">
                      By {a.authorName}
                    </div>
                  </div>
                </div>
              ))}

              {announcements.length === 0 && (
                <div className="h-64 flex flex-col items-center justify-center text-[var(--text-muted)]">
                   <Megaphone className="w-10 h-10 md:w-12 md:h-12 opacity-5 mb-4" />
                   <p className="italic text-xs md:text-sm">No announcements broadcasted yet.</p>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
