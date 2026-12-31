
import { useState, useEffect, useCallback } from 'react';
import { auth, db } from '../lib/firebase';
import { doc, onSnapshot, setDoc, serverTimestamp, collection, query, where, limit, orderBy } from 'firebase/firestore';
import { soundService, SOUNDS } from '../lib/audio';
import { Capacitor } from '@capacitor/core';

export function useNotifications() {
  const [permission, setPermission] = useState<NotificationPermission>(() => {
    if (Capacitor.isNativePlatform()) return 'default';
    return typeof Notification !== 'undefined' ? Notification.permission : 'default';
  });
  const [unreadCounts, setUnreadCounts] = useState<Record<string, number>>({});
  const [mentions, setMentions] = useState<Record<string, number>>({});
  const user = auth.currentUser;

  // Request notification permission (web only; native handled safely by NotificationContext)
  const requestPermission = useCallback(async () => {
    if (Capacitor.isNativePlatform()) {
      return 'default';
    }
    if (typeof Notification !== 'undefined') {
      const result = await Notification.requestPermission();
      setPermission(result);
      return result;
    }
    return 'default';
  }, []);

  // Show desktop notification (web only)
  const notify = useCallback((title: string, body: string, icon?: string) => {
    if (Capacitor.isNativePlatform()) return;
    if (permission === 'granted' && document.visibilityState !== 'visible') {
      try {
        new Notification(title, {
          body,
          icon: icon || '/vite.svg',
        });
      } catch (err) {
        console.warn('[useNotifications] Notification error:', err);
      }
    }
  }, [permission]);

  // Track unread messages and mentions for all channels
  useEffect(() => {
    if (!user) return;

    // We listen to all messages in all channels to detect mentions and new messages
    // This is a bit expensive if there are thousands of channels, 
    // but for this app it should be fine as we only care about "recent" ones.
    
    // Better approach: listen to a "notifications" collection if we had a backend triggering it,
    // but in client-side only, we'll listen to a "globalRecentMessages" or similar if it existed.
    // Given the current architecture, we'll listen to channels the user is interested in.
    
    // For now, let's assume we listen to a special subcollection for mentions
    const mentionsRef = collection(db, 'users', user.uid, 'mentions');
    const unsubscribeMentions = onSnapshot(mentionsRef, (snapshot) => {
      const counts: Record<string, number> = {};
      snapshot.docs.forEach(doc => {
        const data = doc.data();
        if (!data.read) {
          counts[data.channelId] = (counts[data.channelId] || 0) + 1;
        }
      });
      setMentions(counts);
    }, (err) => {
      console.warn('[useNotifications] Mentions listener permission warning/error:', err);
    });

    return () => {
      unsubscribeMentions();
    };
  }, [user?.uid]);

  const markChannelAsRead = useCallback(async (channelId: string) => {
    if (!user) return;
    try {
      await setDoc(doc(db, 'users', user.uid, 'lastRead', channelId), {
        timestamp: serverTimestamp()
      }, { merge: true });
      
      // Also clear mentions for this channel
      // (This would normally be done via a query and batch delete/update)
    } catch (err) {
      console.error("Error marking channel as read:", err);
    }
  }, [user]);

  return {
    permission,
    requestPermission,
    notify,
    unreadCounts,
    mentions,
    markChannelAsRead
  };
}
