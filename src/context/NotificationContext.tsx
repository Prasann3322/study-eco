
import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import { collection, query, orderBy, limit, onSnapshot, doc, getDoc, setDoc, updateDoc, serverTimestamp, where, Timestamp, arrayUnion } from 'firebase/firestore';
import { soundService, SOUNDS } from '../lib/audio';
import { Message, UserProfile } from '../types';
import { useAuth } from './AuthContext';
import { Capacitor } from '@capacitor/core';

interface NotificationContextType {
  unreadCounts: Record<string, number>;
  mentions: Record<string, number>;
  hasNewAnnouncement: boolean;
  markAsRead: (channelId: string, latestMessageId?: string, latestMessageAt?: number) => Promise<void>;
  markAnnouncementsAsRead: () => Promise<void>;
  notificationsEnabled: boolean;
  soundsEnabled: boolean;
  activeChannelId: string | null;
  setActiveChannelId: (channelId: string | null) => void;
  requestPermission: () => Promise<void>;
  registerNavigate: (navFn: (path: string) => void) => void;
}

const NotificationContext = createContext<NotificationContextType | undefined>(undefined);

export function NotificationProvider({ children }: { children: React.ReactNode }) {
  const [unreadCounts, setUnreadCounts] = useState<Record<string, number>>({});
  const [mentions, setMentions] = useState<Record<string, number>>({});
  const [hasNewAnnouncement, setHasNewAnnouncement] = useState(false);
  const [lastReadTimes, setLastReadTimes] = useState<Record<string, number>>({});
  const [isLastReadReady, setIsLastReadReady] = useState(false);
  const [activeChannelId, setActiveChannelId] = useState<string | null>(null);
  const navigateRef = React.useRef<((path: string) => void) | null>(null);
  const nativePushRequestRef = React.useRef<
  ((askPermission: boolean) => Promise<boolean>) | null
>(null);
  const processedMessageIds = React.useRef<Set<string>>(new Set());
  const sessionStartTime = React.useRef<number>(Date.now() + 2000); // 2 second grace period after reload
  const lastReadTimesRef = React.useRef<Record<string, number>>({});
  const lastReadMsgIdsRef = React.useRef<Record<string, string>>({});
  const activeChannelIdRef = React.useRef<string | null>(null);
  const userProfileRef = React.useRef<UserProfile | null>(null);
  const notificationsEnabledRef = React.useRef<boolean>(true);
  const latestMessagesRef = React.useRef<Map<string, {
    id: string;
    createdAt: number;
    senderId: string;
    senderName: string;
    senderPhotoURL?: string;
    content: string;
    type?: string;
    caption?: string;
    channelName?: string;
  }>>(new Map());
  const latestAnnouncementRef = React.useRef<{ id: string; createdAt: number; title?: string } | null>(null);
  const [notificationsEnabled, setNotificationsEnabled] = useState(true);
  const [soundsEnabled, setSoundsEnabled] = useState(true);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);

  useEffect(() => {
    activeChannelIdRef.current = activeChannelId;
    if (activeChannelId) {
      setUnreadCounts(prev => {
        if (!prev[activeChannelId]) return prev;
        const next = { ...prev };
        delete next[activeChannelId];
        return next;
      });
      setMentions(prev => {
        if (!prev[activeChannelId]) return prev;
        const next = { ...prev };
        delete next[activeChannelId];
        return next;
      });
    }
  }, [activeChannelId]);

  useEffect(() => {
    userProfileRef.current = userProfile;
  }, [userProfile]);

  useEffect(() => {
    notificationsEnabledRef.current = notificationsEnabled;
  }, [notificationsEnabled]);

  const registerNavigate = useCallback((navFn: (path: string) => void) => {
    navigateRef.current = navFn;
  }, []);

  // Register Service Worker for robust system notifications (web browsers only)
  useEffect(() => {
    if (Capacitor.isNativePlatform()) return;
    if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js')
        .then((reg) => {
          console.log('[ServiceWorker] registered with scope:', reg.scope);
        })
        .catch((err) => {
          console.error('[ServiceWorker] registration failed:', err);
        });
    }
  }, []);

  const showLocalNotification = useCallback(async (title: string, options: NotificationOptions & { url?: string }) => {
    // Never invoke Web Notification or Service Worker APIs inside Capacitor native WebView
    if (Capacitor.isNativePlatform()) {
      return;
    }
    if (typeof window === 'undefined' || !('Notification' in window) || Notification.permission !== 'granted' || !notificationsEnabledRef.current) {
      return;
    }

    const targetUrl = options.url || '/';

    // Try service worker ready registration
    if ('serviceWorker' in navigator) {
      try {
        const registration = await navigator.serviceWorker.ready;
        if (registration && 'showNotification' in registration) {
          await registration.showNotification(title, {
            ...options,
            data: { url: targetUrl }
          });
          
          // Also post message to service worker controller to ensure background worker is active
          if (navigator.serviceWorker.controller) {
            navigator.serviceWorker.controller.postMessage({
              type: 'SHOW_NOTIFICATION',
              title,
              body: options.body,
              icon: options.icon,
              tag: options.tag,
              url: targetUrl
            });
          }
          return;
        }
      } catch (err) {
        console.warn('[NOTIF_SW] ready check or showNotification failed, using fallback:', err);
      }
    }

    try {
      const notificationInstance = new Notification(title, options);
      notificationInstance.onclick = (e) => {
        e.preventDefault();
        window.focus();
        if (navigateRef.current) {
          navigateRef.current(targetUrl);
        } else {
          window.location.href = targetUrl;
        }
      };
    } catch (err) {
      console.error('[NOTIF_CONSTRUCTOR] Failed to trigger standard notification fallback:', err);
    }
  }, []);
  
  const { user: authUser, impersonatedUser, roomId, loading } = useAuth();
  const user = impersonatedUser || authUser;

  const getLocalReadStorageKey = useCallback((uid: string) => `studyeco_last_read_${uid}`, []);

  const persistLocalRead = useCallback((uid: string, channelId: string, at: number, msgId?: string) => {
    try {
      const key = getLocalReadStorageKey(uid);
      const raw = localStorage.getItem(key);
      const parsed: Record<string, { at?: number; msgId?: string }> = raw ? JSON.parse(raw) : {};
      const prev = parsed[channelId] || {};
      parsed[channelId] = {
        at: Math.max(prev.at || 0, at),
        msgId: msgId || prev.msgId,
      };
      localStorage.setItem(key, JSON.stringify(parsed));
    } catch {
      // Ignore storage quota or privacy mode errors
    }
  }, [getLocalReadStorageKey]);

  const syncChannelUnreadState = useCallback((channelId: string) => {
    const latest = latestMessagesRef.current.get(channelId);
    const lastRead = lastReadTimesRef.current[channelId] || 0;
    const lastReadMsgId = lastReadMsgIdsRef.current[channelId];
    const isSeen =
      !latest ||
      !user ||
      latest.senderId === user.uid ||
      activeChannelIdRef.current === channelId ||
      (Boolean(lastReadMsgId) && latest.id === lastReadMsgId) ||
      latest.createdAt <= lastRead;

    if (isSeen) {
      setUnreadCounts(prev => {
        if (!prev[channelId]) return prev;
        const next = { ...prev };
        delete next[channelId];
        return next;
      });
      setMentions(prev => {
        if (!prev[channelId]) return prev;
        const next = { ...prev };
        delete next[channelId];
        return next;
      });
    } else {
      setUnreadCounts(prev => (prev[channelId] ? prev : { ...prev, [channelId]: 1 }));
    }
  }, [user]);

  // Sync user settings
  useEffect(() => {
    if (!user || loading) return;
    const unsub = onSnapshot(doc(db, 'users', user.uid), (snap) => {
      if (snap.exists()) {
        const data = snap.data() as UserProfile;
        setUserProfile(data);
        setNotificationsEnabled(data.notificationsEnabled ?? true);
        setSoundsEnabled(data.soundsEnabled ?? true);
        soundService.setMute(!(data.soundsEnabled ?? true));
      }
    }, (err) => {
      console.error("Profile sync error:", err);
    });
    return () => unsub();
  }, [user, loading]);

  // Seed local read watermarks immediately on user change to avoid clock-skew/reload flashes
  useEffect(() => {
    if (!user || loading) return;
    try {
      const raw = localStorage.getItem(getLocalReadStorageKey(user.uid));
      if (raw) {
        const parsed: Record<string, { at?: number; msgId?: string }> = JSON.parse(raw);
        const nextTimes: Record<string, number> = { ...lastReadTimesRef.current };
        const nextMsgIds: Record<string, string> = { ...lastReadMsgIdsRef.current };
        Object.entries(parsed).forEach(([cid, meta]) => {
          if (meta?.at) nextTimes[cid] = Math.max(nextTimes[cid] || 0, meta.at);
          if (meta?.msgId && !nextMsgIds[cid]) nextMsgIds[cid] = meta.msgId;
        });
        lastReadTimesRef.current = nextTimes;
        lastReadMsgIdsRef.current = nextMsgIds;
        setLastReadTimes(nextTimes);
      }
    } catch {
      // Ignore malformed storage
    }
  }, [user, loading, getLocalReadStorageKey]);

  // Sync last read times (guard against pending local serverTimestamp() emitting null)
  useEffect(() => {
    if (!user || loading) return;
    const path = `users/${user.uid}/lastRead`;
    const unsub = onSnapshot(collection(db, path), (snap) => {
      const nextTimes: Record<string, number> = { ...lastReadTimesRef.current };
      const nextMsgIds: Record<string, string> = { ...lastReadMsgIdsRef.current };
      snap.docs.forEach(d => {
        const data = d.data();
        const ts = data.timestamp as Timestamp | null | undefined;
        const storedAtMs = typeof data.lastMessageAt === 'number' ? data.lastMessageAt : 0;
        if (ts && typeof ts.toMillis === 'function') {
          const serverMs = ts.toMillis();
          // Preserve optimistic client timestamp if it's slightly newer due to clock skew
          nextTimes[d.id] = Math.max(nextTimes[d.id] || 0, serverMs, storedAtMs);
        } else {
          // Local pending write for serverTimestamp() — treat as read now, never 0
          nextTimes[d.id] = Math.max(nextTimes[d.id] || 0, storedAtMs, Date.now());
        }
        if (typeof data.lastMessageId === 'string' && data.lastMessageId) {
          nextMsgIds[d.id] = data.lastMessageId;
        }
      });
      lastReadTimesRef.current = nextTimes;
      lastReadMsgIdsRef.current = nextMsgIds;
      setLastReadTimes(nextTimes);
      setIsLastReadReady(true);

      // Immediately reconcile all channel badges against updated read timestamps
      latestMessagesRef.current.forEach((_, cid) => {
        syncChannelUnreadState(cid);
      });

      const latestAnn = latestAnnouncementRef.current;
      if (latestAnn && latestAnn.createdAt <= (nextTimes['announcements'] || 0)) {
        setHasNewAnnouncement(false);
      }
    }, (err) => {
      handleFirestoreError(err, OperationType.LIST, path);
    });
    return () => unsub();
  }, [user, loading, syncChannelUnreadState]);

  // Native Push Notifications initialization and listeners (Capacitor Android/iOS only)
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    if (!user || impersonatedUser || loading) return;

    let cancelled = false;
    const listenerHandles: Array<{ remove: () => Promise<void> }> = [];

    const initCapacitorPush = async () => {
      try {
        if (!Capacitor.isPluginAvailable('PushNotifications')) {
          console.warn('[CapacitorPush] PushNotifications plugin is not available on this device.');
          return;
        }

        const { PushNotifications } = await import('@capacitor/push-notifications');
        if (cancelled) return;

        // Create high-importance Android channels before registering the device.
        if (Capacitor.getPlatform() === 'android') {
          for (const [id, name] of [
            ['studyeco_messages_v2', 'Study Eco messages'],
            ['studyeco_announcements_v2', 'Study Eco announcements'],
          ]) {
            try {
              await PushNotifications.createChannel({ id, name, importance: 4, visibility: 0, vibration: true });
            } catch (error) {
              console.warn('[CapacitorPush] Channel unavailable:', id, error);
            }
          }
        }
        if (cancelled) return;
        // Register listeners safely before calling register()
        try {
          const regHandle = await PushNotifications.addListener('registration', async (token) => {
  if (
    cancelled ||
    !token?.value ||
    auth.currentUser?.uid !== user.uid
  ) return;

  try {
    await setDoc(
  doc(db, 'users', user.uid, 'private', 'push'),
  {
    tokens: arrayUnion(token.value)
  },
  { merge: true }
);

localStorage.setItem(
  `studyeco_push_token_${user.uid}`,
  token.value
);

    console.log('[CapacitorPush] Token saved successfully');
  } catch (error) {
    console.warn('[CapacitorPush] Token saving failed:', error);
  }
});
          if (cancelled) {
            regHandle.remove().catch(() => {});
          } else {
            listenerHandles.push(regHandle);
          }
        } catch (err) {
          console.warn('[CapacitorPush] Failed to attach registration listener:', err);
        }

        try {
          const errHandle = await PushNotifications.addListener('registrationError', (err) => {
            console.warn('[CapacitorPush] Push registration error:', err);
          });
          if (cancelled) {
            errHandle.remove().catch(() => {});
          } else {
            listenerHandles.push(errHandle);
          }
        } catch (err) {
          console.warn('[CapacitorPush] Failed to attach registrationError listener:', err);
        }

        try {
          const recvHandle = await PushNotifications.addListener('pushNotificationReceived', (notification) => {
            console.log('[CapacitorPush] Push notification received:', notification?.title);
          });
          if (cancelled) {
            recvHandle.remove().catch(() => {});
          } else {
            listenerHandles.push(recvHandle);
          }
        } catch (err) {
          console.warn('[CapacitorPush] Failed to attach pushNotificationReceived listener:', err);
        }

        try {
          const actionHandle = await PushNotifications.addListener('pushNotificationActionPerformed', (action) => {
            const url = action?.notification?.data?.url;
            if (typeof url === 'string' && url.startsWith('/')) {
              if (navigateRef.current) {
                navigateRef.current(url);
              }
            }
          });
          if (cancelled) {
            actionHandle.remove().catch(() => {});
          } else {
            listenerHandles.push(actionHandle);
          }
        } catch (err) {
          console.warn('[CapacitorPush] Failed to attach action listener:', err);
        }

        // Check existing permission first (never crash/block on Android 13+ POST_NOTIFICATIONS quirks)
        if (cancelled) return;

let registering = false;

nativePushRequestRef.current = async (
  askPermission: boolean
) => {
  if (cancelled || registering) return false;

  registering = true;

  try {
    let permission = await PushNotifications.checkPermissions();

    if (askPermission && permission.receive !== 'granted') {
      permission = await PushNotifications.requestPermissions();
    }

    if (cancelled || permission.receive !== 'granted') {
      return false;
    }

    await PushNotifications.register();

    return true;
  } catch (error) {
    console.warn('Push registration failed:', error);
    return false;
  } finally {
    registering = false;
  }
};

await nativePushRequestRef.current(false);
      } catch (err) {
        console.warn('[CapacitorPush] Push initialization error:', err);
      }
    };

    // Never block main UI render waiting for native push setup
    void initCapacitorPush().catch((err) => {
      console.warn('[CapacitorPush] Uncaught push init rejection prevented:', err);
    });

    return () => {
      cancelled = true;
      nativePushRequestRef.current = null;
      listenerHandles.forEach((handle) => {
        try {
          void handle.remove().catch(() => {});
        } catch {
          // ignore cleanup errors
        }
      });
    };
  }, [user, impersonatedUser, loading]);

  const requestPermission = useCallback(async () => {
    if (!Capacitor.isNativePlatform()) {
      // Exact existing Web Notification permission flow
      if (typeof Notification !== 'undefined') {
        const result = await Notification.requestPermission();
        if (result === 'granted' && user && !impersonatedUser) {
          try {
            await updateDoc(doc(db, 'users', user.uid), { notificationsEnabled: true });
          } catch {
            // Ignore if profile doc isn't initialized yet
          }
        }
      }
      return;
    }

    // Native Capacitor APK flow: never touch window.Notification or serviceWorker
    try {
  const granted = await nativePushRequestRef.current?.(true);

  if (granted && user && !impersonatedUser) {
    await updateDoc(doc(db, 'users', user.uid), {
      notificationsEnabled: true
    });
  }
} catch (error) {
  console.warn('Native notification setup failed:', error);
}
  }, [user, impersonatedUser]);

  const markAsRead = useCallback(async (channelId: string, latestMessageId?: string, latestMessageAt?: number) => {
    if (!user || !channelId) return;
    const cachedLatest = latestMessagesRef.current.get(channelId);
    const resolvedMsgId = latestMessageId || cachedLatest?.id;
    const resolvedMsgAt = Math.max(latestMessageAt || 0, cachedLatest?.createdAt || 0);
    const readAtMs = Math.max(Date.now(), resolvedMsgAt);

    // Optimistically clear badge and advance local read watermark immediately
    lastReadTimesRef.current = {
      ...lastReadTimesRef.current,
      [channelId]: Math.max(lastReadTimesRef.current[channelId] || 0, readAtMs),
    };
    if (resolvedMsgId) {
      lastReadMsgIdsRef.current = {
        ...lastReadMsgIdsRef.current,
        [channelId]: resolvedMsgId,
      };
    }
    persistLocalRead(user.uid, channelId, readAtMs, resolvedMsgId);

    setLastReadTimes(prev => ({
      ...prev,
      [channelId]: Math.max(prev[channelId] || 0, readAtMs),
    }));
    setMentions(prev => {
      if (!prev[channelId]) return prev;
      const next = { ...prev };
      delete next[channelId];
      return next;
    });
    setUnreadCounts(prev => {
      if (!prev[channelId]) return prev;
      const next = { ...prev };
      delete next[channelId];
      return next;
    });

    if (impersonatedUser) return;

    const path = `users/${user.uid}/lastRead/${channelId}`;
    try {
      const payload: Record<string, any> = {
        timestamp: serverTimestamp(),
        lastMessageAt: readAtMs,
      };
      if (resolvedMsgId) {
        payload.lastMessageId = resolvedMsgId;
      }
      await setDoc(doc(db, path), payload, { merge: true });
    } catch (err) {
      console.warn('[NotificationContext] Failed to persist lastRead:', err);
    }
  }, [user, impersonatedUser, persistLocalRead]);

  const markAnnouncementsAsRead = useCallback(async () => {
    if (!user) return;
    const latestAnnTs = latestAnnouncementRef.current?.createdAt || 0;
    const readAtMs = Math.max(Date.now(), latestAnnTs);

    lastReadTimesRef.current = {
      ...lastReadTimesRef.current,
      announcements: Math.max(lastReadTimesRef.current['announcements'] || 0, readAtMs),
    };
    setLastReadTimes(prev => ({
      ...prev,
      announcements: Math.max(prev['announcements'] || 0, readAtMs),
    }));
    setHasNewAnnouncement(false);

    if (impersonatedUser) return;

    const path = `users/${user.uid}/lastRead/announcements`;
    try {
      await setDoc(doc(db, path), {
        timestamp: serverTimestamp()
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  }, [user, impersonatedUser]);

  // Handle new messages globally (stable listener set per room — never torn down on read/tab changes)
  useEffect(() => {
    if (!user || !isLastReadReady || !roomId || loading) return;

    const unsubscribeList: Map<string, () => void> = new Map();
    const channelsPath = `rooms/${roomId}/channels`;

    const unsubChannels = onSnapshot(query(collection(db, channelsPath)), (snap) => {
      const currentChannelIds = new Set(snap.docs.map(d => d.id));

      for (const [id, unsub] of unsubscribeList.entries()) {
        if (!currentChannelIds.has(id)) {
          unsub();
          unsubscribeList.delete(id);
          latestMessagesRef.current.delete(id);
          setUnreadCounts(prev => {
            if (!prev[id]) return prev;
            const next = { ...prev };
            delete next[id];
            return next;
          });
          setMentions(prev => {
            if (!prev[id]) return prev;
            const next = { ...prev };
            delete next[id];
            return next;
          });
        }
      }

      snap.docs.forEach(channelDoc => {
        const channelId = channelDoc.id;
        if (unsubscribeList.has(channelId)) return;

        const channelName = channelDoc.data().name;
        const messagesPath = `rooms/${roomId}/channels/${channelId}/messages`;
        const q = query(
          collection(db, messagesPath),
          orderBy('createdAt', 'desc'),
          limit(1)
        );

        const unsubMsg = onSnapshot(q, (mSnap) => {
          if (mSnap.empty) {
            latestMessagesRef.current.delete(channelId);
            syncChannelUnreadState(channelId);
            return;
          }

          const msgDoc = mSnap.docs[0];
          const msgId = msgDoc.id;
          const msg = msgDoc.data() as Message;
          const createdAt = (msg.createdAt as Timestamp)?.toMillis?.();
          if (!createdAt) return;

          latestMessagesRef.current.set(channelId, {
            id: msgId,
            createdAt,
            senderId: msg.senderId,
            senderName: msg.senderName,
            senderPhotoURL: msg.senderPhotoURL,
            content: msg.content || '',
            type: msg.type,
            caption: msg.caption,
            channelName,
          });

          // If user is currently looking at this channel, mark as seen immediately
          if (activeChannelIdRef.current === channelId) {
            if (
              msg.senderId !== user.uid &&
              (lastReadMsgIdsRef.current[channelId] !== msgId || createdAt > (lastReadTimesRef.current[channelId] || 0))
            ) {
              markAsRead(channelId, msgId, createdAt);
            } else {
              syncChannelUnreadState(channelId);
            }
            return;
          }

          if (msg.senderId === user.uid) {
            syncChannelUnreadState(channelId);
            return;
          }

          const lastRead = lastReadTimesRef.current[channelId] || 0;
          const lastReadMsgId = lastReadMsgIdsRef.current[channelId];
          if (lastReadMsgId === msgId || createdAt <= lastRead) {
            syncChannelUnreadState(channelId);
            return;
          }

          if (createdAt > lastRead) {
            setUnreadCounts(prev => ({ ...prev, [channelId]: 1 }));

            if (!processedMessageIds.current.has(msgId)) {
              processedMessageIds.current.add(msgId);
              const userName = userProfileRef.current?.displayName || user.displayName || user.email?.split('@')[0];
              const isMention = Boolean(userName && (msg.content || '').toLowerCase().includes(`@${userName.toLowerCase()}`));

              if (isMention) {
                setMentions(prev => ({
                  ...prev,
                  [channelId]: (prev[channelId] || 0) + 1
                }));
              }

              if (createdAt > sessionStartTime.current) {
                const title = `${msg.senderName} in #${channelName}`;
                let body = '';
                if (msg.type === 'image') {
                  body = msg.caption ? `[Image] ${msg.caption}` : '[Sent an image]';
                } else if (msg.type === 'video') {
                  body = msg.caption ? `[Video] ${msg.caption}` : '[Sent a video]';
                } else {
                  body = msg.content || '';
                }

                const icon = msg.senderPhotoURL || 'https://api.dicebear.com/7.x/bottts/svg?seed=study-eco';
                showLocalNotification(title, {
                  body,
                  icon,
                  tag: channelId,
                  url: `/channel/${channelId}`
                });
                if (!Capacitor.isNativePlatform()) soundService.play(isMention ? SOUNDS.MENTION : SOUNDS.MESSAGE);
              }
            }
          } else {
            syncChannelUnreadState(channelId);
          }
        }, (err) => {
          console.error(`Error listening to messages in ${channelId}:`, err);
        });
        unsubscribeList.set(channelId, unsubMsg);
      });
    }, (err) => {
      handleFirestoreError(err, OperationType.LIST, channelsPath);
    });

    // Both the current room and super-admin's global announcements.
    const latestByRoom = new Map<string, { id: string; createdAt: number; title?: string }>();
    latestAnnouncementRef.current = null;
    setHasNewAnnouncement(false);
    const unsubAnnouncements = [...new Set([roomId, 'global'])].map(source =>
      onSnapshot(query(collection(db, 'rooms', source, 'announcements'), orderBy('createdAt', 'desc'), limit(1)), snap => {
        if (snap.empty) latestByRoom.delete(source);
        else {
          const annDoc = snap.docs[0];
          const data = annDoc.data();
          const createdAt = (data.createdAt as Timestamp)?.toMillis?.();
          if (!createdAt) return;
          const id = source + '/' + annDoc.id;
          latestByRoom.set(source, { id, createdAt, title: data.title });
          if (createdAt > (lastReadTimesRef.current['announcements'] || 0)
              && !processedMessageIds.current.has(id)) {
            processedMessageIds.current.add(id);
            if (createdAt > sessionStartTime.current && data.authorId !== user.uid
                && !Capacitor.isNativePlatform()) {
              soundService.play(SOUNDS.MENTION);
              showLocalNotification('New Announcement!', {
                body: data.title || 'A new update has been posted.',
                tag: 'announcement',
                url: '/?announcements=true'
              });
            }
          }
        }
        const latest = [...latestByRoom.values()].sort((a, b) => b.createdAt - a.createdAt)[0] || null;
        latestAnnouncementRef.current = latest;
        setHasNewAnnouncement(!!latest && latest.createdAt > (lastReadTimesRef.current['announcements'] || 0));
      }, err => console.warn('Announcements sync error:', source, err))
    );

    return () => {
      unsubChannels();
      unsubscribeList.forEach(u => u());
      unsubAnnouncements.forEach(unsubscribe => unsubscribe());
    };
  }, [user, isLastReadReady, roomId, loading, markAsRead, showLocalNotification, syncChannelUnreadState]);

  return (
    <NotificationContext.Provider value={{ 
      unreadCounts, 
      mentions, 
      hasNewAnnouncement,
      markAsRead, 
      markAnnouncementsAsRead,
      notificationsEnabled, 
      soundsEnabled,
      activeChannelId,
      setActiveChannelId,
      requestPermission,
      registerNavigate
    }}>
      {children}
    </NotificationContext.Provider>
  );
}

export function useNotificationContext() {
  const context = useContext(NotificationContext);
  if (context === undefined) {
    throw new Error('useNotificationContext must be used within a NotificationProvider');
  }
  return context;
}
