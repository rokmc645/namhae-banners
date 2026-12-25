/*!
 * 남해 한판 — 읽기 도우미 (zoom-helper.js)
 *  1) 🔍 크게 버튼: 페이지 글자 1.2배 확대 ↔ 원래 크기 (localStorage 'nh_font_large' 로 유지)
 *  2) 한 손가락 260ms 꾹 누르기: 손가락 위 넓은 돋보기 창 (#nh-lens) — 선명한 DOM 글자로 표시
 * 공용 대상: hanpan/index.html · hanpan/tour/ · hanpan/eat/ · hanpan/stay/ · hanpan/traffic.html · hanpan/wedding.html
 */
(function () {
  'use strict';
  if (window.__nhZoomHelper) return;
  window.__nhZoomHelper = true;

  var doc = document;
  var root = doc.documentElement;
  var KEY = 'nh_font_large';   // localStorage 키
  var SCALE = 1.2;             // '크게' 배율 (글자 크기 × 1.2 — 레이아웃 폭을 넘치지 않는 선)
  var HOLD_MS = 260;           // 꾹 누름 판정 시간
  var MOVE_TOL = 10;           // 이 이상 움직이면 스크롤로 보고 꾹 누름 취소
  var MAX_BLOCK = 240;         // 돋보기로 읽을 텍스트 블록 최대 길이
  var WINDOW_LEN = 90;         // 긴 글은 손가락 부근 이 길이만 잘라서 표시

  var largeOn = false;

  /* ───────────────────────── 스타일 ───────────────────────── */
  var CSS = [
    '#nh-zoom-btn{position:fixed;z-index:45;right:12px;bottom:max(14px,env(safe-area-inset-bottom));min-width:44px;min-height:44px;padding:0 15px;border-radius:999px;border:2px solid #FFFFFF;background:#0A4D7A;color:#FFFFFF;font:800 16px/1 Pretendard,-apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo","Malgun Gothic",sans-serif;letter-spacing:-.02em;display:inline-flex;align-items:center;justify-content:center;gap:5px;box-shadow:0 4px 14px rgba(0,0,0,.35);cursor:pointer;-webkit-tap-highlight-color:transparent;touch-action:manipulation;-webkit-user-select:none;user-select:none;white-space:nowrap}',
    '#nh-zoom-btn[aria-pressed="true"]{background:#FFE14D;color:#1B1B1B;border-color:#5E5200}',
    '#nh-zoom-btn:focus-visible{outline:3px solid #38BDF8;outline-offset:2px}',
    'html.nh-has-tabbar #nh-zoom-btn{bottom:calc(74px + env(safe-area-inset-bottom))}',
    '#nh-zpad{display:block;width:1px;height:56px;flex:none;pointer-events:none}',
    '#nh-lens{position:fixed;z-index:2147483000;left:8px;top:8px;width:min(92vw,420px);max-height:180px;box-sizing:border-box;margin:0;padding:10px 15px 12px;border-radius:18px;border:4px solid var(--brand,var(--accent,#0A5E9E));background:var(--card,#FFFFFF);color:var(--ink,#111111);box-shadow:0 12px 34px rgba(0,0,0,.45),0 0 0 2px rgba(255,255,255,.35);overflow:hidden;pointer-events:none;display:none;text-align:left}',
    '#nh-lens.on{display:block}',
    '#nh-lens-text{margin:0;font-family:Pretendard,-apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo","Malgun Gothic",sans-serif;font-size:22px;line-height:1.42;font-weight:800;letter-spacing:-.01em;word-break:break-word;overflow-wrap:anywhere;white-space:pre-wrap;color:inherit}',
    'html.nh-lensing,html.nh-lensing *{-webkit-user-select:none !important;user-select:none !important;-webkit-touch-callout:none !important}'
  ].join('\n');

  var styleEl = doc.createElement('style');
  styleEl.id = 'nh-zoom-style';
  styleEl.textContent = CSS;
  (doc.head || root).appendChild(styleEl);

  /* ───────────────────────── 🔍 크게 버튼 ───────────────────────── */
  var btn = doc.createElement('button');
  btn.type = 'button';
  btn.id = 'nh-zoom-btn';
  btn.setAttribute('data-nh-ui', '1');
  btn.setAttribute('aria-pressed', 'false');
  btn.setAttribute('aria-label', '글자 크게 보기');
  btn.textContent = '🔍 크게';
  doc.body.appendChild(btn);

  var pad = doc.createElement('div');
  pad.id = 'nh-zpad';
  pad.setAttribute('data-nh-ui', '1');
  pad.setAttribute('aria-hidden', 'true');
  doc.body.appendChild(pad);

  if (doc.querySelector('.tabbar')) root.classList.add('nh-has-tabbar');

  function updateBtn() {
    btn.setAttribute('aria-pressed', largeOn ? 'true' : 'false');
    btn.setAttribute('aria-label', largeOn ? '글자 원래 크기로 보기' : '글자 크게 보기');
    btn.textContent = largeOn ? '🔍 원래 크기' : '🔍 크게';
  }

  /* ── 글자 확대: 글자가 직접 들어 있는 요소마다 계산된 font-size × 1.2 ── */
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

  /* ───────────────────────── 한 손가락 꾹 · 넓은 돋보기 ───────────────────────── */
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
    lensTextEl = doc.createElement('p');
    lensTextEl.id = 'nh-lens-text';
    lens.appendChild(lensTextEl);
    doc.body.appendChild(lens);
  }

  function normText(s) {
    return String(s || '').replace(/\u00a0/g, ' ')
      .split(/\n+/)
      .map(function (l) { return l.replace(/[ \t]+/g, ' ').trim(); })
      .filter(Boolean)
      .join('\n');
  }

  function cleanText(s) { return String(s || '').replace(/\s+/g, ' ').trim(); }

  var SEMANTIC = {
    H1: 1, H2: 1, H3: 1, H4: 1, H5: 1, H6: 1, BUTTON: 1, A: 1, DT: 1, DD: 1,
    TD: 1, TH: 1, LI: 1, LABEL: 1, SUMMARY: 1, FIGCAPTION: 1, BLOCKQUOTE: 1,
    CAPTION: 1, LEGEND: 1
  };

  function isBlockish(el) {
    var d = '';
    try { d = getComputedStyle(el).display; } catch (e) {}
    return d !== 'inline' && d !== 'contents';
  }

  /* 손가락 아래 요소에서 가장 가까운 '읽기 좋은 텍스트 블록'을 찾는다 */
  function pickBlock(startEl) {
    var cur = startEl;
    var fallback = null;
    var guard = 0;
    while (cur && cur.nodeType === 1 && cur !== doc.body && cur !== root && guard++ < 14) {
      if (isOurs(cur)) break;
      var txt = cleanText(cur.innerText || cur.textContent);
      var len = txt.length;
      if (len > MAX_BLOCK) break;
      if (len > 0) {
        var tag = cur.tagName;
        if (SEMANTIC[tag] && len >= 2) return cur;
        if (isBlockish(cur) && len >= 4) return cur;
        if (!fallback) fallback = cur;
      }
      cur = cur.parentElement;
    }
    return fallback || (isOurs(startEl) ? null : startEl);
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

  function lensTextFor(block, node, offset) {
    var text = normText(block.innerText || block.textContent);
    if (!text) return '';
    if (text.length <= 95) return text;
    var total = (block.textContent || '').length || 1;
    var pre = '';
    if (node && node.nodeType === 3) {
      try {
        var rg = doc.createRange();
        rg.selectNodeContents(block);
        rg.setEnd(node, offset);
        pre = rg.toString();
      } catch (e) { pre = ''; }
    }
    var frac = Math.min(1, Math.max(0, pre.length / total));
    var idx = Math.round(frac * text.length);
    var start = Math.max(0, idx - 28);
    var end = Math.min(text.length, start + WINDOW_LEN);
    if (start > 0) {
      var sp = text.indexOf(' ', start);
      if (sp !== -1 && sp < start + 10) start = sp + 1;
    }
    if (end < text.length) {
      var sp2 = text.lastIndexOf(' ', end);
      if (sp2 > start + 30) end = sp2;
    }
    return (start > 0 ? '… ' : '') + text.slice(start, end).trim() + (end < text.length ? ' …' : '');
  }

  function placeLens(x, y) {
    var vw = window.innerWidth || root.clientWidth || 390;
    var vh = window.innerHeight || root.clientHeight || 844;
    var w = Math.min(vw * 0.92, 420);
    var h = lens.getBoundingClientRect().height || 120;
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
    var txt = block ? lensTextFor(block, c.node, c.offset) : '';
    if (!txt) { lens.classList.remove('on'); return; }
    if (lensTextEl.textContent !== txt) lensTextEl.textContent = txt;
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
