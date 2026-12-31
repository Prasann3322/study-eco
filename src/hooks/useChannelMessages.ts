import { useState, useEffect, useRef, useCallback } from 'react';
import {
  collection,
  query,
  orderBy,
  limit,
  startAfter,
  getDocs,
  onSnapshot,
  QueryDocumentSnapshot,
  DocumentData,
} from 'firebase/firestore';
import { db, handleFirebaseError, OperationType } from '../lib/firebase';
import { Message } from '../types';

export const CHAT_PAGE_SIZE = 30;

function getMessageTimeMillis(msg: Message): number {
  const ts = msg.createdAt as unknown;
  if (!ts) {
    // Pending local serverTimestamp() writes stay anchored at the very bottom
    return Number.MAX_SAFE_INTEGER;
  }
  if (typeof (ts as { toMillis?: () => number }).toMillis === 'function') {
    return (ts as { toMillis: () => number }).toMillis();
  }
  if (ts instanceof Date) {
    return ts.getTime();
  }
  if (typeof ts === 'number') {
    return ts;
  }
  if (typeof ts === 'object' && ts !== null && 'seconds' in ts) {
    const sec = Number((ts as { seconds: number }).seconds) || 0;
    const nano = Number((ts as { nanoseconds?: number }).nanoseconds) || 0;
    return sec * 1000 + Math.floor(nano / 1e6);
  }
  return 0;
}

function getRawTimestampMillis(data: DocumentData): number | null {
  const ts = data?.createdAt as unknown;
  if (!ts) return null;
  if (typeof (ts as { toMillis?: () => number }).toMillis === 'function') {
    return (ts as { toMillis: () => number }).toMillis();
  }
  if (ts instanceof Date) return ts.getTime();
  if (typeof ts === 'number') return ts;
  if (typeof ts === 'object' && ts !== null && 'seconds' in ts) {
    const sec = Number((ts as { seconds: number }).seconds) || 0;
    const nano = Number((ts as { nanoseconds?: number }).nanoseconds) || 0;
    return sec * 1000 + Math.floor(nano / 1e6);
  }
  return null;
}

function mergeAndSortMessages(
  olderMap: Map<string, Message>,
  latestMap: Map<string, Message>
): Message[] {
  const merged = new Map<string, Message>();

  olderMap.forEach((msg, id) => {
    merged.set(id, msg);
  });
  // Latest real-time window always wins for edits/reactions/metadata
  latestMap.forEach((msg, id) => {
    merged.set(id, msg);
  });

  return Array.from(merged.values()).sort((a, b) => {
    const timeDiff = getMessageTimeMillis(a) - getMessageTimeMillis(b);
    if (timeDiff !== 0) return timeDiff;
    return (a.id || '').localeCompare(b.id || '');
  });
}

export interface UseChannelMessagesResult {
  messages: Message[];
  hasMore: boolean;
  isLoadingOlder: boolean;
  isInitialLoading: boolean;
  loadOlderMessages: () => Promise<void>;
}

/**
 * Reverse cursor-based Firestore pagination for channel messages.
 *
 * - Subscribes in real time only to the latest `CHAT_PAGE_SIZE` messages.
 * - Fetches older history lazily in batches using `startAfter(oldestDocCursor)`.
 * - Deduplicates by message ID and sorts chronologically (oldest -> newest).
 */
export function useChannelMessages(
  roomId: string | null | undefined,
  channelId: string | null | undefined
): UseChannelMessagesResult {
  const [messages, setMessages] = useState<Message[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [isLoadingOlder, setIsLoadingOlder] = useState(false);
  const [isInitialLoading, setIsInitialLoading] = useState(true);

  const latestMapRef = useRef<Map<string, Message>>(new Map());
  const olderMapRef = useRef<Map<string, Message>>(new Map());
  const oldestCursorRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const hasInitialSnapshotRef = useRef(false);
  const isLoadingOlderRef = useRef(false);
  const hasMoreRef = useRef(false);
  const activeKeyRef = useRef<string>('');

  const updateHasMore = useCallback((next: boolean) => {
    hasMoreRef.current = next;
    setHasMore(next);
  }, []);

  useEffect(() => {
    const key = roomId && channelId ? `${roomId}::${channelId}` : '';
    activeKeyRef.current = key;

    // Reset all pagination state immediately on room/channel switch
    latestMapRef.current = new Map();
    olderMapRef.current = new Map();
    oldestCursorRef.current = null;
    hasInitialSnapshotRef.current = false;
    isLoadingOlderRef.current = false;
    hasMoreRef.current = false;

    setMessages([]);
    setHasMore(false);
    setIsLoadingOlder(false);

    if (!roomId || !channelId) {
      setIsInitialLoading(false);
      return;
    }

    setIsInitialLoading(true);
    const path = `rooms/${roomId}/channels/${channelId}/messages`;
    const latestQuery = query(
      collection(db, 'rooms', roomId, 'channels', channelId, 'messages'),
      orderBy('createdAt', 'desc'),
      limit(CHAT_PAGE_SIZE)
    );

    const unsubscribe = onSnapshot(
      latestQuery,
      (snapshot) => {
        if (activeKeyRef.current !== key) return;

        // Compute oldest timestamp currently inside the live window to distinguish
        // sliding-window evictions from actual message deletions.
        const oldestCurrentDoc =
          snapshot.docs.length > 0 ? snapshot.docs[snapshot.docs.length - 1] : null;
        const oldestCurrentMillis = oldestCurrentDoc
          ? getRawTimestampMillis(oldestCurrentDoc.data())
          : null;
        const windowIsFull = snapshot.docs.length === CHAT_PAGE_SIZE;

        if (!hasInitialSnapshotRef.current) {
          hasInitialSnapshotRef.current = true;
          oldestCursorRef.current = oldestCurrentDoc;
          updateHasMore(windowIsFull);

          const nextLatest = new Map<string, Message>();
          snapshot.docs.forEach((docSnap) => {
            nextLatest.set(docSnap.id, {
              id: docSnap.id,
              ...docSnap.data(),
            } as Message);
          });
          latestMapRef.current = nextLatest;
        } else {
          const latestMap = latestMapRef.current;
          const olderMap = olderMapRef.current;

          snapshot.docChanges().forEach((change) => {
            const docSnap = change.doc;
            const docData = docSnap.data();
            const msg = { id: docSnap.id, ...docData } as Message;

            if (change.type === 'added' || change.type === 'modified') {
              latestMap.set(docSnap.id, msg);
              if (olderMap.has(docSnap.id)) {
                olderMap.set(docSnap.id, msg);
              }
            } else if (change.type === 'removed') {
              const removedMillis = getRawTimestampMillis(docData);
              const slidPastWindow =
                windowIsFull &&
                oldestCurrentMillis !== null &&
                removedMillis !== null &&
                removedMillis <= oldestCurrentMillis;

              const previousMsg = latestMap.get(docSnap.id);
              latestMap.delete(docSnap.id);

              if (slidPastWindow && previousMsg) {
                // Keep displaced message seamlessly in olderMap so no gap appears
                olderMap.set(docSnap.id, previousMsg);
              } else {
                // Real deletion inside the active window
                olderMap.delete(docSnap.id);
              }
            }
          });
        }

        setMessages(mergeAndSortMessages(olderMapRef.current, latestMapRef.current));
        setIsInitialLoading(false);
      },
      (error) => {
        if (activeKeyRef.current !== key) return;
        setIsInitialLoading(false);
        try {
          handleFirebaseError(error, OperationType.LIST, path);
        } catch (err) {
          console.error('[useChannelMessages] Live listener error:', err);
        }
      }
    );

    return () => {
      unsubscribe();
    };
  }, [roomId, channelId, updateHasMore]);

  const loadOlderMessages = useCallback(async () => {
    if (
      !roomId ||
      !channelId ||
      isLoadingOlderRef.current ||
      !hasMoreRef.current ||
      !oldestCursorRef.current
    ) {
      return;
    }

    const requestKey = `${roomId}::${channelId}`;
    const cursor = oldestCursorRef.current;

    isLoadingOlderRef.current = true;
    setIsLoadingOlder(true);

    const path = `rooms/${roomId}/channels/${channelId}/messages`;

    try {
      const olderQuery = query(
        collection(db, 'rooms', roomId, 'channels', channelId, 'messages'),
        orderBy('createdAt', 'desc'),
        startAfter(cursor),
        limit(CHAT_PAGE_SIZE)
      );

      const snapshot = await getDocs(olderQuery);

      // Ignore stale responses if the user switched channels mid-fetch
      if (activeKeyRef.current !== requestKey) return;

      if (snapshot.empty) {
        updateHasMore(false);
        return;
      }

      const olderMap = olderMapRef.current;
      snapshot.docs.forEach((docSnap) => {
        if (!latestMapRef.current.has(docSnap.id)) {
          olderMap.set(docSnap.id, {
            id: docSnap.id,
            ...docSnap.data(),
          } as Message);
        }
      });

      oldestCursorRef.current = snapshot.docs[snapshot.docs.length - 1];
      updateHasMore(snapshot.docs.length === CHAT_PAGE_SIZE);

      setMessages(mergeAndSortMessages(olderMap, latestMapRef.current));
    } catch (error) {
      if (activeKeyRef.current !== requestKey) return;
      try {
        handleFirebaseError(error, OperationType.LIST, path);
      } catch (err) {
        console.error('[useChannelMessages] Failed to load older messages:', err);
      }
    } finally {
      if (activeKeyRef.current === requestKey) {
        isLoadingOlderRef.current = false;
        setIsLoadingOlder(false);
      }
    }
  }, [roomId, channelId, updateHasMore]);

  return {
    messages,
    hasMore,
    isLoadingOlder,
    isInitialLoading,
    loadOlderMessages,
  };
}
