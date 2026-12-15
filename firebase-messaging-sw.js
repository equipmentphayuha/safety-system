importScripts('https://www.gstatic.com/firebasejs/10.7.1/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.7.1/firebase-messaging-compat.js');

firebase.initializeApp({
  apiKey: "AIzaSyD8jN6pkCyEkiUDyMCc73Nz_jj-kkJG2IY",
  authDomain: "safety-system-76b42.firebaseapp.com",
  projectId: "safety-system-76b42",
  storageBucket: "safety-system-76b42.firebasestorage.app",
  messagingSenderId: "816638612669",
  appId: "1:816638612669:web:e12ee92bce7cb27e1b93d4"
});

const messaging = firebase.messaging();

// รับการแจ้งเตือนเบื้องหลัง (ทำงานแม้ปัดปิดแอปทิ้งไปแล้ว)
messaging.onBackgroundMessage((payload) => {
  const title = payload.notification?.title || '🚨 แจ้งซ่อมอุปกรณ์ความปลอดภัยใหม่';
  const options = {
    body: payload.notification?.body || 'มีรายการแจ้งชำรุดเข้ามาใหม่ กรุณาตรวจสอบ',
    icon: 'moph_192.png',
    badge: 'moph_192.png',
    image: payload.notification?.image || undefined,
    vibrate: [300, 100, 300],
    data: { url: payload.data?.url || 'https://equipmentphayuha.github.io/safety-system/' }
  };

  self.registration.showNotification(title, options);
});

// เมื่อแตะที่แถบแจ้งเตือนบนมือถือ ให้เปิดเข้าหน้าเว็บแอปทันที
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (client.url.includes('safety-system') && 'focus' in client) {
          return client.focus();
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(event.notification.data.url);
      }
    })
  );
});
