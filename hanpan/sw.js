/* 남해한판 서비스워커 — 네트워크 우선(항상 최신본), 오프라인일 때만 캐시 사용
   · Android Chrome '홈 화면에 앱처럼 추가'(beforeinstallprompt) 조건 충족용 최소 SW
   · 설치 즉시 skipWaiting + clients.claim 으로 옛 버전 고정 없음 */
var VERSION = 'hanpan-v243';
var CORE = ['./', './assets/namhae-m-logo.png', './cctv.html', './wedding.html', './life.html', './privacy.html', './about.html', './shops.html', './support.html', './manifest.json', './banner.png', './icon-180.png', './icon-192.png', './icon-512.png', './icon-192-maskable.png', './icon-512-maskable.png', './css/global-search.css?v=241', './js/global-search.js?v=241', './data/search_index.json?v=241', './data/gov_grants.json'];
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

  /* 보물초 시세 JSON · 남해·농사 뉴스 JSON · 생활정보(병원·약국/쓰레기) JSON · 정부·지자체 공모사업 JSON(v184) 은 캐시를 건너뛰고 항상 네트워크에서 최신값을 받는다 (network-first · 실패 시에만 캐시) */
  if (/\/data\/(bomulcho_price|news_links|life_data|search_index|gov_grants)\.json$/.test(url.pathname)) {
    event.respondWith(
      fetch(new Request(req, { cache: 'no-store' })).then(function (res) {
        if (res && res.ok && res.type === 'basic') {
          var copy = res.clone();
          caches.open(VERSION).then(function (cache) {
            cache.put(req, copy).catch(function () {});
          }).catch(function () {});
        }
        return res;
      }).catch(function () {
        return caches.match(req, { ignoreSearch: true }).then(function (hit) {
          return hit || new Response('', { status: 504, statusText: 'Offline' });
        });
      })
    );
    return;
  }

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
