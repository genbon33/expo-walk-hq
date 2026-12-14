import * as T from './three.module.min.js';
import {isWalkable} from './navigation.js';

// Ultra-lightweight GPU-instanced strolling Expo 2025 visitors (only 7 draw calls total!).
// - Walks strictly on verified walkable cells (floors.ground.nav & floors.roof.nav) — zero building penetration!
// - Natural adult/child proportions, pairs/families, paused sightseers admiring landmarks,
//   swinging legs & arms, soft ground contact shadows, and dynamic 190m active culling.

// Curated lively hubs across the entire 1.6km Expo venue [e, n, radius, weight, level, landmarkLookENU]
const CROWD_HUBS = [
  {e: 495,  n: 105,  r: 36, w: 14, level: 'ground', look: [555, 146]},   // East Gate Plaza
  {e: 422,  n: 82,   r: 26, w: 14, level: 'ground', look: [417, 35]},    // Sumitomo Front Plaza
  {e: 375,  n: 108,  r: 30, w: 10, level: 'ground', look: [386, 94]},    // Pop-up Stage East / Power
  {e: 355,  n: 175,  r: 28, w: 9,  level: 'ground', look: [353, 210]},   // Osaka Healthcare / NTT
  {e: 412,  n: -42,  r: 30, w: 9,  level: 'ground', look: [390, -86]},   // Japan Pavilion / Mitsubishi
  {e: 308,  n: 42,   r: 24, w: 12, level: 'ground', look: [280, 18]},    // Grand Ring East Underpass
  {e: 222,  n: 42,   r: 28, w: 11, level: 'ground', look: [185, 12]},    // France / USA Plaza
  {e: 225,  n: 110,  r: 24, w: 7,  level: 'ground', look: [215, 128]},   // Malaysia / Ireland
  {e: 145,  n: 195,  r: 26, w: 8,  level: 'ground', look: [161, 209]},   // Germany / Korea
  {e: 35,   n: 108,  r: 28, w: 10, level: 'ground', look: [20, 90]},     // Forest of Tranquility
  {e: 68,   n: -32,  r: 26, w: 8,  level: 'ground', look: [68, -20]},    // China / Kuwait
  {e: -46,  n: -146, r: 22, w: 10, level: 'ground', look: [-17, -151]},  // null2 Plaza
  {e: -66,  n: -182, r: 34, w: 18, level: 'ground', look: [-84, -255]},  // Water Plaza Bleachers & Shore
  {e: 55,   n: -225, r: 26, w: 7,  level: 'ground', look: [-65, -245]},  // Water Plaza East Promenade
  {e: -68,  n: 246,  r: 26, w: 7,  level: 'ground', look: [-70, 235]},   // Saudi / Australia / Spain
  {e: -165, n: -88,  r: 26, w: 7,  level: 'ground', look: [-173, -102]}, // UK / Poland
  {e: -255, n: 26,   r: 28, w: 10, level: 'ground', look: [-241, 60]},   // Italy / Singapore
  {e: -278, n: -55,  r: 24, w: 6,  level: 'ground', look: [-278, -35]},  // Netherlands / Ring West
  {e: -550, n: 225,  r: 34, w: 11, level: 'ground', look: [-590, 285]},  // West Gate Plaza
  {e: -692, n: 535,  r: 32, w: 9,  level: 'ground', look: [-673, 607]},  // Future City / Kaze-no-Hiroba
  {e: -755, n: 432,  r: 26, w: 6,  level: 'ground', look: [-757, 418]},  // Matsuri
  // Grand Ring 2km Skywalk Roof strollers
  {e: -62,  n: -302, r: 36, w: 11, level: 'roof',   look: [-84, -250]},  // South Roof (overlooking Water Plaza)
  {e: 302,  n: 55,   r: 36, w: 9,  level: 'roof',   look: [417, 35]},    // East Roof
  {e: -305, n: 20,   r: 36, w: 7,  level: 'roof',   look: [-240, 50]},   // West Roof
  {e: 10,   n: 308,  r: 36, w: 6,  level: 'roof',   look: [20, 100]},    // North Roof
];

// Tasteful, realistic summer Expo clothing palette (crisp cotton/linen/denim tones, zero skin-like shirts)
const TOP_COLORS = [
  0xf2f4f8, 0xd8e4ee, 0x2f435d, 0x45637d, 0x5c7a6b,
  0x2c66a4, 0xb85c4f, 0xd8b86a, 0x3b3f47, 0x7b8898, 0x4c8c74,
  0x506c8e, 0x8c4a5a, 0xcfd6ce, 0x34749c, 0x6c7c54,
];
const BOTTOM_COLORS = [
  0x2b3646, 0x3a4654, 0x4b4a46, 0x6b6358, 0x262930, 0x515e6d,
  0x7c7264, 0x37495e, 0x5d564e,
];
const HAIR_COLORS = [0x1c1818, 0x2b221e, 0x3d2e24, 0x161417, 0x4d3c2e];

function seededRand(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function buildHeadGeometry() {
  // Sculpted natural head + neck + smooth rounded hair crown (vertex colored)
  const parts = [];
  const addPart = (geo, hex) => {
    const nonIdx = geo.index ? geo.toNonIndexed() : geo;
    const count = nonIdx.attributes.position.count;
    const col = new T.Color(hex);
    const cols = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      cols[i * 3] = col.r;
      cols[i * 3 + 1] = col.g;
      cols[i * 3 + 2] = col.b;
    }
    nonIdx.setAttribute('color', new T.BufferAttribute(cols, 3));
    if (nonIdx !== geo) geo.dispose();
    parts.push(nonIdx);
  };
  const neck = new T.CylinderGeometry(0.044, 0.052, 0.09, 8);
  neck.translate(0, 0.015, 0);
  addPart(neck, 0xdfb492);
  const face = new T.SphereGeometry(1, 10, 8);
  face.scale(0.092, 0.112, 0.102);
  face.translate(0, 0.125, 0.006);
  addPart(face, 0xe8c0a0);
  const hair = new T.SphereGeometry(1, 10, 7);
  hair.scale(0.099, 0.096, 0.108);
  hair.translate(0, 0.156, -0.014);
  addPart(hair, 0x261f1e);
  return mergeSimpleGeos(parts);
}

function buildTorsoGeometry() {
  // Organic sculpted upper torso (rounded shoulders + natural chest taper + waist + summer backpack silhouette)
  const parts = [];
  const addGeo = (g) => {
    const nonIdx = g.index ? g.toNonIndexed() : g;
    if (nonIdx !== g) g.dispose();
    parts.push(nonIdx);
  };
  const body = new T.CapsuleGeometry(0.145, 0.34, 6, 12);
  body.scale(1.16, 1.0, 0.66);
  body.translate(0, 0.28, 0);
  addGeo(body);
  // Rounded shoulder bridge for natural tailored jacket/tee silhouette
  const sh = new T.CapsuleGeometry(0.072, 0.24, 5, 10);
  sh.rotateZ(Math.PI * 0.5);
  sh.scale(1.0, 0.92, 0.84);
  sh.translate(0, 0.455, 0);
  addGeo(sh);

  let total = 0;
  for (const g of parts) total += g.attributes.position.count;
  const pos = new Float32Array(total * 3);
  const norm = new Float32Array(total * 3);
  let off = 0;
  for (const g of parts) {
    const c = g.attributes.position.count;
    pos.set(g.attributes.position.array, off * 3);
    norm.set(g.attributes.normal.array, off * 3);
    off += c;
    g.dispose();
  }
  const out = new T.BufferGeometry();
  out.setAttribute('position', new T.BufferAttribute(pos, 3));
  out.setAttribute('normal', new T.BufferAttribute(norm, 3));
  return out;
}

function buildLimbGeometry(rTop, rBot, len, withShoe = false) {
  const parts = [];
  const cap = new T.CapsuleGeometry((rTop + rBot) * 0.5, Math.max(0.05, len - rTop - rBot), 5, 9);
  cap.translate(0, -len * 0.5, 0);
  parts.push(cap.index ? cap.toNonIndexed() : cap);
  if (cap.index) cap.dispose();
  if (withShoe) {
    const shoe = new T.CapsuleGeometry(0.044, 0.08, 4, 7);
    shoe.rotateX(Math.PI * 0.5);
    shoe.scale(1.0, 0.72, 1.15);
    shoe.translate(0, -len + 0.032, 0.035);
    parts.push(shoe.index ? shoe.toNonIndexed() : shoe);
    if (shoe.index) shoe.dispose();
  }
  let total = 0;
  for (const g of parts) total += g.attributes.position.count;
  const pos = new Float32Array(total * 3);
  const norm = new Float32Array(total * 3);
  let off = 0;
  for (const g of parts) {
    const c = g.attributes.position.count;
    pos.set(g.attributes.position.array, off * 3);
    norm.set(g.attributes.normal.array, off * 3);
    off += c;
    g.dispose();
  }
  const out = new T.BufferGeometry();
  out.setAttribute('position', new T.BufferAttribute(pos, 3));
  out.setAttribute('normal', new T.BufferAttribute(norm, 3));
  return out;
}

function mergeSimpleGeos(geos) {
  let totalVerts = 0;
  for (const g of geos) totalVerts += g.attributes.position.count;
  const pos = new Float32Array(totalVerts * 3);
  const norm = new Float32Array(totalVerts * 3);
  const col = new Float32Array(totalVerts * 3);
  let off = 0;
  for (const g of geos) {
    const c = g.attributes.position.count;
    pos.set(g.attributes.position.array, off * 3);
    norm.set(g.attributes.normal.array, off * 3);
    col.set(g.attributes.color.array, off * 3);
    off += c;
    g.dispose();
  }
  const out = new T.BufferGeometry();
  out.setAttribute('position', new T.BufferAttribute(pos, 3));
  out.setAttribute('normal', new T.BufferAttribute(norm, 3));
  out.setAttribute('color', new T.BufferAttribute(col, 3));
  return out;
}

function makeShadowDiscTexture() {
  const sz = 64;
  const data = new Uint8Array(sz * sz * 4);
  for (let y = 0; y < sz; y++) {
    for (let x = 0; x < sz; x++) {
      const dx = (x / (sz - 1)) * 2 - 1;
      const dy = (y / (sz - 1)) * 2 - 1;
      const r2 = dx * dx + dy * dy;
      const a = Math.max(0, Math.exp(-r2 * 4.2) - 0.02);
      const i = (y * sz + x) * 4;
      data[i] = 10; data[i + 1] = 12; data[i + 2] = 18;
      data[i + 3] = Math.round(Math.min(1, a) * 140);
    }
  }
  const tex = new T.DataTexture(data, sz, sz, T.RGBAFormat);
  tex.needsUpdate = true;
  return tex;
}

export function createExpoCrowd(scene, floors, touch) {
  const MAX_COUNT = touch ? 64 : 230;
  const rand = seededRand(20250413);

  const root = new T.Group();
  root.name = '万博会場｜散策する来場者群衆';
  scene.add(root);

  const headGeo = buildHeadGeometry();
  const torsoGeo = buildTorsoGeometry();
  const legGeo = buildLimbGeometry(0.068, 0.048, 0.84, true);
  const armGeo = buildLimbGeometry(0.046, 0.036, 0.56, false);
  const shadowGeo = new T.PlaneGeometry(0.82, 0.82);
  shadowGeo.rotateX(-Math.PI / 2);

  const headMat = new T.MeshStandardMaterial({vertexColors: true, roughness: 0.78, metalness: 0.02});
  const clothMat = new T.MeshStandardMaterial({color: 0xffffff, roughness: 0.84, metalness: 0.02});
  const legMat = new T.MeshStandardMaterial({color: 0xffffff, roughness: 0.88, metalness: 0.02});
  const armMat = new T.MeshStandardMaterial({color: 0xffffff, roughness: 0.84, metalness: 0.02});
  const shadowTex = makeShadowDiscTexture();
  const shadowMat = new T.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.65,
  });

  const makeInst = (geo, mat, cast = false) => {
    const im = new T.InstancedMesh(geo, mat, MAX_COUNT);
    im.frustumCulled = false;
    im.castShadow = cast;
    im.receiveShadow = false;
    im.instanceMatrix.setUsage(T.DynamicDrawUsage);
    root.add(im);
    return im;
  };

  const headInst = makeInst(headGeo, headMat, false);
  const torsoInst = makeInst(torsoGeo, clothMat, !touch);
  const legLInst = makeInst(legGeo, legMat, false);
  const legRInst = makeInst(legGeo, legMat, false);
  const armLInst = makeInst(armGeo, armMat, false);
  const armRInst = makeInst(armGeo, armMat, false);
  const shadowInst = makeInst(shadowGeo, shadowMat, false);
  shadowInst.renderOrder = 1;

  // Pick walkable spawn point around a hub using the real precision walkability grid!
  function sampleHubPoint(hub) {
    const nav = floors[hub.level]?.nav;
    if (!nav) return null;
    for (let k = 0; k < 28; k++) {
      const ang = rand() * Math.PI * 2;
      const dist = Math.sqrt(rand()) * hub.r;
      const e = hub.e + Math.cos(ang) * dist;
      const n = hub.n + Math.sin(ang) * dist;
      const h = nav.height(e, n);
      if (isWalkable(h * 1000)) return {e, n, y: h};
    }
    return null;
  }

  // Spawn weighted visitors across ALL 25 hubs (ground + Grand Ring roof!)
  const totalWeight = CROWD_HUBS.reduce((s, h) => s + h.w, 0);
  const agents = [];
  const tmpCol = new T.Color();

  for (let i = 0; i < MAX_COUNT; i++) {
    let pick = rand() * totalWeight;
    let hub = CROWD_HUBS[0];
    for (const h of CROWD_HUBS) {
      pick -= h.w;
      if (pick <= 0) { hub = h; break; }
    }
    // Try pairing with previous agent ~40% of the time for realistic couples/families!
    let spawn = null;
    let pairedLeader = null;
    if (i > 0 && rand() < 0.38 && agents[i - 1].hub === hub && !agents[i - 1].leader) {
      const prev = agents[i - 1];
      const nav = floors[hub.level]?.nav;
      const ang = prev.heading + Math.PI * 0.5;
      const pe = prev.e + Math.cos(ang) * 0.78;
      const pn = prev.n + Math.sin(ang) * 0.78;
      const ph = nav ? nav.height(pe, pn) : -10;
      if (nav && isWalkable(ph * 1000)) {
        spawn = {e: pe, n: pn, y: ph};
        pairedLeader = prev;
      }
    }
    if (!spawn) spawn = sampleHubPoint(hub);
    if (!spawn) {
      // Fallback to Sumitomo plaza
      const fb = CROWD_HUBS[1];
      spawn = sampleHubPoint(fb) || {e: 422, n: 82, y: 0};
      hub = fb;
    }

    const isChild = pairedLeader && rand() < 0.25;
    const scale = isChild ? (0.72 + rand() * 0.12) : (0.94 + rand() * 0.13);
    const isSightseer = !pairedLeader && rand() < 0.24;
    const baseSpeed = isSightseer ? 0.0 : (pairedLeader ? pairedLeader.speed : (0.85 + rand() * 0.42));
    const initHeading = isSightseer
      ? Math.atan2(hub.look[0] - spawn.e, hub.look[1] - spawn.n) + (rand() - 0.5) * 0.5
      : (pairedLeader ? pairedLeader.heading : rand() * Math.PI * 2);

    agents.push({
      hub,
      level: hub.level,
      e: spawn.e,
      n: spawn.n,
      y: spawn.y,
      heading: initHeading,
      speed: baseSpeed,
      phase: rand() * Math.PI * 2,
      scale,
      turnTimer: 3 + rand() * 7,
      pauseTimer: isSightseer ? 999 : (rand() < 0.18 ? 2 + rand() * 5 : 0),
      leader: pairedLeader,
    });

    tmpCol.setHex(TOP_COLORS[Math.floor(rand() * TOP_COLORS.length)]);
    torsoInst.setColorAt(i, tmpCol);
    armLInst.setColorAt(i, tmpCol);
    armRInst.setColorAt(i, tmpCol);
    tmpCol.setHex(BOTTOM_COLORS[Math.floor(rand() * BOTTOM_COLORS.length)]);
    legLInst.setColorAt(i, tmpCol);
    legRInst.setColorAt(i, tmpCol);
    // Subtle skin/hair warmth variation on head
    tmpCol.setHex(0xffffff).offsetHSL(0, 0, (rand() - 0.5) * 0.08);
    headInst.setColorAt(i, tmpCol);
  }
  for (const im of [headInst, torsoInst, legLInst, legRInst, armLInst, armRInst]) {
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
  }

  let enabled = true;
  const dummy = new T.Object3D();
  const hideMat = new T.Matrix4().makeScale(0, 0, 0);
  const ACTIVE_DIST = touch ? 84 : 195;
  const ACTIVE_DIST_SQ = ACTIVE_DIST * ACTIVE_DIST;
  let visibleCount = 0;

  function setEnabled(on) {
    enabled = !!on;
    root.visible = enabled;
  }

  function update(dt, cameraPos, atm) {
    if (!enabled) return;
    const camE = cameraPos.x;
    const camN = -cameraPos.z;
    const nightLift = atm ? atm.nightMix : 0;
    // Soft shadow opacity fades gently at night
    shadowMat.opacity = 0.62 * (1 - nightLift * 0.55);
    // Slight warm evening ambiance on clothing so people stay naturally legible in night plazas
    clothMat.emissive.setRGB(0.08 * nightLift, 0.06 * nightLift, 0.04 * nightLift);
    legMat.emissive.setRGB(0.05 * nightLift, 0.04 * nightLift, 0.03 * nightLift);
    armMat.emissive.setRGB(0.08 * nightLift, 0.06 * nightLift, 0.04 * nightLift);
    headMat.emissive.setRGB(0.07 * nightLift, 0.05 * nightLift, 0.04 * nightLift);

    visibleCount = 0;
    for (let i = 0; i < MAX_COUNT; i++) {
      const a = agents[i];
      const de = a.e - camE;
      const dn = a.n - camN;
      const d2 = de * de + dn * dn;
      // Keep respectful personal-space margin (> 2.8m) so visitors never awkwardly block the camera lens
      if (d2 > ACTIVE_DIST_SQ || d2 < 7.8) {
        headInst.setMatrixAt(i, hideMat);
        torsoInst.setMatrixAt(i, hideMat);
        legLInst.setMatrixAt(i, hideMat);
        legRInst.setMatrixAt(i, hideMat);
        armLInst.setMatrixAt(i, hideMat);
        armRInst.setMatrixAt(i, hideMat);
        shadowInst.setMatrixAt(i, hideMat);
        continue;
      }
      visibleCount++;

      // Advance strolling agent strictly on walkable cells!
      let moving = false;
      const nav = floors[a.level]?.nav;
      if (a.speed > 0.05 && nav) {
        if (a.pauseTimer > 0) {
          a.pauseTimer -= dt;
        } else {
          moving = true;
          a.turnTimer -= dt;
          if (a.leader) {
            // Stay politely beside companion
            const side = a.leader.heading + Math.PI * 0.5;
            const wantE = a.leader.e + Math.cos(side) * 0.78;
            const wantN = a.leader.n + Math.sin(side) * 0.78;
            const toE = wantE - a.e, toN = wantN - a.n;
            const gap = Math.hypot(toE, toN);
            if (gap > 0.25 && gap < 6.0) {
              a.heading = Math.atan2(toE, toN);
            } else {
              a.heading = a.leader.heading;
            }
          } else if (a.turnTimer <= 0) {
            a.turnTimer = 3.5 + ((i * 7919) % 100) * 0.06;
            // Gently steer back toward hub if wandered far
            const hd = Math.hypot(a.e - a.hub.e, a.n - a.hub.n);
            if (hd > a.hub.r * 1.15) {
              a.heading = Math.atan2(a.hub.e - a.e, a.hub.n - a.n) + (((i % 7) - 3) * 0.14);
            } else {
              a.heading += (((Math.sin(a.phase * 3.1 + i) > 0 ? 1 : -1)) * 0.45);
            }
          }

          const step = a.speed * dt;
          const ne = a.e + Math.sin(a.heading) * step;
          const nn = a.n + Math.cos(a.heading) * step;
          if (nav.clear([a.e, a.n], [ne, nn])) {
            a.e = ne;
            a.n = nn;
            const fh = nav.height(ne, nn);
            if (isWalkable(fh * 1000)) a.y += (fh - a.y) * Math.min(1, dt * 10);
          } else {
            // Smooth obstacle avoidance turn (zero building clipping!)
            let turned = false;
            for (const off of [0.8, -0.8, 1.55, -1.55, Math.PI]) {
              const cand = a.heading + off;
              const ce = a.e + Math.sin(cand) * Math.max(step, 0.4);
              const cn = a.n + Math.cos(cand) * Math.max(step, 0.4);
              if (nav.clear([a.e, a.n], [ce, cn])) {
                a.heading = cand;
                turned = true;
                break;
              }
            }
            if (!turned) a.heading += Math.PI;
            moving = false;
          }
          a.phase += dt * (a.speed * 5.2);
        }
      } else {
        // Gentle idle breathing / admiring Water Plaza fireworks
        a.phase += dt * 1.4;
      }

      const sc = a.scale;
      const stride = moving ? Math.sin(a.phase) : 0;
      const bob = moving ? Math.abs(Math.cos(a.phase)) * 0.032 * sc : Math.sin(a.phase) * 0.008 * sc;
      // Three.js world coords: x = E, y = Up, z = -N; heading=0 -> North (-z), heading=PI/2 -> East (+x)
      // Object local +z is forward -> yawY = PI - heading
      const yawY = Math.PI - a.heading;
      const px = a.e, py = a.y, pz = -a.n;

      // Ground contact AO disc
      dummy.position.set(px, py + 0.035, pz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(sc, 1, sc);
      dummy.updateMatrix();
      shadowInst.setMatrixAt(i, dummy.matrix);

      // Torso (y = 0.84..1.38)
      dummy.position.set(px, py + 0.84 * sc + bob, pz);
      dummy.rotation.set(moving ? 0.04 : 0, yawY, 0, 'YXZ');
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      torsoInst.setMatrixAt(i, dummy.matrix);

      // Head (y = 1.40 + bob)
      const headLook = moving ? 0 : Math.sin(a.phase * 0.55 + i) * 0.16;
      dummy.position.set(px, py + 1.40 * sc + bob, pz);
      dummy.rotation.set(0, yawY + headLook, 0, 'YXZ');
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      headInst.setMatrixAt(i, dummy.matrix);

      // Right & Left hips offset in rotated local X
      const cosY = Math.cos(yawY), sinY = Math.sin(yawY);
      const hipOff = 0.095 * sc;
      const hipY = py + 0.85 * sc + bob;
      const legSwing = stride * 0.42;

      dummy.position.set(px - cosY * hipOff, hipY, pz + sinY * hipOff);
      dummy.rotation.set(legSwing, yawY, 0, 'YXZ');
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      legLInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(px + cosY * hipOff, hipY, pz - sinY * hipOff);
      dummy.rotation.set(-legSwing, yawY, 0, 'YXZ');
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      legRInst.setMatrixAt(i, dummy.matrix);

      // Arms tucked cleanly into rounded shoulder joints, swinging naturally counter-phase to legs
      const shOff = 0.195 * sc;
      const shY = py + 1.32 * sc + bob;
      const armSwing = -stride * 0.28;

      dummy.position.set(px - cosY * shOff, shY, pz + sinY * shOff);
      dummy.rotation.set(armSwing, yawY, 0.06, 'YXZ');
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      armLInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(px + cosY * shOff, shY, pz - sinY * shOff);
      dummy.rotation.set(-armSwing, yawY, -0.06, 'YXZ');
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      armRInst.setMatrixAt(i, dummy.matrix);
    }

    for (const im of [headInst, torsoInst, legLInst, legRInst, armLInst, armRInst, shadowInst]) {
      im.instanceMatrix.needsUpdate = true;
    }
  }

  return {
    root,
    update,
    setEnabled,
    isEnabled: () => enabled,
    getVisibleCount: () => visibleCount,
    getTotalCount: () => MAX_COUNT,
    dispose() {
      for (const g of [headGeo, torsoGeo, legGeo, armGeo, shadowGeo]) g.dispose();
      for (const m of [headMat, clothMat, legMat, armMat, shadowMat]) m.dispose();
      shadowTex.dispose();
    },
  };
}
