import React, { useState, useEffect } from 'react';
import { db } from '../../lib/firebase';
import { collection, query, orderBy, onSnapshot, doc, updateDoc, deleteDoc, Timestamp } from 'firebase/firestore';
import { MessageSquare, Trash2, CheckCircle2, Search } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { formatDistanceToNow } from 'date-fns';

interface Feedback {
  id: string;
  userId: string;
  userEmail: string;
  displayName: string;
  message: string;
  createdAt: Timestamp;
  status: 'new' | 'resolved';
}

export default function FeedbackTerminal() {
  const [feedbacks, setFeedbacks] = useState<Feedback[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'all' | 'new' | 'resolved'>('all');
  const [searchTerm, setSearchTerm] = useState('');

  useEffect(() => {
    const q = query(collection(db, 'feedbacks'), orderBy('createdAt', 'desc'));
    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map(doc => ({ id: doc.id, ...doc.data() } as Feedback));
        setFeedbacks(list);
        setLoading(false);
      },
      (err) => {
        console.warn('[FeedbackTerminal] Error subscribing to feedbacks:', err);
        setLoading(false);
      }
    );
    return () => unsubscribe();
  }, []);

  const handleToggleStatus = async (id: string, currentStatus: string) => {
    try {
      await updateDoc(doc(db, 'feedbacks', id), {
        status: currentStatus === 'new' ? 'resolved' : 'new',
      });
    } catch (err) {
      console.error('Error updating status:', err);
    }
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm('Are you sure you want to delete this feedback?')) return;
    try {
      await deleteDoc(doc(db, 'feedbacks', id));
    } catch (err) {
      console.error('Error deleting feedback:', err);
    }
  };

  const filteredFeedbacks = feedbacks.filter(f => {
    const matchesFilter = filter === 'all' || f.status === filter;
    const matchesSearch =
      f.message.toLowerCase().includes(searchTerm.toLowerCase()) ||
      f.userEmail.toLowerCase().includes(searchTerm.toLowerCase()) ||
      f.displayName.toLowerCase().includes(searchTerm.toLowerCase());
    return matchesFilter && matchesSearch;
  });

  return (
    <div className="px-5 py-8 md:px-10 md:py-10 space-y-8">
      <header className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 pb-6 border-b border-[var(--border-subtle)]">
        <div className="space-y-1">
          <h1 className="text-2xl md:text-3xl font-semibold text-[var(--header-primary)] tracking-tight">Feedback</h1>
          <p className="text-sm text-[var(--text-muted)]">Messages submitted by members across rooms.</p>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-6">
          <div className="relative sm:w-60">
            <Search className="absolute left-0 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--text-muted)]" />
            <input
              type="text"
              placeholder="Search feedback..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="eco-field pl-6 h-10 text-sm"
            />
          </div>

          <div className="flex items-center gap-5 border-b border-[var(--border-subtle)] sm:border-none">
            {(['all', 'new', 'resolved'] as const).map(f => (
              <button
                key={f}
                onClick={() => setFilter(f)}
                className={`relative pb-2 text-sm capitalize transition-colors cursor-pointer ${
                  filter === f
                    ? 'text-[var(--header-primary)] font-medium'
                    : 'text-[var(--text-muted)] hover:text-[var(--header-primary)]'
                }`}
              >
                {f}
                {filter === f && (
                  <motion.div
                    layoutId="feedbackFilterLine"
                    className="absolute left-0 right-0 bottom-0 h-0.5 bg-[var(--accent)]"
                  />
                )}
              </button>
            ))}
          </div>
        </div>
      </header>

      {loading ? (
        <div className="py-20 text-center text-sm text-[var(--text-muted)]">Loading feedback...</div>
      ) : filteredFeedbacks.length === 0 ? (
        <div className="py-20 flex flex-col items-center justify-center text-center text-[var(--text-muted)] gap-2">
          <MessageSquare className="w-7 h-7 opacity-30" />
          <p className="text-sm">No feedback entries found.</p>
        </div>
      ) : (
        <div className="divide-y divide-[var(--border-subtle)] border-t border-b border-[var(--border-subtle)]">
          <AnimatePresence mode="popLayout">
            {filteredFeedbacks.map((f) => (
              <motion.article
                layout
                key={f.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                className={`py-6 flex flex-col lg:flex-row lg:items-start justify-between gap-5 ${
                  f.status === 'resolved' ? 'opacity-60' : ''
                }`}
              >
                <div className="flex-1 min-w-0 space-y-2.5">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
                    <span className="font-medium text-sm text-[var(--header-primary)]">{f.displayName}</span>
                    <span className="text-[var(--text-muted)] font-mono truncate">{f.userEmail}</span>
                    <span className="text-[var(--text-muted)]">
                      · {f.createdAt ? formatDistanceToNow(f.createdAt.toDate(), { addSuffix: true }) : 'Just now'}
                    </span>
                    {f.status === 'resolved' && (
                      <span className="text-[var(--accent)]">· Resolved</span>
                    )}
                  </div>
                  <p className="text-[15px] text-[var(--text-normal)] leading-relaxed whitespace-pre-wrap max-w-3xl">
                    {f.message}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() => handleToggleStatus(f.id, f.status)}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer ${
                      f.status === 'resolved'
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'bg-[var(--header-primary)]/[0.06] text-[var(--header-primary)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)]'
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {f.status === 'resolved' ? 'Reopen' : 'Resolve'}
                  </button>
                  <button
                    onClick={() => handleDelete(f.id)}
                    className="p-2 rounded-full text-[var(--text-muted)] hover:text-rose-500 hover:bg-rose-500/10 transition-colors cursor-pointer"
                    title="Delete feedback"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </motion.article>
            ))}
          </AnimatePresence>
        </div>
      )}
    </div>
  );
}
