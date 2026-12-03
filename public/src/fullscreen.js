/* =============================================================================
   fullscreen.js — 🖥️ 전체화면 토글 (안드로이드 크롬 · 사파리 · 인앱 브라우저 · 📱 아이폰)
   -----------------------------------------------------------------------------
   · 표준 Fullscreen API 와 webkit 접두어 API 를 같은 코드로 다룬다.
   · 🍎 아이폰 사파리는 요소 전체화면(requestFullscreen / webkitRequestFullscreen)이
     아예 없다(fullscreenEnabled === false). 그런 환경에서는 '의사 전체화면
     (pseudo-fullscreen)'으로 들어간다:
       html·#app 에 is-pseudo-fullscreen → #app 은 position:fixed; inset:0;
       높이는 visualViewport(실제로 보이는 영역) 기준 → 주소창이 접히면 같이 넓어진다.
   · 🍎 2026-12-04 아이폰 정밀 개선:
       - 예전 CSS 는 html·body 를 position:fixed + overflow:hidden 으로 잠가서
         window.scrollTo(0,1) 이 아무 일도 못 했다 → 사파리 상·하단 바가 그대로 남았다.
         이제 의사 전체화면에서만 body 에 120px 스크롤 여유를 주고 그만큼 아래로 밀어
         사파리 바를 접는다 (#app 은 fixed 라 보이는 화면은 움직이지 않는다).
       - 홈 화면에 추가(standalone)로 실행되면 그 자체가 진짜 전체화면이다 → isFullscreen().
   · 버튼 상태(aria-pressed · 아이콘 · 라벨)는 실제 전체화면과 똑같이 바뀌고,
     다시 누르면 해제된다. 전체화면·의사 전체화면 둘 다 '켜짐'으로 본다.
   · API 를 막는 환경(인앱 브라우저 · 헤드리스)에서도 예외를 던지지 않는다.
   ============================================================================= */

const CHANGE_EVENTS = ['fullscreenchange', 'webkitfullscreenchange', 'mozfullscreenchange', 'MSFullscreenChange'];
const ERROR_EVENTS = ['fullscreenerror', 'webkitfullscreenerror', 'mozfullscreenerror', 'MSFullscreenError'];
const PSEUDO_CLASS = 'is-pseudo-fullscreen';
const VH_VAR = '--ba-vh';
/* 의사 전체화면에서 확보하는 스크롤 여유 — 사파리가 상·하단 바를 접으려면 문서가
   조금은 스크롤돼야 한다. #app 은 fixed 라서 이 여백은 화면에 보이지 않는다. */
const SCROLL_ROOM = 120;

let pseudo = false;                    // 의사 전체화면 중인가
let onceNudge = null;                  // 의사 전체화면 첫 터치에서 한 번 더 밀어 주는 리스너 정리
const syncers = new Set();             // 버튼 상태를 다시 칠할 토글들

function root() {
  return document.documentElement || document.body || null;
}

/* 실제(브라우저) 전체화면 안에 있는가 — 표준 + 접두어 + 구형 사파리 플래그 */
function nativeFullscreen() {
  const d = document;
  return !!(d.fullscreenElement || d.webkitFullscreenElement || d.mozFullScreenElement || d.msFullscreenElement ||
    d.webkitIsFullScreen === true || d.mozFullScreen === true || d.msFullscreen === true);
}

/* 🍎 아이폰·아이패드인가 (아이패드 13+ 의 데스크톱 UA 포함) */
export function isIOS() {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/iPad|iPhone|iPod/.test(ua)) return true;
  return /Macintosh/.test(ua) && (navigator.maxTouchPoints || 0) > 1;
}

/* 🏠 홈 화면에 추가해서 실행 중인가 — 그 자체가 상·하단 바 없는 진짜 전체화면 */
export function isStandalone() {
  if (typeof window === 'undefined') return false;
  try {
    if (window.navigator.standalone === true) return true;      // iOS 사파리 전용 플래그
    const mq = window.matchMedia;
    if (typeof mq === 'function') {
      if (mq('(display-mode: standalone)').matches) return true;
      if (mq('(display-mode: fullscreen)').matches) return true;
      if (mq('(display-mode: minimal-ui)').matches) return true;
    }
  } catch (e) { /* noop */ }
  return false;
}

export function fullscreenElement() {
  const d = document;
  return d.fullscreenElement || d.webkitFullscreenElement || d.mozFullScreenElement || d.msFullscreenElement || null;
}

/* 화면이 '전체화면'인가 — 브라우저 전체화면 + 의사 전체화면 + 홈 화면 앱(standalone) */
export function isFullscreen() {
  return nativeFullscreen() || pseudo || isStandalone();
}

/* 의사 전체화면(아이폰) 중인가 */
export function isPseudoFullscreen() {
  return pseudo;
}

/* 이 브라우저에서 '진짜' 전체화면을 켤 수 있는가 (아이폰 사파리는 false) */
export function fullscreenSupported() {
  if (typeof document === 'undefined') return false;
  const el = root();
  if (!el) return false;
  const enabled = document.fullscreenEnabled !== undefined ? document.fullscreenEnabled
    : document.webkitFullscreenEnabled !== undefined ? document.webkitFullscreenEnabled
      : document.mozFullScreenEnabled !== undefined ? document.mozFullScreenEnabled
        : document.msFullscreenEnabled;
  if (enabled === false) return false;      // 브라우저가 명시적으로 막은 경우 (아이폰 사파리 등)
  return typeof (el.requestFullscreen || el.webkitRequestFullscreen || el.mozRequestFullScreen || el.msRequestFullscreen) === 'function';
}

function callRequest(el) {
  if (typeof el.requestFullscreen === 'function') {
    try {
      return Promise.resolve(el.requestFullscreen({ navigationUI: 'hide' }));
    } catch (e) {
      /* 옵션 인자를 못 받는 구현 — 아래에서 인자 없이 한 번 더 시도한다 */
    }
  }
  const fn = el.webkitRequestFullscreen || el.mozRequestFullScreen || el.msRequestFullscreen;
  if (typeof fn !== 'function') return Promise.reject(new Error('unsupported'));
  try {
    return Promise.resolve(fn.call(el));
  } catch (e) {
    return Promise.reject(e);
  }
}

function callExit() {
  const d = document;
  const fn = d.exitFullscreen || d.webkitExitFullscreen || d.mozCancelFullScreen || d.msExitFullscreen;
  if (typeof fn !== 'function') return Promise.resolve();
  try {
    return Promise.resolve(fn.call(d));
  } catch (e) {
    return Promise.reject(e);
  }
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/* 브라우저 주소창이 접힌 뒤 실제로 보이는 높이를 CSS 변수로 넘긴다 */
function syncViewportVar() {
  if (typeof document === 'undefined') return;
  const vv = window.visualViewport;
  const h = Math.round((vv && vv.height) || window.innerHeight || 0);
  if (h > 0) {
    try { document.documentElement.style.setProperty(VH_VAR, h + 'px'); } catch (e) { /* noop */ }
  }
}

/* body 에 스크롤 여유를 두고 아래로 밀어 사파리 상·하단 바를 접는다.
   · 다시 위로 올리면 바가 되살아나므로 절대 scrollTo(0,0) 으로 되돌리지 않는다 (아래로만).
   · 한 번에 크게 밀면 iOS 가 맨 아래로 튕긴 것으로 보고 되돌리기도 해서 두 단계로 민다. */
function nudgeAddressBar() {
  const go = (y) => { try { window.scrollTo(0, y); } catch (e) { /* noop */ } };
  const step = () => {
    const d = document.documentElement;
    const room = d ? Math.max(0, d.scrollHeight - d.clientHeight) : 0;
    if (!room) return;
    const target = Math.min(SCROLL_ROOM - 24, room);
    if ((window.scrollY || 0) < target) go(target);
  };
  step();
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(step);
  setTimeout(step, 120);
}

function paintAll() {
  for (const fn of syncers) {
    try { fn(); } catch (e) { /* 한 토글이 실패해도 다른 버튼은 맞춘다 */ }
  }
}

/* 사파리 주소창을 위로 밀어 화면을 넓게 쓴다 (주소창은 스크롤할 때만 접힌다) */
function enterPseudo() {
  if (typeof document === 'undefined') return;
  pseudo = true;
  const targets = [document.documentElement, document.body, document.getElementById('app')];
  for (const el of targets) {
    if (!el) continue;
    el.classList.add(PSEUDO_CLASS);
  }
  syncViewportVar();
  nudgeAddressBar();
  /* 주소창이 접히거나 돌려 볼 때 높이가 달라지면 캔버스를 다시 맞춘다 */
  setTimeout(() => { syncViewportVar(); nudgeAddressBar(); paintAll(); }, 260);
  setTimeout(() => { syncViewportVar(); nudgeAddressBar(); paintAll(); }, 620);
  setTimeout(() => { syncViewportVar(); paintAll(); }, 1100);
  paintAll();
  /* 화면을 처음 만질 때 한 번 더 밀어 준다 — iOS 는 실제 터치 뒤에 바를 접는 경우가 있다 */
  if (!onceNudge) {
    const once = () => {
      window.removeEventListener('pointerdown', once, true);
      window.removeEventListener('touchstart', once, true);
      onceNudge = null;
      if (pseudo) setTimeout(nudgeAddressBar, 60);
    };
    window.addEventListener('pointerdown', once, true);
    window.addEventListener('touchstart', once, true);
    onceNudge = () => {
      window.removeEventListener('pointerdown', once, true);
      window.removeEventListener('touchstart', once, true);
      onceNudge = null;
    };
  }
}

function exitPseudo() {
  if (typeof document === 'undefined') return;
  pseudo = false;
  if (onceNudge) onceNudge();
  const targets = [document.documentElement, document.body, document.getElementById('app')];
  for (const el of targets) {
    if (!el) continue;
    el.classList.remove(PSEUDO_CLASS);
  }
  try { window.scrollTo(0, 0); } catch (e) { /* noop */ }
  syncViewportVar();
  paintAll();
}

/* 창 크기·회전·주소창 변화 — 의사 전체화면 중이면 높이 변수를 갱신하고 버튼도 다시 칠한다 */
if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  const onResize = () => {
    if (!pseudo) return;
    syncViewportVar();
    paintAll();
  };
  window.addEventListener('resize', onResize, { passive: true });
  window.addEventListener('orientationchange', onResize, { passive: true });
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', onResize, { passive: true });
    window.visualViewport.addEventListener('scroll', onResize, { passive: true });
  }
  /* 브라우저 전체화면이 끝나면 의사 전체화면도 남기지 않는다 */
  for (const ev of CHANGE_EVENTS) {
    document.addEventListener(ev, () => {
      if (!nativeFullscreen() && pseudo) exitPseudo();
      paintAll();
    });
  }
}

/* 진짜 전체화면을 시도하고, 실제로 들어갔는지까지 확인한다 */
async function tryNative() {
  if (!fullscreenSupported()) return false;
  try {
    await callRequest(root());
  } catch (e) {
    return false;
  }
  if (nativeFullscreen()) return true;
  /* 이벤트가 늦게 오는 구현(iPad) — 잠깐 기다려 본다 */
  for (let i = 0; i < 6; i++) {
    await wait(60);
    if (nativeFullscreen()) return true;
  }
  return false;
}

/* 버튼(들)을 전체화면 토글로 묶는다. 홈 · PVP 대기실 · 전장 HUD 의 버튼이 같은 상태를 쓴다. */
export function createFullscreenToggle(options) {
  const opts = options || {};
  const buttons = (opts.buttons || []).filter(Boolean);
  const onChange = typeof opts.onChange === 'function' ? opts.onChange : () => {};
  const onError = typeof opts.onError === 'function' ? opts.onError : () => {};
  let busy = false;
  let lastErrorAt = 0;

  function paint(active) {
    for (let i = 0; i < buttons.length; i++) {
      const b = buttons[i];
      b.setAttribute('aria-pressed', active ? 'true' : 'false');
      b.classList.toggle('is-on', active);
      const label = active ? '전체화면 끄기' : '전체화면';
      b.title = label;
      b.setAttribute('aria-label', label);
    }
  }

  function sync() {
    const active = isFullscreen();
    paint(active);
    try { onChange(active); } catch (e) { /* 화면 갱신 실패가 토글을 막지 않게 */ }
    return active;
  }

  async function toggle() {
    if (busy) return isFullscreen();     // 연타로 요청이 겹치지 않게
    busy = true;
    try {
      if (isFullscreen()) {
        if (pseudo) exitPseudo();
        else await callExit();
        return sync();
      }
      const native = await tryNative();
      /* 🍎 아이폰 사파리처럼 진짜 전체화면이 없는 환경 — 바로 의사 전체화면으로 */
      if (!native) enterPseudo();
      return sync();
    } catch (e) {
      /* 거부·미지원 — 그래도 의사 전체화면으로 한 번 더 시도한다 (게임 루프는 계속 돈다) */
      if (!isFullscreen()) enterPseudo();
      if (!isFullscreen()) onError('failed', e);
      return sync();
    } finally {
      busy = false;
    }
  }

  for (const ev of CHANGE_EVENTS) document.addEventListener(ev, () => sync());
  for (const ev of ERROR_EVENTS) {
    document.addEventListener(ev, () => {
      const now = Date.now();
      paint(isFullscreen());
      if (now - lastErrorAt < 400) return;   // 표준·접두어 이벤트가 겹쳐 와도 한 번만 알린다
      lastErrorAt = now;
      onError('denied');
    });
  }
  syncers.add(sync);
  sync();

  return {
    toggle, sync, paint, isFullscreen, supported: fullscreenSupported,
    pseudo: isPseudoFullscreen
  };
}
