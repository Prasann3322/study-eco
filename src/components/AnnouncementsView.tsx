import { useState, useEffect } from 'react';
import { db, auth } from '../lib/firebase';
import { collection, query, orderBy, onSnapshot, limit } from 'firebase/firestore';
import { ArrowLeft, Megaphone, X } from 'lucide-react';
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
    path,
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

    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        setAnnouncements(snap.docs.map((doc) => ({ id: doc.id, ...doc.data() })));
        setLoading(false);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, `rooms/${roomId}/announcements`)
    );

    return () => unsubscribe();
  }, [isOpen, roomId]);

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/50 z-[100] backdrop-blur-xs"
          />

          <motion.div
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="fixed right-0 top-0 bottom-0 w-full max-w-md bg-[var(--bg-primary)] border-l border-[var(--border-subtle)] z-[101] flex flex-col"
          >
            <header className="px-6 py-5 border-b border-[var(--border-subtle)] flex items-center justify-between">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={onClose}
                  className="md:hidden -ml-2 flex h-9 w-9 items-center justify-center rounded-full text-[var(--header-primary)] hover:bg-[var(--header-primary)]/[0.06] transition-colors cursor-pointer"
                  aria-label="Back"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <div>
                  <h3 className="text-[18px] font-semibold text-[var(--header-primary)] tracking-tight leading-tight">
                    Announcements
                  </h3>
                  <p className="text-[12px] text-[var(--text-muted)] mt-0.5">
                    Room updates
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="hidden md:flex h-9 w-9 items-center justify-center rounded-full text-[var(--text-muted)] hover:text-[var(--header-primary)] hover:bg-[var(--header-primary)]/[0.06] transition-colors cursor-pointer"
                aria-label="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </header>

            <div className="flex-1 overflow-y-auto px-5 py-5 custom-scrollbar">
              {loading ? (
                <div className="space-y-4">
                  {[1, 2, 3].map((i) => (
                    <div
                      key={i}
                      className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/60 overflow-hidden animate-pulse"
                    >
                      <div className="px-5 py-3.5 border-b border-[var(--border-subtle)] flex items-center justify-between gap-3">
                        <div className="h-4 w-1/2 bg-[var(--header-primary)]/[0.08] rounded" />
                        <div className="h-5 w-12 bg-[var(--header-primary)]/[0.06] rounded-full" />
                      </div>
                      <div className="px-5 py-4 space-y-2.5">
                        <div className="h-3 w-full bg-[var(--header-primary)]/[0.05] rounded" />
                        <div className="h-3 w-4/5 bg-[var(--header-primary)]/[0.05] rounded" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : announcements.length > 0 ? (
                <div className="space-y-4">
                  {announcements.map((a) => (
                    <article
                      key={a.id}
                      className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/70 overflow-hidden transition-colors hover:border-[var(--border-strong)]"
                    >
                      {/* Distinct bordered heading header */}
                      <div className="px-5 py-3.5 bg-[var(--bg-tertiary)]/55 border-b border-[var(--border-subtle)] flex items-start justify-between gap-3">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <span
                            className="mt-[7px] w-2 h-2 rounded-full bg-[var(--accent)] shrink-0"
                            aria-hidden="true"
                          />
                          <h4 className="text-[15px] font-semibold text-[var(--header-primary)] leading-snug tracking-tight break-words">
                            {a.title}
                          </h4>
                        </div>
                        <span className="text-[11px] font-mono tabular-nums text-[var(--text-muted)] whitespace-nowrap shrink-0 px-2.5 py-0.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-primary)]/60">
                          {a.createdAt ? format(a.createdAt.toDate(), 'MMM d') : 'Now'}
                        </span>
                      </div>

                      {/* Body & footer */}
                      <div className="px-5 py-4 space-y-3.5">
                        <p className="text-[14px] text-[var(--text-normal)] leading-relaxed whitespace-pre-wrap break-words">
                          {a.content}
                        </p>
                        <div className="pt-2.5 border-t border-[var(--border-subtle)]/70 flex items-center justify-between gap-2 text-[12px] text-[var(--text-muted)]">
                          <span className="font-medium text-[var(--text-normal)]/85 truncate">
                            {a.authorName || 'Admin'}
                          </span>
                          {a.createdAt && (
                            <span className="font-mono tabular-nums text-[11px] shrink-0">
                              {format(a.createdAt.toDate(), 'h:mm a')}
                            </span>
                          )}
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              ) : (
                <div className="h-full flex flex-col items-center justify-center text-center px-6 py-16">
                  <Megaphone className="w-8 h-8 text-[var(--text-muted)]/35 mb-4" />
                  <h4 className="text-[15px] font-medium text-[var(--header-primary)] mb-1">
                    No announcements yet
                  </h4>
                  <p className="text-[13px] text-[var(--text-muted)]">
                    Room updates will appear here when posted.
                  </p>
                </div>
              )}
            </div>

            <footer className="px-6 py-4 border-t border-[var(--border-subtle)] text-[12px] text-[var(--text-muted)]">
              {announcements.length} {announcements.length === 1 ? 'update' : 'updates'}
            </footer>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
