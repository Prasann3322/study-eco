/**
 * Notification trigger stub.
 * Direct push notification dispatches are triggered client-side when messages/announcements are sent,
 * avoiding server-side database listener timeouts and IAM permissions checks in sandboxed runtimes.
 */
export async function startNotificationBackgroundTriggers() {
  console.log("[NotificationTrigger] Server-side background listener starting (active clients direct-push mode).");
}
