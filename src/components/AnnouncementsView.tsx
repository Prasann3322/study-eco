import React, { useState, useEffect } from 'react';
import { db } from '../lib/firebase';
import { collection, query, orderBy, onSnapshot, limit } from 'firebase/firestore';
import { auth } from '../lib/firebase';
import { 
  Megaphone, 
  X, 
  Calendar,
  User as UserIcon,
  ChevronRight
} from 'lucide-react';
import { format } from 'date-fns';
import { motion, AnimatePresence } from 'motion/react';
import { useAuth } from '../context/AuthContext';

interface AnnouncementsViewProps {
  isOpen: boolean;
  onClose: () => void;
}

enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
    },
    operationType,
    path
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export default function AnnouncementsView({ isOpen, onClose }: AnnouncementsViewProps) {
  const { roomId } = useAuth();
  const [announcements, setAnnouncements] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!isOpen || !roomId) return;

    const q = query(
      collection(db, 'rooms', roomId, 'announcements'),
      orderBy('createdAt', 'desc'),
      limit(20)
    );

    const unsubscribe = onSnapshot(q, (snap) => {
      setAnnouncements(snap.docs.map(doc => ({ id: doc.id, ...doc.data() })));
      setLoading(false);
    }, (error) => handleFirestoreError(error, OperationType.LIST, `rooms/${roomId}/announcements`));

    return () => unsubscribe();
  }, [isOpen, roomId]);

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          {/* Backdrop */}
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/60 z-[100] backdrop-blur-sm"
          />

          {/* Drawer */}
          <motion.div 
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', damping: 25, stiffness: 200 }}
            className="fixed right-0 top-0 bottom-0 w-full max-w-md bg-[var(--bg-secondary)] z-[101] shadow-2xl flex flex-col"
          >
            <header className="p-6 border-b border-[var(--border-subtle)] flex items-center justify-between bg-[var(--bg-tertiary)]">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-[#5865F2]/20 rounded-lg">
                  <Megaphone className="w-5 h-5 text-[#5865F2]" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-[var(--header-primary)]">Announcements</h3>
                  <p className="text-[10px] font-bold text-[var(--text-muted)] uppercase tracking-widest">Official Updates</p>
                </div>
              </div>
              <button 
                onClick={onClose}
                className="p-2 text-[var(--text-muted)] hover:text-[var(--header-primary)] hover:bg-[var(--bg-modifier-selected)] rounded-xl transition-all"
              >
                <X className="w-6 h-6" />
              </button>
            </header>

            <div className="flex-1 overflow-y-auto p-6 space-y-6 custom-scrollbar bg-[var(--bg-primary)]">
              {loading ? (
                <div className="space-y-4">
                  {[1, 2, 3].map(i => (
                    <div key={i} className="h-32 bg-[var(--bg-secondary)] animate-pulse rounded-xl" />
                  ))}
                </div>
              ) : announcements.length > 0 ? (
                announcements.map((a) => (
                  <motion.div 
                    key={a.id}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="bg-[var(--bg-secondary)] p-6 rounded-2xl border border-[var(--border-subtle)] shadow-lg group relative overflow-hidden"
                  >
                    <div className="absolute top-0 left-0 w-1 h-full bg-[#5865F2] opacity-50" />
                    <div className="flex items-center justify-between mb-3">
                      <h4 className="font-bold text-[var(--header-primary)] text-base leading-tight pr-4">{a.title}</h4>
                      <div className="text-[10px] font-bold text-[var(--text-muted)] whitespace-nowrap bg-[var(--bg-tertiary)] px-2 py-1 rounded">
                        {a.createdAt ? format(a.createdAt.toDate(), 'MMM d') : 'Now'}
                      </div>
                    </div>
                    <p className="text-sm text-[var(--text-normal)] leading-relaxed mb-6 whitespace-pre-wrap">{a.content}</p>
                    <div className="flex items-center gap-3 pt-4 border-t border-[var(--border-subtle)]">
                      <div className="w-6 h-6 rounded-full bg-[#5865F2] flex items-center justify-center text-[10px] font-bold text-white uppercase">
                        {a.authorName?.charAt(0) || 'A'}
                      </div>
                      <div className="text-xs font-bold text-[var(--text-muted)]">
                        Broadcasted by <span className="text-[var(--text-normal)]">{a.authorName}</span>
                      </div>
                    </div>
                  </motion.div>
                ))
              ) : (
                <div className="h-full flex flex-col items-center justify-center text-center px-8">
                  <div className="w-20 h-20 bg-[var(--bg-secondary)] rounded-full flex items-center justify-center mb-6">
                    <Megaphone className="w-10 h-10 text-[var(--text-muted)] opacity-20" />
                  </div>
                  <h4 className="text-[var(--header-primary)] font-bold mb-2">No news yet</h4>
                  <p className="text-[var(--text-muted)] text-sm">Stay tuned for important updates and system announcements.</p>
                </div>
              )}
            </div>

            <footer className="p-6 bg-[var(--bg-secondary)] border-t border-[var(--border-subtle)]">
              <div className="flex items-center gap-2 p-3 bg-[var(--bg-tertiary)] rounded-xl border border-[var(--border-subtle)]">
                <div className="p-1.5 bg-[#5865F2]/20 rounded-md">
                  <ChevronRight className="w-3 h-3 text-[#5865F2]" />
                </div>
                <span className="text-[10px] font-bold text-[var(--text-muted)] uppercase tracking-widest">
                  Showing latest {announcements.length} updates
                </span>
              </div>
            </footer>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
