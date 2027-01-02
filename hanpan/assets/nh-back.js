/*!
 * 남해한판 — 상단 뒤로 버튼 통일 (nh-back.js) · 2026-12-30 v140 · 2027-01-01 v196 · 2027-01-02 v243(about → 소개)
 *   zoom-helper.js 를 쓰지 않는 페이지(parkgolf.html · privacy.html · about.html · board.html)에 붙인다.
 *   (공통 하단 도크가 있는 8개 페이지는 zoom-helper.js 안에 같은 규칙이 들어 있다)
 *   서브 페이지 맨 위 왼쪽 버튼 = '바로 앞 메뉴로 가기'
 *     · 같은 사이트 /hanpan/ 직전 페이지가 있으면 history.back() (그 페이지의 스크롤 복원 그대로 유지)
 *     · 버튼 글자는 직전 메뉴 이름으로: wedding → 우리동네 · tour → 관광 · eat → 맛집 · stay → 숙소 ·
 *       traffic → 교통 · life → 병원·생활 · news → 뉴스 · parkgolf → 파크골프 · privacy → 개인정보 ·
 *       about → 소개 · board → 취미 게시판 · index → 남해한판 · shop/bomulseom → 시금치 판매
 *     · 직접 들어왔으면 HTML 에 적힌 기본값(← 우리동네 소식 → wedding.html)을 그대로 따른다.
 *  2027-01-01 v196 (회장님 지시): 왼쪽 위 버튼이 '남해한판'으로 돌아가는 버튼이면
 *     이전 스크롤 위치로 내려가는 history.back() 대신 '🏠 남해한판 홈' 맨 위로 바로 간다.
 *     (버튼 href 가 허브 맨 위를 가리키거나, 직전 페이지가 허브 index 일 때 · 브라우저 뒤로가기는 그대로)
 */
(function () {
  'use strict';
  if (window.__nhBackUnify) return;
  window.__nhBackUnify = true;
  if (window.__nhZoomHelper) return;   /* zoom-helper.js 가 같은 버튼을 이미 처리한다 */
  var doc = document;
  var SEL = 'a.back-btn, a.back, a.home-back, a.back-home, a.btn-home, .top-nav a.btn-pill:first-child';
  var a = doc.querySelector(SEL);
  if (!a || (a.closest && a.closest('[data-nh-ui]'))) return;

  var hubRoot = '';
  try {
    var me = doc.currentScript;
    if (me && me.src) hubRoot = new URL(me.src, location.href).pathname.replace(/assets\/nh-back\.js(?:[?#].*)?$/, '');
  } catch (e) { hubRoot = ''; }
  if (!hubRoot || hubRoot.charAt(0) !== '/' || hubRoot.slice(-1) !== '/') hubRoot = (location.pathname || '').replace(/\/[^\/]*$/, '/');

  var refRel = null;
  try {
    if (doc.referrer) {
      var refURL = new URL(doc.referrer);
      if (refURL.origin === location.origin) {
        var refPath = refURL.pathname || '';
        if (refPath.indexOf(hubRoot) === 0) refRel = refPath.slice(hubRoot.length);
        else if (refPath + '/' === hubRoot) refRel = '';
        /* 같은 화면 새로고침은 직전 메뉴가 아니다 */
        if (refRel !== null && refURL.pathname === location.pathname && (refURL.search || '') === (location.search || '')) refRel = null;
      }
    }
  } catch (e) { refRel = null; }

  /* 2027-01-01 v196: 왼쪽 위 버튼이 '남해한판 홈'으로 가는 버튼이면 언제나 홈 맨 위로 */
  function isHubPath(p) { return p === hubRoot || p === hubRoot + 'index.html'; }
  var hrefHome = false;
  try {
    var hURL = new URL(a.getAttribute('href') || '', location.href);
    hrefHome = hURL.origin === location.origin && isHubPath(hURL.pathname);
  } catch (e) { hrefHome = false; }
  var refIsHub = refRel === '' || /^index\.html?$/i.test(String(refRel || ''));
  if (hrefHome || refIsHub) {
    a.textContent = '🏠 남해한판 홈';
    a.setAttribute('aria-label', '남해한판 홈 맨 위로 가기');
    a.setAttribute('href', hubRoot);
    a.setAttribute('data-nh-home', '1');
    doc.addEventListener('click', function (e) {
      if (e.defaultPrevented) return;
      if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      var t = e.target;
      var hit = t && t.closest ? t.closest(SEL) : null;
      if (hit !== a) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      try { sessionStorage.setItem('nh_dock_home', '1'); } catch (err) {}
      location.href = hubRoot;
    }, true);
    return;
  }

  function nameFor(r) {
    var k = String(r || '').replace(/index\.html?$/i, '').replace(/\/+$/, '');
    if (k === '') return '남해한판';
    switch (k) {
      case 'wedding.html': return '우리동네';
      case 'tour': return '관광';
      case 'eat': return '맛집';
      case 'stay': return '숙소';
      case 'traffic.html': return '교통';
      case 'life.html': return '병원·생활';
      case 'news.html': return '뉴스';
      case 'parkgolf.html': return '파크골프';
      case 'privacy.html': return '개인정보';
      case 'about.html': return '소개';
      case 'board.html': return '취미 게시판';
      case 'shop': case 'bomulseom': return '시금치 판매';
      default: return '';
    }
  }

  if (!(refRel !== null && window.history && window.history.length > 1)) return;

  var selfPath = (location.pathname || '').indexOf(hubRoot) === 0 ? (location.pathname || '').slice(hubRoot.length) : '';
  var selfKey = selfPath.replace(/index\.html?$/i, '').replace(/^\/+|\/+$/g, '');
  var nm = /^wedding\.html?$/i.test(selfKey) ? '이전 메뉴' : nameFor(refRel);
  if (nm) {
    a.textContent = '← ' + nm;
    a.setAttribute('aria-label', nm + ' 메뉴로 돌아가기');
  }

  /* 같은 사이트 직전 페이지로 — 페이지 자체의 nhSmartBackV114 가 두 번 실행되지 않게 즉시 멈춤 */
  doc.addEventListener('click', function (e) {
    if (e.defaultPrevented) return;
    if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    var t = e.target;
    var hit = t && t.closest ? t.closest(SEL) : null;
    if (hit !== a) return;
    var href = a.getAttribute('href') || '';
    if (href.charAt(0) === '#') return;
    e.preventDefault();
    e.stopImmediatePropagation();
    window.history.back();
  }, true);
})();
