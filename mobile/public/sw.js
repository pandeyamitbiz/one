// Minimal service worker so the browser offers "Install app". One needs its local server for data, so nothing is cached.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))
self.addEventListener('fetch', () => {})
