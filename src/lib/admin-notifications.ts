import { doc, setDoc, serverTimestamp, Timestamp } from 'firebase/firestore';
import { db } from './firebase';

export interface AdminNotification {
  id: string;
  type: 'new_user';
  userId: string;
  displayName: string;
  email: string;
  photoURL?: string;
  role: 'user' | 'admin';
  roomId: string;
  message: string;
  read: boolean;
  createdAt: Timestamp | null;
}

interface NewUserNotificationParams {
  roomId: string;
  userId: string;
  displayName: string;
  email: string | null | undefined;
  photoURL?: string | null;
  role: 'user' | 'admin';
}

const MAX_DISPLAY_NAME = 120;
const MAX_EMAIL = 200;
const MAX_PHOTO_URL = 500;
const MAX_ROOM_ID = 128;
const MAX_MESSAGE = 300;

/**
 * Records a deterministic new-user join alert in the room's adminNotifications subcollection.
 * Uses `new_user_${userId}` so each user can trigger at most one active alert per room.
 * Errors are logged and swallowed so notification writes never block account creation.
 */
export async function createNewUserRoomNotification({
  roomId,
  userId,
  displayName,
  email,
  photoURL,
  role,
}: NewUserNotificationParams): Promise<void> {
  const safeRoomId = roomId.trim().slice(0, MAX_ROOM_ID);
  if (!safeRoomId || !userId) return;

  const safeName = (displayName.trim() || 'New member').slice(0, MAX_DISPLAY_NAME);
  const safeEmail = (email || '').trim().slice(0, MAX_EMAIL);
  const safeMessage = `${safeName} joined your room (${safeRoomId}).`.slice(0, MAX_MESSAGE);
  const safePhoto = typeof photoURL === 'string' && photoURL.trim().length > 0 && photoURL.length <= MAX_PHOTO_URL
    ? photoURL.trim()
    : undefined;

  const notificationId = `new_user_${userId}`;
  const notifRef = doc(db, 'rooms', safeRoomId, 'adminNotifications', notificationId);

  const payload: Record<string, unknown> = {
    type: 'new_user',
    userId,
    displayName: safeName,
    email: safeEmail,
    role,
    roomId: safeRoomId,
    message: safeMessage,
    read: false,
    createdAt: serverTimestamp(),
  };

  if (safePhoto) {
    payload.photoURL = safePhoto;
  }

  try {
    await setDoc(notifRef, payload);
  } catch (err) {
    console.warn('[AdminNotifications] Failed to record new user notification:', err);
  }
}
