// THROWAWAY TEST CODE for R01. Keeps one complete release on the device.
const PRE = 'r01 ' + self.registration.scope + ' rel-';
const NAME = PRE + '3', FILES = ['./', 'index.html', 'app.js', 'core.js', 'store.js', 'phone.js', 'drill.js', 'style.css', 'manifest.webmanifest'];
self.addEventListener('install', e => e.waitUntil((async () => { try { await (await caches.open(NAME)).addAll(FILES.map(f => new Request(f, { cache: 'reload' }))); } catch (x) { await caches.delete(NAME); throw x; } })()));
self.addEventListener('activate', e => e.waitUntil((async () => { for (const k of await caches.keys()) if (k.startsWith(PRE) && k !== NAME) await caches.delete(k); await clients.claim(); })()));
self.addEventListener('message', e => { if (e.data === 'use') self.skipWaiting(); });
self.addEventListener('fetch', e => { if (e.request.method === 'GET') e.respondWith((async () => await (await caches.open(NAME)).match(e.request, { ignoreSearch: true }) ?? fetch(e.request))()); });
