/* sw.js — service worker: membuat halaman Input Defect bisa dibuka saat internet putus.
   * File aplikasi (HTML/CSS/JS): network-first (4 dtk), jatuh ke salinan tersimpan bila offline/lambat.
   * Pustaka CDN (Supabase, pembaca barcode): disimpan saat online pertama, lalu dipakai dari cache.
   * Permintaan ke Supabase (data/login) TIDAK pernah disimpan di sini.
   Naikkan VERSION bila daftar SHELL berubah. */
const VERSION = 'qc-defect-v2';
const SHELL = ['./', 'index.html', 'menu.html', 'input-defect.html', 'manifest.webmanifest',
  'css/theme.css', 'css/mode.css', 'css/js/theme.js', 'css/js/config.js', 'css/js/common.js', 'css/js/offline.js', 'css/js/defect.js',
  'assets/logo.png', 'assets/icon-192.png', 'assets/icon-512.png'];
const CDN = ['https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2',
  'https://cdn.jsdelivr.net/npm/html5-qrcode@2.3.8/html5-qrcode.min.js'];

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(VERSION);
    await Promise.all(SHELL.map(u => c.add(u).catch(() => {})));
    await Promise.all(CDN.map(u => c.add(new Request(u, { mode: 'no-cors' })).catch(() => {})));
    self.skipWaiting();
  })());
});
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const ks = await caches.keys();
    await Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

const withTimeout = (p, ms) => new Promise((res, rej) => { const t = setTimeout(() => rej(new Error('timeout')), ms); p.then(v => { clearTimeout(t); res(v); }, e => { clearTimeout(t); rej(e); }); });

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (/supabase\.co$/.test(url.hostname)) return;                    // data & login: langsung ke jaringan

  if (url.origin === location.origin) {                              // file aplikasi
    e.respondWith((async () => {
      const c = await caches.open(VERSION);
      try {
        const res = await withTimeout(fetch(req), 4000);
        if (res && res.ok) c.put(req, res.clone());
        return res;
      } catch (err) {
        const hit = await c.match(req, { ignoreSearch: true });
        if (hit) return hit;
        if (req.mode === 'navigate') return (await c.match('input-defect.html')) || (await c.match('index.html')) || Response.error();
        return Response.error();
      }
    })());
    return;
  }
  if (CDN.some(u => req.url === u) || /cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com/.test(url.hostname)) {   // pustaka: cache dulu
    e.respondWith((async () => {
      const c = await caches.open(VERSION);
      const hit = await c.match(req);
      if (hit) return hit;
      try { const res = await fetch(req); if (res && (res.ok || res.type === 'opaque')) c.put(req, res.clone()); return res; }
      catch (err) { return Response.error(); }
    })());
  }
});
