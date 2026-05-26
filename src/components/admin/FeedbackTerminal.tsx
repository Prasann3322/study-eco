import React, { useState, useEffect } from 'react';
import { db } from '../../lib/firebase';
import { collection, query, orderBy, onSnapshot, doc, updateDoc, deleteDoc, Timestamp } from 'firebase/firestore';
import { 
  MessageSquare, 
  Trash2, 
  CheckCircle2, 
  Clock, 
  User as UserIcon,
  Search,
  Filter,
  ArrowRight,
  Terminal,
  ChevronRight,
  Mail,
  Activity
} from 'lucide-react';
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
    const unsubscribe = onSnapshot(q, (snap) => {
      const list = snap.docs.map(doc => ({ id: doc.id, ...doc.data() } as Feedback));
      setFeedbacks(list);
      setLoading(false);
    }, (err) => {
      console.warn('[FeedbackTerminal] Error subscribing to feedbacks:', err);
      setLoading(false);
    });
    return () => unsubscribe();
  }, []);

  const handleToggleStatus = async (id: string, currentStatus: string) => {
    try {
      await updateDoc(doc(db, 'feedbacks', id), {
        status: currentStatus === 'new' ? 'resolved' : 'new'
      });
    } catch (err) {
      console.error("Error updating status:", err);
    }
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm("Are you sure you want to delete this feedback?")) return;
    try {
      await deleteDoc(doc(db, 'feedbacks', id));
    } catch (err) {
      console.error("Error deleting feedback:", err);
    }
  };

  const filteredFeedbacks = feedbacks.filter(f => {
    const matchesFilter = filter === 'all' || f.status === filter;
    const matchesSearch = f.message.toLowerCase().includes(searchTerm.toLowerCase()) || 
                          f.userEmail.toLowerCase().includes(searchTerm.toLowerCase()) ||
                          f.displayName.toLowerCase().includes(searchTerm.toLowerCase());
    return matchesFilter && matchesSearch;
  });

  return (
    <div className="p-3 md:p-8 space-y-6 md:space-y-8 max-w-6xl mx-auto">
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-6 bg-[var(--bg-secondary)] p-5 md:p-8 rounded-[1.5rem] md:rounded-[2.5rem] border border-[var(--border-subtle)] shadow-2xl">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 md:w-14 md:h-14 rounded-[1rem] md:rounded-[1.25rem] bg-[#5865F2]/10 flex items-center justify-center text-[#5865F2] shadow-inner shrink-0">
            <Terminal className="w-6 h-6 md:w-8 md:h-8" />
          </div>
          <div>
            <h1 className="text-xl md:text-3xl font-black text-[var(--header-primary)] tracking-tight">Feedback Terminal</h1>
            <p className="text-[9px] md:text-[10px] font-black text-[var(--text-muted)] uppercase tracking-[0.2em] opacity-50 mt-1">Super Admin Exclusive Console</p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          <div className="relative w-full sm:w-64 group">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--text-muted)] transition-colors group-focus-within:text-[#5865F2]" />
            <input 
              type="text" 
              placeholder="Filter messages..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full bg-[var(--bg-primary)] border border-[var(--border-subtle)] rounded-xl md:rounded-2xl py-2.5 md:py-3 pl-11 pr-4 text-sm focus:outline-none focus:border-[#5865F2] font-medium placeholder:opacity-30"
            />
          </div>
          
          <div className="flex items-center bg-[var(--bg-primary)] p-1 rounded-xl md:rounded-2xl border border-[var(--border-subtle)] overflow-x-auto no-scrollbar">
            {(['all', 'new', 'resolved'] as const).map(f => (
              <button
                key={f}
                onClick={() => setFilter(f)}
                className={`flex-1 sm:flex-none px-4 py-2 rounded-lg md:rounded-xl text-[9px] md:text-[10px] font-black uppercase tracking-widest transition-all whitespace-nowrap ${
                  filter === f 
                    ? 'bg-[#5865F2] text-white shadow-lg' 
                    : 'text-[var(--text-muted)] hover:text-[var(--text-normal)]'
                }`}
              >
                {f}
              </button>
            ))}
          </div>
        </div>
      </div>

      {loading ? (
        <div className="h-64 flex flex-col items-center justify-center opacity-40">
          <Activity className="w-10 h-10 animate-spin text-[#5865F2] mb-4" />
          <span className="text-xs font-black uppercase tracking-widest">Scanning Archive...</span>
        </div>
      ) : filteredFeedbacks.length === 0 ? (
        <div className="h-64 md:h-96 flex flex-col items-center justify-center bg-[var(--bg-secondary)] rounded-[1.5rem] md:rounded-[2.5rem] border-2 border-dashed border-white/5 opacity-40 text-center p-6 md:p-12">
          <MessageSquare className="w-12 h-12 md:w-16 md:h-16 mb-4" />
          <p className="text-base md:text-lg font-bold">No feedback entries found</p>
          <p className="text-xs md:text-sm mt-1 max-w-xs">User transmissions will appear here as they are received.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          <AnimatePresence mode="popLayout">
            {filteredFeedbacks.map((f) => (
              <motion.div
                layout
                key={f.id}
                initial={{ opacity: 0, x: -20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className={`flex flex-col lg:flex-row gap-5 md:gap-6 bg-[var(--bg-secondary)] p-5 md:p-8 rounded-[1.5rem] md:rounded-[2rem] border transition-all hover:shadow-2xl group ${
                  f.status === 'resolved' 
                    ? 'border-white/5 opacity-60 grayscale-[0.5]' 
                    : 'border-[var(--border-subtle)] hover:border-[#5865F2]/30 shadow-xl'
                }`}
              >
                <div className="flex-1 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="flex items-center gap-2 bg-[var(--bg-primary)] px-3 py-1.5 rounded-lg border border-white/5">
                        <UserIcon className="w-3 h-3 text-[#5865F2]" />
                        <span className="text-[11px] font-black text-[var(--header-primary)]">{f.displayName}</span>
                      </div>
                      <div className="flex items-center gap-2 bg-[var(--bg-primary)] px-3 py-1.5 rounded-lg border border-white/5">
                        <Mail className="w-3 h-3 text-[#5865F2]" />
                        <span className="text-[11px] font-bold text-[var(--text-muted)] font-mono truncate max-w-[150px] sm:max-w-none">{f.userEmail}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 text-[9px] font-black text-[var(--text-muted)] uppercase tracking-widest sm:ml-auto opacity-70">
                      <Clock className="w-3 h-3" />
                      {f.createdAt ? formatDistanceToNow(f.createdAt.toDate(), { addSuffix: true }) : 'Just now'}
                    </div>
                  </div>

                  <div className="relative pl-4">
                    <div className="absolute left-0 top-0 bottom-0 w-1 bg-[#5865F2]/20 rounded-full group-hover:bg-[#5865F2] transition-colors" />
                    <p className="text-[14px] md:text-[15px] text-[var(--text-normal)] font-medium leading-relaxed whitespace-pre-wrap italic">
                      "{f.message}"
                    </p>
                  </div>
                </div>

                <div className="flex flex-col lg:flex-row lg:items-center justify-end gap-2 shrink-0 border-t lg:border-t-0 lg:border-l border-white/5 pt-4 lg:pt-0 lg:pl-4">
                  <button
                    onClick={() => handleToggleStatus(f.id, f.status)}
                    className={`flex-1 lg:flex-none lg:w-12 h-10 md:h-12 rounded-xl md:rounded-2xl flex items-center justify-center transition-all ${
                      f.status === 'resolved'
                        ? 'bg-[#23A559]/10 text-[#23A559] hover:bg-[#23A559] hover:text-white'
                        : 'bg-[var(--bg-primary)] text-[var(--text-muted)] hover:text-[#23A559] hover:bg-[#23A559]/10'
                    }`}
                    title={f.status === 'resolved' ? 'Mark as New' : 'Mark as Resolved'}
                  >
                    <CheckCircle2 className="w-5 h-5 md:w-6 md:h-6" />
                    <span className="lg:hidden ml-2 text-[10px] md:text-sm font-black uppercase tracking-widest">
                      {f.status === 'resolved' ? 'Reopen' : 'Resolve'}
                    </span>
                  </button>
                  <button
                    onClick={() => handleDelete(f.id)}
                    className="flex-1 lg:flex-none lg:w-12 h-10 md:h-12 rounded-xl md:rounded-2xl bg-[var(--bg-primary)] text-[var(--text-muted)] hover:text-[#F23F43] hover:bg-[#F23F43]/10 flex items-center justify-center transition-all"
                    title="Delete Feedback"
                  >
                    <Trash2 className="w-5 h-5 md:w-6 md:h-6" />
                    <span className="lg:hidden ml-2 text-[10px] md:text-sm font-black uppercase tracking-widest">Delete</span>
                  </button>
                </div>
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      )}
    </div>
  );
}
