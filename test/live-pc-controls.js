'use strict';

/* =============================================================================
   🌐 라이브 검증 — 🖥️ PC 화면 터치 버튼 숨김 / 📱 폰 터치 버튼 유지 (2026-12-03)
   -----------------------------------------------------------------------------
   요청: "컴터로 하면 버튼 안 뜨게"
   1) PC(1280×800, 마우스) — 조이스틱·베기·막기·마법 휠이 화면에 없다
      · 우측 상단 공용 버튼(시점👁️·전체화면⛶·메뉴☰)과 HUD·PC 안내 배지는 그대로
   2) 폰(390×844, 터치) — 조이스틱·베기·막기 버튼이 그대로 보인다
   3) 터치 노트북 — 터치로 누르면 버튼이 돌아오고, 마우스로 누르면 다시 사라진다
   실행: node test/live-pc-controls.js
   ============================================================================= */

const puppeteer = require('/workspace/.cache/uitest/node_modules/puppeteer');
const fs = require('fs');
const path = require('path');
const https = require('https');

const URL_ = process.env.LIVE_URL || 'https://territory-war-online-production.up.railway.app/';
const SHOTS = process.env.LIVE_SHOTS || '/workspace/screenshots-battle-arena-2026-12-03-pc-touch-live';
const CHROME = '/workspace/.cache/puppeteer/chrome/linux-148.0.7778.97/chrome-linux64/chrome';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0;
const T0 = Date.now();
function ok(name, cond, extra) {
  if (!cond) {
    console.error('  ✗ ' + name, extra == null ? '' : JSON.stringify(extra));
    throw new Error('테스트 실패: ' + name);
  }
  passed++;
  console.log('  ✓ ' + name + (extra === undefined ? '' : ' ' + JSON.stringify(extra)) +
    '  [' + ((Date.now() - T0) / 1000).toFixed(1) + 's]');
}
const http = require('http');
const get = (u) => new Promise((res, rej) => {
  const mod = /^https:/.test(u) ? https : http;
  mod.get(u, (r) => { let d = ''; r.on('data', (c) => (d += c)); r.on('end', () => res({ code: r.statusCode, body: d })); }).on('error', rej);
});

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });

  /* 1) 라이브가 새 판인지 (배포 전 캐시 방지) */
  const home = await get(URL_);
  const build = (home.body.match(/name="build" content="([^"]+)"/) || [])[1];
  ok('라이브 홈 200 + 빌드 태그', home.code === 200 && !!build, { build });
  const js = await get(new URL('/src/main.js?v=' + build, URL_).href);
  ok('라이브 main.js 에 입력 모드 판별이 실려 있다', /_applyInputMode/.test(js.body) && /_detectInputMode/.test(js.body), { bytes: js.body.length });
  const css = await get(new URL('/src/style.css?v=' + build, URL_).href);
  ok('라이브 style.css 에 PC 터치 버튼 숨김 규칙이 있다', /#app\.is-pc #battle \.joy/.test(css.body), { bytes: css.body.length });

  const browser = await puppeteer.launch({
    headless: 'new', protocolTimeout: 900000,
    executablePath: CHROME,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
  });
  const errors = [];
  const watch = (page, tag) => {
    page.on('pageerror', (e) => errors.push(tag + ' pageerror: ' + e.message));
    page.on('console', (m) => {
      if (m.type() !== 'error') return;
      const t = m.text();
      if (/AudioContext|WebGLProgram|Shader Error|VALIDATE_STATUS|could not be created|Error creating WebGL/.test(t)) return;
      errors.push(tag + ' console: ' + t);
    });
  };
  const boot = async (page) => {
    for (let i = 0; i < 150; i++) {
      if (await page.evaluate(() => !!(window.BA && window.BA.pvp)).catch(() => false)) break;
      await sleep(500);
    }
    await page.evaluate(() => window.BA.redeem('2012'));
    await sleep(300);
    await page.evaluate(() => window.BA.start({ cls: 'soldier', ally: 2, enemy: 0 }));
    await page.waitForFunction(() => window.BA.state() && window.BA.state().state === 'battle', { timeout: 90000 });
    await sleep(1500);
  };

  /* =====================================================================
     A. PC (1280×800, 마우스) — 터치 버튼이 없어야 한다
     ===================================================================== */
  console.log('▶ 🖥️ PC 1280×800 — 터치 버튼 숨김');
  const pc = await browser.newPage();
  watch(pc, 'pc');
  await pc.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1 });
  await pc.goto(URL_, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await boot(pc);
  ok('라이브 PC 화면이 PC 모드로 판별된다', (await pc.evaluate(() => window.BA.mouse())).inputMode === 'pc');
  const pcUi = await pc.evaluate(() => {
    const d = (id) => getComputedStyle(document.getElementById(id)).display;
    const r = (id) => document.getElementById(id).getBoundingClientRect();
    return {
      mode: window.BA.mouse().inputMode,
      touch: window.BA.mouse().touchControls,
      app: document.getElementById('app').className,
      cam: d('camBtn'), fs: d('fsBtn'), menu: d('menuBtn'),
      hp: r('hpText').height, hintText: document.getElementById('pcHint').textContent,
      joyBox: r('joy').height, actionsBox: r('actions').height
    };
  });
  ok('PC — 조이스틱·베기·막기·마법 휠이 화면에 없다',
    pcUi.touch.joy === false && pcUi.touch.actions === false && pcUi.touch.attack === false &&
    pcUi.touch.guard === false && pcUi.joyBox === 0 && pcUi.actionsBox === 0, pcUi.touch);
  ok('PC — 시점·전체화면·메뉴 버튼과 HUD 는 그대로',
    /is-pc/.test(pcUi.app) && pcUi.cam !== 'none' && pcUi.fs !== 'none' && pcUi.menu !== 'none' && pcUi.hp > 0, pcUi);
  ok('PC — 안내 배지가 키 조작을 알려 준다', /Q 스킬/.test(pcUi.hintText) && /우클릭 막기/.test(pcUi.hintText), { text: pcUi.hintText });
  await pc.screenshot({ path: path.join(SHOTS, '01-pc-1280x800-no-touch-controls.png') });

  /* 터치 노트북 — 손가락으로 누르면 버튼이 돌아오고, 마우스로 누르면 다시 사라진다 */
  const hybrid = await pc.evaluate(() => {
    document.getElementById('gl').dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch', button: 0, bubbles: true, clientX: 640, clientY: 400 }));
    document.getElementById('gl').dispatchEvent(new PointerEvent('pointerup', { pointerType: 'touch', button: 0, bubbles: true, clientX: 640, clientY: 400 }));
    return window.BA.mouse();
  });
  ok('터치 입력이면 터치 모드 — 버튼이 다시 보인다',
    hybrid.inputMode === 'touch' && hybrid.touchControls.joy === true && hybrid.touchControls.attack === true, hybrid.touchControls);
  await pc.screenshot({ path: path.join(SHOTS, '02-pc-hybrid-touch-mode.png') });
  await pc.mouse.move(640, 400);
  await pc.mouse.down({ button: 'left' });
  await sleep(200);
  await pc.mouse.up({ button: 'left' });
  await sleep(400);
  const backPc = await pc.evaluate(() => window.BA.mouse());
  ok('마우스로 누르면 다시 PC 모드 — 버튼이 사라진다',
    backPc.inputMode === 'pc' && backPc.touchControls.joy === false && backPc.touchControls.actions === false,
    { mode: backPc.inputMode, ui: backPc.touchControls });
  await pc.evaluate(() => document.exitPointerLock && document.exitPointerLock());
  await pc.evaluate(() => window.BA.home());
  await sleep(300);
  await pc.close().catch(() => {});

  /* =====================================================================
     B. 폰 (390×844, 터치) — 터치 버튼이 그대로 있어야 한다
     ===================================================================== */
  console.log('▶ 📱 폰 390×844 — 터치 버튼 유지');
  const ph = await browser.newPage();
  watch(ph, 'phone');
  await ph.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await ph.goto(URL_, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await boot(ph);
  const phUi = await ph.evaluate(() => {
    const m = window.BA.mouse();
    const b = (id) => document.getElementById(id).getBoundingClientRect();
    return {
      mode: m.inputMode, touch: m.touchControls, hint: m.hint,
      joy: Math.round(b('joy').height), attack: Math.round(b('attackBtn').height),
      guard: Math.round(b('guardBtn').height), app: document.getElementById('app').className
    };
  });
  ok('폰 — 터치 모드로 판별된다', phUi.mode === 'touch' && /is-touch/.test(phUi.app), { mode: phUi.mode });
  ok('폰 — 조이스틱·베기·막기 버튼이 그대로 보인다',
    phUi.touch.joy === true && phUi.touch.actions === true && phUi.touch.attack === true && phUi.touch.guard === true &&
    phUi.joy > 0 && phUi.attack > 0 && phUi.guard > 0, phUi);
  ok('폰 — PC 안내 배지는 뜨지 않는다', phUi.hint === false);
  await ph.screenshot({ path: path.join(SHOTS, '03-mobile-390x844-touch-controls.png') });

  ok('콘솔·페이지 오류 0', errors.length === 0, errors.slice(0, 4));
  console.log('\n🌐 라이브 PC/터치 조작 검증 통과 · ' + passed + '개  (build ' + build + ')');
  console.log('   스크린샷: ' + SHOTS);
  await browser.close();
  process.exit(0);
})().catch((err) => { console.error('\n라이브 검증 실패:', err && err.message ? err.message : err); process.exit(1); });
