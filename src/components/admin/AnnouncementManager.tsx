import React, { useState, useEffect } from 'react';
import { db, auth } from '../../lib/firebase';
import { collection, addDoc, serverTimestamp, query, orderBy, getDocs, deleteDoc, doc } from 'firebase/firestore';
import { Megaphone, Send, Trash2, CheckCircle2 } from 'lucide-react';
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
  const { roomId: currentRoomId, adminRoomId, isSuperAdmin } = useAuth();
  const roomId = isSuperAdmin ? 'global' : (adminRoomId || currentRoomId);
  const [error, setError] = useState('');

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
    setError('');
    try {
      const announcementRef = await addDoc(
  collection(db, 'rooms', roomId, 'announcements'), {
        title: title.trim(),
        content: content.trim(),
        authorId: auth.currentUser?.uid,
        authorName: auth.currentUser?.displayName || 'Admin',
        createdAt: serverTimestamp(),
      });

      triggerPushNotification(roomId, {
  type: 'announcement',
  announcementId: announcementRef.id
});
      setTitle('');
      setContent('');
      setSuccess(true);
      setTimeout(() => setSuccess(false), 3000);
      fetchAnnouncements();
    } catch (err) {
      console.error('Error sending announcement:', err);
      setError('Could not publish. Check your room administrator access and Firestore rules.');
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
    <div className="px-5 py-8 md:px-10 md:py-10 space-y-10">
      <header className="pb-6 border-b border-[var(--border-subtle)] space-y-1">
        <h2 className="text-2xl md:text-3xl font-semibold text-[var(--header-primary)] tracking-tight">Announcements</h2>
        <p className="text-sm text-[var(--text-muted)]">{isSuperAdmin ? 'Publish updates to every Study Eco room.' : 'Share updates and notices with everyone in the room.'}</p>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_1.2fr] gap-12">
        {/* Composer */}
        <section className="space-y-6">
          <h3 className="text-base font-semibold text-[var(--header-primary)]">New announcement</h3>
          <form onSubmit={handleSend} className="space-y-6">
            <div className="space-y-1">
              <label className="text-xs text-[var(--text-muted)] block">Title</label>
              <input
                type="text"
                placeholder="Weekly schedule update"
                maxLength={200}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="eco-field"
                required
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs text-[var(--text-muted)] block">Message</label>
              <textarea
                placeholder="Write your update..."
                maxLength={5000}
                value={content}
                onChange={(e) => setContent(e.target.value)}
                className="w-full bg-transparent text-[var(--header-primary)] py-3 px-0 border-0 border-b border-[var(--border-subtle)] focus:border-[var(--accent)] outline-none transition-colors text-[15px] min-h-[140px] resize-none placeholder:text-[var(--text-muted)]/60 leading-relaxed"
                required
              />
            </div>

            {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
            <div className="flex items-center gap-4">
              <button
                type="submit"
                disabled={loading}
                className="eco-btn-primary px-6 py-2.5 text-sm flex items-center gap-2"
              >
                <Send className="w-4 h-4" />
                {loading ? 'Publishing...' : 'Publish update'}
              </button>

              {success && (
                <span className="flex items-center gap-1.5 text-xs font-medium text-[var(--accent)]">
                  <CheckCircle2 className="w-4 h-4" /> Published
                </span>
              )}
            </div>
          </form>
        </section>

        {/* History */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold text-[var(--header-primary)]">Recent updates</h3>
            <span className="text-xs font-mono tabular-nums text-[var(--text-muted)]">{announcements.length} total</span>
          </div>

          <div className="divide-y divide-[var(--border-subtle)] border-t border-b border-[var(--border-subtle)]">
            {announcements.map((a) => (
              <article key={a.id} className="py-5 group space-y-2">
                <div className="flex items-start justify-between gap-4">
                  <h4 className="font-medium text-[15px] text-[var(--header-primary)] leading-snug">{a.title}</h4>
                  {confirmDeleteId === a.id ? (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        onClick={() => handleDelete(a.id)}
                        className="px-3 py-1 bg-rose-500 hover:bg-rose-600 text-white rounded-full text-xs font-medium transition-colors cursor-pointer"
                      >
                        Delete
                      </button>
                      <button
                        onClick={() => setConfirmDeleteId(null)}
                        className="eco-btn-soft px-3 py-1 text-xs"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => setConfirmDeleteId(a.id)}
                      className="opacity-70 lg:opacity-0 lg:group-hover:opacity-100 p-1.5 text-[var(--text-muted)] hover:text-rose-500 rounded-full transition-all shrink-0 cursor-pointer"
                      aria-label="Delete announcement"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
                <p className="text-sm text-[var(--text-normal)]/85 leading-relaxed whitespace-pre-wrap">{a.content}</p>
                <div className="flex items-center gap-2 text-xs text-[var(--text-muted)] pt-1">
                  <span>{a.createdAt ? format(a.createdAt.toDate(), 'MMM d, HH:mm') : 'Just now'}</span>
                  <span>·</span>
                  <span>{a.authorName}</span>
                </div>
              </article>
            ))}

            {announcements.length === 0 && (
              <div className="py-16 flex flex-col items-center justify-center text-[var(--text-muted)] gap-2">
                <Megaphone className="w-7 h-7 opacity-30" />
                <p className="text-sm">No announcements published yet.</p>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
