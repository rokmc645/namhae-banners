/* ─────────────────────────────────────────────────────────────
   남해한판 통합 찾기 (global-search.js · hanpan-v241)
   · 상단 '🔍 찾기' 버튼 → 관광·맛집·숙소·소식·뉴스·생활·교통·파크골프 통합 검색 모달
   · 색인: data/search_index.json (제목·분류·지역·키워드·이동 주소만 · 개인 연락처 없음)
   · tour / eat / stay 자체 검색창은 건드리지 않고, ?q= 로 들어오면 그 검색창에 검색어만 채워 준다.
   ───────────────────────────────────────────────────────────── */
(function () {
  'use strict';

  /* ── 스크립트 위치로 hanpan 루트 경로(./ 또는 ../) 계산 ── */
  var SCRIPT = document.currentScript;
  if (!SCRIPT) {
    var all = document.getElementsByTagName('script');
    for (var si = all.length - 1; si >= 0; si--) {
      if ((all[si].getAttribute('src') || '').indexOf('global-search.js') !== -1) { SCRIPT = all[si]; break; }
    }
  }
  var SRC = (SCRIPT && SCRIPT.getAttribute('src')) || './js/global-search.js';
  var BASE = SRC.replace(/js\/global-search\.js(?:\?.*)?$/i, '');
  if (!/\/$/.test(BASE)) BASE = BASE + '/';
  var INDEX_URL = BASE + 'data/search_index.json?v=241';

  function getParam(name) {
    try {
      if (window.URLSearchParams) return (new URLSearchParams(location.search).get(name) || '').trim();
    } catch (e) {}
    var m = new RegExp('[?&]' + name + '=([^&#]*)').exec(location.search || '');
    if (!m) return '';
    try { return decodeURIComponent(m[1].replace(/\+/g, ' ')).trim(); } catch (e2) { return m[1].trim(); }
  }

  /* ── tour/eat/stay 로 ?q= 로 들어오면: 이전에 저장된 필터·탭 상태가 검색을 가리지 않게 먼저 비운다 ── */
  var PATH = location.pathname || '';
  var mp = PATH.match(/\/(tour|eat|stay)\/(?:index\.html)?$/i);
  var SUB = mp ? mp[1] : '';
  var QPARAM = getParam('q');
  var TABPARAM = getParam('tab');
  if (SUB && QPARAM) {
    try { sessionStorage.removeItem('nh_list_state_' + SUB + '_v1'); } catch (e) {}
  }

  var CAT_ORDER = ['tour', 'eat', 'stay', 'local', 'news', 'life', 'traffic', 'parkgolf'];
  var CAT_LABEL = {
    tour: '관광', eat: '맛집', stay: '숙소', local: '소식',
    news: '뉴스', life: '생활', traffic: '교통', parkgolf: '파크골프'
  };
  /* v241: 분야 칩에 보이는 이름 — tour 는 장소 60 + 바래길 24 + 추천코스 1 + 쇼츠 1 이라 '관광·코스' */
  var CAT_CHIP_LABEL = { tour: '관광·코스' };
  var POPULAR = ['해맞이', '맛집', '떡국', '보물초', '로컬푸드', '김치축제', '해저터널', '버스', '온뷰펜션', '병원', '약국'];
  var MAX_SHOW = 60;

  var state = {
    items: null, docs: null, loading: false, failed: false,
    q: '', terms: [], open: false, lastFocus: null, catCounts: null,
    cat: ''   /* v241: 분야 칩 필터(색인 항목의 c 값). 빈 문자열이면 전체 */
  };
  var ui = {};

  /* ── DOM 도우미 ── */
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function norm(s) { return String(s == null ? '' : s).toLowerCase().replace(/\s+/g, ' ').trim(); }
  function compact(s) { return norm(s).replace(/\s+/g, ''); }

  function buildModal() {
    if (ui.modal) return;
    var m = document.createElement('div');
    m.id = 'gsModal';
    m.className = 'gs-modal';
    m.hidden = true;
    m.setAttribute('role', 'dialog');
    m.setAttribute('aria-modal', 'true');
    m.setAttribute('aria-labelledby', 'gsTitle');
    m.innerHTML =
      '<div class="gs-backdrop" data-gs-close></div>' +
      '<div class="gs-sheet" role="document">' +
        '<div class="gs-top">' +
          '<h2 class="gs-title" id="gsTitle">🔍 남해한판 통합 찾기</h2>' +
          '<button type="button" class="gs-close" data-gs-close aria-label="검색 닫기">닫기 ✕</button>' +
        '</div>' +
        '<div class="gs-field">' +
          '<span class="gs-field-ic" aria-hidden="true">🔍</span>' +
          '<input id="gsInput" class="gs-input" type="search" inputmode="search" enterkeyhint="search" autocomplete="off" placeholder="관광지·맛집·숙소·행사·병원·버스 검색" aria-label="통합 검색어 입력">' +
          '<button type="button" class="gs-clear" id="gsClear" aria-label="검색어 지우기" hidden>✕</button>' +
        '</div>' +
        '<div class="gs-chiprow">' +
          '<span class="gs-chiplabel">인기</span>' +
          '<div class="gs-chips" id="gsChips" aria-label="인기 검색어"></div>' +
        '</div>' +
        '<div class="gs-chiprow">' +
          '<span class="gs-chiplabel">분야</span>' +
          '<div class="gs-chips" id="gsCatChips" aria-label="분야별 찾기"></div>' +
        '</div>' +
        '<p class="gs-status" id="gsStatus" role="status" aria-live="polite"></p>' +
        '<ul class="gs-results" id="gsResults"></ul>' +
        '<p class="gs-foot">관광·맛집·숙소·소식·뉴스·생활·교통·파크골프 · 개인 연락처는 찾기 결과에 넣지 않았습니다.</p>' +
      '</div>';
    document.body.appendChild(m);

    ui.modal = m;
    ui.input = m.querySelector('#gsInput');
    ui.clear = m.querySelector('#gsClear');
    ui.status = m.querySelector('#gsStatus');
    ui.results = m.querySelector('#gsResults');
    ui.chips = m.querySelector('#gsChips');
    ui.catChips = m.querySelector('#gsCatChips');

    /* 인기 검색어 칩 (고정) */
    for (var i = 0; i < POPULAR.length; i++) {
      var b = el('button', 'gs-chip', POPULAR[i]);
      b.type = 'button';
      b.setAttribute('data-gs-q', POPULAR[i]);
      ui.chips.appendChild(b);
    }

    /* 닫기: 배경·닫기 버튼 */
    m.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      if (t.closest('[data-gs-close]')) { closeModal(); return; }
      /* v241: 분야 칩 — 검색어를 넣는 게 아니라 카테고리(d.it.c === state.cat)만 거른다. 다시 누르면 해제 */
      var cchip = t.closest('[data-gs-cat]');
      if (cchip && m.contains(cchip)) {
        var cc = cchip.getAttribute('data-gs-cat') || '';
        state.cat = (state.cat === cc) ? '' : cc;
        state.q = '';
        if (ui.input) ui.input.value = '';
        update();
        return;
      }
      /* 인기 검색어 칩 — 기존처럼 검색어를 입력창에 넣는다 */
      var chip = t.closest('[data-gs-q]');
      if (chip && m.contains(chip)) {
        setQuery(chip.getAttribute('data-gs-q') || '');
        return;
      }
      var link = t.closest('a.gs-link');
      if (link) {
        /* 해당 페이지로 이동(기본 동작 유지) — 모달만 닫는다 */
        closeModal(true);
      }
    });

    ui.input.addEventListener('input', function () {
      state.q = this.value;
      update();
    });
    ui.input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.keyCode === 13) {
        var first = ui.results.querySelector('a.gs-link');
        if (first) { e.preventDefault(); first.click(); }
      }
    });
    ui.clear.addEventListener('click', function () {
      setQuery('');
      try { ui.input.focus(); } catch (e) {}
    });
  }

  function buildCatChips() {
    if (!ui.catChips || !state.items) return;
    if (ui.catChips.children.length) return;
    var counts = {};
    for (var i = 0; i < state.items.length; i++) {
      var c = state.items[i].c;
      counts[c] = (counts[c] || 0) + 1;
    }
    state.catCounts = counts;
    for (var ci = 0; ci < CAT_ORDER.length; ci++) {
      var cat = CAT_ORDER[ci];
      if (!counts[cat]) continue;
      var cname = CAT_CHIP_LABEL[cat] || CAT_LABEL[cat];
      var b = el('button', 'gs-chip');
      b.type = 'button';
      b.setAttribute('data-gs-cat', cat);
      b.setAttribute('aria-pressed', 'false');
      b.appendChild(document.createTextNode(cname));
      b.appendChild(el('span', 'gs-chip-n', String(counts[cat])));
      ui.catChips.appendChild(b);
    }
  }

  function setQuery(q) {
    state.q = q || '';
    state.cat = '';
    ui.input.value = state.q;
    update();
    try { ui.input.focus(); } catch (e) {}
  }

  function updateClear() {
    if (ui.clear) ui.clear.hidden = !(ui.input && ui.input.value);
  }

  function markChips() {
    var q = norm(state.q);
    var chips = ui.modal.querySelectorAll('[data-gs-q]');
    for (var i = 0; i < chips.length; i++) {
      var on = q !== '' && norm(chips[i].getAttribute('data-gs-q')) === q;
      chips[i].classList.toggle('is-on', on);
    }
    var cchips = ui.modal.querySelectorAll('[data-gs-cat]');
    for (var j = 0; j < cchips.length; j++) {
      var con = !!state.cat && cchips[j].getAttribute('data-gs-cat') === state.cat;
      cchips[j].classList.toggle('is-on', con);
      cchips[j].setAttribute('aria-pressed', con ? 'true' : 'false');
    }
  }

  /* ── 색인 불러오기 ── */
  function loadIndex() {
    if (state.loading || state.items) return;
    state.loading = true;
    state.failed = false;
    if (ui.status) ui.status.textContent = '찾을 목록을 불러오는 중…';
    var done = function (data) {
      state.loading = false;
      var arr = (data && data.items) || [];
      state.items = arr;
      state.docs = [];
      for (var i = 0; i < arr.length; i++) {
        var it = arr[i];
        var hay = norm(it.t + ' ' + it.s + ' ' + it.k);
        state.docs.push({
          it: it, idx: i,
          tl: norm(it.t), tln: compact(it.t),
          sl: norm(it.s),
          hay: hay, hayNo: compact(it.t + ' ' + it.s + ' ' + it.k)
        });
      }
      buildCatChips();
      update();
    };
    var fail = function () {
      state.loading = false;
      state.failed = true;
      update();
    };
    try {
      fetch(INDEX_URL, { credentials: 'same-origin' })
        .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
        .then(done)
        .catch(fail);
    } catch (e) { fail(); }
  }

  /* ── 검색 ── */
  function chunkMatch(hay, token) {
    if (token.length < 4) return false;
    for (var i = 0; i + 2 <= token.length; i += 2) {
      if (hay.indexOf(token.substr(i, 2)) === -1) return false;
    }
    if (token.length % 2) {
      if (hay.indexOf(token.substr(token.length - 2, 2)) === -1) return false;
    }
    return true;
  }

  function search(q) {
    var terms = norm(q).split(' ').filter(function (t) { return !!t; });
    state.terms = terms;
    if (!state.docs) return [];
    if (!terms.length && !state.cat) return [];
    var res = [];
    for (var i = 0; i < state.docs.length; i++) {
      var d = state.docs[i];
      /* v241: 분야 필터 — 선택한 카테고리 항목만 남긴다 */
      if (state.cat && d.it.c !== state.cat) continue;
      var sc = 0, ok = true;
      for (var ti = 0; ti < terms.length; ti++) {
        var t = terms[ti];
        var tn = compact(t);
        var inTitle = d.tl.indexOf(t) !== -1 || (tn && d.tln.indexOf(tn) !== -1);
        var inSub = d.sl.indexOf(t) !== -1;
        var inHay = d.hay.indexOf(t) !== -1 || (tn && d.hayNo.indexOf(tn) !== -1);
        if (!inHay && !chunkMatch(d.hayNo, tn)) { ok = false; break; }
        if (tn && d.tln === tn) sc += 120;
        else if (tn && d.tln.indexOf(tn) === 0) sc += 70;
        else if (inTitle) sc += 45;
        else sc += 15;
        if (inSub) sc += 12;
        if (inHay) sc += 6;
      }
      if (ok) res.push({ sc: sc, idx: d.idx, d: d });
    }
    res.sort(function (a, b) { return (b.sc - a.sc) || (a.idx - b.idx); });
    return res;
  }

  function appendHighlighted(parent, text, terms) {
    if (!terms || !terms.length) { parent.appendChild(document.createTextNode(text)); return; }
    var low = text.toLowerCase();
    var marks = [];
    for (var i = 0; i < terms.length; i++) {
      var t = terms[i];
      if (!t) continue;
      var from = 0, at;
      while ((at = low.indexOf(t, from)) !== -1) {
        marks.push([at, at + t.length]);
        from = at + t.length;
      }
    }
    if (!marks.length) { parent.appendChild(document.createTextNode(text)); return; }
    marks.sort(function (a, b) { return a[0] - b[0] || b[1] - a[1]; });
    var pos = 0;
    for (var k = 0; k < marks.length; k++) {
      var mk = marks[k];
      if (mk[0] < pos) continue;
      if (mk[0] > pos) parent.appendChild(document.createTextNode(text.slice(pos, mk[0])));
      var hm = document.createElement('mark');
      hm.className = 'gs-hl';
      hm.textContent = text.slice(mk[0], mk[1]);
      parent.appendChild(hm);
      pos = mk[1];
    }
    if (pos < text.length) parent.appendChild(document.createTextNode(text.slice(pos)));
  }

  function buildItem(d) {
    var it = d.it;
    var li = el('li', 'gs-item');
    var a = el('a', 'gs-link');
    var external = !!(it.x || /^https?:\/\//i.test(it.u || ''));
    if (external) {
      a.href = it.u;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
    } else {
      a.href = BASE + it.u;
    }
    a.appendChild(el('span', 'gs-cat gs-c-' + it.c, CAT_LABEL[it.c] || '남해'));
    var main = el('span', 'gs-item-main');
    var t = el('b', 'gs-item-title');
    appendHighlighted(t, it.t, state.terms);
    main.appendChild(t);
    if (it.s) main.appendChild(el('span', 'gs-item-sub', it.s));
    a.appendChild(main);
    var arr = el('span', 'gs-arr', external ? '↗' : '›');
    arr.setAttribute('aria-hidden', 'true');
    a.appendChild(arr);
    li.appendChild(a);
    return li;
  }

  function update() {
    if (!ui.modal) return;
    updateClear();
    markChips();
    if (!state.items) {
      ui.results.textContent = '';
      if (!state.loading && !state.failed) { loadIndex(); return; }
      if (state.failed) ui.status.textContent = '찾을 목록을 불러오지 못했어요. 잠시 뒤 다시 열어 주세요.';
      return;
    }
    var q = String(state.q || '').replace(/^\s+|\s+$/g, '');
    var catLabel = state.cat ? (CAT_CHIP_LABEL[state.cat] || CAT_LABEL[state.cat] || '') : '';
    ui.results.textContent = '';
    if (!q && !state.cat) {
      state.terms = [];
      ui.status.textContent = '찾고 싶은 곳을 입력하거나 위 인기·분야 버튼을 눌러 보세요.';
      var hint = el('li', 'gs-empty');
      hint.appendChild(document.createTextNode('관광지 · 맛집 · 카페 · 숙소 · 행사 · 뉴스 · 병원·약국 · 버스 · 파크골프를 한 번에 찾아요.'));
      var sm = el('small', null, '예: 해맞이 · 맛집 · 떡국 · 보물초 · 로컬푸드 · 김치축제 · 해저터널 · 버스 · 온뷰펜션 · 병원 · 약국');
      hint.appendChild(sm);
      ui.results.appendChild(hint);
      return;
    }
    var res = search(q);
    if (!res.length) {
      if (q) {
        ui.status.textContent = (state.cat ? catLabel + ' · ' : '') + '‘' + q + '’ 검색 결과가 없어요.';
      } else {
        ui.status.textContent = '‘' + catLabel + '’ 분야 결과가 없어요.';
      }
      var empty = el('li', 'gs-empty');
      if (q) empty.appendChild(document.createTextNode('‘' + q + '’에 맞는 곳을 찾지 못했어요.'));
      else empty.appendChild(document.createTextNode('‘' + catLabel + '’ 분야에 맞는 곳을 찾지 못했어요.'));
      empty.appendChild(el('small', null, '다른 말로 찾아보세요 (예: 보리암 · 멸치쌈밥 · 온뷰펜션 · 해저터널 · 병원)'));
      ui.results.appendChild(empty);
      return;
    }
    var show = Math.min(res.length, MAX_SHOW);
    var more = res.length > MAX_SHOW ? ' · 상위 ' + MAX_SHOW + '건 표시' : '';
    if (!q) ui.status.textContent = '‘' + catLabel + '’ 분야 ' + res.length + '건' + more;
    else if (state.cat) ui.status.textContent = catLabel + ' · ‘' + q + '’ 검색 결과 ' + res.length + '건' + more;
    else ui.status.textContent = '‘' + q + '’ 검색 결과 ' + res.length + '건' + more;
    var frag = document.createDocumentFragment();
    for (var i = 0; i < show; i++) frag.appendChild(buildItem(res[i].d));
    ui.results.appendChild(frag);
    try { ui.results.scrollTop = 0; } catch (e) {}
  }

  /* ── 열기·닫기 ── */
  function openModal(opener) {
    buildModal();
    state.lastFocus = opener || document.activeElement;
    state.open = true;
    ui.modal.hidden = false;
    document.documentElement.classList.add('gs-lock');
    state.q = '';
    state.cat = '';
    ui.input.value = '';
    updateClear();
    markChips();
    if (!state.items && !state.loading) loadIndex();
    else update();
    setTimeout(function () { try { ui.input.focus(); } catch (e) {} }, 40);
  }

  function closeModal(keepQuery) {
    if (!ui.modal || ui.modal.hidden) return;
    ui.modal.hidden = true;
    state.open = false;
    document.documentElement.classList.remove('gs-lock');
    if (!keepQuery) {
      state.q = '';
      state.cat = '';
      ui.input.value = '';
      ui.results.textContent = '';
      state.terms = [];
    }
    if (state.lastFocus && state.lastFocus.focus) { try { state.lastFocus.focus(); } catch (e) {} }
  }

  /* ── tour/eat/stay 자체 검색창에 ?q= 채우기 ── */
  function applySubSearch() {
    if (!SUB || !QPARAM) return;
    var inp = document.getElementById('searchInput');
    if (!inp) return;
    try {
      var want = TABPARAM || 'list';
      var tabBtn = document.querySelector('.tab-btn[data-tab="' + want + '"]');
      if (tabBtn && !tabBtn.classList.contains('active')) tabBtn.click();
      inp.value = QPARAM;
      var ev;
      try { ev = new Event('input', { bubbles: true }); }
      catch (e) { ev = document.createEvent('Event'); ev.initEvent('input', true, true); }
      inp.dispatchEvent(ev);
    } catch (e2) {}
  }

  function init() {
    document.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      var btn = t.closest('[data-gs-open]');
      if (btn) { e.preventDefault(); openModal(btn); }
    }, false);
    document.addEventListener('keydown', function (e) {
      if (!state.open) return;
      if (e.key === 'Escape' || e.key === 'Esc' || e.keyCode === 27) closeModal();
    }, false);
    applySubSearch();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
