/* A-MATH — ตัวช่วยให้ติดตั้งเป็นแอปและเปิดได้ตอนไม่มีอินเทอร์เน็ต (เล่นกับบอท)
   ไฟล์ของเกม: ดึงจากเน็ตก่อนเสมอ (อัปเดตทันทีเมื่อแก้ไฟล์บน GitHub) ถ้าไม่มีเน็ตจึงใช้ที่เก็บไว้ในเครื่อง
   ฟอนต์และ Firebase SDK: ใช้ที่เก็บไว้ก่อน (เวอร์ชันคงที่ ไม่เปลี่ยน) */
var CACHE = 'amath-v2';
var CORE = ['./', './index.html', './amath.css', './amath-app.js', './amath-rules.js', './amath-bot.js', './amath-bot-worker.js', './amath-tour.js', './amath-3d.js',
  './firebase-config.js', './manifest.webmanifest', './icon-192.png', './icon-512.png', './apple-touch-icon.png', './favicon-64.png'];
var CDN = ['https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js', 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth-compat.js',
  'https://www.gstatic.com/firebasejs/10.12.2/firebase-database-compat.js'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) {
    return Promise.all(CORE.concat(CDN).map(function (u) { return c.add(u).catch(function () { }); }));
  }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    /* ลบเฉพาะที่เก็บรุ่นเก่าของ A-MATH เท่านั้น ไม่ยุ่งกับเกมอื่นที่อยู่บนเว็บไซต์เดียวกัน (github.io เดียวกัน) */
    return Promise.all(ks.filter(function (k) { return k.indexOf('amath-') === 0 && k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
function cdn(url) {
  return url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com' || (url.hostname === 'www.gstatic.com' && url.pathname.indexOf('/firebasejs/') === 0);
}
self.addEventListener('fetch', function (e) {
  var req = e.request; if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin === self.location.origin) {
    e.respondWith(fetch(req).then(function (res) {
      if (res && res.ok) { var copy = res.clone(); caches.open(CACHE).then(function (c) { c.put(req, copy); }); }
      return res;
    }).catch(function () {
      return caches.match(req, { ignoreSearch: true }).then(function (r) {
        return r || (req.mode === 'navigate' ? caches.match('./index.html') : Response.error());
      });
    }));
    return;
  }
  if (cdn(url)) {
    e.respondWith(caches.match(req).then(function (r) {
      return r || fetch(req).then(function (res) {
        if (res && (res.ok || res.type === 'opaque')) { var copy = res.clone(); caches.open(CACHE).then(function (c) { c.put(req, copy); }); }
        return res;
      });
    }));
  }
  /* อย่างอื่น (ฐานข้อมูล/การเข้าสู่ระบบของ Firebase) ส่งตรงถึงเน็ต ไม่เก็บ */
});
