/*!
 * 남해한판 — 상단 뒤로 버튼 통일 (nh-back.js) · 2026-12-30 v140
 *   zoom-helper.js 를 쓰지 않는 페이지(parkgolf.html · privacy.html · board.html)에 붙인다.
 *   (공통 하단 도크가 있는 8개 페이지는 zoom-helper.js 안에 같은 규칙이 들어 있다)
 *   서브 페이지 맨 위 왼쪽 버튼 = '바로 앞 메뉴로 가기'
 *     · 같은 사이트 /hanpan/ 직전 페이지가 있으면 history.back() (그 페이지의 스크롤 복원 그대로 유지)
 *     · 버튼 글자는 직전 메뉴 이름으로: wedding → 우리동네 · tour → 관광 · eat → 맛집 · stay → 숙소 ·
 *       traffic → 교통 · life → 병원·생활 · news → 뉴스 · parkgolf → 파크골프 · privacy → 개인정보 ·
 *       board → 취미 게시판 · index → 남해한판 · shop/bomulseom → 시금치 판매
 *     · 직접 들어왔으면 HTML 에 적힌 기본값(← 우리동네 소식 → wedding.html)을 그대로 따른다.
 */
(function () {
  'use strict';
  if (window.__nhBackUnify) return;
  window.__nhBackUnify = true;
  var doc = document;
  var SEL = 'a.back-btn, a.back, a.home-back, a.back-home, a.btn-home, .top-nav a.btn-pill:first-child';
  var a = doc.querySelector(SEL);
  if (!a || (a.closest && a.closest('[data-nh-ui]'))) return;

  var hubRoot = '';
  try {
    var me = doc.currentScript;
    if (me && me.src) hubRoot = new URL(me.src, location.href).pathname.replace(/assets\/nh-back\.js(?:\?.*)?$/, '');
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
