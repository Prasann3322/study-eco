import { Capacitor } from '@capacitor/core';
import { syncNativeTimerNotification } from './native-timer-notifications';
import { auth, db } from './firebase';
import { doc, updateDoc, arrayRemove } from 'firebase/firestore';

async function withTimeout<T>(
  task: Promise<T>,
  timeoutMs = 4000
): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;

  try {
    return await Promise.race([
      task,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error('Cleanup timed out')),
          timeoutMs
        );
      })
    ]);
  } finally {
    clearTimeout(timer!);
  }
}

export async function signOutStudyEco() {
  const user = auth.currentUser;

  if (user && Capacitor.isNativePlatform()) {
    await withTimeout(syncNativeTimerNotification(null)).catch(console.warn);
    const storageKey = `studyeco_push_token_${user.uid}`;

    try {
      const token = localStorage.getItem(storageKey);

      if (token) {
        await withTimeout(
          updateDoc(
            doc(db, 'users', user.uid, 'private', 'push'),
            {
              tokens: arrayRemove(token)
            }
          )
        );

        localStorage.removeItem(storageKey);
      }
    } catch (error) {
      console.warn('Push token cleanup failed:', error);
    }

    try {
      if (Capacitor.isPluginAvailable('PushNotifications')) {
        const { PushNotifications } =
          await import('@capacitor/push-notifications');

        await withTimeout(PushNotifications.unregister());
      }
    } catch (error) {
      console.warn('Native push unregister failed:', error);
    }
  }

  await auth.signOut();
}