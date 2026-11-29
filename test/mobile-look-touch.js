'use strict';

/* =============================================================================
   🌀 시야 드래그 — 실기기 터치(CDP touch) 전용 검증 (2026-11-29 2차)
   -----------------------------------------------------------------------------
   실제 안드로이드 폰은 마우스가 아니라 터치다. 브라우저가 만드는 pointer 이벤트가
   진짜로 시야를 돌리는지, 화면 곳곳(중앙·우측·상단·좌측·아이콘 버튼 위)에서 확인한다.
     1) 화면 중앙 · 우측 · 상단 · 좌측 · 상단 아이콘 바로 아래 · 전체화면 버튼 위
        어디서 터치 드래그를 시작해도 시야(yaw 또는 pitch)가 즉시 움직인다
     2) 버튼 위에서 시작한 드래그는 버튼을 누르지 않는다 (전체화면이 켜지지 않는다)
     3) 짧은 '톡' 탭은 버튼을 정상적으로 누른다 (메뉴 시트가 열린다)
     4) 조이스틱 터치 드래그는 시야를 돌리지 않는다 (이동 전용)
     5) 콘솔 오류 0
   실행: node test/mobile-look-touch.js   (npm run test:look-touch)
   ============================================================================= */

const puppeteer = require('/workspace/.cache/uitest/node_modules/puppeteer');
const fs = require('fs');
const path = require('path');

const ROOT = process.env.ARENA_ROOT || path.join(__dirname, '..');
const SHOTS = process.env.LOOKTOUCH_SHOTS || '/workspace/screenshots-battle-arena-2026-11-29-look-touch';
const PORT = Number(process.env.LOOKTOUCH_PORT || 3628);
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

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const { createServer } = require(path.join(ROOT, 'server.js'));
  const { server } = createServer();
  await new Promise((res, rej) => { server.once('error', rej); server.listen(PORT, '0.0.0.0', res); });
  const stop = () => { try { server.close(); } catch (e) { /* noop */ } };
  process.on('exit', stop);

  const browser = await puppeteer.launch({
    headless: 'new',
    protocolTimeout: 900000,
    executablePath: '/workspace/.cache/puppeteer/chrome/linux-148.0.7778.97/chrome-linux64/chrome',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
  });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const t = m.text();
    if (/AudioContext|WebGLProgram|Shader Error|VALIDATE_STATUS|could not be created|Error creating WebGL/.test(t)) return;
    errors.push('console: ' + t);
  });
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
  for (let i = 0; i < 90; i++) {
    if (await page.evaluate(() => !!(window.BA && window.BA.pvp)).catch(() => false)) break;
    await sleep(500);
  }
  await page.evaluate(() => window.BA.redeem('2012'));
  await sleep(400);
  /* 👑 작은 병력으로 — 소프트웨어 GL 에서 렌더가 가벼워야 입력이 즉시 처리된다 */
  await page.evaluate(() => window.BA.start({ cls: 'knight', ally: 2, enemy: 2 }));
  await page.waitForFunction(() => window.BA.state() && window.BA.state().state === 'battle', { timeout: 30000 });
  await sleep(1200);

  const view = () => page.evaluate(() => window.BA.view());
  const cdp = await page.createCDPSession();
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', {
    type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1, radiusX: 12, radiusY: 12, force: 1 }]
  });
  const touchDrag = async (x0, y0, dx, dy, steps = 5) => {
    await touch('touchStart', x0, y0);
    for (let i = 1; i <= steps; i++) {
      await touch('touchMove', x0 + (dx * i) / steps, y0 + (dy * i) / steps);
      await sleep(20);
    }
    await touch('touchEnd', 0, 0);
    await sleep(120);
  };
  const tap = async (x, y) => {
    await touch('touchStart', x, y);
    await sleep(60);
    await touch('touchEnd', 0, 0);
    await sleep(400);
  };
  const rects = await page.evaluate(() => {
    const out = {};
    for (const id of ['camBtn', 'fsBtn', 'menuBtn', 'attackBtn', 'joy']) {
      const r = document.getElementById(id).getBoundingClientRect();
      out[id] = [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2), Math.round(r.width)];
    }
    return out;
  });

  console.log('▶ 🌀 터치 드래그 — 390×844 실브라우저 (CDP touch)');
  const v0 = await view();
  ok('1인칭 전장이 열렸다', v0.mode === 'fp', v0);

  const spots = [
    ['중앙', 195, 430, -90, 0],
    ['우측', 330, 300, -80, 30],
    ['상단', 195, 140, 0, 90],
    ['좌측', 60, 470, 90, -40],
    ['상단 중앙(점수판 아래)', 300, 120, -80, 40],
    ['전체화면 버튼 위', rects.fsBtn[0], rects.fsBtn[1], -70, 50],
    ['시점 버튼 위', rects.camBtn[0], rects.camBtn[1], -70, 40],
    ['베기 버튼 위', rects.attackBtn[0], rects.attackBtn[1], -70, -50]
  ];
  for (const [name, x, y, dx, dy] of spots) {
    const a = await view();
    await touchDrag(x, y, dx, dy);
    const b = await view();
    ok('터치 드래그 — ' + name + ' → 시야가 돈다',
      Math.abs(b.camYaw - a.camYaw) > 0.1 || Math.abs(b.pitch - a.pitch) > 0.1,
      { at: [x, y], from: a.camYaw, to: b.camYaw });
  }

  /* 버튼 위 드래그는 버튼을 누르지 않아야 한다 */
  const fsAfter = await page.evaluate(() => !!(document.fullscreenElement || document.documentElement.classList.contains('is-pseudo-fullscreen')));
  ok('버튼 위에서 시작한 드래그는 버튼을 누르지 않는다 (전체화면 그대로 꺼짐)', fsAfter === false, { fullscreen: fsAfter });

  /* 짧은 탭은 버튼을 정상 동작시켜야 한다 */
  await tap(rects.menuBtn[0], rects.menuBtn[1]);
  const menuOn = await page.evaluate(() => document.getElementById('menuSheet').classList.contains('is-on'));
  ok('짧은 탭은 버튼을 정상적으로 누른다 (☰ → 메뉴 시트)', menuOn === true, { menuOn });
  await page.evaluate(() => { document.getElementById('menuSheet').classList.remove('is-on'); window.BA.app.paused = false; });
  await sleep(200);

  /* 조이스틱은 이동 전용 */
  const vj0 = await view();
  await touchDrag(rects.joy[0], rects.joy[1], 0, -rects.joy[2] * 0.4, 4);
  const vj1 = await view();
  ok('조이스틱 터치 드래그는 시야를 돌리지 않는다', vj0.camYaw === vj1.camYaw,
    { before: vj0.camYaw, after: vj1.camYaw });

  await page.screenshot({ path: path.join(SHOTS, '01-touch-drag.png') }).catch(() => {});
  ok('콘솔·페이지 오류가 없다', errors.length === 0, errors.slice(0, 4));
  console.log('\n🌀 터치 드래그 테스트 통과 · ' + passed + '개');

  await browser.close();
  stop();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
