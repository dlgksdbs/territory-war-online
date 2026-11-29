'use strict';

/* =============================================================================
   🌀 PVP 시야 고정 — 서버 위치 보정·부활로 카메라가 홱 돌지 않는지 (2026-11-29)
   -----------------------------------------------------------------------------
   PVP 는 서버 권위라 위치·각도가 계속 왕복한다. 예전에는
     · 위치가 2.6m 이상 벌어지면 서버 yaw 로 camYaw 를 덮어쓰고
     · 부활하면 서버 스폰 각도로 camYaw 를 다시 잡아
   보정이 올 때마다 화면이 홱 돌았다. 이제는 '보던 시선'을 그대로 유지한다.
   1) 전투 진입 후 시야 yaw
   2) 큰 위치 보정 → 위치만 되돌아오고 시야는 그대로
   3) 부활(스폰 각도가 다름) → 시야는 그대로
   4) 드래그로 돌린 시야도 보정·부활 뒤에 그대로
   5) 콘솔 오류 0
   실행: node test/mobile-pvp-look.js
   ============================================================================= */

const puppeteer = require('/workspace/.cache/uitest/node_modules/puppeteer');
const fs = require('fs');
const path = require('path');

const ROOT = process.env.ARENA_ROOT || path.join(__dirname, '..');
const SHOTS = process.env.PVPLOOK_SHOTS || '/workspace/screenshots-battle-arena-2026-11-29-pvp-look';
const PORT = Number(process.env.PVPLOOK_PORT || 3627);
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
  await sleep(300);
  await page.evaluate(() => window.BA.pvp.create('한윤'));
  await page.waitForFunction(() => {
    const l = document.getElementById('pvpLobby');
    return l && l.classList.contains('is-on') && window.BA.pvp.lobby();
  }, { timeout: 30000, polling: 150 });
  await page.evaluate(() => window.BA.pvp.team('ally'));
  await page.evaluate(() => window.BA.pvp.conf({ mode: 'kills', killTarget: 30, bots: { ally: 0, enemy: 1 } }));
  await sleep(400);
  await page.evaluate(() => window.BA.pvp.start());
  await page.waitForFunction(() => { const s = window.BA.pvp.state(); return s && s.inBattle; }, { timeout: 90000, polling: 200 });
  await page.evaluate(() => { const b = window.BA.app.battle; if (b) for (const u of b.units) if (u.team !== b.player.team) { u.dead = true; u.hp = 0; } });
  await sleep(1200);

  const shot = (n) => page.screenshot({ path: path.join(SHOTS, n + '.png') }).catch(() => {});
  const view = () => page.evaluate(() => window.BA.view());
  const frames = (n) => page.evaluate((k) => {
    const a = window.BA.app;
    for (let i = 0; i < k; i++) { try { a._frame(); } catch (e) { /* noop */ } }
  }, n);

  console.log('▶ 🌀 PVP 시야 고정 — 390×844 실브라우저');
  const v0 = await view();
  ok('PVP 옥타곤 전투에 들어왔다 (1인칭 · yaw 정규화)', v0.mode === 'fp' && Math.abs(v0.camYaw) <= Math.PI + 1e-6, v0);
  await frames(6);
  await shot('01-pvp');

  /* 2) 큰 위치 보정 — 서버가 6m 떨어진 곳으로 되돌린다 */
  const snap = await page.evaluate(() => {
    const a = window.BA.app;
    const p = a.battle.player;
    const beforeYaw = window.BA.view().camYaw;
    const ox = p.x, oz = p.z;
    p.x = ox + 5.0; p.z = oz + 3.0;                    // 클라이언트가 크게 벌어졌다고 가정
    /* 서버 상태 메시지의 '나' 항목 — 위치는 원래대로, 각도는 정반대로 */
    window.BA.pvp.client.applyMe({ mx: 1000, hp: 1000, x: ox, z: oz, w: beforeYaw, g: 0, gc: 0, fz: 0 });
    return { beforeYaw, afterYaw: window.BA.view().camYaw, x: +p.x.toFixed(2), z: +p.z.toFixed(2), ox: +ox.toFixed(2), oz: +oz.toFixed(2) };
  });
  ok('② 큰 위치 보정이 와도 시야 yaw 는 그대로 (위치만 되돌아온다)',
    snap.afterYaw === snap.beforeYaw, snap);
  ok('②-1 위치는 서버 값으로 되돌아온다', Math.abs(snap.x - snap.ox) < 0.2 && Math.abs(snap.z - snap.oz) < 0.2, snap);
  await frames(4);

  /* 3) 부활 — 서버 스폰 각도가 지금 보는 각도와 정반대여도 화면이 돌지 않는다 */
  const rev = await page.evaluate(() => {
    const a = window.BA.app;
    const p = a.battle.player;
    const beforeYaw = window.BA.view().camYaw;
    const spawnYaw = beforeYaw + Math.PI;              // 정반대 스폰 각도
    window.BA.pvp.client.reviveMe({ hp: 1000, mx: 1000, x: p.x, z: p.z, w: spawnYaw });
    return { beforeYaw, spawnYaw: +((((spawnYaw + Math.PI) % (Math.PI * 2)) - Math.PI)).toFixed(4), afterYaw: window.BA.view().camYaw, playerYaw: window.BA.view().playerYaw };
  });
  ok('③ 부활해도 보던 시선 그대로 (스폰 각도로 화면이 홱 돌지 않는다)',
    rev.afterYaw === rev.beforeYaw, rev);
  await frames(4);
  await shot('02-pvp-revive');

  /* 4) 드래그로 돌린 뒤에도 보정·부활에 시선이 유지된다 */
  await page.mouse.move(200, 380);
  await page.mouse.down();
  await page.mouse.move(290, 380, { steps: 8 });
  await frames(3);
  await page.mouse.up();
  await sleep(120);
  const v4 = await view();
  ok('④ 드래그로 시야를 돌릴 수 있다 (기능 유지)', Math.abs(v4.camYaw - rev.afterYaw) > 0.15,
    { before: rev.afterYaw, after: v4.camYaw });
  const keep = await page.evaluate(() => {
    const a = window.BA.app;
    const p = a.battle.player;
    const before = window.BA.view().camYaw;
    window.BA.pvp.client.applyMe({ mx: 1000, hp: 1000, x: p.x + 7, z: p.z, w: before + 2.0 });
    window.BA.pvp.client.reviveMe({ hp: 1000, mx: 1000, x: p.x, z: p.z, w: before - 1.5 });
    a._frame();
    return { before, after: window.BA.view().camYaw };
  });
  ok('④-1 보정·부활 뒤에도 드래그한 시선이 유지된다', keep.after === keep.before, keep);

  ok('⑤ 콘솔·페이지 오류가 없다', errors.length === 0, errors.slice(0, 4));
  console.log('\n🌀 PVP 시야 고정 테스트 통과 · ' + passed + '개');
  await browser.close();
  stop();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
