'use strict';

/* =============================================================================
   🌀 시야 고정 검증 — "화면·시야 전체가 선풍기처럼 돈다" (2026-11-29 제보)
   -----------------------------------------------------------------------------
   사용자가 '화면·시야 전체가 돈다'를 골랐다. 이 테스트는 **손으로 드래그하지 않으면
   시야 yaw 가 절대 변하지 않는다**는 것을 390×844 실브라우저에서 못 박는다.

   1) 가만히 있기            → yaw 불변
   2) 조이스틱으로 이동       → yaw 불변 (걷는 동안 화면이 돌지 않는다)
   3) 공격 버튼 꾹 누르기     → yaw 불변 (조준 보정이 시야를 돌리지 않는다)
   4) 버튼 둘레·버튼 위에서 시작한 드래그 → 시야가 돈다 (터치가 잠기지 않는다 · 버튼 클릭은 취소)
   (터치 전용 검증은 test/mobile-look-touch.js — 브라우저 세션이 길어지면 헤드리스가 버티지 못해 분리)
   5) 화면 가운데 드래그      → yaw 가 '그때만' 바뀐다 (기능 유지)
   6) 관전 모드 6초 대기      → 자동 회전 없음 (spectate.yaw 불변 · autoSpectate=false)
   7) 관전 모드 조이스틱 비행 → yaw 불변
   8) yaw 값이 -π..π 로 접혀 있다 (프레임마다 2π 씩 불어나지 않는다)
   9) 바닥 장식(룬·발디딤 링·젖은 원판)이 지면에 밀착하고 룬이 돌지 않는다
   9-5) 그림자 맵이 텍셀 스냅 + 충분한 bias (걸을 때 바닥 그림자가 기어다니지 않는다)
   10) 콘솔 오류 0
   실행: node test/mobile-look-lock.js
   ============================================================================= */

const puppeteer = require('/workspace/.cache/uitest/node_modules/puppeteer');
const fs = require('fs');
const path = require('path');

const ROOT = process.env.ARENA_ROOT || path.join(__dirname, '..');
const SHOTS = process.env.LOOK_SHOTS || '/workspace/screenshots-battle-arena-2026-11-29-look';
const PORT = Number(process.env.LOOK_PORT || 3625);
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
  page.on('pageerror', (e) => { errors.push('pageerror: ' + e.message); });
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
  /* 적군 0 = 연습 모드 — 테스트 중 사망/부활로 시선이 리셋되지 않게 (입력 검증이 목적) */
  await page.evaluate(() => window.BA.start({ cls: 'knight', ally: 4, enemy: 0 }));
  await page.waitForFunction(() => window.BA.state() && window.BA.state().state === 'battle', { timeout: 30000 });
  await sleep(1200);

  const shot = (n) => page.screenshot({ path: path.join(SHOTS, n + '.png') }).catch(() => {});
  const view = () => page.evaluate(() => window.BA.view());
  const st = () => page.evaluate(() => {
    const s = window.BA.state();
    const a = window.BA.app;
    return { frames: s.frames, px: +a.battle.player.x.toFixed(3), pz: +a.battle.player.z.toFixed(3), mode: a.camMode };
  });
  /* 사망으로 시선이 리셋되지 않게 목숨을 크게 (테스트 중 전투가 계속 돌아간다) */
  const keepAlive = () => page.evaluate(() => {
    const b = window.BA.app.battle;
    if (b && b.player) { b.player.maxHp = 1e9; b.player.hp = 1e9; b.player.dead = false; }
  });
  /* 실제 프레임을 강제로 여러 장 진행 (소프트웨어 GL 이 느려서 시간만으로는 부족) */
  const frames = (n) => page.evaluate((k) => {
    const a = window.BA.app;
    for (let i = 0; i < k; i++) { try { a._frame(); } catch (e) { /* noop */ } }
  }, n);

  console.log('▶ 🌀 시야 고정 — 390×844 실브라우저');
  const v0 = await view();
  ok('1인칭 전장이 열렸다 (view.mode=fp · yaw 값이 -π..π 안)', v0.mode === 'fp' && Math.abs(v0.camYaw) <= Math.PI + 1e-6, v0);
  await shot('01-battle');

  /* ---------- 1) 가만히 있기 ---------- */
  await frames(12);
  const v1 = await view();
  ok('① 가만히 있어도 시야가 돌지 않는다', v1.camYaw === v0.camYaw && v1.camRotY === v0.camRotY, { before: v0.camYaw, after: v1.camYaw });

  /* ---------- 2) 조이스틱 이동 ---------- */
  const joy = await page.evaluate(() => {
    const el = document.getElementById('joy'); const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, h: r.height };
  });
  const before2 = await st();
  await page.mouse.move(joy.x, joy.y);
  await page.mouse.down();
  await page.mouse.move(joy.x, joy.y - joy.h * 0.42, { steps: 4 });
  await frames(8);
  const v2 = await view();
  const after2 = await st();
  await page.mouse.up();
  await sleep(120);
  ok('② 조이스틱으로 걸어도 시야는 그대로 (바닥이 돌지 않는다)',
    v2.camYaw === v0.camYaw && v2.camRotY === v0.camRotY, { before: v0.camYaw, after: v2.camYaw });
  ok('②-1 걷기는 실제로 된다 (플레이어가 움직였다)', Math.hypot(after2.px - before2.px, after2.pz - before2.pz) > 0.25,
    { from: [before2.px, before2.pz], to: [after2.px, after2.pz] });
  await shot('02-walk');

  await keepAlive();
  /* ---------- 3) 공격 버튼 꾹 ---------- */
  const atk = await page.evaluate(() => {
    const b = document.getElementById('attackBtn'); const r = b.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, l: r.left, r: r.right, t: r.top, b: r.bottom };
  });
  await page.mouse.move(atk.x, atk.y);
  await page.mouse.down();
  await frames(8);
  const v3 = await view();
  await page.mouse.up();
  await sleep(120);
  ok('③ 공격 버튼을 꾹 눌러도 시야는 그대로 (조준 보정이 화면을 돌리지 않는다)',
    v3.camYaw === v0.camYaw && v3.camRotY === v0.camRotY, { before: v0.camYaw, after: v3.camYaw });

  await keepAlive();
  /* ---------- 4) 버튼 둘레에서 시작한 드래그 → 이제는 시야가 돈다 ---------- */
  const mx = atk.l - 11;                    // 버튼 바로 왼쪽 11px
  const v4a = await view();
  await page.mouse.move(mx, atk.y);
  await page.mouse.down();
  await page.mouse.move(mx, atk.y - 90, { steps: 6 });   // 위로 크게 긁으면
  await frames(6);
  const v4 = await view();
  await page.mouse.up();
  await sleep(120);
  ok('④ 공격 버튼을 살짝 빗나간 드래그로도 시야가 돈다 (터치가 잠기지 않는다)',
    Math.abs(v4.camYaw - v4a.camYaw) > 0.1 || Math.abs(v4.pitch - v4a.pitch) > 0.1,
    { before: v4a.camYaw, after: v4.camYaw, missAt: mx });

  await keepAlive();
  /* ---------- 4-1) 상단 아이콘 버튼 위에서 시작한 드래그 ---------- */
  const fsBtn = await page.evaluate(() => {
    const r = document.getElementById('fsBtn').getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  const v4b = await view();
  await page.mouse.move(fsBtn.x, fsBtn.y);
  await page.mouse.down();
  await page.mouse.move(fsBtn.x - 70, fsBtn.y + 40, { steps: 7 });
  await frames(3);
  const v4c = await view();
  await page.mouse.up();
  await sleep(200);
  const fsAfter = await page.evaluate(() => !!(document.fullscreenElement || document.documentElement.classList.contains('is-pseudo-fullscreen')));
  ok('④-1 전체화면 버튼 위에서 밀어도 시야가 돈다 (버튼은 눌리지 않는다)',
    Math.abs(v4c.camYaw - v4b.camYaw) > 0.1 && fsAfter === false,
    { before: v4b.camYaw, after: v4c.camYaw, fullscreen: fsAfter });

  await keepAlive();
  /* ---------- 5) 화면 가운데 드래그 → 그때만 돈다 ---------- */
  const v5a = await view();
  await page.mouse.move(200, 380);
  await page.mouse.down();
  await page.mouse.move(280, 380, { steps: 8 });
  await frames(4);
  const v5 = await view();
  await page.mouse.up();
  await sleep(150);
  ok('⑤ 화면 가운데를 드래그하면 시야가 그때만 돈다 (기능 유지)',
    Math.abs(v5.camYaw - v5a.camYaw) > 0.15, { before: v5a.camYaw, after: v5.camYaw });
  await shot('03-after-drag');

  /* 드래그 후에도 값이 -π..π 로 접혀 있는지 */
  ok('⑤-1 시야 yaw 값이 -π..π 범위로 접혀 있다 (프레임마다 2π 씩 불어나지 않음)',
    Math.abs(v5.camYaw) <= Math.PI + 1e-6 && Math.abs(v5.camRotY) <= Math.PI + 1e-6,
    { camYaw: v5.camYaw, camRotY: v5.camRotY });

  await keepAlive();
  /* ---------- 6) 관전 모드 자동 회전 없음 ---------- */
  await page.evaluate(() => window.BA.setCameraMode('spectate'));
  await sleep(400);
  const s0 = await view();
  await frames(10);
  await page.evaluate(() => { const a = window.BA.app; if (a.spectate) a._spectateIdle = 30; });  // 오래 가만히 있던 상황
  await frames(14);
  const s1 = await view();
  ok('⑥ 관전 모드에서 가만히 있어도 시야가 저절로 돌지 않는다 (자동 회전 제거)',
    s0.spectate && s1.spectate && s1.spectate.yaw === s0.spectate.yaw && s1.autoSpectate === false,
    { before: s0.spectate && s0.spectate.yaw, after: s1.spectate && s1.spectate.yaw, auto: s1.autoSpectate });
  await shot('04-spectate-idle');

  /* ---------- 7) 관전 비행 중에도 yaw 불변 ---------- */
  await page.mouse.move(joy.x, joy.y);
  await page.mouse.down();
  await page.mouse.move(joy.x, joy.y - joy.h * 0.4, { steps: 4 });
  await frames(8);
  const s2 = await view();
  await page.mouse.up();
  await sleep(120);
  ok('⑦ 관전 모드로 조이스틱 비행을 해도 시야가 돌지 않는다',
    s2.spectate && s2.spectate.yaw === s1.spectate.yaw, { before: s1.spectate && s1.spectate.yaw, after: s2.spectate && s2.spectate.yaw });

  await keepAlive();
  /* ---------- 8) 다시 1인칭으로 ---------- */
  await page.evaluate(() => window.BA.setCameraMode('fp'));
  await frames(6);
  const v8 = await view();
  ok('⑧ 1인칭 복귀 후에도 yaw 는 -π..π 범위', v8.mode === 'fp' && Math.abs(v8.camYaw) <= Math.PI + 1e-6, v8);

  /* ---------- 9) 바닥 장식이 지면에 밀착 ---------- */
  const deco = await page.evaluate(() => {
    const a = window.BA.app;
    const scene = a.scene;
    const ground = window.BA.ground;
    const out = {};
    const rune = a.world && a.world.rune;
    if (rune) {
      const rot = rune.rotation.z;
      const before = rune.rotation.z;
      a.world.update(0.016, 1234.5, a.cam.position);
      out.rune = { rotBefore: +before.toFixed(4), rotAfter: +rune.rotation.z.toFixed(4), y: +rune.position.y.toFixed(3) };
      /* 정점이 지형 높이 + 0.03 에 붙어 있는지 (로컬 z = 월드 높이) */
      const pos = rune.geometry.attributes.position;
      let worst = 0;
      for (let i = 0; i < pos.count; i += 7) {
        const wx = pos.getX(i), wy = pos.getZ(i);
        const g = ground(wx, -pos.getY(i)) + 0.03;
        worst = Math.max(worst, Math.abs(wy - g));
      }
      out.rune.vertexGap = +worst.toFixed(4);
    }
    const damp = scene.getObjectByName('floorDamp');
    if (damp) {
      const pos = damp.geometry.attributes.position;
      let worst = 0;
      for (let i = 0; i < pos.count; i += 11) {
        const wx = pos.getX(i), wy = damp.position.y + pos.getZ(i);
        const g = ground(wx, -pos.getY(i)) + 0.015;
        worst = Math.max(worst, Math.abs(wy - g));
      }
      out.damp = { vertexGap: +worst.toFixed(4), y: +damp.position.y.toFixed(3), type: damp.material.type };
    }
    /* 발디딤 링도 같은 방식 */
    let dais = null;
    scene.traverse((o) => {
      if (!dais && o.isMesh && o.geometry && o.geometry.type === 'RingGeometry' && o.rotation.x < -1.5) {
        const pos = o.geometry.attributes.position;
        const params = o.geometry.parameters;
        if (params && params.innerRadius > 11 && params.innerRadius < 12) dais = o;
      }
    });
    if (dais) {
      const pos = dais.geometry.attributes.position;
      let worst = 0;
      for (let i = 0; i < pos.count; i += 11) {
        const wx = pos.getX(i), wy = dais.position.y + pos.getZ(i);
        const g = ground(wx, -pos.getY(i)) + 0.02;
        worst = Math.max(worst, Math.abs(wy - g));
      }
      out.dais = { vertexGap: +worst.toFixed(4), y: +dais.position.y.toFixed(3) };
    }
    return out;
  });
  ok('⑨-1 룬 마법진이 더 이상 돌지 않는다', deco.rune && deco.rune.rotAfter === 0, deco.rune);
  ok('⑨-2 룬이 지면에 밀착 (정점 오차 < 8cm)', deco.rune && deco.rune.vertexGap < 0.08, deco.rune);
  ok('⑨-3 젖은 원판이 지면에 밀착 (정점 오차 < 8cm)', !!deco.damp && deco.damp.vertexGap < 0.08, deco.damp);
  ok('⑨-4 발디딤 링이 지면에 밀착 (정점 오차 < 8cm)', !!deco.dais && deco.dais.vertexGap < 0.08, deco.dais);

  /* ---------- 9-5) 그림자 맵 — 텍셀 스냅 · mobile 안전 bias ---------- */
  const sh = await page.evaluate(() => {
    const a = window.BA.app;
    const k = a.world && a.world.key;
    if (!k) return null;
    const cam = k.shadow.camera;
    const texel = (cam.right - cam.left) / k.shadow.mapSize.x;
    const dir = k.position.clone().sub(k.target.position).normalize();
    const right = new window.__THREE.Vector3().crossVectors(new window.__THREE.Vector3(0, 1, 0), dir).normalize();
    const up = new window.__THREE.Vector3().crossVectors(dir, right).normalize();
    const t = k.target.position.clone();
    const ga = t.dot(right) / texel, gb = t.dot(up) / texel;
    return {
      bias: k.shadow.bias, normalBias: k.shadow.normalBias,
      left: cam.left, right: cam.right, span: cam.right - cam.left, texel: +texel.toFixed(4),
      offA: Math.abs(ga - Math.round(ga)), offB: Math.abs(gb - Math.round(gb))
    };
  });
  ok('⑨-5 그림자 카메라가 텍셀 격자에 스냅된다 (걸을 때 그림자가 기어다니지 않음)',
    !!sh && sh.offA < 0.02 && sh.offB < 0.02, sh);
  ok('⑨-6 바닥 acne 방지 bias (normalBias ≥ 0.08 · 그림자 영역 ±40 이하)',
    !!sh && sh.normalBias >= 0.08 && sh.span <= 80, sh);
  await shot('05-floor');

  /* ---------- 10) 콘솔 오류 ---------- */
  ok('⑩ 콘솔·페이지 오류가 없다', errors.length === 0, errors.slice(0, 4));

  console.log('\n🌀 시야 고정 테스트 통과 · ' + passed + '개');
  await browser.close();
  stop();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
