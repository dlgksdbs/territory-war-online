'use strict';

/* =============================================================================
   🖱️ PC 마우스 조작 & 🩶 PVP 회색 바닥 — 실브라우저 검증 (2026-12-03)
   -----------------------------------------------------------------------------
   요청: "베틀아레나 피브이피 바닥색깔 회색으로 컴퓨터키 때리기 좌 막기 우"
   1) PVP 옥타곤 매트가 무광 회색(#808080, 조명·톤매핑 없는 단색)인지
   2) PC 마우스: 좌클릭 = 때리기(누르고 있으면 계속) · 우클릭 = 막기(누르는 동안)
      · 우클릭 컨텍스트 메뉴가 뜨지 않는지
   3) 포인터 락(마우스 잠금) 시점 회전 · 첫 클릭/연속 클릭/홀드가 꼬이지 않는지
      · 잠금 해제(Esc) 뒤에도 드래그 시점·공격이 굳지 않는지
   4) PVP 막기 규칙(최대 1초 유지 + 쿨타임, 공격이 막기를 끊는다)이 그대로인지
   5) 폰 터치(390×844)에서는 마우스 경로가 끼어들지 않는지
   실행: node test/pc-mouse.js
   ============================================================================= */

const puppeteer = require('/workspace/.cache/uitest/node_modules/puppeteer');
const fs = require('fs');
const path = require('path');

const ROOT = process.env.ARENA_ROOT || path.join(__dirname, '..');
const SHOTS = process.env.PCMOUSE_SHOTS || '/workspace/screenshots-battle-arena-2026-12-03-pc-mouse';
const PORT = Number(process.env.PCMOUSE_PORT || 3637);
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

const CHROME = '/workspace/.cache/puppeteer/chrome/linux-148.0.7778.97/chrome-linux64/chrome';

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

  /* =====================================================================
     A. PC 데스크톱 (1280×800, 마우스)
     ===================================================================== */
  console.log('▶ 🖱️ PC 마우스 — 솔로 전장');
  const page = await browser.newPage();
  watch(page, 'desktop');
  await page.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1 });
  await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
  for (let i = 0; i < 120; i++) {
    if (await page.evaluate(() => !!(window.BA && window.BA.pvp)).catch(() => false)) break;
    await sleep(500);
  }
  await page.evaluate(() => {
    window.__ctx = [];
    document.addEventListener('contextmenu', (e) => window.__ctx.push({ prevented: e.defaultPrevented }));
    window.__swings = 0;
  });
  await page.evaluate(() => window.BA.redeem('2012'));
  await sleep(300);
  await page.evaluate(() => window.BA.start({ cls: 'soldier', ally: 2, enemy: 0 }));
  await page.waitForFunction(() => window.BA.state() && window.BA.state().state === 'battle', { timeout: 60000 });
  ok('PC(마우스) 화면으로 인식된다', (await page.evaluate(() => window.BA.mouse())).isMouseDevice === true);
  ok('전장에서 PC 조작 안내가 뜬다', (await page.evaluate(() => window.BA.mouse())).hint === true);
  await sleep(1200);
  /* 적군 0명(연습 모드) — 마우스 입력만 보기 위해 플레이어가 죽지 않는 판에서 시험한다 */
  await page.evaluate(() => { const p = window.BA.battle && window.BA.battle.player; if (p) p.hp = p.maxHp; });
  /* 공격 시작 횟수를 세도록 배틀의 startAttack 을 감싼다 */
  await page.evaluate(() => {
    const b = window.BA.battle;
    const orig = b.startAttack.bind(b);
    b.startAttack = (u) => { const r = orig(u); if (r) window.__swings++; return r; };
  });

  const m = () => page.evaluate(() => window.BA.mouse());
  const view = () => page.evaluate(() => window.BA.view());
  const shot = (n) => page.screenshot({ path: path.join(SHOTS, n + '.png') }).catch(() => {});

  ok('PC(마우스) 화면으로 인식된다', (await m()).isMouseDevice === true, await m());

  /* ---- 🖥️ 요청: "컴터로 하면 버튼 안 뜨게" — PC 에는 모바일 온스크린 조작이 없다 ---- */
  const pcUi = await m();
  ok('PC — 조이스틱·베기·막기 터치 버튼이 화면에 없다', pcUi.inputMode === 'pc' &&
    pcUi.touchControls.joy === false && pcUi.touchControls.actions === false &&
    pcUi.touchControls.attack === false && pcUi.touchControls.guard === false &&
    pcUi.touchControls.skill === false, pcUi.touchControls);
  const pcKeep = await page.evaluate(() => {
    const d = (id) => getComputedStyle(document.getElementById(id)).display;
    const r = (id) => document.getElementById(id).getBoundingClientRect();
    return {
      app: document.getElementById('app').className,
      cam: d('camBtn'), fs: d('fsBtn'), menu: d('menuBtn'),
      hp: r('hpText').height, score: d('battle'),
      joyBox: r('joy').height, actionsBox: r('actions').height
    };
  });
  ok('PC — 시점·전체화면·메뉴 버튼과 HUD 는 그대로 남는다',
    /is-pc/.test(pcKeep.app) && pcKeep.cam !== 'none' && pcKeep.fs !== 'none' && pcKeep.menu !== 'none' &&
    pcKeep.hp > 0, pcKeep);
  ok('PC — 터치 버튼 자리는 화면에서 완전히 빠진다', pcKeep.joyBox === 0 && pcKeep.actionsBox === 0,
    { joy: pcKeep.joyBox, actions: pcKeep.actionsBox });
  await shot('00-pc-no-touch-controls');

  /* ---- 첫 좌클릭: 잠금 + 때리기 ---- */
  await page.mouse.move(640, 400);
  await page.mouse.down({ button: 'left' });
  await sleep(400);
  const down1 = await m();
  ok('좌클릭을 누르면 때리기가 켜진다', down1.attack === true && down1.down.atk === true, down1);
  ok('첫 좌클릭으로 마우스가 잠긴다(포인터 락)', down1.locked === true, { locked: down1.locked });
  const sw1 = await page.evaluate(() => window.__swings);
  /* 소프트웨어 GL 은 프레임이 느리다 — 공격은 다음 프레임에 시작되므로 잠시 기다려 본다 */
  const sw1b = await page.waitForFunction(() => window.__swings >= 1, { timeout: 6000, polling: 100 })
    .then(() => true).catch(() => false);
  ok('첫 좌클릭이 실제 공격으로 나간다', sw1b === true,
    { swings: await page.evaluate(() => window.__swings), attackT: await page.evaluate(() => window.BA.state().player.attackT) });
  await shot('01-first-left-click');

  /* ---- 누르고 있으면 계속 때린다 ----
     소프트웨어 GL 은 게임 시간이 아주 느리게 흐른다(dt 상한 0.05초). 그래서 '누르고 있는 동안'
     의 연속 공격은 같은 입력 경로(cmd.hold)를 쓰는 debug.advance 로 시간을 확실히 돌려 확인한다. */
  await page.evaluate(() => window.BA.debug.advance(3.0));
  const sw2 = await page.evaluate(() => window.__swings);
  ok('좌클릭을 누르고 있으면 계속 때린다', sw2 >= 3, { before: sw1, after: sw2 });
  await page.mouse.up({ button: 'left' });
  await sleep(250);
  const up1 = await m();
  ok('좌클릭을 떼면 때리기가 멈춘다', up1.attack === false && up1.down.atk === false, up1);
  const sw3 = await page.evaluate(() => { window.BA.debug.advance(2.0); return window.__swings; });
  ok('손을 뗀 뒤에는 더 이상 나가지 않는다', sw3 === sw2, { before: sw2, after: sw3 });

  /* ---- 우클릭: 막기 + 컨텍스트 메뉴 없음 ---- */
  await page.mouse.down({ button: 'right' });
  await sleep(200);
  await page.evaluate(() => window.BA.debug.advance(0.2));
  const rDown = await m();
  const guardNow = await page.evaluate(() => !!window.BA.state().player.guard);
  ok('우클릭을 누르면 막기가 켜진다', rDown.guard === true && guardNow === true, { mouse: rDown, playerGuard: guardNow });
  const ctx = await page.evaluate(() => window.__ctx);
  ok('우클릭에 브라우저 컨텍스트 메뉴가 뜨지 않는다(잠금 중에는 이벤트 자체가 없다)',
    ctx.every((c) => c.prevented === true), ctx);
  await page.mouse.up({ button: 'right' });
  await sleep(200);
  const rUp = await m();
  ok('우클릭을 떼면 막기 입력이 풀린다', rUp.guard === false && rUp.down.guard === false, rUp);
  ok('톡 눌러도 잠깐(0.4초)은 막힌다 — 유지 시간이 남아 있다', rUp.guardMinT > 0, { guardMinT: rUp.guardMinT });
  /* 소프트웨어 GL 은 프레임이 느려 게임 시간이 천천히 흐른다 — 유지 시간이 다할 때까지 기다린다 */
  const guardEnded = await page.waitForFunction(() => !window.BA.state().player.guard, { timeout: 25000, polling: 200 })
    .then(() => true).catch(() => false);
  ok('유지 시간이 지나면 막기가 꺼진다', guardEnded === true, { playerGuard: await page.evaluate(() => !!window.BA.state().player.guard) });

  /* ---- 포인터 락 시점 회전 ---- */
  const v0 = await view();
  await page.mouse.move(880, 470, { steps: 6 });
  await sleep(250);
  const v1 = await view();
  ok('마우스 잠금 중 마우스를 움직이면 시야가 돈다', Math.abs(v1.camYaw - v0.camYaw) > 0.05,
    { from: v0.camYaw, to: v1.camYaw });
  const syn = await page.evaluate(() => {
    const before = window.BA.view();
    window.dispatchEvent(new PointerEvent('pointermove', { movementX: 60, movementY: -20, pointerType: 'mouse', bubbles: true }));
    const after = window.BA.view();
    return { before, after };
  });
  ok('포인터 락 이동(movementX/Y)도 좌우·상하 모두 반영된다',
    Math.abs(syn.after.camYaw - syn.before.camYaw) > 0.05 && Math.abs(syn.after.pitch - syn.before.pitch) > 0.02,
    { yaw: [syn.before.camYaw, syn.after.camYaw], pitch: [syn.before.pitch, syn.after.pitch] });
  await shot('02-pointer-lock-look');

  /* ---- 연속 클릭이 꼬이지 않는지 (더블클릭·빠른 연타) ---- */
  const before = await page.evaluate(() => window.__swings);
  for (let i = 0; i < 4; i++) { await page.mouse.down({ button: 'left' }); await page.mouse.up({ button: 'left' }); await sleep(160); }
  const afterRapid = await page.evaluate(() => { window.BA.debug.advance(2.0); return window.__swings; });
  const rapidState = await m();
  ok('빠른 연속 클릭이 공격을 정상적으로 낸다', afterRapid > before, { before, after: afterRapid });
  ok('연속 클릭 뒤에 입력이 굳지 않는다(손 뗀 상태)', rapidState.attack === false && rapidState.guard === false, rapidState);

  /* ---- 잠금 해제(Esc) — 커서 복귀 + 드래그 시점 유지 ---- */
  await page.mouse.down({ button: 'left' });
  await sleep(200);
  await page.evaluate(() => document.exitPointerLock());
  await sleep(300);
  const unlocked = await m();
  ok('Esc(잠금 해제)로 커서가 풀린다', unlocked.locked === false, unlocked);
  ok('잠금이 풀리면 눌린 공격·막기가 함께 풀린다', unlocked.attack === false && unlocked.guard === false, unlocked);
  await page.mouse.up({ button: 'left' });
  await sleep(600);

  /* ---- HUD 버튼 클릭은 공격이 아니다 (커서가 풀린 상태에서) ---- */
  await page.evaluate(() => { window.__swings = 0; });
  const menuRect = await page.evaluate(() => {
    const r = document.getElementById('menuBtn').getBoundingClientRect();
    window.__menuClicks = 0;
    document.getElementById('menuBtn').addEventListener('click', () => { window.__menuClicks++; });
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  });
  await page.mouse.click(menuRect.x, menuRect.y);
  await sleep(400);
  const hudClick = await page.evaluate(() => ({
    swings: window.__swings, menu: document.getElementById('menuSheet').classList.contains('is-on'), paused: window.BA.app.paused,
    clicks: window.__menuClicks || 0
  }));
  ok('HUD 버튼(☰) 클릭은 때리기로 새지 않는다', hudClick.swings === 0 && hudClick.menu === true, hudClick);
  ok('PC — 메뉴를 열면 마우스 잠금이 풀려 있다', (await m()).locked === false);
  await page.evaluate(() => { document.getElementById('menuSheet').classList.remove('is-on'); window.BA.app.paused = false; });
  await sleep(300);
  /* 잠금 없는 상태에서도 예전처럼 드래그로 시점이 돈다 */
  const d0 = await view();
  await page.mouse.move(600, 420);
  await page.mouse.down({ button: 'left' });
  for (let i = 1; i <= 6; i++) { await page.mouse.move(600 + i * 18, 420 + i * 3); await sleep(25); }
  await page.mouse.up({ button: 'left' });
  await sleep(250);
  const d1 = await view();
  ok('잠금이 풀린 뒤에도 드래그로 시점이 돈다', Math.abs(d1.camYaw - d0.camYaw) > 0.05, { from: d0.camYaw, to: d1.camYaw });

  /* 잠금이 풀린 상태의 우클릭도 메뉴가 뜨지 않아야 한다 (defaultPrevented)
     (헤드리스 CDP 는 실제 contextmenu 이벤트를 만들지 않아, 같은 기본동작을 가진 이벤트를 보내 확인한다) */
  await page.mouse.move(640, 400);
  await page.mouse.down({ button: 'right' });
  await sleep(160);
  await page.mouse.up({ button: 'right' });
  await sleep(200);
  const ctx2 = await page.evaluate(() => {
    const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 });
    document.getElementById('gl').dispatchEvent(ev);
    return { prevented: ev.defaultPrevented, state: window.BA.app.state };
  });
  ok('전장에서 우클릭 메뉴가 기본동작으로 막힌다', ctx2.prevented === true, ctx2);

  /* ---- 폰 터치가 마우스 경로를 타지 않는지 (같은 페이지에서 터치 흉내) ---- */
  const touchLeak = await page.evaluate(() => {
    const canvas = document.getElementById('gl');
    canvas.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch', button: 0, bubbles: true, clientX: 640, clientY: 400 }));
    canvas.dispatchEvent(new PointerEvent('pointerup', { pointerType: 'touch', button: 0, bubbles: true, clientX: 640, clientY: 400 }));
    return window.BA.mouse();
  });
  await sleep(200);
  ok('터치 이벤트는 마우스 공격 경로를 타지 않는다', touchLeak.down.atk === false, touchLeak);
  /* ---- 🖥️ 터치 노트북 — 손가락으로 누르면 터치 버튼이 돌아오고, 마우스로 누르면 다시 숨는다 ---- */
  ok('터치 입력이면 터치 모드로 바뀐다 — 버튼이 다시 보인다',
    touchLeak.inputMode === 'touch' && touchLeak.touchControls.joy === true &&
    touchLeak.touchControls.attack === true && touchLeak.touchControls.actions === true,
    { mode: touchLeak.inputMode, ui: touchLeak.touchControls });
  await page.mouse.move(640, 400);
  await page.mouse.down({ button: 'left' });
  await sleep(150);
  await page.mouse.up({ button: 'left' });
  await sleep(300);
  const backPc = await m();
  ok('마우스로 누르면 다시 PC 모드 — 터치 버튼이 사라진다',
    backPc.inputMode === 'pc' && backPc.touchControls.joy === false && backPc.touchControls.actions === false,
    { mode: backPc.inputMode, ui: backPc.touchControls });
  const ctxHome = await page.evaluate(() => {
    window.BA.home();
    const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 });
    document.body.dispatchEvent(ev);
    return { prevented: ev.defaultPrevented, state: window.BA.app.state };
  });
  ok('홈에서는 우클릭 메뉴를 막지 않는다 (전장에서만 막힌다)', ctxHome.prevented === false, ctxHome);
  await page.evaluate(() => window.BA.home());
  await sleep(400);
  /* 소프트웨어 GL 은 WebGL 컨텍스트를 여러 개 못 버티다 — 이전 페이지는 닫고 진행한다 */
  await page.close().catch(() => {});

  /* =====================================================================
     B. PVP — 회색 바닥 + 우클릭 막기 규칙
     ===================================================================== */
  console.log('▶ 🥊 PVP — 회색 바닥 · 우클릭 막기');
  const p2 = await browser.newPage();
  watch(p2, 'pvp');
  await p2.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1 });
  await p2.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
  for (let i = 0; i < 120; i++) {
    if (await p2.evaluate(() => !!(window.BA && window.BA.pvp)).catch(() => false)) break;
    await sleep(500);
  }
  const pm = () => p2.evaluate(() => window.BA.mouse());
  const pst = () => p2.evaluate(() => ({ m: window.BA.mouse(), s: window.BA.state(), g: window.BA.pvp.client.guardActive, cd: window.BA.pvp.client.guardCd }));
  await p2.evaluate(() => window.BA.redeem('2012'));
  await sleep(300);
  await p2.evaluate(() => window.BA.pvp.create('한윤'));
  await p2.waitForFunction(() => {
    const l = document.getElementById('pvpLobby');
    return l && l.classList.contains('is-on') && window.BA.pvp.lobby();
  }, { timeout: 30000, polling: 150 });
  await p2.evaluate(() => window.BA.pvp.team('ally'));
  await p2.evaluate(() => window.BA.pvp.conf({ mode: 'kills', killTarget: 30, bots: { ally: 0, enemy: 1 } }));
  await sleep(400);
  await p2.evaluate(() => window.BA.pvp.start());
  await p2.waitForFunction(() => { const s = window.BA.pvp.state(); return s && s.inBattle; }, { timeout: 90000, polling: 200 });
  await sleep(1500);

  const oct = await p2.evaluate(() => window.BA.oct());
  ok('PVP 매트가 무광 회색이다', oct && oct.floor && oct.floor.mat.color === '#808080', oct && oct.floor);
  ok('PVP 매트는 조명·톤매핑·텍스처가 없는 단색이다',
    oct.floor.mat.type === 'MeshBasicMaterial' && oct.floor.mat.map === false &&
    oct.floor.mat.receive === false && oct.floor.mat.toneMapped === false, oct.floor.mat);
  ok('매트 받침도 회색 계열이다', oct.floor.base.color !== '#07080a' && oct.floor.base.receive === false, oct.floor.base);
  await p2.screenshot({ path: path.join(SHOTS, '03-pvp-gray-floor.png') });
  /* 라운드가 아직 도는지 확인 (적을 죽이면 전멸 승리로 끝나 막기 실험이 안 된다) */
  const alive = await p2.evaluate(() => ({ inBattle: window.BA.pvp.client.inBattle, phase: window.BA.pvp.client.phase, dead: !!(window.BA.battle && window.BA.battle.player && window.BA.battle.player.dead) }));
  ok('PVP 라운드가 진행 중이다', alive.inBattle === true && alive.phase === 'battle', alive);
  /* AI 병력이 때려서 잠깐 죽어 있을 수 있다(3초 뒤 부활) — 살아난 뒤에 막기를 시험한다 */
  const aliveAgain = await p2.waitForFunction(() => window.BA.battle && window.BA.battle.player && !window.BA.battle.player.dead,
    { timeout: 30000, polling: 200 }).then(() => true).catch(() => false);
  ok('PVP — 플레이어가 살아난 상태다 (막기 실험 준비)', aliveAgain === true, alive);

  /* PVP 우클릭 막기 — 서버 규칙(최대 1초 유지) */
  await p2.mouse.move(640, 400);
  await p2.mouse.down({ button: 'right' });
  const pg0 = await pst();
  ok('PVP — 우클릭으로 막기가 걸린다', pg0.m.pvpGuard === true && pg0.m.guard === true && pg0.g === true,
    { mouse: pg0.m, guardActive: pg0.g });
  await p2.screenshot({ path: path.join(SHOTS, '05-pvp-right-click-guard.png') });
  await p2.mouse.up({ button: 'right' });
  /* 검 막기 타이머(최대 유지·쿨타임)는 pvp.tick 이 돌린다 — 느린 실브라우저 대신 같은 경로로 시간을 돌린다.
     한 evaluate 안에서 끝까지 돌려야 실제 루프가 중간에 쿨타임을 깎아 가지 않는다. */
  const pvT = await p2.evaluate(() => {
    const c = window.BA.pvp.client;
    const p = window.BA.battle && window.BA.battle.player;
    if (p) { p.dead = false; p.deadT = 0; p.hp = p.maxHp; }
    c.releaseGuard(); c.guardCd = 0;
    const started = c.pressGuard();
    let ticks = 0;
    while (c.guardActive && ticks < 300) { c.tick(1 / 60); ticks++; }
    const held = ticks / 60;
    const cd = c.guardCd;
    const denied = c.pressGuard();
    return {
      started, held: +held.toFixed(2), holdMax: c.guardHoldMax, cd, denied, activeAfterDeny: c.guardActive, cdMax: c.guardCdMax,
      dbg: { phase: c.phase, inBattle: c.inBattle, dead: p ? !!p.dead : null, hp: p ? Math.round(p.hp) : null }
    };
  });
  const pg1 = await pst();
  ok('PVP — 막기는 최대 1초 뒤 저절로 끝난다', pvT.started === true && pvT.held >= 0.9 && pvT.held <= 1.2,
    { held: pvT.held, holdMax: pvT.holdMax, started: pvT.started, dbg: pvT.dbg, now: pg1.g });
  ok('PVP — 막기가 끝나면 쿨타임이 돈다', pvT.cd > 0.05 && pvT.cdMax > 0, { cd: +pvT.cd.toFixed(2), cdMax: pvT.cdMax });
  ok('PVP — 쿨타임 중 우클릭(같은 pressGuard 경로)은 막히지 않는다', pvT.denied === false && pvT.activeAfterDeny === false,
    { denied: pvT.denied, active: pvT.activeAfterDeny });

  /* 쿨타임이 끝난 뒤 — 우클릭 막기가 다시 걸린다 (AI 병력에게 죽어 있으면 살아난 뒤에 누른다) */
  let pressSnap = null;
  for (let attempt = 0; attempt < 4 && !(pressSnap && pressSnap.guardActive); attempt++) {
    const ready = await p2.waitForFunction(() => window.BA.pvp.client.inBattle && window.BA.battle.player && !window.BA.battle.player.dead,
      { timeout: 30000, polling: 150 }).then(() => true).catch(() => false);
    if (!ready) break;
    await p2.evaluate(() => {
      const c = window.BA.pvp.client;
      c.guardCd = 0;
      window.__pressSnap = null;
      document.getElementById('gl').addEventListener('pointerdown', () => {
        const cc = window.BA.pvp.client;
        const p = window.BA.battle && window.BA.battle.player;
        window.__pressSnap = { guardActive: cc.guardActive, cd: +cc.guardCd.toFixed(2), dead: !!(p && p.dead), phase: cc.phase };
      }, { once: true });
    });
    await p2.mouse.down({ button: 'right' });
    pressSnap = await p2.evaluate(() => window.__pressSnap);
    await p2.mouse.up({ button: 'right' });
  }
  ok('PVP — 쿨타임 뒤 다시 우클릭 막기가 걸린다', !!(pressSnap && pressSnap.guardActive === true), pressSnap);

  /* 막기 중 좌클릭 → 막기를 끊고 공격 (마우스 좌클릭과 같은 핸들러 경로를 한 evaluate 안에서 돌린다) */
  const gBreak = await p2.evaluate(() => {
    const c = window.BA.pvp.client;
    const p = window.BA.battle.player;
    p.dead = false; p.hp = p.maxHp;
    c.releaseGuard(); c.guardCd = 0;
    const guarding = c.pressGuard();
    window.BA.app.mouse.atk = false;
    document.getElementById('gl').dispatchEvent(new PointerEvent('pointerdown', {
      pointerType: 'mouse', button: 0, bubbles: true, cancelable: true, clientX: 640, clientY: 400
    }));
    const out = { guarding, guardAfter: c.guardActive, attack: window.BA.app.attackHeld, atkDown: window.BA.app.mouse.atk };
    window.BA.app.mouse.atk = false; window.BA.app.attackHeld = false;
    c.releaseGuard();
    return out;
  });
  ok('PVP — 막기 중 좌클릭(때리기)이 막기를 끊는다', gBreak.guarding === true && gBreak.guardAfter === false && gBreak.attack === true,
    gBreak);
  await p2.mouse.up({ button: 'left' }).catch(() => {});
  await p2.mouse.up({ button: 'right' }).catch(() => {});
  await sleep(600);
  const end = await pst();
  ok('PVP — 떼면 공격·막기 입력이 모두 풀린다', end.m.attack === false && end.m.guard === false, end.m);
  await p2.evaluate(() => document.exitPointerLock && document.exitPointerLock());

  /* =====================================================================
     C. 폰 터치 — 마우스 경로가 끼어들지 않는지 (390×844)
     ===================================================================== */
  console.log('▶ 📱 폰 터치 — 기존 조작 유지');
  const p3 = await browser.newPage();
  watch(p3, 'mobile');
  await p3.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await p3.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
  for (let i = 0; i < 120; i++) {
    if (await p3.evaluate(() => !!(window.BA && window.BA.pvp)).catch(() => false)) break;
    await sleep(500);
  }
  ok('폰에서는 마우스 화면으로 인식하지 않는다', (await p3.evaluate(() => window.BA.mouse())).isMouseDevice === false);
  const phoneHome = await p3.evaluate(() => window.BA.mouse());
  ok('폰 — 터치 모드로 판별된다', phoneHome.inputMode === 'touch', { mode: phoneHome.inputMode });
  await p3.evaluate(() => window.BA.redeem('2012'));
  await sleep(300);
  await p3.evaluate(() => window.BA.start({ cls: 'soldier', ally: 2, enemy: 2 }));
  await p3.waitForFunction(() => window.BA.state() && window.BA.state().state === 'battle', { timeout: 60000 });
  await sleep(1000);
  ok('폰 전장에는 PC 안내가 뜨지 않는다', (await p3.evaluate(() => window.BA.mouse())).hint === false);
  const phoneUi = await p3.evaluate(() => window.BA.mouse());
  ok('폰 전장 — 조이스틱·베기·막기 버튼이 그대로 보인다',
    phoneUi.touchControls.joy === true && phoneUi.touchControls.actions === true &&
    phoneUi.touchControls.attack === true && phoneUi.touchControls.guard === true,
    phoneUi.touchControls);
  const cdp = await p3.createCDPSession();
  const rect = await p3.evaluate(() => {
    const r = document.getElementById('attackBtn').getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: rect.x, y: rect.y, id: 1, radiusX: 12, radiusY: 12, force: 1 }] });
  await sleep(300);
  const touchAtk = await p3.evaluate(() => ({ attack: window.BA.app.attackHeld, m: window.BA.mouse() }));
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(200);
  ok('폰 — 베기 버튼 터치는 그대로 동작한다', touchAtk.attack === true, { attack: touchAtk.attack });
  ok('폰 터치가 마우스 입력으로 중복되지 않는다', touchAtk.m.down.atk === false && touchAtk.m.locked === false, touchAtk.m);
  await p3.screenshot({ path: path.join(SHOTS, '06-mobile-battle.png') });
  const dragView0 = await p3.evaluate(() => window.BA.view());
  const cdpTouch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 2, radiusX: 12, radiusY: 12, force: 1 }] });
  await cdpTouch('touchStart', 195, 430);
  for (let i = 1; i <= 5; i++) { await cdpTouch('touchMove', 195 - i * 14, 430 + i * 2); await sleep(25); }
  await cdpTouch('touchEnd', 0, 0);
  await sleep(300);
  const dragView1 = await p3.evaluate(() => window.BA.view());
  ok('폰 — 화면 드래그로 시점이 도는 것도 그대로다',
    Math.abs(dragView1.camYaw - dragView0.camYaw) > 0.1, { from: dragView0.camYaw, to: dragView1.camYaw });

  /* ---------------------------------------------------------------- 마무리 */
  await sleep(300);
  ok('콘솔·페이지 오류 0', errors.length === 0, errors.slice(0, 4));

  console.log('\n🖱️ PC 마우스 · 🩶 PVP 회색 바닥 테스트 통과 · ' + passed + '개');
  console.log('   스크린샷: ' + SHOTS);
  await browser.close();
  stop();
  process.exit(0);
})().catch((err) => {
  console.error('\n테스트 실패:', err && err.message ? err.message : err);
  process.exit(1);
});
