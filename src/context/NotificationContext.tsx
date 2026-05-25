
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

  const requestPermission = async () => {
    if (typeof Notification !== 'undefined') {
      const result = await Notification.requestPermission();
      if (result === 'granted' && user && !impersonatedUser) {
        await setDoc(doc(db, 'users', user.uid), { notificationsEnabled: true }, { merge: true });
      }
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
                  const isGranted = typeof Notification !== 'undefined' && Notification.permission === 'granted';
                  const isNotSender = msg.senderId !== user.uid;
                  const isNotActiveChannel = channelId !== activeChannelId;

                  if (isGranted && isNotSender && isNotActiveChannel && notificationsEnabled) {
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

                    try {
                      const notificationInstance = new Notification(title, {
                        body,
                        icon,
                        tag: channelId
                      });

                      notificationInstance.onclick = (e) => {
                        e.preventDefault();
                        window.focus();
                        if (navigateRef.current) {
                          navigateRef.current(`/channel/${channelId}`);
                        } else {
                          window.location.href = `/channel/${channelId}`;
                        }
                      };
                    } catch (err) {
                      console.error("Failed to construct or trigger native notification:", err);
                    }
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
          if (notificationsEnabled && document.visibilityState !== 'visible') {
            new Notification("New Announcement!", {
              body: lastAnnouncement.title,
            });
          }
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
