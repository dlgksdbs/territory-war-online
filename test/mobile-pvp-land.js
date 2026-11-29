'use strict';

/* =============================================================================
   🌀 PVP · 가로 · 의사 전체화면 — 실기기 제보 재현 검증 (2026-11-29 2차)
   -----------------------------------------------------------------------------
   사용자 폰 영상: PVP + 가로 + 의사 전체화면에서
     (1) 우측 상단 하늘을 터치 드래그해도 시야가 안 움직였다
     (2) 움직일 때마다 옥타곤 바닥이 선풍기처럼 돌아 보였다 (거대한 부채꼴 그림자 경계)

   이 테스트는 그 두 상황을 그대로 재현한다:
     1) 의사 전체화면(Pseudo) 진입 확인 (인앱 웹뷰 = requestFullscreen 거부 환경)
     2) 터치 드래그 — 우측 상단·중앙·우측·상단 에서 시야가 즉시 돈다
     3) 조이스틱 터치는 이동만 (시야 불변)
     4) 옥타곤 매트가 동적 그림자를 받지 않는다 (acne 부채꼴 제거)
     5) 바닥 안개 스프라이트가 PVP 에서 꺼진다
     6) 그림자 카메라 텍셀 스냅 (걸을 때 그림자가 기어다니지 않는다)
     7) 실제 픽셀: 플레이어를 옮겨도 매트 밝기 단면이 똑같다 (부채꼴이 쓸고 지나가지 않는다)
     8) 콘솔 오류 0
   실행: node test/mobile-pvp-land.js   (npm run test:pvp-land)
   ============================================================================= */

const puppeteer = require('/workspace/.cache/uitest/node_modules/puppeteer');
const fs = require('fs');
const path = require('path');

const ROOT = process.env.ARENA_ROOT || path.join(__dirname, '..');
const SHOTS = process.env.PVPLAND_SHOTS || '/workspace/screenshots-battle-arena-2026-11-29-pvp-land';
const PORT = Number(process.env.PVPLAND_PORT || 3631);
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
  /* 📱 인앱 웹뷰 흉내 — 요소 전체화면 API 가 막혀 있어 의사 전체화면으로 떨어진다 */
  await page.evaluateOnNewDocument(() => {
    const reject = function () { return Promise.reject(new Error('fullscreen not allowed')); };
    try { Element.prototype.requestFullscreen = reject; } catch (e) { /* noop */ }
    try { Element.prototype.webkitRequestFullscreen = reject; } catch (e) { /* noop */ }
  });
  await page.setViewport({ width: 844, height: 390, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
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
  await sleep(300);

  /* 의사 전체화면 진입 (대기실의 ⛶ 버튼과 같은 경로) */
  await page.evaluate(() => { try { window.BA.app.fs.toggle(); } catch (e) { /* noop */ } });
  await sleep(400);
  const pseudo = await page.evaluate(() => document.documentElement.classList.contains('is-pseudo-fullscreen'));
  ok('의사 전체화면으로 들어간다 (인앱 웹뷰 · 전체화면 API 거부 환경)', pseudo === true, { pseudo });

  await page.evaluate(() => window.BA.pvp.start());
  await page.waitForFunction(() => { const s = window.BA.pvp.state(); return s && s.inBattle; }, { timeout: 90000, polling: 200 });
  await sleep(1200);
  /* 서버 상태 적용을 잠시 끊는다 — 사망/부활이 시야를 스폰 각도로 되돌려 드래그 검증을 흐리기 때문.
     (부활 시 스폰 각도로 시야를 잡는 것은 정상 동작이고, 여기서는 '드래그가 먹는지'만 본다) */
  await page.evaluate(() => {
    const p = window.BA.pvp;
    /* 사망·부활 메시지가 시야를 스폰 각도로 되돌리지 않게 (부활 연출은 정상 동작이지만
       여기서는 '드래그가 먹는지'만 본다) */
    if (p) { p.applyMe = () => {}; p.applyState = () => {}; p.onRespawn = () => {}; p.reviveMe = () => {}; }
    const b = window.BA.app.battle;
    if (b && b.player) { b.player.dead = false; b.player.hp = 1e9; b.player.maxHp = 1e9; }
  });
  await sleep(200);

  const shot = (n) => page.screenshot({ path: path.join(SHOTS, n + '.png') }).catch(() => {});
  /* 라운드가 끝나 결과 카드가 떠 있으면 치운다 — 카드/시트는 정상적으로 시점을 막는다 */
  const clearModals = () => page.evaluate(() => {
    const c = window.BA.pvp;
    if (c) { try { c.hideResult(); } catch (e) { /* noop */ } }
    const el = document.getElementById('pvpResult');
    if (el) el.classList.remove('is-on');
    const sh = document.getElementById('menuSheet');
    if (sh) sh.classList.remove('is-on');
    window.BA.app.paused = false;
  });
  const view = () => page.evaluate(() => window.BA.view());
  const frames = (n) => page.evaluate((k) => {
    const a = window.BA.app;
    for (let i = 0; i < k; i++) { try { a._frame(); } catch (e) { /* noop */ } }
  }, n);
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
  /* 드래그가 안 먹었을 때 원인을 볼 수 있게 포인터 이벤트를 기록한다 */
  await page.evaluate(() => {
    window.__ev = [];
    for (const t of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) {
      window.addEventListener(t, (e) => {
        window.__ev.push(t + ':' + e.pointerType + '@' + Math.round(e.clientX) + ',' + Math.round(e.clientY) +
          ' tgt=' + (e.target && (e.target.id || e.target.tagName)));
        if (window.__ev.length > 40) window.__ev.shift();
      }, true);
    }
  });
  const evLog = () => page.evaluate(() => window.__ev.splice(0, window.__ev.length));

  console.log('▶ 🌀 PVP · 가로 844×390 · 의사 전체화면');
  const v0 = await view();
  ok('PVP 옥타곤 1인칭 전투에 들어왔다', v0.mode === 'fp' && Math.abs(v0.camYaw) <= Math.PI + 1e-6, v0);
  await shot('01-pvp-land');

  /* ---------- 바닥: 매트·안개·그림자 ---------- */
  const floor = await page.evaluate(() => {
    const a = window.BA.app;
    const g = a.scene.getObjectByName('pvpOctagon');
    const mat = g && g.getObjectByName('octagonMat');
    const base = g && g.getObjectByName('octagonBase');
    const src = mat && mat.material;
    const col = src && src.color ? src.color : null;
    const lum = col ? (0.299 * col.r + 0.587 * col.g + 0.114 * col.b) * 255 : 255;
    const k = a.world && a.world.key;
    const cam = k && k.shadow.camera;
    const texel = cam ? (cam.right - cam.left) / k.shadow.mapSize.x : 0;
    let mistOn = 0, mistAll = 0;
    a.scene.traverse((o) => {
      if (!o.isSprite || !o.material || !o.material.map) return;
      mistAll++;
      if (o.visible && o.material.color && o.material.color.getHex() === 0xcfbca6) mistOn++;
    });
    let offA = 1, offB = 1;
    if (k) {
      const dir = k.position.clone().sub(k.target.position).normalize();
      const right = new window.__THREE.Vector3().crossVectors(new window.__THREE.Vector3(0, 1, 0), dir).normalize();
      const up = new window.__THREE.Vector3().crossVectors(dir, right).normalize();
      const t = k.target.position.clone();
      const ga = t.dot(right) / texel, gb = t.dot(up) / texel;
      offA = Math.abs(ga - Math.round(ga)); offB = Math.abs(gb - Math.round(gb));
    }
    return {
      matReceive: mat ? mat.receiveShadow : null,
      baseReceive: base ? base.receiveShadow : null,
      matType: src ? src.type : null,
      matMap: !!(src && src.map),
      matLit: src ? (src.type !== 'MeshBasicMaterial') : null,
      matLum: +lum.toFixed(1),
      matColor: col ? '#' + col.getHexString() : null,
      edge: !!(g && g.getObjectByName('octagonEdge')),
      mistOn, mistAll,
      bias: k ? k.shadow.bias : null, normalBias: k ? k.shadow.normalBias : null,
      span: cam ? cam.right - cam.left : null,
      offA: +offA.toFixed(4), offB: +offB.toFixed(4)
    };
  });
  ok('옥타곤 매트가 동적 그림자를 받지 않는다 (부채꼴 acne 제거)', floor.matReceive === false, floor);
  ok('옥타곤 받침도 동적 그림자 없음', floor.baseReceive === false, floor);
  /* 🖤 2026-11-29 "바닥을 그냥 검은 색으로" — 무늬·질감·조명·그림자를 전부 뺀 단색 바닥 */
  ok('옥타곤 바닥은 무늬 없는 단색 (텍스처 없음 · 무조명 MeshBasicMaterial)',
    floor.matMap === false && floor.matType === 'MeshBasicMaterial' && floor.matLit === false, floor);
  ok('옥타곤 바닥 색이 균일한 검정/다크 차콜 (밝기 32 미만)', floor.matLum < 32, { lum: floor.matLum, color: floor.matColor });
  ok('바닥 금빛 테두리 링 제거 (걸을 때 얇은 선이 일렁이지 않는다)', floor.edge === false, floor);
  ok('PVP 에서 바닥 안개 스프라이트가 꺼진다', floor.mistOn === 0, { mistOn: floor.mistOn, mistAll: floor.mistAll });
  ok('그림자 카메라가 텍셀 격자에 물려 있다 (걸을 때 그림자가 기어다니지 않음)',
    floor.offA < 0.02 && floor.offB < 0.02, floor);
  ok('모바일 안전 그림자 bias (normalBias ≥ 0.08 · 영역 ±40 이하)',
    floor.normalBias >= 0.08 && floor.span <= 80, floor);

  /* ---------- 픽셀 검증: 플레이어를 옮겨도 매트 밝기 단면이 그대로 ---------- */
  await clearModals();
  const profile = async (x, z) => page.evaluate((px, pz) => {
    const a = window.BA.app;
    /* 유닛·이펙트를 모두 치워 매트만 남긴다 */
    for (const u of a.battle.units) { if (u !== a.battle.player) { u.removed = true; u.hideModel = true; } }
    try { a.fx.clear(); } catch (e) { /* noop */ }
    try { a.vm.enabled = false; a.vm.root.visible = false; } catch (e) { /* noop */ }
    a.battle.player.x = px; a.battle.player.z = pz;
    a.camMode = 'fp'; a.camPitch = -0.55;
    for (let i = 0; i < 3; i++) { try { a._frame(); } catch (e) { /* noop */ } }
    const gl = a.renderer.getContext();
    const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
    const buf = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf);
    /* 아래쪽 40% (발밑 매트가 화면을 채우는 영역) 의 행별 평균 밝기.
       🗡️ 뷰모델(칼)은 위에서 끄고, 화면 가장자리(케이지·패드)는 빼고 가운데만 본다. */
    const y0 = Math.floor(h * 0.08), y1 = Math.floor(h * 0.36);   // readPixels 는 아래가 0
    const rows = [];
    let spread = 0;
    for (let y = y0; y < y1; y += 4) {
      let sum = 0, n = 0, mn = 255, mx = 0;
      for (let x = Math.floor(w * 0.22); x < Math.floor(w * 0.78); x += 6) {
        const i = (y * w + x) * 4;
        const l = 0.299 * buf[i] + 0.587 * buf[i + 1] + 0.114 * buf[i + 2];
        sum += l; n++;
        if (l < mn) mn = l;
        if (l > mx) mx = l;
      }
      spread = Math.max(spread, mx - mn);
      rows.push(sum / Math.max(1, n));
    }
    const mean = rows.reduce((s, v) => s + v, 0) / rows.length;
    let maxJump = 0;
    for (let i = 1; i < rows.length; i++) maxJump = Math.max(maxJump, Math.abs(rows[i] - rows[i - 1]));
    return { rows: rows.map((v) => +v.toFixed(2)), mean: +mean.toFixed(2), maxJump: +maxJump.toFixed(2), spread: +spread.toFixed(2) };
  }, x, z);

  const p1 = await profile(0, 6);
  const p2 = await profile(0, 2);
  const p3 = await profile(-3, 4);
  const drift = Math.max(
    ...p1.rows.map((v, i) => Math.abs(v - (p2.rows[i] === undefined ? v : p2.rows[i]))),
    ...p1.rows.map((v, i) => Math.abs(v - (p3.rows[i] === undefined ? v : p3.rows[i])))
  );
  ok('매트 밝기 단면에 거대한 부채꼴 경계가 없다 (행별 급변 < 10)',
    p1.rows.length > 10 && p2.rows.length > 10 && p3.rows.length > 10 &&
    p1.maxJump < 10 && p2.maxJump < 10 && p3.maxJump < 10,
    { jump: [p1.maxJump, p2.maxJump, p3.maxJump], rows: [p1.rows.length, p2.rows.length, p3.rows.length] });
  ok('플레이어가 4~5m 움직여도 매트 밝기 단면이 그대로다 (바닥이 쓸고 돌지 않는다)',
    Number.isFinite(drift) && drift < 20, { drift: +drift.toFixed(2), mean: [p1.mean, p2.mean, p3.mean] });
  /* 🖤 단색 검정 바닥 — 화면 가로 방향으로도 색이 균일해야 한다 (무늬·조명 얼룩 없음) */
  ok('바닥이 화면 전체에서 같은 검정색 (가로 편차 < 25 · 평균 밝기 < 60)',
    p1.spread < 25 && p2.spread < 25 && p3.spread < 25 &&
    p1.mean < 60 && p2.mean < 60 && p3.mean < 60,
    { spread: [p1.spread, p2.spread, p3.spread], mean: [p1.mean, p2.mean, p3.mean] });
  await page.evaluate(() => { try { const a = window.BA.app; a.vm.root.visible = true; } catch (e) { /* noop */ } });
  await shot('03-mat-moved');

  /* ---------- 터치 드래그: 사용자가 밀었던 우측 상단부터 ---------- */
  const spots = [
    ['우측 상단 하늘(사용자 제보 지점)', 750, 62, -80, 40],
    ['중앙', 422, 195, -100, 0],
    ['우측 중앙', 700, 250, -90, -30],
    ['상단 중앙', 420, 100, 60, 70],
    ['좌측 상단(점수판 아래)', 120, 150, 80, -40]
  ];
  for (const [name, x, y, dx, dy] of spots) {
    await clearModals();
    const a = await view();
    await touchDrag(x, y, dx, dy);
    const b = await view();
    const moved = Math.abs(b.camYaw - a.camYaw) > 0.1 || Math.abs(b.pitch - a.pitch) > 0.1;
    if (!moved) console.error('    이벤트 기록:', JSON.stringify(await evLog()),
      'dbg', JSON.stringify(await page.evaluate(() => window.BA.app._lookDbg)));
    ok('터치 드래그 — ' + name + ' → 시야가 돈다', moved,
      { at: [x, y], from: a.camYaw, to: b.camYaw });
  }
  await shot('02-after-drag');

  /* 조이스틱 */
  const joy = await page.evaluate(() => { const r = document.getElementById('joy').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, h: r.height }; });
  const vj0 = await view();
  await touchDrag(joy.x, joy.y, 0, -joy.h * 0.4, 6);
  await frames(6);
  const vj1 = await view();
  ok('조이스틱 터치는 시야를 돌리지 않는다 (이동 전용)', vj0.camYaw === vj1.camYaw,
    { before: vj0.camYaw, after: vj1.camYaw });

  /* ---------- 관전 모드: 드래그로 돌고, 손 떼면 자동 회전 없음 ---------- */
  await clearModals();
  await page.evaluate(() => window.BA.setCameraMode('spectate'));
  await sleep(400);
  await clearModals();
  const s0 = await view();
  await touchDrag(500, 200, -110, 30);
  const s1 = await view();
  ok('관전 모드에서도 터치 드래그로 시야가 돈다',
    !!s1.spectate && s1.mode === 'spectate' && Math.abs(s1.spectate.yaw - s0.spectate.yaw) > 0.1,
    { before: s0.spectate && s0.spectate.yaw, after: s1.spectate && s1.spectate.yaw,
      rot: [s0.camRotY, s1.camRotY], mode: [s0.mode, s1.mode] });
  await page.evaluate(() => { const a = window.BA.app; if (a.spectate) a._spectateIdle = 30; });
  await frames(30);
  const s2 = await view();
  ok('손을 떼면 관전 시야가 저절로 돌지 않는다 (자동 회전 없음)',
    s2.spectate.yaw === s1.spectate.yaw && s2.autoSpectate === false,
    { before: s1.spectate.yaw, after: s2.spectate.yaw, auto: s2.autoSpectate });
  await shot('04-spectate');

  ok('콘솔·페이지 오류가 없다', errors.length === 0, errors.slice(0, 4));
  console.log('\n🌀 PVP 가로·의사 전체화면 검증 통과 · ' + passed + '개');

  await browser.close();
  stop();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
