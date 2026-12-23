/* 남해 한 판 서비스워커 — 네트워크 우선(항상 최신본), 오프라인일 때만 캐시 사용
   · Android Chrome '홈 화면에 앱처럼 추가'(beforeinstallprompt) 조건 충족용 최소 SW
   · 설치 즉시 skipWaiting + clients.claim 으로 옛 버전 고정 없음 */
var VERSION = 'hanpan-v1';
var CORE = ['./', './wedding.html', './manifest.json', './banner.png', './icon-180.png', './icon-192.png', './icon-512.png', './icon-192-maskable.png', './icon-512-maskable.png'];
var SCOPE = new URL('./', self.registration.scope).href;

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(VERSION).then(function (cache) {
      return Promise.all(CORE.map(function (url) {
        return cache.add(new Request(url, { cache: 'reload' })).catch(function () {});
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        if (k !== VERSION) return caches.delete(k);
        return null;
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;

  var url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return;       // 외부(카카오 SDK·pickle 등)는 건드리지 않음
  if (url.href.indexOf(SCOPE) !== 0) return;             // hanpan/ 범위 밖은 건드리지 않음
  if (url.pathname.slice(-6) === '/sw.js') return;       // SW 파일 자체는 항상 네트워크

  event.respondWith(
    fetch(req).then(function (res) {
      if (res && res.ok && res.type === 'basic') {
        var copy = res.clone();
        caches.open(VERSION).then(function (cache) {
          cache.put(req, copy).catch(function () {});
        }).catch(function () {});
      }
      return res;
    }).catch(function () {
      return caches.match(req, { ignoreSearch: true }).then(function (hit) {
        if (hit) return hit;
        if (req.mode === 'navigate') return caches.match('./').then(function (home) { return home || caches.match('./index.html'); });
        return new Response('', { status: 504, statusText: 'Offline' });
      });
    })
  );
});
