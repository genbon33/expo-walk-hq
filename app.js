import * as T from './three.module.min.js';
import {createAtmosphere} from './atmosphere.js';
import {realisticSky} from './sky-real.js';
import {createPostBloom} from './post-bloom.js';
import {navigatorFor, isWalkable} from './navigation.js';
import {loadGLB, loadTextureWebP} from './glb-loader.js';

const params = new URLSearchParams(location.search);
if (params.get('clean') === '1') document.body.classList.add('clean');

const isTouch = matchMedia('(pointer:coarse)').matches || navigator.maxTouchPoints > 0;
if (isTouch) document.body.classList.add('touch');

const canvas = document.getElementById('c');
const ldEl = document.getElementById('loading');
const ldMsg = document.getElementById('ld-msg');
const ldFill = document.getElementById('ld-fill');
const toastEl = document.getElementById('toast');
const perfBtn = document.getElementById('perf-btn');
const perfPanel = document.getElementById('perf-panel');
const perfFps = document.getElementById('perf-fps');
const perfZones = document.getElementById('perf-zones');
const perfTier = document.getElementById('perf-tier');
const pfFpsDetail = document.getElementById('pf-fps-detail');
const pfDraws = document.getElementById('pf-draws');
const pfMem = document.getElementById('pf-mem');
const pfPos = document.getElementById('pf-pos');
const pfZonesEl = document.getElementById('pf-zones');
const spotBar = document.getElementById('spot-bar');
const btnSpeed = document.getElementById('btn-walk-speed');
const btnFly = document.getElementById('btn-fly');
const btnGI = document.getElementById('btn-gi');
const btnBgm = document.getElementById('btn-bgm');
const bgmVolEl = document.getElementById('bgm-vol');
const bgmPctEl = document.getElementById('bgm-pct');

let toastTimer = null;
function showToast(text) {
  toastEl.textContent = text;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2500);
}
function setProgress(pct, msg) {
  ldFill.style.width = `${Math.round(pct * 100)}%`;
  if (msg) ldMsg.textContent = msg;
}

// Quality profiles: PC High vs Smartphone Auto-Light vs Ultra-Light
const PROFILES = {
  high: {
    label: 'PC最高',
    loadEdge: 112,
    unloadEdge: 175,
    maxZones: 6,
    shadowRes: 4096,
    shadowHalf: 52,
    shadowBias: -0.00038,
    shadowNormalBias: 0.032,
    maxDpr: 2.0,
    aniso: 8,
    useBloom: true,
    physicalGlass: true,
  },
  mobile: {
    label: 'スマホ軽量',
    loadEdge: 58,
    unloadEdge: 108,
    maxZones: 3,
    shadowRes: 2048,
    shadowHalf: 36,
    shadowBias: -0.00068,
    shadowNormalBias: 0.048,
    maxDpr: 1.3,
    aniso: 4,
    useBloom: true,
    physicalGlass: false,
  },
  ultra_light: {
    label: '超軽量',
    loadEdge: 38,
    unloadEdge: 82,
    maxZones: 2,
    shadowRes: 1024,
    shadowHalf: 28,
    shadowBias: -0.0011,
    shadowNormalBias: 0.065,
    maxDpr: 1.0,
    aniso: 2,
    useBloom: false,
    physicalGlass: false,
  },
};

let requestedTier = params.get('tier') || 'auto';
let activeProfileKey = requestedTier === 'auto' ? (isTouch ? 'mobile' : 'high') : (PROFILES[requestedTier] ? requestedTier : 'high');
let profile = PROFILES[activeProfileKey];
let giEnabled = params.get('gi') !== '0';

// Renderer
const renderer = new T.WebGLRenderer({
  canvas,
  antialias: !isTouch,
  powerPreference: 'high-performance',
});
renderer.outputColorSpace = T.SRGBColorSpace;
renderer.toneMapping = T.AgXToneMapping;
renderer.toneMappingExposure = Math.pow(2, 0.24);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = T.PCFSoftShadowMap;
renderer.info.autoReset = false;

const maxDeviceAniso = renderer.capabilities.getMaxAnisotropy();
const postBloom = createPostBloom(renderer, isTouch);

const scene = new T.Scene();
const camera = new T.PerspectiveCamera(48, innerWidth / innerHeight, 0.14, 1900);
camera.rotation.order = 'YXZ';

const atmCtrl = createAtmosphere();
const atm = atmCtrl.state;
const sky = realisticSky(T, scene);

// Dynamic HDR Sky PMREM IBL
const pmrem = new T.PMREMGenerator(renderer);
pmrem.compileEquirectangularShader();
const envScene = new T.Scene();
const envSky = realisticSky(T, envScene);
const envGroundMat = new T.MeshBasicMaterial({color: 0x3b342c, side: T.BackSide});
const envGround = new T.Mesh(new T.SphereGeometry(200, 16, 8, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5), envGroundMat);
envScene.add(envGround);

let currentEnvRT = null;
let lastEnvClock = -99;
let envCooldown = 0;

function updateEnvironmentIBL(force = false) {
  if (!giEnabled) {
    scene.environment = null;
    return;
  }
  if (!force && (Math.abs(atm.clock - lastEnvClock) < 0.04 || envCooldown > 0)) return;
  envSky.applyAtmosphere(atm, elapsedTime, null, true);
  const gMul = Math.max(0.06, 1.0 - atm.nightMix * 0.90);
  envGroundMat.color.setRGB(0.24 * gMul, 0.20 * gMul, 0.16 * gMul);
  const nextRT = pmrem.fromScene(envScene, 0.03);
  if (currentEnvRT) currentEnvRT.dispose();
  currentEnvRT = nextRT;
  scene.environment = currentEnvRT.texture;
  lastEnvClock = atm.clock;
  envCooldown = 0.16;
}

// Player-following texel-snapped high-res directional sun shadow
const dirLight = new T.DirectionalLight(0xfff2e4, 2.35);
dirLight.castShadow = true;
const shadowTarget = new T.Object3D();
scene.add(shadowTarget);
dirLight.target = shadowTarget;
scene.add(dirLight);

const hemiLight = new T.HemisphereLight(0xeef3fb, 0x92816e, 0.16);
scene.add(hemiLight);

// Architectural warm night lights anchored at hero East Area landmarks
const NIGHT_ANCHORS = [
  {pos: [428.0, 4.0, -61.0], color: 0xffc67d, baseInt: 32, dist: 26},  // Sumitomo entrance canopy
  {pos: [418.0, 3.8, -58.5], color: 0xffc275, baseInt: 26, dist: 24},  // Sumitomo front louvers
  {pos: [512.0, 8.5, -100.0], color: 0xffd59c, baseInt: 48, dist: 50}, // East Gate canopy
  {pos: [388.0, 6.5, -105.0], color: 0xffcf94, baseInt: 40, dist: 40}, // Pop-up Stage East
  {pos: [314.0, 9.0, -42.0], color: 0xffc478, baseInt: 56, dist: 52},  // Grand Ring East wooden beams
  {pos: [422.0, 6.5, 48.0], color: 0xffcfa0, baseInt: 44, dist: 46},   // Japan Pavilion / Mitsubishi plaza
];
const nightLights = NIGHT_ANCHORS.map((a) => {
  const pl = new T.PointLight(a.color, 0, a.dist, 1.7);
  pl.position.set(...a.pos);
  pl.castShadow = false;
  scene.add(pl);
  return {light: pl, baseInt: a.baseInt};
});

function configureShadowsForProfile() {
  const sz = Math.min(renderer.capabilities.maxTextureSize, profile.shadowRes);
  if (dirLight.shadow.mapSize.x !== sz) {
    dirLight.shadow.mapSize.set(sz, sz);
    if (dirLight.shadow.map) {
      dirLight.shadow.map.dispose();
      dirLight.shadow.map = null;
    }
  }
  const h = profile.shadowHalf;
  dirLight.shadow.camera.near = 6;
  dirLight.shadow.camera.far = 260;
  dirLight.shadow.camera.left = -h;
  dirLight.shadow.camera.right = h;
  dirLight.shadow.camera.top = h;
  dirLight.shadow.camera.bottom = -h;
  dirLight.shadow.camera.updateProjectionMatrix();
  dirLight.shadow.bias = profile.shadowBias;
  dirLight.shadow.normalBias = profile.shadowNormalBias;
  dirLight.shadow.radius = isTouch ? 1.5 : 2.0;
}

function resize() {
  const dpr = Math.min(devicePixelRatio || 1, profile.maxDpr);
  const w = Math.max(1, innerWidth);
  const h = Math.max(1, innerHeight);
  renderer.setPixelRatio(dpr);
  renderer.setSize(w, h, false);
  postBloom.resize(Math.round(w * dpr), Math.round(h * dpr));
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);

// --- State ---
let manifest = null;
let giScale = 1.6;
let blenderDaySun = new T.Vector3(0.31598, 0.4551, -0.83249).normalize();
let walkNav = null;
let elapsedTime = 0;

// Player / Camera state (Three.js: x=E, y=Up, z=-N)
let yaw = 0, pitch = 0;
let freeFly = false;
const SPEEDS = [
  {label: '🚶 歩く', speed: 3.4},
  {label: '🏃 走る', speed: 7.2},
  {label: '⚡ 全速力', speed: 14.5},
];
let speedIdx = 0;
const moveKeys = new Set();
const stickVec = {x: 0, y: 0};

// Zone Streaming State
const lodZoneNodes = new Map();  // zoneId -> Object3D inside distant-lod.glb
const zoneRecords = new Map();   // zoneId -> {meta, status:'unloaded'|'loading'|'loaded', group, mats:[], emissives:[], aoTex, giTex, lastUsed}
let activeFetches = 0;
const MAX_CONCURRENT_FETCHES = 2;

// Emissive keywords across all East pavilions for automatic night illumination
const NIGHT_EMISSIVE_PATTERNS = [
  {match: 'Downlight frosted glass', col: [1.0, 0.72, 0.36], day: 0.0, night: 5.2},
  {match: '小さな暖色電球', col: [1.0, 0.54, 0.18], day: 2.2, night: 7.5},
  {match: '看板の白い文字', col: [0.92, 0.96, 0.92], day: 0.25, night: 1.8},
  {match: '上下ライン照明', col: [1.0, 0.86, 0.65], day: 0.15, night: 3.8},
  {match: '和紙提灯', col: [1.0, 0.72, 0.38], day: 0.2, night: 4.5},
  {match: '開口越しの線照明', col: [1.0, 0.85, 0.62], day: 0.5, night: 4.0},
  {match: '乳白色の蛍光カバー', col: [1.0, 0.90, 0.76], day: 0.4, night: 3.6},
  {match: '乳白色の線形照明カバー', col: [1.0, 0.88, 0.70], day: 0.4, night: 3.6},
  {match: '作業灯の乳白色カバー', col: [1.0, 0.84, 0.58], day: 0.3, night: 3.4},
  {match: '格子の照明', col: [0.75, 0.88, 1.0], day: 0.3, night: 3.4},
  {match: '白い浮き文字', col: [1.0, 0.96, 0.90], day: 0.12, night: 1.9},
  {match: 'ブルーの案内画面', col: [0.22, 0.58, 1.0], day: 0.3, night: 2.2},
  {match: '案内モニター', col: [0.45, 0.76, 1.0], day: 0.3, night: 2.2},
  {match: 'ひさしの白い案内文字', col: [1.0, 0.98, 0.94], day: 0.15, night: 1.8},
];

function classifyMaterial(m) {
  const mn = m.name || '';
  const isGlass = m.isMeshPhysicalMaterial || /低鉄ガラス|透明な外部ガラス|反射ガラス|磨きガラス|透明ガラス|パネル間の淡いガラス|外回廊屋根のガラス/.test(mn);
  const isMetal = (m.metalness || 0) > 0.35;
  const isLeaf = /葉|Leaf|Sedge|芝|草|樹冠|灌木|混植/.test(mn);
  const emSpec = NIGHT_EMISSIVE_PATTERNS.find((p) => mn.includes(p.match)) || null;
  return {isGlass, isMetal, isLeaf, emSpec};
}

function applyZoneMaterialsLighting(rec) {
  const c = atm.clock;
  const dayFactor = Math.max(0, 1.0 - c * 0.92);
  const sunsetFactor = atm.sunsetMix;
  const nightFactor = atm.nightMix;
  const lampMix = Math.max(0, Math.min(1, (c - 0.52) / 1.48));
  const lampEase = lampMix * lampMix * (3 - 2 * lampMix);

  const lmDay = giScale * 1.28;
  const lmNow = lmDay * Math.pow(Math.max(0, 1.0 - c * 0.56), 1.65);
  const aoNow = 0.34 + 0.62 * Math.min(1.0, c * 0.65);
  const envBase = 0.25 * dayFactor + 0.50 * sunsetFactor * (1 - nightFactor) + 0.24 * nightFactor;

  for (const mr of rec.mats) {
    const m = mr.mat;
    if (giEnabled) {
      if (mr.hasLM) {
        if (m.aoMap !== mr.origAO) { m.aoMap = mr.origAO; m.needsUpdate = true; }
        if (m.lightMap !== mr.origGI) { m.lightMap = mr.origGI; m.needsUpdate = true; }
        m.aoMapIntensity = aoNow;
        m.lightMapIntensity = lmNow;
      }
      if (m.normalMap !== mr.origNormal) { m.normalMap = mr.origNormal; m.needsUpdate = true; }
      if (mr.isGlass) {
        m.envMapIntensity = 1.65;
        if (m.isMeshPhysicalMaterial) {
          const wantTrans = profile.physicalGlass;
          if (wantTrans && m.transmission < 0.5) {
            m.transmission = 0.9; m.transparent = false; m.opacity = 1.0; m.needsUpdate = true;
          } else if (!wantTrans && m.transmission > 0.1) {
            m.transmission = 0.0; m.transparent = true; m.opacity = 0.28; m.needsUpdate = true;
          }
        }
      } else if (mr.isMetal) {
        m.envMapIntensity = Math.max(0.55, envBase * 2.3);
      } else if (mr.isLeaf || !mr.hasLM) {
        m.envMapIntensity = Math.max(0.45, 0.85 * dayFactor + 0.42 * sunsetFactor);
      } else {
        m.envMapIntensity = envBase;
      }
    } else {
      if (m.aoMap !== null) { m.aoMap = null; m.needsUpdate = true; }
      if (m.lightMap !== null) { m.lightMap = null; m.needsUpdate = true; }
      if (m.normalMap !== null) { m.normalMap = null; m.needsUpdate = true; }
    }

    if (mr.emSpec) {
      m.emissive.setRGB(mr.emSpec.col[0], mr.emSpec.col[1], mr.emSpec.col[2], T.LinearSRGBColorSpace);
      m.emissiveIntensity = mr.emSpec.day + (mr.emSpec.night - mr.emSpec.day) * lampEase;
    }
  }
}

function applyGlobalLighting() {
  const c = atm.clock;
  const sunsetSun = new T.Vector3(-0.88, 0.14, 0.45).normalize();
  const moonDir = new T.Vector3(0.35, 0.52, 0.78).normalize();
  const sunDir = new T.Vector3();
  if (c <= 1.0) {
    sunDir.copy(blenderDaySun).lerp(sunsetSun, c).normalize();
  } else if (c <= 2.2) {
    sunDir.copy(sunsetSun).lerp(new T.Vector3(-0.92, -0.04, 0.38).normalize(), (c - 1.0) / 1.2).normalize();
  } else {
    sunDir.copy(new T.Vector3(-0.92, 0.05, 0.38).normalize()).lerp(moonDir, Math.min(1, (c - 2.2) / 0.8)).normalize();
  }
  atm.sunDir.copy(sunDir);

  const dayFactor = Math.max(0, 1.0 - c * 0.92);
  const sunsetFactor = atm.sunsetMix;
  const nightFactor = atm.nightMix;

  if (giEnabled) {
    const dirColDay = new T.Color(1.0, 0.965, 0.91);
    const dirColSunset = new T.Color(1.0, 0.46, 0.16);
    const dirColNight = new T.Color(0.32, 0.46, 0.76);
    if (c <= 1.0) {
      dirLight.color.copy(dirColDay).lerp(dirColSunset, c);
      dirLight.intensity = 2.38 * (1 - c) + 2.45 * c;
    } else if (c <= 2.0) {
      const f = c - 1.0;
      dirLight.color.copy(dirColSunset).lerp(new T.Color(0.72, 0.34, 0.46), f);
      dirLight.intensity = 2.45 * (1 - f) + 0.44 * f;
    } else {
      const f = Math.min(1, c - 2.0);
      dirLight.color.copy(new T.Color(0.72, 0.34, 0.46)).lerp(dirColNight, f);
      dirLight.intensity = 0.44 * (1 - f) + 0.28 * f;
    }
    hemiLight.color.copy(atm.hemiSky).lerp(new T.Color(0xf6f3ee), dayFactor * 0.42);
    hemiLight.groundColor.copy(atm.hemiGround).lerp(new T.Color(0x9a8874), dayFactor * 0.50);
    hemiLight.intensity = 0.14 * dayFactor + 0.35 * sunsetFactor * (1 - nightFactor) + 0.36 * nightFactor;
  } else {
    dirLight.color.copy(atm.dirColor);
    dirLight.intensity = atm.dirInt * 1.05;
    hemiLight.color.copy(atm.hemiSky);
    hemiLight.groundColor.copy(atm.hemiGround);
    hemiLight.intensity = 0.92 * dayFactor + 0.62 * sunsetFactor * (1 - nightFactor) + 0.34 * nightFactor;
  }

  const lampMix = Math.max(0, Math.min(1, (c - 0.52) / 1.48));
  const lampEase = lampMix * lampMix * (3 - 2 * lampMix);
  for (const nl of nightLights) nl.light.intensity = nl.baseInt * lampEase;

  for (const rec of zoneRecords.values()) {
    if (rec.status === 'loaded') applyZoneMaterialsLighting(rec);
  }
  renderer.toneMappingExposure = atm.exposure;
}

// Texel-snapped shadow camera following player smoothly across the entire East Area
const _fwd = new T.Vector3();
const _shadowDir = new T.Vector3();
function updateFollowingShadow() {
  _shadowDir.copy(atm.sunDir);
  if (_shadowDir.y < 0.11) {
    _shadowDir.y = 0.11;
    _shadowDir.normalize();
  }
  _fwd.set(-Math.sin(yaw), 0, -Math.cos(yaw));
  const lead = freeFly ? 0 : 18;
  const cx = camera.position.x + _fwd.x * lead;
  const cz = camera.position.z + _fwd.z * lead;
  // Snap center in world grid to eliminate shadow edge shimmer while walking
  const snap = Math.max(1.0, (profile.shadowHalf * 2) / 32);
  const sx = Math.round(cx / snap) * snap;
  const sz = Math.round(cz / snap) * snap;
  shadowTarget.position.set(sx, 2.5, sz);
  dirLight.position.copy(shadowTarget.position).addScaledVector(_shadowDir, 115);
}

// --- Open-World Zone Loader & Disposer ---
function disposeZoneGroup(rec) {
  if (rec.group) {
    scene.remove(rec.group);
    const disposedGeos = new Set();
    const disposedMats = new Set();
    const disposedTex = new Set();
    rec.group.traverse((o) => {
      if (!o.isMesh) return;
      if (o.geometry && !disposedGeos.has(o.geometry)) {
        o.geometry.dispose();
        disposedGeos.add(o.geometry);
      }
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (!m || disposedMats.has(m)) continue;
        for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'lightMap', 'emissiveMap']) {
          if (m[k] && !disposedTex.has(m[k])) {
            m[k].dispose();
            disposedTex.add(m[k]);
          }
        }
        m.dispose();
        disposedMats.add(m);
      }
    });
  }
  if (rec.aoTex) rec.aoTex.dispose();
  if (rec.giTex) rec.giTex.dispose();
  rec.group = null;
  rec.mats = [];
  rec.aoTex = null;
  rec.giTex = null;
  rec.status = 'unloaded';
  const lodNode = lodZoneNodes.get(rec.meta.id);
  if (lodNode) lodNode.visible = true;
}

async function loadZone(rec) {
  if (rec.status !== 'unloaded' || activeFetches >= MAX_CONCURRENT_FETCHES) return;
  rec.status = 'loading';
  activeFetches++;
  const zid = rec.meta.id;
  const ver = manifest.version || '1';
  const aniso = Math.min(profile.aniso, maxDeviceAniso);

  try {
    const [glb, aoTex, giTex] = await Promise.all([
      loadGLB(`./${rec.meta.glb}?v=${ver}`, {anisotropy: aniso}),
      loadTextureWebP(`./${rec.meta.ao}?v=${ver}`, {colorSpace: T.NoColorSpace, flipY: false, channel: 1, anisotropy: 4}),
      loadTextureWebP(`./${rec.meta.gi}?v=${ver}`, {colorSpace: T.SRGBColorSpace, flipY: false, channel: 1, anisotropy: 4}),
    ]);

    // Check if zone was cancelled/moved far away during fetch
    if (rec.status !== 'loading') {
      aoTex.dispose();
      giTex.dispose();
      return;
    }

    const seenMats = new Set();
    const lmCloneMap = new Map();
    const matRecs = [];
    glb.scene.traverse((obj) => {
      if (!obj.isMesh) return;
      const isFoliage = obj.name.includes('_foliage');
      const isGlass = obj.name.includes('_glass') || obj.material?.isMeshPhysicalMaterial;
      const hasLM = obj.name.includes('_lm') && !!obj.geometry.attributes.uv1 && !isGlass;

      obj.castShadow = !isGlass;
      obj.receiveShadow = !isGlass;

      let m = obj.material;
      // CRITICAL: Isolate lightmapped materials from non-uv1 foliage/glass meshes to prevent WebGL uv1 compile errors!
      if (hasLM) {
        let cloned = lmCloneMap.get(m.uuid);
        if (!cloned) {
          cloned = m.clone();
          cloned.aoMap = aoTex;
          cloned.lightMap = giTex;
          lmCloneMap.set(m.uuid, cloned);
        }
        m = cloned;
        obj.material = m;
      }

      if (!seenMats.has(m)) {
        seenMats.add(m);
        const mn = m.name || '';
        // Fix Blender multi-TEX_IMAGE conflict where welcome graphic leaked onto East promenade paving
        if (mn.includes('さざ波舗装') || mn.includes('大屋根リングへ続く灰色の平板')) {
          m.map = null;
          m.color.setHex(mn.includes('さざ波') ? 0xd2d5d1 : 0xc6c9c5);
          m.roughness = 0.85;
          m.needsUpdate = true;
        }
        const cls = classifyMaterial(m);
        if (cls.isLeaf || isFoliage) {
          m.side = T.DoubleSide;
          m.roughness = Math.min(0.84, m.roughness || 0.72);
        }
        if (cls.isGlass && m.isMeshPhysicalMaterial && !profile.physicalGlass) {
          m.transmission = 0.0;
          m.transparent = true;
          m.opacity = 0.28;
        }
        matRecs.push({
          mat: m,
          origNormal: m.normalMap || null,
          origAO: hasLM ? aoTex : null,
          origGI: hasLM ? giTex : null,
          hasLM,
          ...cls,
        });
      }
    });

    rec.group = glb.scene;
    rec.aoTex = aoTex;
    rec.giTex = giTex;
    rec.mats = matRecs;
    rec.status = 'loaded';
    rec.lastUsed = elapsedTime;
    applyZoneMaterialsLighting(rec);
    scene.add(rec.group);

    // Swap out matching Distant LOD silhouette cleanly!
    const lodNode = lodZoneNodes.get(zid);
    if (lodNode) lodNode.visible = false;
  } catch (err) {
    console.error(`Zone load failed (${zid}):`, err);
    rec.status = 'unloaded';
  } finally {
    activeFetches--;
  }
}

function updateStreaming() {
  if (!manifest) return;
  const pe = camera.position.x;
  const pn = -camera.position.z;

  const ranked = [];
  for (const rec of zoneRecords.values()) {
    const [ze, zn] = rec.meta.center;
    const dist = Math.hypot(pe - ze, pn - zn);
    const edge = Math.max(0, dist - rec.meta.radius);
    ranked.push({rec, dist, edge});
  }
  ranked.sort((a, b) => a.edge - b.edge);

  // 1. Unload zones beyond unloadEdge
  const loaded = [];
  for (const item of ranked) {
    if (item.rec.status === 'loaded') {
      if (item.edge > profile.unloadEdge) {
        disposeZoneGroup(item.rec);
      } else {
        loaded.push(item);
      }
    }
  }

  // 2. Enforce maxZones cap by evicting farthest loaded zones first
  while (loaded.length > profile.maxZones) {
    const far = loaded.pop();
    disposeZoneGroup(far.rec);
  }

  // 3. Request nearest unloaded zones within loadEdge, evicting farthest loaded zone if cap is full!
  let inFlightOrLoaded = 0;
  for (const rec of zoneRecords.values()) {
    if (rec.status === 'loaded' || rec.status === 'loading') inFlightOrLoaded++;
  }
  for (const item of ranked) {
    if (activeFetches >= MAX_CONCURRENT_FETCHES) break;
    if (item.rec.status !== 'unloaded') continue;
    if (item.edge > profile.loadEdge && inFlightOrLoaded > 0) continue;
    if (inFlightOrLoaded >= profile.maxZones) {
      // Distance-priority eviction: if farthest loaded zone is meaningfully farther, swap it out!
      const far = loaded.length ? loaded[loaded.length - 1] : null;
      if (far && far.edge > item.edge + 8) {
        loaded.pop();
        disposeZoneGroup(far.rec);
        inFlightOrLoaded--;
      } else {
        break;
      }
    }
    loadZone(item.rec);
    inFlightOrLoaded++;
  }
}

// --- Walkability & Camera Helpers ---
function enuToThree(e, n, u) {
  return new T.Vector3(e, u, -n);
}

function warpToSpot(spot, silent = false) {
  if (!spot) return;
  const [e, n, u] = spot.enu;
  let eyeY = u;
  freeFly = !!spot.fly;
  if (!freeFly && walkNav) {
    const h = walkNav.height(e, n);
    if (isWalkable(h * 1000)) eyeY = h + 1.65;
  }
  camera.position.set(e, eyeY, -n);
  const look = enuToThree(spot.look[0], spot.look[1], spot.look[2]);
  const dir = look.sub(camera.position).normalize();
  yaw = Math.atan2(-dir.x, -dir.z);
  pitch = Math.asin(Math.max(-0.98, Math.min(0.98, dir.y)));
  camera.rotation.set(pitch, yaw, 0, 'YXZ');

  btnFly.textContent = freeFly ? '🕊 飛行: ON' : '🕊 飛行: OFF';
  btnFly.classList.toggle('on', freeFly);
  document.querySelectorAll('#spot-bar button').forEach((b) => {
    b.classList.toggle('active', b.dataset.spot === spot.id);
  });
  updateStreaming();
  if (!silent) showToast(`移動：${spot.label}`);
}

function setQualityTier(tierKey, silent = false) {
  requestedTier = tierKey;
  activeProfileKey = tierKey === 'auto' ? (isTouch ? 'mobile' : 'high') : (PROFILES[tierKey] ? tierKey : 'high');
  profile = PROFILES[activeProfileKey];

  configureShadowsForProfile();
  resize();
  for (const rec of zoneRecords.values()) {
    if (rec.status === 'loaded') applyZoneMaterialsLighting(rec);
  }
  updateStreaming();

  perfTier.textContent = tierKey === 'auto' ? `自動(${profile.label})` : profile.label;
  document.querySelectorAll('#tier-btns button').forEach((b) => {
    b.classList.toggle('active', b.dataset.tier === tierKey);
  });
  if (!silent) showToast(`画質設定：${profile.label}（最大${profile.maxZones}ゾーン / 影${profile.shadowRes}px）`);
}

// --- Optional Expo BGM (iOS-safe Web Audio GainNode) ---
let bgmAudio = null, bgmCtx = null, bgmGain = null, bgmPlaying = false;
function initBgm() {
  if (bgmAudio) return;
  bgmAudio = new Audio('./bgm.mp3');
  bgmAudio.loop = true;
  bgmAudio.crossOrigin = 'anonymous';
  const AC = window.AudioContext || window.webkitAudioContext;
  if (AC) {
    bgmCtx = new AC();
    const src = bgmCtx.createMediaElementSource(bgmAudio);
    bgmGain = bgmCtx.createGain();
    bgmGain.gain.value = (Number(bgmVolEl.value) / 100) * 0.45;
    src.connect(bgmGain);
    bgmGain.connect(bgmCtx.destination);
  } else {
    bgmAudio.volume = (Number(bgmVolEl.value) / 100) * 0.45;
  }
}
async function toggleBgm() {
  initBgm();
  if (bgmPlaying) {
    bgmAudio.pause();
    bgmPlaying = false;
    btnBgm.textContent = '🔇 BGM: OFF';
    btnBgm.classList.remove('active');
  } else {
    if (bgmCtx && bgmCtx.state === 'suspended') await bgmCtx.resume();
    await bgmAudio.play().catch(() => {});
    bgmPlaying = true;
    btnBgm.textContent = '🎵 BGM: ON';
    btnBgm.classList.add('active');
  }
}
btnBgm.addEventListener('click', toggleBgm);
bgmVolEl.addEventListener('input', () => {
  const v = Number(bgmVolEl.value);
  bgmPctEl.textContent = `${v}%`;
  const gain = (v / 100) * 0.45;
  if (bgmGain) bgmGain.gain.value = gain;
  else if (bgmAudio) bgmAudio.volume = gain;
});

// --- UI Events ---
perfBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  perfPanel.classList.toggle('open');
});
addEventListener('click', (e) => {
  if (!e.target.closest('#perf-wrap')) perfPanel.classList.remove('open');
});

document.getElementById('tier-btns').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-tier]');
  if (b) setQualityTier(b.dataset.tier);
});

btnGI.addEventListener('click', () => {
  giEnabled = !giEnabled;
  btnGI.textContent = giEnabled ? '✨ Cycles GI/AO: ON' : '📦 簡易比較 (GI/AO OFF)';
  btnGI.classList.toggle('active', giEnabled);
  updateEnvironmentIBL(true);
  applyGlobalLighting();
  showToast(giEnabled ? 'Cycles GI＋AO＋法線 ON' : '簡易比較モード（GI・AO・法線 OFF）');
});

document.querySelector('.hud-top .bar').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-time]');
  if (!b) return;
  const id = b.dataset.time;
  atmCtrl.setPreset(id, false);
  document.querySelectorAll('.hud-top button[data-time]').forEach((x) => x.classList.toggle('active', x === b));
  const msg = {day: '昼の太陽光', sunset: '大阪湾の夕日へ6秒移行…', twilight: '黄昏・各パビリオン点灯…', night: '夜の東エリア・ライトアップ'};
  showToast(msg[id] || id);
});

btnSpeed.addEventListener('click', () => {
  speedIdx = (speedIdx + 1) % SPEEDS.length;
  btnSpeed.textContent = SPEEDS[speedIdx].label;
  showToast(`移動速度：${SPEEDS[speedIdx].label}`);
});

btnFly.addEventListener('click', () => {
  freeFly = !freeFly;
  btnFly.textContent = freeFly ? '🕊 飛行: ON' : '🕊 飛行: OFF';
  btnFly.classList.toggle('on', freeFly);
  showToast(freeFly ? '自由飛行モード（Q/Eで昇降）' : '地上歩行モード（建物衝突判定 ON）');
});

// --- Mouse Pointer-Lock Infinite Look + Keyboard WASD ---
let lookActive = false, lookPid = null, lastX = 0, lastY = 0;
canvas.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 && e.pointerType === 'mouse') return;
  lookActive = true;
  lookPid = e.pointerId;
  lastX = e.clientX;
  lastY = e.clientY;
  canvas.classList.add('dragging');
  if (e.pointerType === 'mouse' && canvas.requestPointerLock) {
    try { canvas.requestPointerLock(); } catch (_) {}
  } else {
    try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
  }
});
addEventListener('pointermove', (e) => {
  const locked = document.pointerLockElement === canvas;
  if (!lookActive && !locked) return;
  if (!locked && e.pointerId !== lookPid) return;
  const dx = locked ? (e.movementX || 0) : (e.clientX - lastX);
  const dy = locked ? (e.movementY || 0) : (e.clientY - lastY);
  lastX = e.clientX;
  lastY = e.clientY;
  const sens = e.pointerType === 'touch' ? 0.0044 : 0.0023;
  yaw -= dx * sens;
  pitch = Math.max(-1.35, Math.min(1.35, pitch - dy * sens));
  camera.rotation.set(pitch, yaw, 0, 'YXZ');
});
function endLook() {
  lookActive = false;
  lookPid = null;
  canvas.classList.remove('dragging');
  if (document.pointerLockElement === canvas && document.exitPointerLock) {
    try { document.exitPointerLock(); } catch (_) {}
  }
}
addEventListener('pointerup', endLook);
addEventListener('pointercancel', endLook);

addEventListener('keydown', (e) => {
  moveKeys.add(e.code);
  if (e.code === 'KeyG') btnGI.click();
});
addEventListener('keyup', (e) => moveKeys.delete(e.code));

// --- Hardened Mobile Joystick (#stick) ---
const stickEl = document.getElementById('stick');
const stickKnob = stickEl.querySelector('i');
let stickPid = null;
const stickRadius = 38;

function updateStick(cx0, cy0) {
  const r = stickEl.getBoundingClientRect();
  const cx = r.left + r.width * 0.5;
  const cy = r.top + r.height * 0.5;
  let dx = cx0 - cx, dy = cy0 - cy;
  const d = Math.hypot(dx, dy);
  if (d > stickRadius) { dx = (dx / d) * stickRadius; dy = (dy / d) * stickRadius; }
  stickVec.x = dx / stickRadius;
  stickVec.y = dy / stickRadius;
  stickKnob.style.transform = `translate(${dx}px,${dy}px)`;
}
function resetStick() {
  stickPid = null;
  stickVec.x = 0; stickVec.y = 0;
  stickKnob.style.transform = 'translate(0,0)';
}
stickEl.addEventListener('touchstart', (e) => e.preventDefault(), {passive: false});
stickEl.addEventListener('touchmove', (e) => e.preventDefault(), {passive: false});
stickEl.addEventListener('pointerdown', (e) => {
  e.stopPropagation();
  e.preventDefault();
  stickPid = e.pointerId;
  try { stickEl.setPointerCapture(e.pointerId); } catch (_) {}
  updateStick(e.clientX, e.clientY);
});
addEventListener('pointermove', (e) => {
  if (stickPid !== null && e.pointerId === stickPid) updateStick(e.clientX, e.clientY);
});
addEventListener('pointerup', (e) => { if (e.pointerId === stickPid) resetStick(); });
addEventListener('pointercancel', (e) => { if (e.pointerId === stickPid) resetStick(); });
addEventListener('touchend', (e) => { if (e.touches.length === 0 && stickPid !== null) resetStick(); });

// --- Boot Sequence ---
async function decompressBin(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Fetch failed: ${url}`);
  const ds = new DecompressionStream('gzip');
  return await new Response(res.body.pipeThrough(ds)).arrayBuffer();
}

async function init() {
  try {
    setProgress(0.12, 'ゾーン設計図（zones.json）を読み込んでいます…');
    manifest = await fetch('./zones.json?v=hq-poc-1', {cache: 'no-cache'}).then((r) => r.json());
    giScale = manifest.giScale || 1.6;
    if (manifest.sunThree) blenderDaySun.set(...manifest.sunThree).normalize();

    for (const z of manifest.zones) {
      zoneRecords.set(z.id, {meta: z, status: 'unloaded', group: null, mats: [], aoTex: null, giTex: null, lastUsed: 0});
    }

    // Populate scenic warp bar
    for (const s of manifest.spots) {
      const b = document.createElement('button');
      b.className = 'chip';
      b.dataset.spot = s.id;
      b.textContent = s.label;
      b.addEventListener('click', () => warpToSpot(s));
      spotBar.appendChild(b);
    }

    setProgress(0.32, '遠景LODと精密歩行マップを読み込んでいます…');
    const [walkBuf, lodGlb] = await Promise.all([
      decompressBin(`./${manifest.walkGrid.file}`),
      loadGLB(`./${manifest.distantLod.file}?v=${manifest.version}`, {anisotropy: 2}),
    ]);

    walkNav = navigatorFor(new Int16Array(walkBuf), [[414, 60], [500, 95]], manifest.walkGrid);

    // Index swappable zone LOD nodes inside distant-lod.glb
    lodGlb.scene.traverse((obj) => {
      if (obj.isMesh) {
        obj.castShadow = false;
        obj.receiveShadow = true;
        if (obj.material) obj.material.envMapIntensity = 0.25;
      }
      const lz = obj.userData?.lod_zone;
      if (lz && lz !== 'backdrop' && !lodZoneNodes.has(lz)) {
        lodZoneNodes.set(lz, obj);
      }
    });
    scene.add(lodGlb.scene);

    configureShadowsForProfile();
    resize();
    setQualityTier(requestedTier, true);

    const initSpotId = params.get('spot') || 'sumitomo_front';
    const initSpot = manifest.spots.find((s) => s.id === initSpotId) || manifest.spots[0];
    warpToSpot(initSpot, true);

    const initTime = params.get('time') || 'day';
    atmCtrl.setPreset(initTime, true);
    document.querySelectorAll('.hud-top button[data-time]').forEach((b) => {
      b.classList.toggle('active', b.dataset.time === initTime);
    });
    updateEnvironmentIBL(true);
    applyGlobalLighting();

    setProgress(0.65, '現在地周囲の高画質ゾーン（PBR＋Cycles GI）を読み込んでいます…');
    // Wait briefly until at least the nearest hero zone finishes streaming
    const nearestId = [...zoneRecords.values()]
      .sort((a, b) => Math.hypot(camera.position.x - a.meta.center[0], -camera.position.z - a.meta.center[1])
        - Math.hypot(camera.position.x - b.meta.center[0], -camera.position.z - b.meta.center[1]))[0]?.meta.id;
    const waitStart = performance.now();
    while (nearestId && zoneRecords.get(nearestId).status !== 'loaded' && performance.now() - waitStart < 15000) {
      updateStreaming();
      await new Promise((r) => setTimeout(r, 120));
    }

    setProgress(1.0, '準備完了！');
    setTimeout(() => ldEl.classList.add('hide'), 180);

    // Diagnostic & QA hook
    window.__hqPoc = {
      warp(id) {
        const s = manifest.spots.find((x) => x.id === id);
        if (s) warpToSpot(s, true);
      },
      moveToENU(e, n, lookE, lookN, lookU = 5) {
        freeFly = false;
        const h = walkNav ? walkNav.height(e, n) : 0;
        const y = isWalkable(h * 1000) ? h + 1.65 : 1.65;
        camera.position.set(e, y, -n);
        const dir = enuToThree(lookE, lookN, lookU).sub(camera.position).normalize();
        yaw = Math.atan2(-dir.x, -dir.z);
        pitch = Math.asin(Math.max(-0.98, Math.min(0.98, dir.y)));
        camera.rotation.set(pitch, yaw, 0, 'YXZ');
        updateStreaming();
      },
      setTime(id, instant = true) {
        atmCtrl.setPreset(id, instant);
        document.querySelectorAll('.hud-top button[data-time]').forEach((b) => b.classList.toggle('active', b.dataset.time === id));
        applyGlobalLighting();
        updateEnvironmentIBL(true);
      },
      setTier(t) { setQualityTier(t, true); },
      setGI(on) {
        giEnabled = !!on;
        updateEnvironmentIBL(true);
        applyGlobalLighting();
      },
      getStats() {
        const loaded = [], loading = [];
        for (const r of zoneRecords.values()) {
          if (r.status === 'loaded') loaded.push(r.meta.id);
          else if (r.status === 'loading') loading.push(r.meta.id);
        }
        return {
          ready: true,
          tier: activeProfileKey,
          giEnabled,
          fps: Math.round(smoothedFps),
          minFps: Math.round(minFpsWindow),
          loaded,
          loading,
          totalZones: zoneRecords.size,
          draws: lastDraws,
          triangles: lastTris,
          geometries: renderer.info.memory.geometries,
          textures: renderer.info.memory.textures,
          enu: [+camera.position.x.toFixed(2), +(-camera.position.z).toFixed(2), +camera.position.y.toFixed(2)],
          glError: renderer.getContext().getError(),
        };
      },
    };
  } catch (err) {
    console.error(err);
    ldMsg.textContent = `読み込みエラー: ${err.message}`;
  }
}

// --- FPS Telemetry + Main Loop ---
let prevNow = performance.now();
let smoothedFps = 60, minFpsWindow = 60;
let lastDraws = 0, lastTris = 0;
let frameCount = 0, fpsTimer = 0, uiTimer = 0, streamTimer = 0;
let lowFpsStreak = 0;
const _moveF = new T.Vector3();
const _moveR = new T.Vector3();

function refreshPerfHUD() {
  const fpsVal = Math.round(smoothedFps);
  perfFps.textContent = `${fpsVal} fps`;
  perfFps.className = fpsVal >= 42 ? '' : (fpsVal >= 24 ? 'mid' : 'low');

  let loadedCount = 0;
  let tagsHtml = '';
  for (const r of zoneRecords.values()) {
    if (r.status === 'loaded') loadedCount++;
    const cls = r.status === 'loaded' ? 'loaded' : (r.status === 'loading' ? 'loading' : '');
    tagsHtml += `<span class="z-tag ${cls}">${r.meta.name.split('＆')[0].split('・')[0]}</span>`;
  }
  perfZones.textContent = `${loadedCount}/${zoneRecords.size}`;

  if (perfPanel.classList.contains('open')) {
    pfFpsDetail.textContent = `${fpsVal} fps (min ${Math.round(minFpsWindow)})`;
    pfDraws.textContent = `${Math.round(lastTris / 1000)}k△ / ${lastDraws}`;
    pfMem.textContent = `${renderer.info.memory.geometries} / ${renderer.info.memory.textures}`;
    pfPos.textContent = `E:${camera.position.x.toFixed(0)} N:${(-camera.position.z).toFixed(0)} H:${camera.position.y.toFixed(1)}`;
    pfZonesEl.innerHTML = tagsHtml;
  }
}

function tick(now) {
  requestAnimationFrame(tick);
  const rawDt = Math.max(0.001, (now - prevNow) / 1000);
  const dt = Math.min(0.05, rawDt);
  prevNow = now;
  elapsedTime += dt;
  if (envCooldown > 0) envCooldown -= dt;

  // FPS tracking (unclamped wall-clock!)
  const instFps = Math.min(144, 1 / rawDt);
  frameCount++;
  fpsTimer += rawDt;
  if (instFps < minFpsWindow) minFpsWindow = instFps;
  if (fpsTimer >= 0.5) {
    smoothedFps = frameCount / fpsTimer;
    frameCount = 0;
    fpsTimer = 0;
    // Gentle automatic smartphone bloom fallback if sustained < 18 fps in auto mode
    if (requestedTier === 'auto' && isTouch && smoothedFps < 18) {
      lowFpsStreak++;
      if (lowFpsStreak >= 4) {
        postBloom.downgrade();
        lowFpsStreak = 0;
      }
    } else {
      lowFpsStreak = 0;
    }
  }

  // Movement
  let mx = stickVec.x, mz = stickVec.y, my = 0;
  if (moveKeys.has('KeyW') || moveKeys.has('ArrowUp')) mz -= 1;
  if (moveKeys.has('KeyS') || moveKeys.has('ArrowDown')) mz += 1;
  if (moveKeys.has('KeyA') || moveKeys.has('ArrowLeft')) mx -= 1;
  if (moveKeys.has('KeyD') || moveKeys.has('ArrowRight')) mx += 1;
  if (moveKeys.has('KeyE')) my += 1;
  if (moveKeys.has('KeyQ')) my -= 1;

  if (mx !== 0 || mz !== 0 || my !== 0) {
    const shiftBoost = (moveKeys.has('ShiftLeft') || moveKeys.has('ShiftRight')) ? 2.0 : 1.0;
    const spd = SPEEDS[speedIdx].speed * shiftBoost;
    const len = Math.hypot(mx, mz);
    if (len > 1) { mx /= len; mz /= len; }
    _moveF.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    _moveR.set(Math.cos(yaw), 0, -Math.sin(yaw));
    const dx = (_moveF.x * -mz + _moveR.x * mx) * spd * dt;
    const dz = (_moveF.z * -mz + _moveR.z * mx) * spd * dt;

    if (freeFly || my !== 0 || !walkNav) {
      camera.position.x = Math.max(165, Math.min(620, camera.position.x + dx));
      camera.position.z = Math.max(-270, Math.min(180, camera.position.z + dz));
      if (my !== 0) {
        freeFly = true;
        camera.position.y = Math.max(1.2, Math.min(95, camera.position.y + my * spd * 0.8 * dt));
      }
    } else {
      // Precise walkability sliding collision (zero building penetration!)
      const curE = camera.position.x, curN = -camera.position.z;
      const nextE = curE + dx, nextN = curN - dz;
      let targetE = curE, targetN = curN;
      if (walkNav.clear([curE, curN], [nextE, nextN])) {
        targetE = nextE; targetN = nextN;
      } else if (walkNav.clear([curE, curN], [nextE, curN])) {
        targetE = nextE;
      } else if (walkNav.clear([curE, curN], [curE, nextN])) {
        targetN = nextN;
      }
      targetE = Math.max(185, Math.min(595, targetE));
      targetN = Math.max(-155, Math.min(255, targetN));
      const floorH = walkNav.height(targetE, targetN);
      camera.position.x = targetE;
      camera.position.z = -targetN;
      if (isWalkable(floorH * 1000)) {
        const wantY = floorH + 1.65;
        camera.position.y += (wantY - camera.position.y) * Math.min(1, dt * 12);
      }
    }
  }

  // Periodic streaming check (every 0.25s)
  streamTimer += rawDt;
  if (streamTimer >= 0.25) {
    streamTimer = 0;
    updateStreaming();
  }

  // Smooth 6-second atmosphere transition
  if (atmCtrl.update(dt)) {
    applyGlobalLighting();
    updateEnvironmentIBL(false);
  }

  updateFollowingShadow();
  sky.position.copy(camera.position);
  const useBloom = profile.useBloom && postBloom.enabled;
  sky.applyAtmosphere(atm, elapsedTime, null, useBloom);
  renderer.info.reset();
  if (useBloom) {
    postBloom.render(scene, camera, atm);
    lastDraws = Math.max(0, renderer.info.render.calls - 9);
    lastTris = Math.max(0, renderer.info.render.triangles - 18);
  } else {
    renderer.render(scene, camera);
    lastDraws = renderer.info.render.calls;
    lastTris = renderer.info.render.triangles;
  }

  uiTimer += rawDt;
  if (uiTimer >= 0.4) {
    uiTimer = 0;
    refreshPerfHUD();
    minFpsWindow = smoothedFps;
  }
}

init();
requestAnimationFrame(tick);
