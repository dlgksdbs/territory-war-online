/* =============================================================================
   octagon.js — 🥊 PVP 전용 UFC 옥타곤 링 무대
   -----------------------------------------------------------------------------
   · 살짝 올라온 8각형 매트 + 8 모서리 기둥·패드 + 철망 케이지
   · 경기장 조명 느낌은 발광 판·헤일로로 (실제 조명 추가 없이 가볍게)
   · 드로우콜을 아끼려고 기둥·패드·레일·철망은 InstancedMesh 로 묶는다
   · PVP 전투에 들어갈 때만 장면에 붙이고, 나가면 통째로 걷어낸다
     (솔로 배틀 아레나의 성곽 평원은 절대 건드리지 않는다)
   ============================================================================= */
import * as THREE from 'three';
import { OCTAGON, octagonMatTop, octagonMatBottom } from './ground.js';
import { makeCanvas } from './textures.js';

/* 🩶 매트 바닥 — 무늬·질감·조명·그림자를 전부 뺀 균일한 무광 회색.
   (2026-11-29 실기기 제보: "움직일 때마다 바닥이 선풍기처럼 돈다" → "바닥을 그냥 검은 색으로")
   (2026-12-03 요청: "베틀아레나 피브이피 바닥색깔 회색으로" → 검정에서 회색으로)
   텍스처·마킹·중앙 원이 없고, MeshBasicMaterial + toneMapped:false 라 조명·스페큘러·
   그림자·톤매핑 변화가 하나도 없다. 픽셀 단위로 완전히 같은 색이라 움직여도 일렁이거나
   돌아 보일 수가 없고, 화면에 보이는 색이 정확히 이 값이다(눈부심 없는 무광 회색). */
const FLOOR_COLOR = 0x808080;          // 균일한 무광 회색(중간 톤)
const FLOOR_BASE_COLOR = 0x45484d;     // 매트를 받치는 옆면 — 매트보다 한 단계 어두운 회색

/* 철망 케이지 텍스처 (투명 배경 + 대각 격자)
   🕵️ 2026-11-29 진단: 화면을 하얗게 덮던 "선풍기 날"의 정체가 바로 이 철망이었다.
   흰 선 + 금속 반사 재질이라 가까이서 보면 격자가 거대한 흰 판처럼 타 버렸고, 걸을 때마다
   그 흰 판이 화면을 쓸고 지나갔다. 이제는 어두운 회색 선으로 그린다. */
function cageTexture() {
  const S = 128;
  const c = makeCanvas(S, S);
  const g = c.getContext('2d');
  g.clearRect(0, 0, S, S);
  g.strokeStyle = 'rgba(120,130,145,0.55)';
  g.lineWidth = 1.4;
  for (let i = -S; i < S * 2; i += 16) {
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i + S, S); g.stroke();
    g.beginPath(); g.moveTo(i, S); g.lineTo(i + S, 0); g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(6, 2);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function buildOctagon(scene) {
  const group = new THREE.Group();
  group.name = 'pvpOctagon';
  const disposables = [];
  const keep = (o) => { disposables.push(o); return o; };

  const R_VERT = OCTAGON.vertex;                 // 꼭짓점(매트 반지름)
  const SIDE = 2 * R_VERT * Math.sin(Math.PI / 8);
  const TOP = OCTAGON.top;
  const dummy = new THREE.Object3D();
  /* 🥊 매트 윗면을 '링 안 지형의 가장 높은 곳'보다 위에 둔다 — 지형 기복에 매트가
     파묻히거나 유닛 발이 매트 아래로 내려가지 않게. 아래에는 바닥까지 닿는 받침을 둔다. */
  const MAT_TOP = octagonMatTop();
  const MAT_BOTTOM = octagonMatBottom();
  group.position.y = MAT_TOP - TOP;               // 로컬 TOP = 월드 MAT_TOP

  /* ---------------------------------------------------------- 매트·플랫폼
     🖤 무늬 없는 단색 바닥 — MeshBasicMaterial(조명 계산 없음) + map 없음 + receiveShadow false.
     조명을 아예 안 받으므로 태양·횃불·그림자 카메라가 어떻게 움직여도 매트 색은 픽셀 하나
     바뀌지 않는다. (2026-11-29 "바닥 선풍기" 최종 처방: 무늬·텍스처·조명·그림자 전부 제거) */
  const matMat = keep(new THREE.MeshBasicMaterial({ color: FLOOR_COLOR, toneMapped: false }));
  const mat = new THREE.Mesh(keep(new THREE.CylinderGeometry(R_VERT, R_VERT, TOP, 8)), matMat);
  mat.name = 'octagonMat';
  mat.position.y = TOP / 2;
  mat.receiveShadow = false;
  mat.castShadow = false;
  group.add(mat);

  /* 받침 — 매트 윗면 아래로 지형 바닥까지 (들쭉날쭉한 지형에 매트가 떠 보이지 않게)
     역시 조명을 안 받는 단색 재질 — 옆면에서 반사광이 일렁이지 않는다.
     🩶 2026-12-03: 받침 윗면을 매트 윗면과 똑같은 높이에 두면 두 면이 정확히 겹쳐
        지-파이팅(검은 회색 삼각형이 번갈아 깜박)이 생깁니다. 회색 매트에서는 눈에 띄므로
        받침을 2cm 내려 매트 아래로 숨깁니다. */
  const baseH = Math.max(0.34, (MAT_TOP - MAT_BOTTOM) + 0.04);
  const base = new THREE.Mesh(
    keep(new THREE.CylinderGeometry(R_VERT + 0.16, R_VERT + 0.34, baseH, 8)),
    keep(new THREE.MeshBasicMaterial({ color: FLOOR_BASE_COLOR, toneMapped: false }))
  );
  base.name = 'octagonBase';
  base.position.y = TOP - baseH / 2 - 0.02;
  base.receiveShadow = false;
  base.castShadow = false;
  group.add(base);

  /* ------------------------------------------------------- 기둥 + 케이지 */
  /* 기둥·레일은 금속 반사를 줄인다 — 해를 등지면 하얗게 타 버려 바닥으로 번졌다 */
  const postMat = keep(new THREE.MeshStandardMaterial({ color: 0x4b525c, metalness: 0.35, roughness: 0.68, envMapIntensity: 0.25 }));
  const redMat = keep(new THREE.MeshStandardMaterial({ color: 0xa8283a, roughness: 0.72, metalness: 0.05, envMapIntensity: 0.22 }));
  const blueMat = keep(new THREE.MeshStandardMaterial({ color: 0x2c4f9e, roughness: 0.72, metalness: 0.05, envMapIntensity: 0.22 }));
  const goldMat = keep(new THREE.MeshStandardMaterial({ color: 0xb9882f, roughness: 0.62, metalness: 0.25, envMapIntensity: 0.35 }));
  const railMat = keep(new THREE.MeshStandardMaterial({ color: 0x3d434b, metalness: 0.4, roughness: 0.62, envMapIntensity: 0.3 }));
  /* 철망은 조명을 아예 받지 않는 어두운 재질 — 어떤 각도에서도 흰 판이 되지 않는다 */
  const cageMat = keep(new THREE.MeshBasicMaterial({
    map: keep(cageTexture()), transparent: true, opacity: 0.5, side: THREE.DoubleSide,
    depthWrite: false, color: 0x3a424c
  }));
  const lampMat = keep(new THREE.MeshBasicMaterial({ color: 0xfff3d4 }));

  const inst = (geo, matKey, n) => {
    const m = new THREE.InstancedMesh(keep(geo), matKey, n);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(m);
    return m;
  };
  const posts = inst(new THREE.CylinderGeometry(0.13, 0.16, 3.5, 8), postMat, 8);
  const padsA = inst(new THREE.CylinderGeometry(0.30, 0.30, 1.05, 10), redMat, 4);
  const padsB = inst(new THREE.CylinderGeometry(0.30, 0.30, 1.05, 10), blueMat, 4);
  const topPadsA = inst(new THREE.CylinderGeometry(0.24, 0.24, 0.5, 8), redMat, 4);
  const topPadsB = inst(new THREE.CylinderGeometry(0.24, 0.24, 0.5, 8), blueMat, 4);
  const lamps = inst(new THREE.SphereGeometry(0.13, 6, 4), lampMat, 8);
  const rails = inst(new THREE.BoxGeometry(SIDE * 0.995, 0.10, 0.10), railMat, 16);
  const lowA = inst(new THREE.BoxGeometry(SIDE * 0.995, 0.95, 0.20), redMat, 4);
  const lowB = inst(new THREE.BoxGeometry(SIDE * 0.995, 0.95, 0.20), blueMat, 4);
  const cages = inst(new THREE.PlaneGeometry(SIDE * 0.985, 2.95), cageMat, 8);

  let ai = 0, bi = 0, ri = 0, li = 0, ci = 0;
  for (let i = 0; i < 8; i++) {
    const ang = (i / 8) * Math.PI * 2;                  // 꼭짓점 방향
    const px = Math.sin(ang) * R_VERT, pz = Math.cos(ang) * R_VERT;
    dummy.position.set(px, TOP + 1.75, pz); dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1);
    dummy.updateMatrix(); posts.setMatrixAt(i, dummy.matrix);

    dummy.position.set(px, TOP + 0.55, pz); dummy.updateMatrix();
    (i % 2 ? padsB : padsA).setMatrixAt(i % 2 ? bi : ai, dummy.matrix);
    dummy.position.set(px, TOP + 3.35, pz); dummy.updateMatrix();
    (i % 2 ? topPadsB : topPadsA).setMatrixAt(i % 2 ? bi : ai, dummy.matrix);
    if (i % 2) bi++; else ai++;

    dummy.position.set(px, TOP + 3.62, pz); dummy.updateMatrix();
    lamps.setMatrixAt(li++, dummy.matrix);

    /* 변(면) — 철망 · 상단/중간 레일 · 하단 패드 */
    const a = ang + Math.PI / 8;
    const fx = Math.sin(a) * OCTAGON.fence, fz = Math.cos(a) * OCTAGON.fence;
    dummy.rotation.set(0, a, 0);
    dummy.position.set(fx, TOP + 1.55, fz); dummy.updateMatrix();
    cages.setMatrixAt(ci++, dummy.matrix);
    dummy.position.set(fx, TOP + 3.02, fz); dummy.updateMatrix();
    rails.setMatrixAt(ri++, dummy.matrix);
    dummy.position.set(fx, TOP + 1.0, fz); dummy.updateMatrix();
    rails.setMatrixAt(ri++, dummy.matrix);
    dummy.position.set(fx, TOP + 0.5, fz); dummy.updateMatrix();
    (i % 2 ? lowB : lowA).setMatrixAt(i % 2 ? (i >> 1) : (i >> 1), dummy.matrix);
  }
  for (const m of [posts, padsA, padsB, topPadsA, topPadsB, lamps, rails, lowA, lowB, cages]) {
    m.instanceMatrix.needsUpdate = true;
    m.castShadow = false;
    m.receiveShadow = false;
  }

  /* 🖤 매트 위 바닥 장식(금빛 테두리 링)은 없앴다 — 비스듬히 보면 얇은 선이 걸을 때
     깜빡이며 바닥이 도는 것처럼 보이는 원인이었다. 링 경계는 케이지·패드가 알려 준다. */

  scene.add(group);

  const api = {
    group,
    info: () => ({
      meshes: group.children.length, apothem: OCTAGON.apothem, fence: OCTAGON.fence, top: TOP,
      matTop: +MAT_TOP.toFixed(3), matBottom: +MAT_BOTTOM.toFixed(3),
      /* 🖤 바닥 재질 (검증·디버그) — 무늬·조명·그림자가 없는 단색인지 한눈에 */
      floor: {
        mat: {
          type: matMat.type, map: !!matMat.map, color: '#' + matMat.color.getHexString(),
          receive: mat.receiveShadow, cast: mat.castShadow, lit: !!(matMat.isMeshBasicMaterial === true ? false : true),
          toneMapped: !!matMat.toneMapped
        },
        base: { type: base.material.type, map: !!base.material.map, color: '#' + base.material.color.getHexString(), receive: base.receiveShadow },
        edge: !!(group.getObjectByName('octagonEdge'))
      }
    }),
    update: (dt, t) => { /* 깜박임 없음 — 반짝이는 바닥 지적(2026-11-28)으로 정적 유지 */ },
    dispose: () => {
      scene.remove(group);
      for (const d of disposables) { try { if (d && d.dispose) d.dispose(); } catch (e) { /* noop */ } }
      disposables.length = 0;
    }
  };
  return api;
}
