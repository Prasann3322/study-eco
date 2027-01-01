import { Capacitor } from '@capacitor/core';

const TIMER_NOTIFICATION_ID = 41001;
const TIMER_CHANNEL = 'studyeco_timer_v2';
let pending = Promise.resolve();

// Serialize schedule/cancel so quick pause/resume/reset cannot leave an old alarm queued.
export function syncNativeTimerNotification(endAt: number | null, muted = false): Promise<void> {
  if (Capacitor.getPlatform() !== 'android' || !Capacitor.isPluginAvailable('LocalNotifications')) {
    return Promise.resolve();
  }
  pending = pending.catch(() => {}).then(async () => {
    const { LocalNotifications } = await import('@capacitor/local-notifications');
    if (endAt !== null && endAt <= Date.now()) return;
    await LocalNotifications.cancel({ notifications: [{ id: TIMER_NOTIFICATION_ID }] });
    if (endAt === null) return;
    if ((await LocalNotifications.checkPermissions()).display !== 'granted') return;
    const channelId = muted ? TIMER_CHANNEL + '_silent' : TIMER_CHANNEL;
    await LocalNotifications.createChannel({
      id: channelId,
      name: muted ? 'Study timer (silent)' : 'Study timer',
      importance: muted ? 2 : 4,
      visibility: 0,
      vibration: !muted,
    }).catch(error => console.warn('[Timer notification] Channel unavailable:', error));
    const exact = (await LocalNotifications.checkExactNotificationSetting()).exact_alarm === 'granted';
    if (endAt <= Date.now()) return;
    await LocalNotifications.schedule({ notifications: [{
      id: TIMER_NOTIFICATION_ID,
      title: 'Study session complete',
      body: 'Time is up! Open Study Eco to review your session.',
      channelId,
      isExactNotification: exact,
      schedule: { at: new Date(endAt), allowWhileIdle: true },
    }] });
  }).catch(error => console.warn('[Timer notification] Scheduling failed:', error));
  return pending;
}
