/*!
 * 남해한판 — 읽기 도우미 (zoom-helper.js)
 *  0) 공통 하단 내비(홈·우리동네·관광·맛집·숙소 5탭) + 오른쪽 '🔍 크게' 슬롯을 모든 페이지에 붙인다 (2026-12-28 · 2026-12-30 v133: 교통 → 우리동네 진입)
 *  1) 🔍 크게 버튼: 페이지 글자 1.45배 확대 ↔ 원래 크기 (localStorage 'nh_font_large' 로 유지)
 *  2) 한 손가락 260ms 꾹 누르기: 손가락 아래 '카드·탭·항목 전체'를 크게 보여 주는 돋보기 창 (#nh-lens)
 *     — 줄바꿈·항목을 살린 선명한 DOM 글자로 최대 900자까지 한꺼번에, 창(60vh)에 맞게 글자 크기를 자동 조절 (기본 26px·최소 17px)
 *  3) 2026-12-30 v140: 서브 페이지 맨 위 왼쪽 뒤로 버튼을 '바로 앞 메뉴로 가기'로 통일
 *     — 직전 /hanpan/ 페이지가 있으면 history.back() 으로 그 화면(스크롤 위치 포함)으로 돌아가고,
 *       버튼 글자도 '← 관광' · '← 맛집' · '← 우리동네' · '← 교통' … 직전 메뉴 이름으로 바꾼다.
 *       직접 들어왔으면 HTML 에 적힌 기본값(← 우리동네 소식 → wedding.html)을 그대로 둔다.
 *     — 2027-01-01 v196 (회장님 지시): 왼쪽 위 버튼이 '남해한판'으로 돌아가는 버튼이면
 *       이전 스크롤 위치로 내려가는 history.back() 대신 '🏠 남해한판 홈' 맨 위로 바로 간다.
 *       (버튼 href 가 허브 맨 위를 가리키거나, 직전 페이지가 허브 index 일 때)
 * 공용 대상: hanpan/index.html · hanpan/tour/ · hanpan/eat/ · hanpan/stay/ · hanpan/traffic.html · hanpan/wedding.html · hanpan/shop/ · hanpan/bomulseom/
 */
(function () {
  'use strict';
  if (window.__nhZoomHelper) return;
  window.__nhZoomHelper = true;

  var doc = document;
  var root = doc.documentElement;
  var KEY = 'nh_font_large';   // localStorage 키
  var SCALE = 1.45;            // '크게' 배율 (글자 크기 × 1.28 — 390·360px 가로 넘침 0 확인)
  var HOLD_MS = 260;           // 꾹 누름 판정 시간
  var MOVE_TOL = 10;           // 이 이상 움직이면 스크롤로 보고 꾹 누름 취소
  var MAX_CHARS = 900;         // 돋보기로 읽을 '영역 전체' 텍스트 최대 길이
  var SHORT_MAX = 14;          // 이 이하 길이의 짧은 줄은 ' · ' 로 이어 붙여 세로 낭비를 줄임
  var MERGED_MAX = 26;         // 이어 붙인 줄의 최대 길이
  var FONT_MAX = 28;           // 돋보기 글자 최대 크기(px) — 2026-12-25 회장님 '돋보기 선택 시 폰트 좀 더 크게'
  var FONT_MIN = 18;           // 창에 맞추는 최소 크기(px) — 항상 큼직하고 선명하게
  var FONT_LH = 1.44;

  var largeOn = false;

  /* ───────────────────────── 스타일 ───────────────────────── */
  var CSS = [
    /* 공통 하단 내비(홈·우리동네·관광·맛집·숙소) + 오른쪽 '크게' 슬롯 — 2026-12-28 UX TOP5 · 2026-12-30 v133 군민 진입(우리동네) 추가 */
    '#nh-gnav{position:fixed;left:0;right:0;bottom:0;z-index:46;display:flex;align-items:stretch;background:var(--tabbar-bg,var(--card,#FFFFFF));border-top:1px solid var(--line,#C9D6DF);padding-bottom:env(safe-area-inset-bottom);-webkit-backdrop-filter:blur(12px);backdrop-filter:blur(12px);box-shadow:0 -2px 12px rgba(0,0,0,.10)}',
    '.nh-gnav-a{flex:1 1 0;min-width:0;min-height:56px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;padding:5px 2px 4px;border-top:3px solid transparent;color:var(--muted,#5B6B76);font:800 12px/1.15 Pretendard,-apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo","Malgun Gothic",sans-serif;letter-spacing:-.03em;text-decoration:none;-webkit-tap-highlight-color:transparent;touch-action:manipulation}',
    '.nh-gnav-a svg{width:22px;height:22px;flex:none;fill:none;stroke:currentColor;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round}',
    '.nh-gnav-a span{max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.nh-gnav-a.on{color:var(--brand,var(--accent,#0A5E9E));border-top-color:var(--brand,var(--accent,#0A5E9E));font-weight:900}',
    '.nh-gnav-a.on svg{stroke-width:2.3}',
    '.nh-gnav-a:focus-visible{outline:3px solid var(--brand,var(--accent,#0A5E9E));outline-offset:-3px}',
    '@media (prefers-color-scheme: dark){.nh-gnav-a{color:var(--sub,var(--muted,#CBD5E1))}}',
    'html[data-theme="dark"] .nh-gnav-a:not(.on){color:var(--sub,var(--muted,#CBD5E1))}',
    '#nh-zoom-btn{flex:0 0 62px;width:62px;min-width:62px;min-height:56px;margin:0;padding:5px 2px 4px;border:0;border-left:1px solid var(--line,#C9D6DF);border-radius:0;background:transparent;color:var(--nh-zoom-ink,var(--brand,var(--accent,#0A5E9E)));font:800 12px/1.15 Pretendard,-apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo","Malgun Gothic",sans-serif;letter-spacing:-.03em;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;box-shadow:none;cursor:pointer;-webkit-tap-highlight-color:transparent;touch-action:manipulation;-webkit-user-select:none;user-select:none;white-space:nowrap}',
    '#nh-zoom-btn .nh-zb-ic{font-size:19px;line-height:1;font-weight:900}',
    '#nh-zoom-btn[aria-pressed="true"]{background:#FFE14D;color:#1B1B1B}',
    '#nh-zoom-btn:focus-visible{outline:3px solid var(--brand,var(--accent,#0A5E9E));outline-offset:-3px}',
    'html.nh-large .nh-gnav-a,html.nh-large #nh-zoom-btn{font-size:14px}',
    'html.nh-large .nh-gnav-a svg{width:24px;height:24px}',
    'body{padding-bottom:var(--nh-bottom-pad,96px)}','html{scroll-padding-top:16px}','#toTop,.to-top,.top-btn,.btn-top{bottom:calc(84px + env(safe-area-inset-bottom))!important;z-index:47!important}',
    'html.nh-has-gnav body{padding-bottom:calc(57px + 28px + env(safe-area-inset-bottom))}',
    'html.nh-has-gnav.nh-has-tabbar body{padding-bottom:calc(57px + 60px + 26px + env(safe-area-inset-bottom))}',
    'html.nh-has-tabbar .app{padding-bottom:0}',
    'html.nh-has-gnav .tabbar{bottom:calc(57px + env(safe-area-inset-bottom));padding-bottom:0}',
    'html.nh-has-gnav .toast{bottom:calc(86px + 57px + env(safe-area-inset-bottom))}',
    'html.nh-large .tabbar .tab-btn{min-width:0}',
    'html.nh-large .tabbar .tab-btn>span:not(.tab-badge){max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:15px !important}',
    'html.nh-large body :where(h1,h2,h3,h4,h5,h6,p,li,dd,dt,td,th,span,a,button,strong,em,b,small,figcaption,label,summary){overflow-wrap:anywhere}',
    '#nh-lens{position:fixed;z-index:2147483000;left:8px;top:8px;width:min(94vw,440px);max-height:68vh;box-sizing:border-box;margin:0;padding:8px 15px 12px;border-radius:18px;border:4px solid var(--brand,var(--accent,#0A5E9E));background:var(--card,#FFFFFF);color:var(--ink,#111111);box-shadow:0 12px 34px rgba(0,0,0,.45),0 0 0 2px rgba(255,255,255,.35);overflow:hidden;pointer-events:none;display:none;text-align:left}',
    '#nh-lens.on{display:block}',
    '#nh-lens-hint{display:block;margin:0 0 4px;padding:0 0 4px;border-bottom:1.5px solid currentColor;font-family:Pretendard,-apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo","Malgun Gothic",sans-serif;font-size:11.5px;line-height:1.2;font-weight:700;letter-spacing:-.01em;opacity:.66;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '#nh-lens-text{margin:0;font-family:Pretendard,-apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo","Malgun Gothic",sans-serif;font-size:28px;line-height:1.44;font-weight:800;letter-spacing:-.01em;word-break:break-word;overflow-wrap:anywhere;white-space:pre-line;color:inherit}',
    'html.nh-lensing,html.nh-lensing *{-webkit-user-select:none !important;user-select:none !important;-webkit-touch-callout:none !important}'
  ].join('\n');

  var styleEl = doc.createElement('style');
  styleEl.id = 'nh-zoom-style';
  styleEl.textContent = CSS;
  (doc.head || root).appendChild(styleEl);

  /* ───────────────────────── 공통 하단 내비 + 🔍 크게 버튼 ───────────────────────── */
  /* 2026-12-28: 하단 도크 링크는 '이 스크립트(hanpan/assets/zoom-helper.js)의 위치'를 기준으로
     현재 페이지 깊이만큼 올라간 상대 경로를 만든다. 이전에는 /(tour|eat|stay)/ 만 상위 폴더로 보고
     나머지는 './' 로 두어, hanpan/shop/ · hanpan/bomulseom/ 에서 ./tour/ → /hanpan/shop/tour/ 404 가 났다. */
  var path = location.pathname || '';
  var me = doc.currentScript;
  var hubRoot = '';
  try {
    if (me && me.src) hubRoot = new URL(me.src, location.href).pathname.replace(/assets\/zoom-helper\.js(?:\?.*)?$/, '');
  } catch (e) { hubRoot = ''; }
  if (!hubRoot || hubRoot.charAt(0) !== '/' || hubRoot.slice(-1) !== '/') {
    hubRoot = path.replace(/\/(?:tour|eat|stay|shop|bomulseom)(?:\/index\.html)?\/?$/i, '/').replace(/\/[^\/]*$/, '/');
  }
  var rel = path.indexOf(hubRoot) === 0 ? path.slice(hubRoot.length) : '';
  var depth = rel ? rel.split('/').filter(function (s) { return s; }).length : 0;
  if (/\/[^\/]+\.[^\/]+$/.test(path)) depth -= 1;   /* 파일명(index.html 등)은 깊이에 넣지 않음 */
  if (depth < 0) depth = 0;
  var base = '';
  for (var di = 0; di < depth; di++) base += '../';
  if (!base) base = './';
  var seg = rel.match(/^(tour|eat|stay|shop|bomulseom)(?:\/|$)/i);
  var activeKey = seg
    ? (['tour', 'eat', 'stay'].indexOf(seg[1].toLowerCase()) >= 0 ? seg[1].toLowerCase() : '')
    : (/^traffic\.html?$/.test(rel) ? 'traffic'
      : (/^wedding\.html?$/.test(rel) ? 'local'
        : ((rel === '' || /^index\.html?$/.test(rel)) ? 'home' : '')));
  /* 2026-12-30 v133 회장님 지시(1단계 · 군민 진입 축): 하단 도크 6슬롯 = 홈 · 우리동네(wedding.html) · 관광 · 맛집 · 숙소 · 크게
     교통 시간표는 메인 상단 '교통 시간표 바로가기' 카드와 오늘 남해 요약 바에서 그대로 연결된다. */
  var NAV = [
    { key: 'home', label: '홈', href: base, icon: '<path d="M3 11.2 12 4l9 7.2"/><path d="M5.4 10.2V20h13.2v-9.8"/><path d="M10 20v-5.2h4V20"/>' },
    { key: 'local', label: '우리동네', href: base + 'wedding.html', icon: '<path d="M4 5.5h13.5v13.2H5.8A1.8 1.8 0 0 1 4 16.9z"/><path d="M17.5 9.2H20v8a1.5 1.5 0 0 1-1.5 1.5"/><path d="M7.4 9.2h6.8"/><path d="M7.4 12.4h6.8"/><path d="M7.4 15.6h4.2"/>' },
    { key: 'tour', label: '관광', href: base + 'tour/', icon: '<path d="M12 21s7-6.1 7-12a7 7 0 1 0-14 0c0 5.9 7 12 7 12z"/><circle cx="12" cy="9" r="2.4"/>' },
    { key: 'eat', label: '맛집', href: base + 'eat/', icon: '<path d="M7 3v6a2.2 2.2 0 0 0 4.4 0V3"/><path d="M9.2 11.2V21"/><path d="M16.4 3c2 2.6 3 5.6 3 9h-3v9"/>' },
    { key: 'stay', label: '숙소', href: base + 'stay/', icon: '<path d="M3 18V7"/><path d="M3 14h18v4"/><path d="M21 18v-4a3 3 0 0 0-3-3h-7v3"/><circle cx="7" cy="11" r="1.6"/>' }
  ];

  /* 2026-12-28 회장님 지시: 판매 페이지(shop·bomulseom)의 하단 도크는 새 창(새 탭)으로 열어
     고객이 시금치 무게·수량을 고르던 판매 페이지와 주문 상태가 그대로 남게 한다.
     허브 페이지끼리의 이동은 기존처럼 같은 창에서 연다. */
  var isSales = !!seg && /^(shop|bomulseom)$/i.test(seg[1]);

  var gnav = doc.createElement('nav');
  gnav.id = 'nh-gnav';
  gnav.setAttribute('data-nh-ui', '1');
  gnav.setAttribute('aria-label', '남해한판 주요 메뉴');
  var navHTML = '';
  for (var ni = 0; ni < NAV.length; ni++) {
    var it = NAV[ni];
    var on = it.key === activeKey;
    navHTML += '<a class="nh-gnav-a' + (on ? ' on' : '') + '" data-nhk="' + it.key + '" href="' + it.href + '"' + (on ? ' aria-current="page"' : '') +
      (isSales ? ' target="_blank" rel="noopener" aria-label="' + it.label + ' (새 창으로 열림)"' : '') + '>' +
      '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' + it.icon + '</svg><span>' + it.label + '</span></a>';
  }
  gnav.innerHTML = navHTML;

  var btn = doc.createElement('button');
  btn.type = 'button';
  btn.id = 'nh-zoom-btn';
  btn.setAttribute('aria-pressed', 'false');
  btn.setAttribute('aria-label', '글자 크게 보기');
  btn.innerHTML = '<span class="nh-zb-ic" aria-hidden="true">🔍</span><span class="nh-zb-tx">크게</span>';
  gnav.appendChild(btn);
  doc.body.appendChild(gnav);

  /* 2026-12-30 v123 회장님 지시: 하단 도크의 '홈' 탭을 누르면 저장된 스크롤 위치를 복원하지 않고 메인 맨 위로 간다
     (다른 페이지의 페이지쇼 스크롤 복원 스크립트가 참고하도록 sessionStorage 에 표시만 남긴다) */
  doc.addEventListener('click', function (e) {
    var a = e.target && e.target.closest ? e.target.closest('#nh-gnav a.nh-gnav-a[data-nhk="home"]') : null;
    if (!a) return;
    try { sessionStorage.setItem('nh_dock_home', '1'); } catch (err) {}
  }, true);

  root.classList.add('nh-has-gnav');
  if (doc.querySelector('.tabbar')) root.classList.add('nh-has-tabbar');

  /* ───────────── 2026-12-30 v140 상단 뒤로 버튼 통일 (회장님 지시: 모든 메뉴 맨 위 왼쪽) ───────────── */
  /* 하단 도크에 '홈'이 있으니, 서브 페이지 맨 위 버튼은 '바로 앞 메뉴로 돌아가기'가 된다.
     · 같은 사이트 /hanpan/ 직전 페이지가 있으면 history.back() (각 페이지의 스크롤 복원 그대로 유지 · nh_dock_home 은 건드리지 않음)
     · 직전 메뉴 이름을 버튼 글자에 반영: wedding → 우리동네 · tour → 관광 · eat → 맛집 · stay → 숙소 ·
       traffic → 교통 · life → 병원·생활 · news → 뉴스 · parkgolf → 파크골프 · privacy → 개인정보 · board → 취미 게시판 ·
       index → 남해한판 · shop/bomulseom → 시금치 판매.  wedding.html 자신은 직전 메뉴 이름 대신 '← 이전 메뉴'.
     · 직전 페이지가 없거나(직접 진입) 새 탭이면 HTML 의 기본 링크(← 우리동네 소식 → wedding.html)를 그대로 따른다.
     · zoom-helper.js 를 쓰지 않는 parkgolf.html · privacy.html · board.html 은 assets/nh-back.js 가 같은 일을 한다. */
  var BACK_SEL = 'a.back-btn, a.back, a.home-back, a.back-home, a.btn-home, .top-nav a.btn-pill:first-child';
  var backEl = doc.querySelector(BACK_SEL);
  if (backEl && !backEl.closest('[data-nh-ui]')) {
    var refRel = null;
    try {
      if (doc.referrer) {
        var refURL = new URL(doc.referrer);
        if (refURL.origin === location.origin) {
          var refPath = refURL.pathname || '';
          if (refPath.indexOf(hubRoot) === 0) refRel = refPath.slice(hubRoot.length);
          else if (hubRoot.slice(-1) === '/' && refPath + '/' === hubRoot) refRel = '';
          /* 같은 화면 새로고침은 직전 메뉴가 아니다 */
          if (refRel !== null && refURL.pathname === location.pathname && (refURL.search || '') === (location.search || '')) refRel = null;
        }
      }
    } catch (e) { refRel = null; }
    function backNameFor(r) {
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
    /* 2027-01-01 v196 회장님 지시: 왼쪽 위 버튼이 '남해한판'으로 돌아가는 버튼이면
       이전 스크롤 위치로 내려가는 history.back() 대신 '🏠 남해한판 홈' 맨 위로 바로 간다.
       브라우저 자체 뒤로가기(스와이프)는 건드리지 않고 이 화면 버튼만 처리한다. */
    function isHubPath(p) { return p === hubRoot || p === hubRoot + 'index.html'; }
    var hrefHome = false;
    try {
      var hURL = new URL(backEl.getAttribute('href') || '', location.href);
      hrefHome = hURL.origin === location.origin && isHubPath(hURL.pathname);
    } catch (e) { hrefHome = false; }
    var refIsHub = refRel === '' || /^index\.html?$/i.test(String(refRel || ''));
    if (hrefHome || refIsHub) {
      backEl.textContent = '🏠 남해한판 홈';
      backEl.setAttribute('aria-label', '남해한판 홈 맨 위로 가기');
      backEl.setAttribute('href', hubRoot);
      backEl.setAttribute('data-nh-home', '1');
      doc.addEventListener('click', function (e) {
        if (e.defaultPrevented) return;
        if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        var t = e.target;
        var a = t && t.closest ? t.closest(BACK_SEL) : null;
        if (a !== backEl) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        /* 허브의 스크롤 복원(nhScrollBackV114)이 맨 위로 가도록 표시 — 하단 도크 '홈' 탭과 같은 방식 */
        try { sessionStorage.setItem('nh_dock_home', '1'); } catch (err) {}
        location.href = hubRoot;
      }, true);
    } else {
      var canUseBack = !!(refRel !== null && window.history && window.history.length > 1);
      if (canUseBack) {
        var selfKey = String(rel || '').replace(/index\.html?$/i, '').replace(/^\/+|\/+$/g, '');
        var backName = /^wedding\.html?$/i.test(selfKey) ? '이전 메뉴' : backNameFor(refRel);
        if (backName) {
          backEl.textContent = '← ' + backName;
          backEl.setAttribute('aria-label', backName + ' 메뉴로 돌아가기');
        }
        /* 같은 사이트 직전 페이지로 — 각 페이지의 nhSmartBackV114(다른 capture 리스너)가 두 번 실행되지 않게 즉시 멈춤 */
        doc.addEventListener('click', function (e) {
          if (e.defaultPrevented) return;
          if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
          var t = e.target;
          var a = t && t.closest ? t.closest(BACK_SEL) : null;
          if (a !== backEl) return;
          var href = a.getAttribute('href') || '';
          if (href.charAt(0) === '#') return;
          e.preventDefault();
          e.stopImmediatePropagation();
          window.history.back();
        }, true);
      }
    }
  }

  function updateBtn() {
    btn.setAttribute('aria-pressed', largeOn ? 'true' : 'false');
    btn.setAttribute('aria-label', largeOn ? '글자 원래 크기로 보기' : '글자 크게 보기');
    var tx = btn.querySelector('.nh-zb-tx');
    if (tx) tx.textContent = largeOn ? '보통' : '크게';
  }

  /* ── 글자 확대: 글자가 직접 들어 있는 요소마다 계산된 font-size × SCALE ── */
  var SKIP_TAGS = {
    SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, TEMPLATE: 1, HEAD: 1, META: 1, LINK: 1, TITLE: 1,
    BR: 1, HR: 1, IMG: 1, SVG: 1, CANVAS: 1, VIDEO: 1, AUDIO: 1, IFRAME: 1, OBJECT: 1,
    EMBED: 1, PICTURE: 1, SOURCE: 1, TRACK: 1, MAP: 1, AREA: 1, OPTION: 1, OPTGROUP: 1
  };
  var FORM_TYPES = /^(text|search|email|tel|url|number|password|date|datetime-local|month|week|time)$/;

  function isOurs(el) {
    return !!(el && el.closest && el.closest('[data-nh-ui]'));
  }

  function isEligible(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.namespaceURI && el.namespaceURI !== 'http://www.w3.org/1999/xhtml') return false;
    var tag = el.tagName;
    if (SKIP_TAGS[tag]) return false;
    if (isOurs(el)) return false;
    if (tag === 'INPUT') {
      var t = (el.getAttribute('type') || 'text').toLowerCase();
      return FORM_TYPES.test(t);
    }
    if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
    for (var n = el.firstChild; n; n = n.nextSibling) {
      if (n.nodeType === 3 && /\S/.test(n.nodeValue)) return true;
    }
    return false;
  }

  function collect(rootEl, out) {
    if (!rootEl || rootEl.nodeType !== 1 || isOurs(rootEl)) return out;
    var list = [rootEl];
    var nodes = rootEl.querySelectorAll ? rootEl.querySelectorAll('*') : [];
    for (var i = 0; i < nodes.length; i++) list.push(nodes[i]);
    for (var j = 0; j < list.length; j++) {
      var el = list[j];
      if (el.__nhfs !== undefined) continue;   // 이미 확대 적용됨
      if (!isEligible(el)) continue;
      var fs;
      try { fs = parseFloat(getComputedStyle(el).fontSize); } catch (e) { continue; }
      if (!fs || fs < 1) continue;
      out.push({ el: el, base: fs });
    }
    return out;
  }

  function applyList(list) {
    for (var i = 0; i < list.length; i++) {
      var el = list[i].el, base = list[i].base;
      if (el.__nhfs !== undefined) continue;
      var orig = el.style.fontSize || '';
      el.setAttribute('data-nhfs', base.toFixed(2));
      if (orig) el.setAttribute('data-nhfsi', orig);
      el.style.fontSize = (Math.round(base * SCALE * 100) / 100) + 'px';
      el.__nhfs = base;
    }
  }

  function applyAll() {
    if (!doc.body) return;
    applyList(collect(doc.body, []));
  }

  function restoreAll() {
    var els = doc.querySelectorAll('[data-nhfs]');
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      var orig = el.getAttribute('data-nhfsi');
      el.style.fontSize = orig || '';
      el.removeAttribute('data-nhfs');
      el.removeAttribute('data-nhfsi');
      try { delete el.__nhfs; } catch (e) { el.__nhfs = undefined; }
    }
  }

  var mo = null;
  if (window.MutationObserver && doc.body) {
    mo = new MutationObserver(function (muts) {
      if (!largeOn) return;
      var list = [];
      for (var i = 0; i < muts.length; i++) {
        var m = muts[i];
        if (m.type !== 'childList') continue;
        for (var j = 0; j < m.addedNodes.length; j++) {
          var n = m.addedNodes[j];
          if (n.nodeType === 1) {
            collect(n, list);
          } else if (n.nodeType === 3 && /\S/.test(n.nodeValue)) {
            var pe = n.parentElement;
            if (pe && pe.__nhfs === undefined && isEligible(pe)) {
              var fs = 0;
              try { fs = parseFloat(getComputedStyle(pe).fontSize); } catch (e) {}
              if (fs >= 1) list.push({ el: pe, base: fs });
            }
          }
        }
      }
      if (list.length) applyList(list);
    });
    mo.observe(doc.body, { childList: true, subtree: true });
  }

  function setLarge(on) {
    on = !!on;
    if (largeOn === on) return;
    largeOn = on;
    if (on) root.classList.add('nh-large'); else root.classList.remove('nh-large');
    try { localStorage.setItem(KEY, on ? '1' : '0'); } catch (e) {}
    if (on) applyAll(); else restoreAll();
    updateBtn();
  }

  btn.addEventListener('click', function (ev) {
    ev.preventDefault();
    setLarge(!largeOn);
  });

  var saved = false;
  try { saved = localStorage.getItem(KEY) === '1'; } catch (e) {}
  if (saved) setLarge(true);

  /* ───────────────────────── 한 손가락 꾹 · 영역 전체 확대 돋보기 ───────────────────────── */
  var lens = null;
  var lensTextEl = null;
  var st = { id: null, x: 0, y: 0, lx: 0, ly: 0, timer: 0, active: false, lastKey: '' };
  var rafId = 0;
  var suppressClickUntil = 0;

  function ensureLens() {
    if (lens) return;
    lens = doc.createElement('div');
    lens.id = 'nh-lens';
    lens.setAttribute('data-nh-ui', '1');
    lens.setAttribute('aria-hidden', 'true');
    lens.setAttribute('role', 'status');
    var hint = doc.createElement('span');
    hint.id = 'nh-lens-hint';
    hint.textContent = '터치한 영역 전체 확대 · 손 떼면 닫힘';
    lens.appendChild(hint);
    lensTextEl = doc.createElement('p');
    lensTextEl.id = 'nh-lens-text';
    lens.appendChild(lensTextEl);
    doc.body.appendChild(lens);
  }

  var SYMBOL_ONLY = /^[\s\u00b7\u2022\u2026\u2190-\u21ff\u25b2-\u25ff\u23cf\u2318\u2303\u2304\u2039\u203a\-\u2013\u2014|]+$/;

  /* 글자(숫자·영문·한글) 없이 이모지·기호만 있는 줄인지 */
  function isEmojiish(s) { return !/[0-9A-Za-z\uac00-\ud7a3]/.test(s); }

  /* 돋보기로 보여 줄 '영역 전체' 컨테이너 후보 */
  var CARD_SEL = [
    'article', '.w-card', '.closed-card', '.app-card', '.place-card', '.rcard', '.bus-card',
    '.st', '.card:not(.filters)', '.news-item', '.wx-card', '.wx-box', '.life-card', '.tr-card',
    '.tr-row', '.tide-row', '.wx-tide-row', '.pick-item', '.type-item', '.short-card',
    '.pk-item', '.season-item', '.tel-row', '.row', '.kv'
  ].join(',');
  var CONTROL_SEL = 'button, a, summary, li, tr, dt, dd, h1, h2, h3, h4, h5, h6, label, figcaption, blockquote, caption, legend, td, th';

  function matches(el, sels) {
    try { return !!(el.matches && el.matches(sels)); } catch (e) { return false; }
  }
  function isCardish(el) { return matches(el, CARD_SEL); }
  function isControlish(el) { return matches(el, CONTROL_SEL); }

  function cleanText(s) { return String(s || '').replace(/\s+/g, ' ').trim(); }

  function isBlockish(el) {
    var d = '';
    try { d = getComputedStyle(el).display; } catch (e) {}
    return d !== 'inline' && d !== 'contents';
  }

  /* 손가락 아래 요소에서 가장 가까운 '의미 있는 카드/탭/항목 전체 컨테이너'를 찾는다 */
  function pickBlock(startEl) {
    if (!startEl || startEl.nodeType !== 1 || isOurs(startEl)) return null;
    var cur = startEl;
    var depth = 0;
    var card = null, control = null, block = null;
    var controlDepth = -1;
    while (cur && cur.nodeType === 1 && cur !== doc.body && cur !== root && depth < 16) {
      if (isOurs(cur)) break;
      var txt = cleanText(cur.innerText || cur.textContent);
      var len = txt.length;
      if (len > 0) {
        if (len <= MAX_CHARS) {
          if (!card && isCardish(cur)) { card = cur; break; }        // 가장 가까운 카드/항목 — 바로 채택
          if (!control && isControlish(cur)) { control = cur; controlDepth = depth; }
          if (!block && len >= 2 && isBlockish(cur)) block = cur;
        } else if (!control && isControlish(cur)) {
          control = cur; controlDepth = depth;   // 너무 긴 컨트롤은 control 로만 기록하고 위로 계속
        }
      }
      cur = cur.parentElement;
      depth++;
    }
    if (card) return card;
    if (control) {
      // 작은 버튼(이름·복사·토글 등)이 카드 안에 있으면 카드 전체를 보여 준다
      var anc = control.parentElement, up = 0;
      while (anc && anc !== doc.body && anc !== root && up < 5) {
        if (isOurs(anc)) break;
        if (isCardish(anc)) {
          var clen = cleanText(anc.innerText || anc.textContent).length;
          var tlen = cleanText(control.innerText || control.textContent).length;
          if (clen > 0 && clen <= MAX_CHARS && tlen <= 40) return anc;
          break;
        }
        anc = anc.parentElement; up++;
      }
      return control;
    }
    return block || startEl;
  }

  function caretAt(x, y) {
    var node = null, offset = 0, el = null;
    try {
      if (doc.caretRangeFromPoint) {
        var r = doc.caretRangeFromPoint(x, y);
        if (r && r.startContainer) {
          if (r.startContainer.nodeType === 3) {
            node = r.startContainer; offset = r.startOffset; el = node.parentElement;
          } else if (r.startContainer.nodeType === 1) {
            el = r.startContainer;
          }
        }
      } else if (doc.caretPositionFromPoint) {
        var p = doc.caretPositionFromPoint(x, y);
        if (p && p.offsetNode) {
          if (p.offsetNode.nodeType === 3) {
            node = p.offsetNode; offset = p.offset; el = node.parentElement;
          } else if (p.offsetNode.nodeType === 1) {
            el = p.offsetNode;
          }
        }
      }
    } catch (e) {}
    return { node: node, offset: offset, el: el };
  }

  /* 짧은 줄 무더기를 ' · ' 로 이어 붙여 표·목록을 세로로 낭비하지 않게 */
  function compactLines(lines) {
    var out = [];
    var cur = '';
    for (var i = 0; i < lines.length; i++) {
      var ln = lines[i];
      if (ln === '') { if (cur) { out.push(cur); cur = ''; } out.push(''); continue; }
      if (ln.length > SHORT_MAX) {
        if (cur) {
          // 짧은 꼬리표(일시·영업·입·퇴실 …)는 다음 긴 줄 앞에 붙여 준다
          if (cur.length <= 8 && !isEmojiish(cur)) out.push(cur + ' ' + ln);
          else { out.push(cur); out.push(ln); }
          cur = '';
        } else out.push(ln);
        continue;
      }
      if (!cur) { cur = ln; continue; }
      if (ln.length <= 1 && cur.length > 6) { out.push(cur); cur = ln; continue; }   // 토·일 같은 한 글자 머리표는 새 줄로
      if (isEmojiish(ln)) {
        // 이모지가 새 항목의 머리표면 앞 줄과 붙이지 않고 새로 시작
        if (cur.length <= 4) cur = cur + ' ' + ln;
        else { out.push(cur); cur = ln; }
        continue;
      }
      var sep = isEmojiish(cur) ? ' ' : ' · ';
      if ((cur.length + sep.length + ln.length) <= MERGED_MAX) cur = cur + sep + ln;
      else { out.push(cur); cur = ln; }
    }
    if (cur) out.push(cur);
    // 빈 줄 정리 (양끝·연속)
    while (out.length && out[0] === '') out.shift();
    while (out.length && out[out.length - 1] === '') out.pop();
    var res = [];
    for (var j = 0; j < out.length; j++) {
      if (out[j] === '' && res.length && res[res.length - 1] === '') continue;
      res.push(out[j]);
    }
    return res;
  }

  /* 카드 전체 글자를 줄바꿈·항목 살려 뽑는다 (최대 MAX_CHARS) */
  function lensTextFor(block) {
    if (!block) return '';
    var raw = block.innerText || block.textContent || '';
    var chunks = String(raw).replace(/\u00a0/g, ' ').split(/\n/);
    var clean = [];
    for (var i = 0; i < chunks.length; i++) {
      var t = chunks[i].replace(/[ \t]+/g, ' ').trim();
      if (t && SYMBOL_ONLY.test(t)) t = '';
      clean.push(t);
    }
    var lines = [];
    for (var j = 0; j < clean.length; j++) {
      var ln = clean[j];
      if (!ln) {
        if (!lines.length || lines[lines.length - 1] === '') continue;
        // 양쪽 줄이 모두 짧은 줄이면(표·목록 안의 빈 줄) 문단 나눔으로 보지 않는다
        var nx = null;
        for (var k = j + 1; k < clean.length; k++) { if (clean[k]) { nx = clean[k]; break; } }
        if (nx !== null && lines[lines.length - 1].length <= SHORT_MAX && nx.length <= SHORT_MAX) continue;
        lines.push('');
        continue;
      }
      lines.push(ln);
    }
    var out = compactLines(lines);
    var text = out.join('\n').replace(/\n{2,}/g, '\n').trim();
    if (text.length > MAX_CHARS) {
      var cut = text.lastIndexOf('\n', MAX_CHARS);
      if (cut < MAX_CHARS * 0.6) cut = MAX_CHARS;
      text = text.slice(0, cut).trim() + ' …';
    }
    return text;
  }

  /* 창(60vh)에 딱 맞게 글자 크기 자동 조절 → 그래도 넘치면 줄 단위로 잘라 ' …' 표시 */
  function fitLens(text) {
    lensTextEl.textContent = text;
    var sizes = [];
    for (var s = FONT_MAX; s >= FONT_MIN; s--) sizes.push(s);
    var fits = function () { return lens.scrollHeight <= lens.clientHeight + 1; };
    var i;
    for (i = 0; i < sizes.length; i++) {
      lensTextEl.style.fontSize = sizes[i] + 'px';
      if (fits()) return;
    }
    // 최소 크기에서도 넘치면 줄 단위로 줄여 가며 자른다
    var lines = text.split('\n');
    if (lines.length > 3) {
      var lo = 1, hi = lines.length - 1, best = 1;
      while (lo <= hi) {
        var mid = (lo + hi) >> 1;
        lensTextEl.textContent = lines.slice(0, mid).join('\n') + ' …';
        if (fits()) { best = mid; lo = mid + 1; } else { hi = mid - 1; }
      }
      lensTextEl.textContent = lines.slice(0, best).join('\n') + ' …';
    }
  }

  function placeLens(x, y) {
    var vw = window.innerWidth || root.clientWidth || 390;
    var vh = window.innerHeight || root.clientHeight || 844;
    var rect = lens.getBoundingClientRect();
    var w = rect.width || Math.min(vw * 0.94, 440);
    var h = rect.height || 140;
    var left = Math.max(8, Math.min(vw - w - 8, x - w / 2));
    var top;
    if (y - h - 26 >= 8) top = y - h - 26;            // 손가락 위쪽
    else if (y + 30 + h <= vh - 8) top = y + 30;      // 위에 자리가 없으면 아래쪽
    else top = Math.max(8, Math.min(vh - h - 8, y - h - 26));
    lens.style.left = Math.round(left) + 'px';
    lens.style.top = Math.round(top) + 'px';
  }

  function updateLens(x, y) {
    if (!lens || !st.active) return;
    var c = caretAt(x, y);
    var startEl = c.el || doc.elementFromPoint(x, y);
    if (!startEl || startEl.nodeType !== 1 || isOurs(startEl)) {
      lens.classList.remove('on');
      return;
    }
    var block = pickBlock(startEl);
    var txt = block ? lensTextFor(block) : '';
    if (!txt) { lens.classList.remove('on'); return; }
    var key = txt;
    if (st.lastKey !== key) {
      st.lastKey = key;
      lens.classList.add('on');                 // 측정 전에 보이게
      fitLens(txt);
    } else if (!lens.classList.contains('on')) {
      lens.classList.add('on');
    }
    lens.classList.add('on');
    placeLens(x, y);
  }

  function openLens() {
    ensureLens();
    st.active = true;
    st.lastKey = '';
    root.classList.add('nh-lensing');
    updateLens(st.lx, st.ly);
    doc.addEventListener('touchmove', onMoveActive, { passive: false, capture: true });
  }

  function closeLens() {
    st.active = false;
    st.lastKey = '';
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    if (lens) lens.classList.remove('on');
    root.classList.remove('nh-lensing');
    doc.removeEventListener('touchmove', onMoveActive, true);
  }

  function isEditable(t) {
    if (!t || !t.closest) return false;
    return !!t.closest('input,textarea,select,[contenteditable=""],[contenteditable="true"],[data-nh-ui]');
  }

  function cancelHold() {
    if (st.timer) { clearTimeout(st.timer); st.timer = 0; }
  }

  function onTouchStart(e) {
    suppressClickUntil = 0;
    if (e.touches && e.touches.length > 1) {          // 2손가락 → 즉시 닫기
      cancelHold(); st.id = null;
      if (st.active) closeLens();
      return;
    }
    var t = e.touches && e.touches[0];
    if (!t) return;
    if (isEditable(e.target)) { cancelHold(); st.id = null; return; }
    st.id = t.identifier;
    st.x = st.lx = t.clientX;
    st.y = st.ly = t.clientY;
    cancelHold();
    st.timer = setTimeout(function () {
      st.timer = 0;
      if (st.id === null) return;
      openLens();
    }, HOLD_MS);
  }

  function onTouchMove(e) {
    if (st.active) return;                              // 활성 중 이동은 onMoveActive 가 처리
    if (e.touches && e.touches.length > 1) { cancelHold(); st.id = null; return; }
    var t = e.touches && e.touches[0];
    if (!t || st.id === null) return;
    if (Math.abs(t.clientX - st.x) > MOVE_TOL || Math.abs(t.clientY - st.y) > MOVE_TOL) {
      cancelHold(); st.id = null;                       // 스크롤 → 꾹 누름 취소
    }
  }

  function onMoveActive(e) {
    if (!st.active) return;
    if (e.cancelable) e.preventDefault();               // 돋보기 중에는 페이지 스크롤 대신 내용 갱신
    if (e.touches && e.touches.length > 1) { closeLens(); return; }
    var t = e.touches && e.touches[0];
    if (!t) return;
    st.lx = t.clientX; st.ly = t.clientY;
    if (!rafId) {
      rafId = requestAnimationFrame(function () {
        rafId = 0;
        if (st.active) updateLens(st.lx, st.ly);
      });
    }
  }

  function onTouchEnd(e) {
    var wasActive = st.active;
    st.id = null;
    cancelHold();
    if (wasActive) {
      if (e.cancelable) e.preventDefault();             // 꾹 누른 뒤 손을 떼도 클릭으로 이어지지 않게
      suppressClickUntil = Date.now() + 450;
    }
    if (st.active) closeLens();
  }

  function onContextMenu(e) {
    if (st.active) e.preventDefault();
  }

  function isTouchClick(e) {
    if (e.sourceCapabilities) return e.sourceCapabilities.firesTouchEvents === true;
    return e.pointerType === 'touch' || !e.pointerType;
  }

  function onClickCapture(e) {
    if (Date.now() < suppressClickUntil && isTouchClick(e)) {
      e.preventDefault();
      e.stopPropagation();
      suppressClickUntil = 0;
    }
  }

  doc.addEventListener('touchstart', onTouchStart, { passive: true, capture: true });
  doc.addEventListener('touchmove', onTouchMove, { passive: true, capture: true });
  doc.addEventListener('touchend', onTouchEnd, { passive: false, capture: true });
  doc.addEventListener('touchcancel', onTouchEnd, { passive: false, capture: true });
  doc.addEventListener('contextmenu', onContextMenu, true);
  doc.addEventListener('click', onClickCapture, true);

  updateBtn();
})();
