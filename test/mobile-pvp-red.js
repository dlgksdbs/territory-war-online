'use strict';

/* =============================================================================
   ⚔️ PVP · 내가 적군(레드/B팀)으로 참가했을 때 — 상대가 '빨간 적'으로 보이는가
   -----------------------------------------------------------------------------
   실기기 제보 (2026-11-29): "적군이면 상대 피가 안 보이고 빨간색으로 안 보여"
   원인: 클라이언트가 서버가 정한 내 진영(msg.team)을 플레이어 유닛에 옮기지 않아
        p.team 이 늘 'ally' 로 남았고, 적/아군 판정이 전부 뒤집혔다.
        (조준 체력바가 아군으로 걸러져 안 뜸 · 이름표가 파란 '아군' 색)

   이 테스트는 두 탭으로 실제 대전을 열고, A 가 '적군(enemy)' 으로 들어간 상태에서
     1) 내 진영이 enemy 로 적용된다
     2) 상대(서버 진영 ally = 청팀)가 내 기준 rel='enemy' 로 판정된다
     3) 머리 위 이름표가 빨간 적 색(.enemy)으로 뜬다 (테두리·체력바 색까지)
     4) 조준점을 대면 화면 중앙 타겟 체력바가 뜨고 이름이 '적 …' 이다
     5) 3D 모델 옷색도 내 기준으로 빨강(적) / 파랑(아군)으로 칠해진다
     6) 390×844 세로 · 844×390 가로 스크린샷
   실행: node test/mobile-pvp-red.js   (npm run test:pvp-red)
   ============================================================================= */

const puppeteer = require('/workspace/.cache/uitest/node_modules/puppeteer');
const fs = require('fs');
const path = require('path');

const ROOT = process.env.ARENA_ROOT || path.join(__dirname, '..');
const SHOTS = process.env.PVPRED_SHOTS || '/workspace/screenshots-battle-arena-2026-11-29-pvp-red';
const PORT = Number(process.env.PVPRED_PORT || 3632);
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
    headless: 'new', protocolTimeout: 900000,
    executablePath: '/workspace/.cache/puppeteer/chrome/linux-148.0.7778.97/chrome-linux64/chrome',
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--enable-unsafe-swiftshader',
      '--use-gl=angle', '--use-angle=swiftshader-webgl', '--disable-gpu-sandbox',
      '--disable-dev-shm-usage', '--renderer-process-limit=1']
  });
  const errors = { A: [], B: [] };
  const openPage = async (tag, vp) => {
    const page = await browser.newPage();
    await page.setViewport(Object.assign({ deviceScaleFactor: 1, isMobile: true, hasTouch: true }, vp));
    page.on('pageerror', (e) => errors[tag].push('pageerror: ' + e.message));
    page.on('console', (m) => {
      if (m.type() !== 'error') return;
      const t = m.text();
      if (/AudioContext|WebGLProgram|Shader Error|VALIDATE_STATUS|could not be created|Error creating WebGL/.test(t)) return;
      errors[tag].push('console: ' + t);
    });
    await page.goto('http://127.0.0.1:' + PORT + '/?q=low', { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForFunction(() => window.BA && window.BA.pvp && window.BA.pvp.client, { timeout: 90000, polling: 150 });
    await sleep(400);
    return page;
  };

  console.log('▶ ⚔️ PVP 적군(레드) 참가 — 상대가 빨간 적으로 보이는지 (390×844 · 844×390)');
  const A = await openPage('A', { width: 390, height: 844 });
  const B = await openPage('B', { width: 300, height: 650 });
  const front = async (page, ms) => { await page.bringToFront(); await sleep(ms || 800); };
  const shot = async (page, name) => { try { await page.screenshot({ path: path.join(SHOTS, name) }); } catch (e) { /* noop */ } };

  await A.evaluate(() => window.BA.redeem('2012'));
  await A.evaluate(() => window.BA.pvp.create('한윤'));
  await A.waitForFunction(() => {
    const l = document.getElementById('pvpLobby');
    return l && l.classList.contains('is-on') && window.BA.pvp.lobby();
  }, { timeout: 20000, polling: 150 });
  const code = await A.evaluate(() => window.BA.pvp.lobby().code);
  await B.evaluate((c) => window.BA.pvp.join(c, '친구'), code);
  await B.waitForFunction(() => {
    const l = window.BA.pvp.lobby();
    return l && l.players.length === 2;
  }, { timeout: 20000, polling: 150 });

  /* 🎯 A = 적군(레드)으로 참가, B = 자동(서버가 반대편 아군으로 배정) */
  await A.evaluate(() => window.BA.pvp.team('enemy'));
  await sleep(500);
  const lobbyTeam = await A.evaluate(() => {
    const b = document.querySelector('#plTeamBtns [data-team="enemy"]');
    return { on: b.classList.contains('is-on'), lobby: window.BA.pvp.lobby().players.map((p) => p.name + ':' + p.team) };
  });
  ok('대기실에서 적군(레드) 자리를 골랐다', lobbyTeam.on === true, lobbyTeam);

  await A.evaluate(() => window.BA.pvp.conf({ mode: 'kills', killTarget: 30, bots: { ally: 0, enemy: 0 } }));
  await sleep(300);
  await front(A, 300);
  await A.evaluate(() => window.BA.pvp.start());
  const waitBattle = (page) => page.waitForFunction(() => {
    const st = window.BA.pvp.state();
    return st && st.inBattle && st.server && st.phase === 'battle';
  }, { timeout: 90000, polling: 150 });
  await Promise.all([waitBattle(A), waitBattle(B)]);
  /* 이 환경(소프트웨어 GL·2GB)에서 두 화면을 계속 그리면 렌더러가 죽는다 — B 는 통신만 */
  await B.evaluate(() => { window.BA.app.noRender = true; });
  await front(A, 1800);

  const teamA = await A.evaluate(() => {
    const st = window.BA.pvp.state();
    return {
      myTeam: st.myTeam, playerTeam: st.me && st.me.team,
      other: st.others[0] && { team: st.others[0].team, rel: st.others[0].rel, name: st.others[0].name },
      score: { ally: st.score.ally, enemy: st.score.enemy },
      top: document.getElementById('pvpTop').textContent.replace(/\s+/g, ' ').trim(),
      rendererTeam: window.BA.app.unitRenderer && window.BA.app.unitRenderer.myTeam
    };
  });
  ok('내가 적군(enemy)으로 참가하면 플레이어 유닛 진영도 enemy 다 (예전엔 ally 로 남았다)',
    teamA.myTeam === 'enemy' && teamA.playerTeam === 'enemy', teamA);
  ok('상대(서버 진영 ally)가 내 기준 «적» 으로 판정된다', teamA.other && teamA.other.rel === 'enemy' && teamA.other.team === 'ally', teamA.other);
  ok('3D 모델 옷색도 내 기준으로 칠해진다 (렌더러 myTeam = enemy)', teamA.rendererTeam === 'enemy', teamA);
  /* 점수판도 내 기준인지 — 잠시 점수를 바꿔 왼쪽 칸이 «내 진영» 점수인지 본다 */
  const scoreUi = await A.evaluate(() => {
    const p = window.BA.pvp.client;
    const keep = { ...p.score };
    p.score = { ally: 1, enemy: 7 };
    p.updateScore(true);
    const out = {
      top: document.getElementById('pvpTop').textContent.replace(/\s+/g, ' ').trim(),
      score: document.getElementById('ptScore').textContent.trim(),
      mine: p.myTeam
    };
    p.score = keep; p.updateScore(true);
    return out;
  });
  ok('점수판도 내 기준 — 왼쪽 칸이 내 진영 점수다 (적군으로 들어가면 내 점수가 왼쪽)',
    scoreUi.mine === 'enemy' && scoreUi.score === '7 : 1' && /^아군 \d+ 7 : 1 적군 \d+/.test(scoreUi.top), scoreUi);

  /* 상대를 바라보게 하고 이름표·모델색을 확인 */
  const bYou = await B.evaluate(() => window.BA.pvp.state().you);
  await A.evaluate((id) => window.BA.pvp.lookAt(id), bYou);
  await sleep(1400);

  const plate = await A.evaluate(() => {
    const el = document.querySelector('#pvpNames .pn-plate');
    if (!el) return null;
    const cs = getComputedStyle(el);
    const hp = el.querySelector('.pn-hp i');
    return {
      cls: el.className, on: el.classList.contains('is-on'), text: el.textContent.trim(),
      border: cs.borderColor, color: cs.color,
      hpW: hp ? hp.style.width : '', hpBg: hp ? getComputedStyle(hp).backgroundImage : ''
    };
  });
  ok('상대 머리 위 이름표가 빨간 «적» 이름표로 뜬다 (.enemy · 붉은 테두리)',
    !!plate && plate.on && /\benemy\b/.test(plate.cls) && !/\bally\b/.test(plate.cls) &&
    /rgba?\(255, 107, 90/.test(plate.border), plate);
  ok('이름표의 체력바도 붉은 적 색으로 채워져 있다 (빈 칸이 아니다)',
    !!plate && /%$/.test(plate.hpW) && !/^0%$/.test(plate.hpW) && /rgb\(200, 72, 47\)/.test(String(plate.hpBg || '')), plate && { hpW: plate.hpW, bg: String(plate.hpBg).slice(0, 60) });

  const aim = await A.evaluate(() => {
    const el = document.getElementById('aimInfo');
    return {
      on: el.classList.contains('is-on'),
      name: document.getElementById('aiName').textContent,
      hp: document.getElementById('aiHp').textContent,
      barW: document.getElementById('aiBar').style.width,
      barBg: getComputedStyle(document.getElementById('aiBar')).backgroundImage
    };
  });
  ok('조준점을 상대에게 대면 화면 중앙 타겟 체력바가 「적 …」 으로 뜬다 (예전엔 아예 안 떴다)',
    aim.on === true && /^적 /.test(aim.name) && /친구/.test(aim.name) && /\d+ \/ \d+/.test(aim.hp) && /%$/.test(aim.barW), aim);
  ok('타겟 체력바가 붉은 적 색 그라디언트다', /rgb\(185, 59, 44\)|rgb\(255, 122, 96\)/.test(String(aim.barBg)), String(aim.barBg).slice(0, 80));

  const cloth = await A.evaluate(() => {
    const p = window.BA.app.pvp;
    const u = Array.from(p.units.values())[0];
    const ur = window.BA.app.unitRenderer;
    const c = ur.teamColorFor(u, u.cls, 'cloth');
    const mine = ur.teamColorFor(window.BA.app.battle.player, window.BA.app.battle.player.cls, 'cloth');
    return { other: { r: +c.r.toFixed(2), g: +c.g.toFixed(2), b: +c.b.toFixed(2) }, mine: { r: +mine.r.toFixed(2), g: +mine.g.toFixed(2), b: +mine.b.toFixed(2) } };
  });
  ok('상대 3D 모델 옷색은 빨강(적), 내 편 옷색은 파랑(아군)으로 칠해진다',
    cloth.other.r > cloth.other.g * 1.5 && cloth.other.r > cloth.other.b * 1.5 &&
    cloth.mine.b > cloth.mine.r, cloth);

  await shot(A, '01-red-team-portrait.png');

  /* 가로 모드 — 폰을 눕혔을 때도 같은 색·체력바 */
  await A.setViewport({ width: 844, height: 390, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await sleep(900);
  await A.evaluate((id) => window.BA.pvp.lookAt(id), bYou);
  await sleep(1200);
  const land = await A.evaluate(() => {
    const el = document.querySelector('#pvpNames .pn-plate');
    const aimEl = document.getElementById('aimInfo');
    return {
      plate: el ? el.className : null, plateOn: !!(el && el.classList.contains('is-on')),
      aimOn: aimEl.classList.contains('is-on'), name: document.getElementById('aiName').textContent,
      hp: document.getElementById('aiHp').textContent,
      w: window.innerWidth, h: window.innerHeight
    };
  });
  ok('가로 모드에서도 상대가 빨간 적 이름표·타겟 체력바로 보인다',
    land.w === 844 && /\benemy\b/.test(String(land.plate)) && land.plateOn && land.aimOn && /^적 /.test(land.name) && /\d+ \/ \d+/.test(land.hp), land);
  await shot(A, '02-red-team-landscape.png');

  /* 반대쪽(B, 서버 진영 ally)에서도 나를 적으로 본다 — 각자 자기 기준 */
  await B.evaluate(() => { window.BA.app.noRender = false; });
  await B.evaluate((id) => window.BA.pvp.lookAt(id), await A.evaluate(() => window.BA.pvp.state().you));
  await front(B, 1800);
  const bSide = await B.evaluate(() => {
    const st = window.BA.pvp.state();
    const el = document.querySelector('#pvpNames .pn-plate');
    return { myTeam: st.myTeam, other: st.others[0] && st.others[0].rel, plate: el ? el.className : null };
  });
  ok('반대편(청팀) 화면에서도 나를 빨간 적으로 본다 (각자 내 기준)', bSide.myTeam === 'ally' && bSide.other === 'enemy' && /\benemy\b/.test(String(bSide.plate)), bSide);
  await B.evaluate(() => { window.BA.app.noRender = true; });

  ok('A 콘솔·페이지 오류 0', errors.A.length === 0, errors.A.slice(0, 4));

  console.log('\n⚔️ PVP 적군(레드) 참가 검증 통과 · ' + passed + '개');
  await browser.close();
  stop();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
