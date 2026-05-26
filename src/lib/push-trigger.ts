import { db, auth } from "./firebase";
import { collection, getDocs, query, where } from "firebase/firestore";

interface PushPayload {
  title: string;
  body: string;
  url: string;
}

/**
 * Identify all unique pushTokens for user profiles under the given roomId (excluding the current user)
 * and trigger client-initiated FCM push notifications via the server endpoint.
 */
export async function triggerPushNotification(roomId: string, payload: PushPayload) {
  try {
    const currentUserUid = auth.currentUser?.uid;
    if (!currentUserUid) return;

    console.log(`[PushTrigger] Querying user push tokens in room: ${roomId}`);
    
    // Query users belonging to this room
    let usersQuery;
    if (roomId === 'global') {
      usersQuery = query(collection(db, 'users'));
    } else {
      usersQuery = query(collection(db, 'users'), where('roomId', '==', roomId));
    }
    
    const snap = await getDocs(usersQuery);
    const tokens: string[] = [];

    snap.docs.forEach((docSnap) => {
      // Exclude current user from receiving their own push notification
      if (docSnap.id === currentUserUid) return;
      
      const userData = docSnap.data() as any;
      if (userData.pushTokens && Array.isArray(userData.pushTokens)) {
        userData.pushTokens.forEach((t: unknown) => {
          if (typeof t === 'string' && t.trim().length > 0 && !tokens.includes(t)) {
            tokens.push(t);
          }
        });
      }
    });

    if (tokens.length === 0) {
      console.log('[PushTrigger] No active push tokens found for other room members.');
      return;
    }

    console.log(`[PushTrigger] Dispensing push notification to ${tokens.length} target tokens. Title: "${payload.title}"`);

    const res = await fetch('/api/messages/send-push', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        tokens,
        title: payload.title,
        body: payload.body,
        url: payload.url,
      }),
    });

    const data = await res.json();
    console.log('[PushTrigger] Push notifications trigger status:', data);
  } catch (err) {
    console.warn('[PushTrigger] Error registering client-side broadcast trigger:', err);
  }
}
