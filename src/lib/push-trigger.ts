import { getApiUrl, fetchWithTimeout, safeReadJson } from './api';

type PushEvent =
  | {
      type: 'message';
      channelId: string;
      messageId: string;
    }
  | {
      type: 'announcement';
      announcementId: string;
    };

export async function triggerPushNotification(
  roomId: string,
  event: PushEvent
) {
  try {
    const response = await fetchWithTimeout(
      getApiUrl('/api/messages/send-push'),
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          roomId,
          ...event
        })
      },
      90000
    );

    const data = await safeReadJson(response);

    if (!response.ok || data?.success === false) {
      console.warn('Push notification failed:', data);
    }
  } catch (error) {
    console.warn('Push notification request failed:', error);
  }
}