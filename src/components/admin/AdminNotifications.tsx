import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bell,
  Check,
  CheckCheck,
  Trash2,
  UserPlus,
  ExternalLink,
  Loader2,
} from 'lucide-react';
import {
  collection,
  query,
  orderBy,
  limit,
  onSnapshot,
  doc,
  updateDoc,
  deleteDoc,
  writeBatch,
} from 'firebase/firestore';
import { format, formatDistanceToNow } from 'date-fns';
import { db } from '../../lib/firebase';
import { useAuth } from '../../context/AuthContext';
import { AdminNotification } from '../../lib/admin-notifications';

export default function AdminNotifications() {
  const { roomId, adminRoomId } = useAuth();
  const activeRoomId = roomId || adminRoomId;

  const [notifications, setNotifications] = useState<AdminNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!activeRoomId) {
      setNotifications([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    const notifQuery = query(
      collection(db, 'rooms', activeRoomId, 'adminNotifications'),
      orderBy('createdAt', 'desc'),
      limit(100)
    );

    const unsubscribe = onSnapshot(
      notifQuery,
      (snapshot) => {
        const items: AdminNotification[] = snapshot.docs.map((docSnap) => {
          const data = docSnap.data();
          return {
            id: docSnap.id,
            type: data.type === 'new_user' ? 'new_user' : 'new_user',
            userId: data.userId || '',
            displayName: data.displayName || 'New member',
            email: data.email || '',
            photoURL: data.photoURL || undefined,
            role: data.role === 'admin' ? 'admin' : 'user',
            roomId: data.roomId || activeRoomId,
            message: data.message || `${data.displayName || 'New member'} joined your room.`,
            read: Boolean(data.read),
            createdAt: data.createdAt || null,
          };
        });
        setNotifications(items);
        setLoading(false);
      },
      (err) => {
        console.error('[AdminNotifications] Error listening to notifications:', err);
        setError('Unable to load notifications right now. Please try again.');
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [activeRoomId]);

  const unreadCount = notifications.filter((n) => !n.read).length;
  const visibleNotifications =
    filter === 'unread' ? notifications.filter((n) => !n.read) : notifications;

  const handleToggleRead = async (notif: AdminNotification) => {
    if (!activeRoomId) return;
    setBusyId(notif.id);
    try {
      await updateDoc(doc(db, 'rooms', activeRoomId, 'adminNotifications', notif.id), {
        read: !notif.read,
      });
    } catch (err) {
      console.error('[AdminNotifications] Error updating notification:', err);
      setError('Could not update notification status.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (notifId: string) => {
    if (!activeRoomId) return;
    setBusyId(notifId);
    try {
      await deleteDoc(doc(db, 'rooms', activeRoomId, 'adminNotifications', notifId));
    } catch (err) {
      console.error('[AdminNotifications] Error deleting notification:', err);
      setError('Could not delete notification.');
    } finally {
      setBusyId(null);
    }
  };

  const handleMarkAllRead = async () => {
    if (!activeRoomId) return;
    const unreadItems = notifications.filter((n) => !n.read);
    if (unreadItems.length === 0) return;

    setBulkBusy(true);
    try {
      const batch = writeBatch(db);
      unreadItems.forEach((n) => {
        batch.update(doc(db, 'rooms', activeRoomId, 'adminNotifications', n.id), {
          read: true,
        });
      });
      await batch.commit();
    } catch (err) {
      console.error('[AdminNotifications] Error marking all read:', err);
      setError('Could not mark all notifications as read.');
    } finally {
      setBulkBusy(false);
    }
  };

  const handleClearAll = async () => {
    if (!activeRoomId || notifications.length === 0) return;
    setBulkBusy(true);
    try {
      const batch = writeBatch(db);
      notifications.forEach((n) => {
        batch.delete(doc(db, 'rooms', activeRoomId, 'adminNotifications', n.id));
      });
      await batch.commit();
      setConfirmClearAll(false);
    } catch (err) {
      console.error('[AdminNotifications] Error clearing notifications:', err);
      setError('Could not clear notifications.');
    } finally {
      setBulkBusy(false);
    }
  };

  return (
    <div className="px-5 py-8 md:px-10 md:py-10 space-y-8">
      {/* Header */}
      <header className="pb-6 border-b border-[var(--border-subtle)] flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-2xl md:text-3xl font-semibold text-[var(--header-primary)] tracking-tight">
            Notifications
          </h2>
          <p className="text-sm text-[var(--text-muted)]">
            Alerts when new members join room{' '}
            <span className="font-mono text-[var(--header-primary)]">{activeRoomId || '—'}</span>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={handleMarkAllRead}
              disabled={bulkBusy}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-medium bg-[var(--header-primary)]/[0.06] hover:bg-[var(--header-primary)]/[0.12] text-[var(--header-primary)] transition-colors disabled:opacity-50 cursor-pointer"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              Mark all read
            </button>
          )}

          {notifications.length > 0 && !confirmClearAll && (
            <button
              type="button"
              onClick={() => setConfirmClearAll(true)}
              disabled={bulkBusy}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-medium text-rose-500 hover:bg-rose-500/10 transition-colors disabled:opacity-50 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear all
            </button>
          )}

          {confirmClearAll && (
            <div className="inline-flex items-center gap-2">
              <button
                type="button"
                onClick={handleClearAll}
                disabled={bulkBusy}
                className="px-3.5 py-2 rounded-full text-xs font-medium bg-rose-500 hover:bg-rose-600 text-white transition-colors disabled:opacity-50 cursor-pointer"
              >
                {bulkBusy ? 'Clearing...' : 'Confirm clear'}
              </button>
              <button
                type="button"
                onClick={() => setConfirmClearAll(false)}
                disabled={bulkBusy}
                className="px-3 py-2 rounded-full text-xs font-medium text-[var(--text-muted)] hover:text-[var(--header-primary)] transition-colors cursor-pointer"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Filter tabs */}
      <div className="flex items-center gap-6 border-b border-[var(--border-subtle)]">
        <button
          type="button"
          onClick={() => setFilter('all')}
          className={`relative pb-3 text-sm font-medium transition-colors cursor-pointer ${
            filter === 'all'
              ? 'text-[var(--header-primary)]'
              : 'text-[var(--text-muted)] hover:text-[var(--text-normal)]'
          }`}
        >
          All ({notifications.length})
          {filter === 'all' && (
            <span className="absolute left-0 right-0 -bottom-[1px] h-[2px] bg-[var(--accent)]" />
          )}
        </button>
        <button
          type="button"
          onClick={() => setFilter('unread')}
          className={`relative pb-3 text-sm font-medium transition-colors cursor-pointer ${
            filter === 'unread'
              ? 'text-[var(--header-primary)]'
              : 'text-[var(--text-muted)] hover:text-[var(--text-normal)]'
          }`}
        >
          Unread ({unreadCount})
          {filter === 'unread' && (
            <span className="absolute left-0 right-0 -bottom-[1px] h-[2px] bg-[var(--accent)]" />
          )}
        </button>
      </div>

      {error && (
        <div className="px-4 py-3 rounded-xl bg-rose-500/10 text-rose-500 text-sm">
          {error}
        </div>
      )}

      {/* List */}
      {loading ? (
        <div className="py-20 flex items-center justify-center text-[var(--text-muted)] gap-2 text-sm">
          <Loader2 className="w-4 h-4 animate-spin text-[var(--accent)]" />
          <span>Loading notifications...</span>
        </div>
      ) : visibleNotifications.length === 0 ? (
        <div className="py-20 flex flex-col items-center justify-center text-center space-y-3">
          <div className="w-12 h-12 rounded-full bg-[var(--header-primary)]/[0.05] text-[var(--text-muted)] flex items-center justify-center">
            <Bell className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <p className="text-sm font-medium text-[var(--header-primary)]">
              {filter === 'unread' ? 'You are all caught up' : 'No notifications yet'}
            </p>
            <p className="text-xs text-[var(--text-muted)] max-w-xs">
              {filter === 'unread'
                ? 'There are no unread room member alerts right now.'
                : 'Whenever a new user creates an account in this room, you will be notified here.'}
            </p>
          </div>
        </div>
      ) : (
        <div className="divide-y divide-[var(--border-subtle)]">
          {visibleNotifications.map((notif) => {
            const createdDate = notif.createdAt?.toDate ? notif.createdAt.toDate() : null;
            const isBusy = busyId === notif.id;

            return (
              <article
                key={notif.id}
                className={`py-4 px-3 -mx-3 rounded-xl transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                  !notif.read
                    ? 'bg-[var(--accent-soft)]/50'
                    : 'hover:bg-[var(--header-primary)]/[0.025]'
                }`}
              >
                <div className="flex items-start gap-3.5 min-w-0">
                  <div className="relative shrink-0 mt-0.5">
                    {notif.photoURL ? (
                      <img
                        src={notif.photoURL}
                        alt={notif.displayName}
                        referrerPolicy="no-referrer"
                        className="w-10 h-10 rounded-full object-cover bg-[var(--bg-secondary)]"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-full bg-[var(--bg-secondary)] text-[var(--header-primary)] flex items-center justify-center text-sm font-semibold">
                        {(notif.displayName || 'U')[0].toUpperCase()}
                      </div>
                    )}
                    <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-[var(--accent)] text-[var(--accent-text-on)] flex items-center justify-center ring-2 ring-[var(--bg-primary)]">
                      <UserPlus className="w-2.5 h-2.5" />
                    </span>
                  </div>

                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      {!notif.read && (
                        <span
                          className="w-2 h-2 rounded-full bg-[var(--accent)] shrink-0"
                          aria-label="Unread"
                        />
                      )}
                      <p className="text-sm text-[var(--header-primary)] leading-snug">
                        <span className="font-semibold">{notif.displayName}</span>{' '}
                        <span className="text-[var(--text-normal)]">joined your room</span>{' '}
                        <span className="font-mono text-xs px-1.5 py-0.5 rounded bg-[var(--header-primary)]/[0.06] text-[var(--header-primary)]">
                          {notif.roomId}
                        </span>
                      </p>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap text-xs text-[var(--text-muted)]">
                      {notif.email && <span className="truncate">{notif.email}</span>}
                      {notif.email && createdDate && <span aria-hidden="true">·</span>}
                      {createdDate && (
                        <time
                          dateTime={createdDate.toISOString()}
                          title={format(createdDate, 'PPp')}
                        >
                          {formatDistanceToNow(createdDate, { addSuffix: true })}
                        </time>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0 pl-13 sm:pl-0">
                  {notif.userId && (
                    <Link
                      to={`/admin/user/${notif.userId}`}
                      onClick={() => {
                        if (!notif.read) {
                          updateDoc(doc(db, 'rooms', activeRoomId!, 'adminNotifications', notif.id), {
                            read: true,
                          }).catch(() => {});
                        }
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-medium bg-[var(--header-primary)]/[0.06] hover:bg-[var(--header-primary)]/[0.12] text-[var(--header-primary)] transition-colors"
                    >
                      <span>View</span>
                      <ExternalLink className="w-3 h-3" />
                    </Link>
                  )}

                  <button
                    type="button"
                    onClick={() => handleToggleRead(notif)}
                    disabled={isBusy}
                    title={notif.read ? 'Mark as unread' : 'Mark as read'}
                    aria-label={notif.read ? 'Mark as unread' : 'Mark as read'}
                    className="p-2 rounded-full text-[var(--text-muted)] hover:text-[var(--header-primary)] hover:bg-[var(--header-primary)]/[0.06] transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    <Check className={`w-4 h-4 ${notif.read ? 'text-[var(--accent)]' : ''}`} />
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDelete(notif.id)}
                    disabled={isBusy}
                    title="Dismiss notification"
                    aria-label="Dismiss notification"
                    className="p-2 rounded-full text-[var(--text-muted)] hover:text-rose-500 hover:bg-rose-500/10 transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
