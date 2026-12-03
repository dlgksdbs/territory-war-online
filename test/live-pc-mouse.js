'use strict';

/* =============================================================================
   🌐 라이브 검증 — 🖱️ PC 좌/우클릭 · 🩶 PVP 회색 바닥 (2026-12-03)
   실행: node test/live-pc-mouse.js
   ============================================================================= */

const puppeteer = require('/workspace/.cache/uitest/node_modules/puppeteer');
const fs = require('fs');
const path = require('path');
const https = require('https');

const URL_ = process.env.LIVE_URL || 'https://territory-war-online-production.up.railway.app/';
const SHOTS = process.env.LIVE_SHOTS || '/workspace/screenshots-battle-arena-2026-12-03-pc-mouse-live';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0;
const T0 = Date.now();
function ok(name, cond, extra) {
  if (!cond) { console.error('  ✗ ' + name, extra == null ? '' : JSON.stringify(extra)); throw new Error('테스트 실패: ' + name); }
  passed++;
  console.log('  ✓ ' + name + (extra === undefined ? '' : ' ' + JSON.stringify(extra)) + '  [' + ((Date.now() - T0) / 1000).toFixed(1) + 's]');
}
const get = (u) => new Promise((res, rej) => {
  https.get(u, (r) => { let d = ''; r.on('data', (c) => (d += c)); r.on('end', () => res({ code: r.statusCode, body: d })); }).on('error', rej);
});

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });

  /* 1) 서빙되는 코드가 새 판인지 (캐시 무효화 확인) */
  const home = await get(URL_);
  const build = (home.body.match(/name="build" content="([^"]+)"/) || [])[1];
  ok('라이브 홈 200 + 빌드 태그', home.code === 200 && !!build, { build });
  const served = await get(new URL('/src/main.js?v=' + build, URL_).href);
  ok('라이브 main.js 에 PC 마우스 코드가 실려 있다', /_bindMouse/.test(served.body), { bytes: served.body.length });
  const oct = await get(new URL('/src/octagon.js?v=' + build, URL_).href);
  ok('라이브 octagon.js 가 회색(#808080) 매트', /0x808080/.test(oct.body) && /toneMapped: false/.test(oct.body));

  const browser = await puppeteer.launch({
    headless: 'new', protocolTimeout: 900000,
    executablePath: '/workspace/.cache/puppeteer/chrome/linux-148.0.7778.97/chrome-linux64/chrome',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
  });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/AudioContext|WebGL|Shader|VALIDATE|could not be created/.test(m.text())) errors.push('console: ' + m.text()); });
  await page.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1 });
  await page.goto(URL_, { waitUntil: 'domcontentloaded', timeout: 60000 });
  for (let i = 0; i < 150; i++) {
    if (await page.evaluate(() => !!(window.BA && window.BA.pvp)).catch(() => false)) break;
    await sleep(500);
  }
  ok('라이브에서 BA API 가 뜬다', await page.evaluate(() => !!(window.BA && window.BA.mouse)));
  ok('라이브 빌드 태그가 홈과 같다', (await page.evaluate(() => window.BA.build)) === build, { meta: build, app: await page.evaluate(() => window.BA.build) });

  /* 2) 솔로 전장 — 좌클릭 때리기 / 우클릭 막기 / 포인터 락 */
  await page.evaluate(() => window.BA.redeem('2012'));
  await sleep(300);
  await page.evaluate(() => window.BA.start({ cls: 'soldier', ally: 2, enemy: 0 }));
  await page.waitForFunction(() => window.BA.state() && window.BA.state().state === 'battle', { timeout: 90000 });
  ok('PC 화면 인식 + 조작 안내', (await page.evaluate(() => window.BA.mouse())).isMouseDevice === true &&
    (await page.evaluate(() => window.BA.mouse())).hint === true);
  await page.evaluate(() => { window.__sw = 0; const b = window.BA.battle; const o = b.startAttack.bind(b); b.startAttack = (u) => { const r = o(u); if (r) window.__sw++; return r; }; });
  await page.mouse.move(640, 400);
  await page.mouse.down({ button: 'left' });
  const locked = await page.waitForFunction(() => window.BA.mouse().locked === true, { timeout: 8000, polling: 100 }).then(() => true).catch(() => false);
  const down = await page.evaluate(() => window.BA.mouse());
  ok('좌클릭 → 마우스 잠금 + 때리기 입력', locked === true && down.attack === true, down);
  const swung = await page.waitForFunction(() => window.__sw >= 1, { timeout: 15000, polling: 120 }).then(() => true).catch(() => false);
  ok('좌클릭이 실제 공격으로 나간다', swung === true, { swings: await page.evaluate(() => window.__sw) });
  await page.screenshot({ path: path.join(SHOTS, '01-live-left-click.png') });
  await page.mouse.up({ button: 'left' });
  await sleep(300);
  await page.mouse.down({ button: 'right' });
  await sleep(250);
  await page.evaluate(() => window.BA.debug.advance(0.2));
  const rDown = await page.evaluate(() => ({ m: window.BA.mouse(), g: !!window.BA.state().player.guard }));
  ok('우클릭 → 막기', rDown.m.guard === true && rDown.g === true, rDown);
  await page.screenshot({ path: path.join(SHOTS, '02-live-right-click-guard.png') });
  await page.mouse.up({ button: 'right' });
  const ctx = await page.evaluate(() => {
    const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 });
    document.getElementById('gl').dispatchEvent(ev);
    return ev.defaultPrevented;
  });
  ok('전장 우클릭 메뉴 차단', ctx === true);
  await page.evaluate(() => document.exitPointerLock && document.exitPointerLock());
  await sleep(300);
  await page.evaluate(() => window.BA.home());
  await page.close().catch(() => {});

  /* 3) PVP — 회색 바닥 */
  const p2 = await browser.newPage();
  p2.on('pageerror', (e) => errors.push('pvp pageerror: ' + e.message));
  await p2.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1 });
  await p2.goto(URL_, { waitUntil: 'domcontentloaded', timeout: 60000 });
  for (let i = 0; i < 150; i++) {
    if (await p2.evaluate(() => !!(window.BA && window.BA.pvp)).catch(() => false)) break;
    await sleep(500);
  }
  await p2.evaluate(() => window.BA.redeem('2012'));
  await sleep(300);
  await p2.evaluate(() => window.BA.pvp.create('한윤'));
  await p2.waitForFunction(() => document.getElementById('pvpLobby').classList.contains('is-on'), { timeout: 40000, polling: 150 });
  await p2.evaluate(() => window.BA.pvp.team('ally'));
  await p2.evaluate(() => window.BA.pvp.conf({ mode: 'kills', killTarget: 30, bots: { ally: 1, enemy: 1 } }));
  await sleep(400);
  await p2.evaluate(() => window.BA.pvp.start());
  await p2.waitForFunction(() => { const s = window.BA.pvp.state(); return s && s.inBattle; }, { timeout: 90000, polling: 200 });
  const floor = await p2.evaluate(() => window.BA.oct());
  ok('라이브 PVP 매트 = 무광 회색 #808080 (조명·톤매핑 없음)',
    floor.floor.mat.color === '#808080' && floor.floor.mat.type === 'MeshBasicMaterial' && floor.floor.mat.toneMapped === false, floor.floor);
  /* 실제 플레이 화면 스크린샷 (전투 이펙트 정리 후) */
  await p2.evaluate(() => {
    const a = window.BA.app;
    a.pvp.applyMe = () => {}; a.pvp.killMe = () => {};
    a.paused = true;
    const p = a.battle.player; p.dead = false; p.deadT = 0; p.hp = p.maxHp; p.hideModel = true;
    for (const u of a.battle.units) if (!u.isPlayer) u.hideModel = true;
    a.fx.clear();
    const hv = document.getElementById('hitVignette'); if (hv) hv.style.opacity = 0;
    document.getElementById('deadVeil').classList.remove('is-on');
    a.camMode = 'fp'; a.camYaw = Math.PI; a.camPitch = -0.26;
  });
  await sleep(900);
  await p2.evaluate(() => window.BA.app.fx.clear());
  await sleep(800);
  await p2.screenshot({ path: path.join(SHOTS, '03-live-pvp-gray-floor.png') });
  await p2.evaluate(() => { const a = window.BA.app; a.debugCam = true; a.cam.position.set(0, 2.2, -1.5); a.cam.lookAt(0, 0.06, 9); a.fx.clear(); });
  await sleep(900);
  await p2.screenshot({ path: path.join(SHOTS, '04-live-pvp-gray-floor-side.png') });
  /* 우클릭 막기 (PVP 규칙) */
  const g = await p2.evaluate(() => {
    const c = window.BA.pvp.client; const p = window.BA.battle.player;
    window.BA.app.paused = false;          // 스크린샷용 일시정지 해제 (입력은 전장이 '진행 중'일 때만 받는다)
    p.dead = false; p.hp = p.maxHp; c.guardCd = 0;
    document.getElementById('gl').dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'mouse', button: 2, bubbles: true, cancelable: true, clientX: 640, clientY: 400 }));
    const on = { active: c.guardActive, input: window.BA.app.input.guard, cd: +c.guardCd.toFixed(2) };
    for (let i = 0; i < 80; i++) c.tick(1 / 60);
    const end = { active: c.guardActive, cd: +c.guardCd.toFixed(2) };
    window.BA.app.mouse.guard = false;
    return { on, end };
  });
  ok('라이브 PVP 우클릭 막기 → 1초 뒤 자동 종료 + 쿨타임', g.on.active === true && g.end.active === false && g.end.cd > 0.05, g);

  ok('콘솔·페이지 오류 0', errors.length === 0, errors.slice(0, 4));
  console.log('\n🌐 라이브 검증 통과 · ' + passed + '개  (build ' + build + ')');
  console.log('   스크린샷: ' + SHOTS);
  await browser.close();
  process.exit(0);
})().catch((err) => { console.error('\n라이브 검증 실패:', err && err.message ? err.message : err); process.exit(1); });
