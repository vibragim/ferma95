/* Служба офлайн-работы «Ферма Откорма 95».
 * Хранит файлы приложения на телефоне, чтобы оно открывалось без интернета.
 * Данные фермы здесь НЕ хранятся — они в памяти браузера (localStorage/IndexedDB) и сюда не попадают.
 *
 * ВАЖНО: при каждом выпуске новой версии index.html увеличьте VERSION —
 * так телефон узнает об обновлении и предложит «Обновить». */
'use strict';
const VERSION = '1.1.0';
const CACHE = 'ferma95-' + VERSION;
const ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png'
];

self.addEventListener('install', event => {
  // cache: 'reload' — берём свежие файлы с сервера, а не из HTTP-кэша
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS.map(url => new Request(url, { cache: 'reload' })))));
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('ferma95-') && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Новая версия включается только по нажатию «Обновить» в приложении
self.addEventListener('message', event => {
  if (event.data === 'skipWaiting') self.skipWaiting();
});

// Сначала из памяти телефона (быстро и без интернета), затем из сети
self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then(hit => {
      if (hit) return hit;
      return fetch(req).catch(() => (req.mode === 'navigate' ? caches.match('./index.html') : Response.error()));
    })
  );
});
