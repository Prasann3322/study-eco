
import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import { collection, query, orderBy, limit, onSnapshot, doc, getDoc, setDoc, serverTimestamp, where, Timestamp } from 'firebase/firestore';
import { soundService, SOUNDS } from '../lib/audio';
import { Message, UserProfile } from '../types';
import { useAuth } from './AuthContext';

interface NotificationContextType {
  unreadCounts: Record<string, number>;
  mentions: Record<string, number>;
  hasNewAnnouncement: boolean;
  markAsRead: (channelId: string) => Promise<void>;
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
  const processedMessageIds = React.useRef<Set<string>>(new Set());
  const sessionStartTime = React.useRef<number>(Date.now() + 2000); // 2 second grace period after reload
  const [notificationsEnabled, setNotificationsEnabled] = useState(true);
  const [soundsEnabled, setSoundsEnabled] = useState(true);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);

  const registerNavigate = useCallback((navFn: (path: string) => void) => {
    navigateRef.current = navFn;
  }, []);

  // Register Service Worker for robust system notifications
  useEffect(() => {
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
    if (typeof window === 'undefined' || !('Notification' in window) || Notification.permission !== 'granted' || !notificationsEnabled) {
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
  }, [notificationsEnabled]);
  
  const { user: authUser, impersonatedUser, roomId, loading } = useAuth();
  const user = impersonatedUser || authUser;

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

  // Sync last read times
  useEffect(() => {
    if (!user || loading) return;
    const path = `users/${user.uid}/lastRead`;
    const unsub = onSnapshot(collection(db, path), (snap) => {
      const times: Record<string, number> = {};
      snap.docs.forEach(d => {
        times[d.id] = (d.data().timestamp as Timestamp)?.toMillis() || 0;
      });
      setLastReadTimes(times);
      setIsLastReadReady(true);
    }, (err) => {
      handleFirestoreError(err, OperationType.LIST, path);
    });
    return () => unsub();
  }, [user, loading]);

  // Unified Notification Permission initialization and listeners for Capacitor Mobile
  useEffect(() => {
    if (!user || impersonatedUser || loading) return;

    const initCapacitorPush = async () => {
      try {
        const { Capacitor } = await import('@capacitor/core');
        if (Capacitor.isNativePlatform()) {
          console.log('[Capacitor] Native platform detected. Initializing push notifications.');
          const { PushNotifications } = await import('@capacitor/push-notifications');
          
          // Request mobile device token registration permissions
          const permStatus = await PushNotifications.requestPermissions();
          if (permStatus.receive === 'granted') {
            await PushNotifications.register();
          }

          // Register device registration token listener (Safely save to user profile root inside /users/{userId}/pushTokens)
          await PushNotifications.addListener('registration', async (token) => {
            console.log('[CapacitorPush] Token registered successfully:', token.value);
            const userRef = doc(db, 'users', user.uid);
            try {
              const userSnap = await getDoc(userRef);
              if (userSnap.exists()) {
                const userData = userSnap.data();
                const currentTokens: string[] = userData.pushTokens || [];
                if (!currentTokens.includes(token.value)) {
                  const updatedTokens = [...currentTokens, token.value];
                  await setDoc(userRef, { pushTokens: updatedTokens }, { merge: true });
                  console.log('[CapacitorPush] Token saved to Firestore array field pushTokens.');
                }
              }
            } catch (err) {
              console.error('[CapacitorPush] Error saving token to Firestore:', err);
            }
          });

          // Configure native listener to capture incoming remote push payloads
          await PushNotifications.addListener('pushNotificationReceived', (notification) => {
            console.log('[CapacitorPush] Push notification received in foreground/background active:', notification);
          });
        }
      } catch (err) {
        console.error('[CapacitorPush] Push initialization error:', err);
      }
    };

    initCapacitorPush();
  }, [user, impersonatedUser, loading]);

  const requestPermission = async () => {
    // 1. Web: Request native browser permissions
    if (typeof Notification !== 'undefined') {
      const result = await Notification.requestPermission();
      if (result === 'granted' && user && !impersonatedUser) {
        await setDoc(doc(db, 'users', user.uid), { notificationsEnabled: true }, { merge: true });
      }
    }

    // 2. Capacitor native push permission request/registration logic
    try {
      const { Capacitor } = await import('@capacitor/core');
      if (Capacitor.isNativePlatform()) {
        const { PushNotifications } = await import('@capacitor/push-notifications');
        const permStatus = await PushNotifications.requestPermissions();
        if (permStatus.receive === 'granted') {
          await PushNotifications.register();
        }
      }
    } catch (err) {
      console.warn('[PermissionHook] Native push permission request failed:', err);
    }
  };

  const markAsRead = useCallback(async (channelId: string) => {
    if (!user || impersonatedUser) return;
    const path = `users/${user.uid}/lastRead/${channelId}`;
    try {
      await setDoc(doc(db, path), {
        timestamp: serverTimestamp()
      });
      setMentions(prev => {
        const next = { ...prev };
        delete next[channelId];
        return next;
      });
      setUnreadCounts(prev => {
        const next = { ...prev };
        delete next[channelId];
        return next;
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  }, [user]);

  const markAnnouncementsAsRead = useCallback(async () => {
    if (!user || impersonatedUser) return;
    const path = `users/${user.uid}/lastRead/announcements`;
    try {
      await setDoc(doc(db, path), {
        timestamp: serverTimestamp()
      });
      setHasNewAnnouncement(false);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  }, [user]);

  // Handle new messages globally (for unread badges and sounds)
  useEffect(() => {
    if (!user || !isLastReadReady || !roomId || loading) return;

    const unsubscribeList: Map<string, () => void> = new Map();

    const setupListeners = async () => {
       const channelsPath = `rooms/${roomId}/channels`;
       const unsubChannels = onSnapshot(query(collection(db, channelsPath)), (snap) => {
         // Only add listeners for new channels, don't clear all every time
         const currentChannelIds = new Set(snap.docs.map(doc => doc.id));
         
         // Remove stale listeners
         for (const [id, unsub] of unsubscribeList.entries()) {
           if (!currentChannelIds.has(id)) {
             unsub();
             unsubscribeList.delete(id);
           }
         }

         snap.docs.forEach(channelDoc => {
           const channelId = channelDoc.id;
           if (unsubscribeList.has(channelId)) return;

           const messagesPath = `rooms/${roomId}/channels/${channelId}/messages`;
           const q = query(
             collection(db, messagesPath),
             orderBy('createdAt', 'desc'),
             limit(1)
           );

           const unsubMsg = onSnapshot(q, (mSnap) => {
              if (mSnap.empty) return;
              const msgDoc = mSnap.docs[0];
              const msgId = msgDoc.id;
              const msg = msgDoc.data() as Message;
              
              if (msg.senderId === user.uid) return;
              if (processedMessageIds.current.has(msgId)) return;

              const createdAt = (msg.createdAt as Timestamp)?.toMillis();
              if (!createdAt) return;

              const lastRead = lastReadTimes[channelId] || 0;
              
              if (createdAt > lastRead) {
                processedMessageIds.current.add(msgId);
                
                setUnreadCounts(prev => ({
                   ...prev,
                   [channelId]: (prev[channelId] || 0) + 1
                }));

                const userName = userProfile?.displayName || user.displayName || user.email?.split('@')[0];
                const isMention = userName && msg.content.toLowerCase().includes(`@${userName.toLowerCase()}`);
                
                if (isMention) {
                   setMentions(prev => ({
                      ...prev,
                      [channelId]: (prev[channelId] || 0) + 1
                   }));
                }

                // ONLY trigger push/sounds for messages after app opened
                if (createdAt > sessionStartTime.current) {
                  const isNotSender = msg.senderId !== user.uid;
                  const isNotActiveChannel = channelId !== activeChannelId;

                  if (isNotSender && isNotActiveChannel) {
                    const channelName = channelDoc.data().name;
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
                  }
                  soundService.play(isMention ? SOUNDS.MENTION : SOUNDS.MESSAGE);
                }
              }
           }, (err) => {
              console.error(`Error listening to messages in ${channelId}:`, err);
           });
           unsubscribeList.set(channelId, unsubMsg);
         });
       }, (err) => {
         handleFirestoreError(err, OperationType.LIST, channelsPath);
       });
       
       return unsubChannels;
    };

    let globalUnsub: () => void;
    setupListeners().then(unsub => { globalUnsub = unsub; });

    // Listen for announcements
    const annPath = `rooms/${roomId}/announcements`;
    const qAnnouncements = query(collection(db, annPath), orderBy('createdAt', 'desc'), limit(1));
    const unsubAnnouncements = onSnapshot(qAnnouncements, (snap) => {
      if (snap.empty) return;
      const annDoc = snap.docs[0];
      const annId = annDoc.id;
      const lastAnnouncement = annDoc.data();
      
      if (processedMessageIds.current.has(annId)) return;

      const createdAt = (lastAnnouncement.createdAt as Timestamp)?.toMillis();
      if (!createdAt) return;

      const lastRead = lastReadTimes['announcements'] || 0;
      if (createdAt > lastRead) {
        processedMessageIds.current.add(annId);
        setHasNewAnnouncement(true);
        
        // ONLY trigger push/sounds for announcements after app opened
        if (createdAt > sessionStartTime.current) {
          soundService.play(SOUNDS.MENTION); 
          const title = "New Announcement!";
          const body = lastAnnouncement.title || "A new update has been posted.";
          const icon = 'https://api.dicebear.com/7.x/bottts/svg?seed=study-eco-announcement';
          
          showLocalNotification(title, {
            body,
            icon,
            tag: 'announcement',
            url: '/?announcements=true'
          });
        }
      }
    }, (err) => {
      console.error("Announcements sync error:", err);
    });

    return () => {
      if (globalUnsub) globalUnsub();
      unsubscribeList.forEach(u => u());
      unsubAnnouncements();
    };
  }, [user, lastReadTimes, isLastReadReady, notificationsEnabled, userProfile, activeChannelId, loading]);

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
