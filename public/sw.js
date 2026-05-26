// Service Worker for Study Eco background/foreground native notifications
self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

// Listen to background push events
self.addEventListener('push', (event) => {
  console.log('[ServiceWorker] Push event received:', event);
  
  let title = 'Study Eco';
  let body = 'New notification received';
  let data = { url: '/' };
  let icon = '/vite.svg';

  if (event.data) {
    try {
      const payload = event.data.json();
      console.log('[ServiceWorker] Push payload:', payload);
      
      // APNS/FCM structure parsing fallback
      const notif = payload.notification || {};
      title = notif.title || title;
      body = notif.body || body;
      
      const payloadData = payload.data || {};
      data = { ...data, ...payloadData };
      if (notif.icon) {
        icon = notif.icon;
      }
    } catch (e) {
      body = event.data.text() || body;
    }
  }

  const options = {
    body: body,
    icon: icon,
    badge: icon,
    vibrate: [100, 50, 100],
    data: data
  };

  event.waitUntil(
    self.registration.showNotification(title, options)
  );
});

// Listen to messages from active/blurred tabs to show system level notification popup
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SHOW_NOTIFICATION') {
    const { title, body, icon, tag, url } = event.data;
    console.log('[ServiceWorker] Local notification postMessage received:', title, body);
    
    event.waitUntil(
      self.registration.showNotification(title, {
        body: body,
        icon: icon || '/vite.svg',
        badge: icon || '/vite.svg',
        tag: tag,
        data: { url: url || '/' }
      })
    );
  }
});

// Deep link and focus window on click
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const rawUrl = event.notification.data?.url || '/';
  
  // Resolve relative urls to absolute to ensure proper match
  const targetUrl = new URL(rawUrl, self.location.origin).href;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      // Look for an existing open window under the origin
      for (let i = 0; i < windowClients.length; i++) {
        const client = windowClients[i];
        if (client.url === targetUrl && 'focus' in client) {
          return client.focus();
        }
      }
      
      // If none perfectly match but we have an open tab, navigate that tab
      for (let i = 0; i < windowClients.length; i++) {
        const client = windowClients[i];
        if ('focus' in client && 'navigate' in client) {
          client.focus();
          return client.navigate(rawUrl);
        }
      }

      // If no tabs are open, open a new window
      if (self.clients.openWindow) {
        return self.clients.openWindow(rawUrl);
      }
    })
  );
});
