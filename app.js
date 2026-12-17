import * as T from './three.module.min.js';
import {createAtmosphere} from './atmosphere.js';
import {realisticSky} from './sky-real.js?v=4';
import {createPostBloom} from './post-bloom.js';
import {navigatorFor, isWalkable, distance, heading, turn} from './navigation.js';
import {floorLinks} from './floor-links.js';
import {loadGLB, loadTextureWebP} from './glb-loader.js';
import {createFireworks} from './fireworks.js';
import {createFountainShow, FOUNTAIN_CENTER} from './fountain-show.js';
import {createSoundscape} from './soundscape.js';
import {createHQWater} from './hq-water.js?v=4';
import {buildWalkLayer, drawHQMap} from './hq-minimap.js';
import {createPavilionLabels} from './hq-labels.js';
import {createExpoCrowd} from './hq-crowd.js?v=4';
import {createAtmosphereFX} from './hq-atmosphere-fx.js';

const params = new URLSearchParams(location.search);
if (params.get('clean') === '1') document.body.classList.add('clean');

const isTouch = matchMedia('(pointer:coarse)').matches || navigator.maxTouchPoints > 0;
if (isTouch) document.body.classList.add('touch');

const canvas = document.getElementById('c');
const labelLayer = document.getElementById('label-layer');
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
const spotSheet = document.getElementById('spot-sheet');
const sheetBody = document.getElementById('sheet-body');
const btnAllSpots = document.getElementById('btn-all-spots');
const btnSheetClose = document.getElementById('btn-sheet-close');
const btnSheetRoof = document.getElementById('btn-sheet-roof');
const btnSheetLap = document.getElementById('btn-sheet-lap');
const btnSheetMap = document.getElementById('btn-sheet-map');
const btnSpeed = document.getElementById('btn-walk-speed');
const btnFly = document.getElementById('btn-fly');
const btnRoofToggle = document.getElementById('btn-roof-toggle');
const btnRoofLap = document.getElementById('btn-roof-lap');
const btnGI = document.getElementById('btn-gi');
const btnFX = document.getElementById('btn-fx');
const btnCrowd = document.getElementById('btn-crowd');
const btnBgm = document.getElementById('btn-bgm');
const btnSound = document.getElementById('btn-sound');
const btnLabels = document.getElementById('btn-labels');
const btnOpenMap = document.getElementById('btn-open-map');
const btnFireworks = document.getElementById('btn-fireworks');
const bgmVolEl = document.getElementById('bgm-vol');
const bgmPctEl = document.getElementById('bgm-pct');
const sfxVolEl = document.getElementById('sfx-vol');
const sfxPctEl = document.getElementById('sfx-pct');
const guidePill = document.getElementById('guide-pill');
const guideText = document.getElementById('guide-text');
const btnStopGuide = document.getElementById('btn-stop-guide');
const miniMapCard = document.getElementById('mini-map-card');
const miniMapCanvas = document.getElementById('mini-map');
const miniFloorEl = document.getElementById('mini-floor');
const mapModal = document.getElementById('map-modal');
const fullMapCanvas = document.getElementById('full-map');
const btnMapZoom = document.getElementById('btn-map-zoom');
const btnMapRoof = document.getElementById('btn-map-roof');
const btnMapLap = document.getElementById('btn-map-lap');
const btnMapClose = document.getElementById('btn-map-close');
const mapPickInfo = document.getElementById('map-pick-info');
const btnMapWalk = document.getElementById('btn-map-walk');
const btnMapWarp = document.getElementById('btn-map-warp');

let toastTimer = null;
function showToast(text) {
  toastEl.textContent = text;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2800);
}
function setProgress(pct, msg) {
  ldFill.style.width = `${Math.round(pct * 100)}%`;
  if (msg) ldMsg.textContent = msg;
}

// Quality profiles:
// - PC High: 4K shadow, 5 HQ zones, HDR Post-Bloom + 4x MSAA, Real-Time Planar Water Reflection
// - Mobile Comfort: Native 4x Hardware MSAA (zero jaggies!), crisp 2x Retina sharpness, skips 8-pass Bloom & double-scene mirror pass,
//   2 HQ zones + 5x lighter Mobile Distant LOD + smart on-demand shadows -> sharp AND silky smooth on real phones!
const PROFILES = {
  high: {
    label: 'PC最高',
    loadEdge: 118,
    unloadEdge: 182,
    maxZones: 5,
    shadowRes: 4096,
    shadowHalf: 56,
    shadowBias: -0.00038,
    shadowNormalBias: 0.032,
    maxDpr: 2.0,
    maxPixels: 3200000,
    aniso: 8,
    useBloom: true,
    usePlanarWater: true,
    physicalGlass: true,
  },
  mobile: {
    label: 'スマホ快適',
    loadEdge: 44,
    unloadEdge: 82,
    maxZones: 2,
    shadowRes: 1024,
    shadowHalf: 28,
    shadowBias: -0.00085,
    shadowNormalBias: 0.052,
    maxDpr: 2.0,
    maxPixels: 1380000,
    aniso: 4,
    useBloom: false,
    usePlanarWater: false,
    physicalGlass: false,
  },
  ultra_light: {
    label: '超軽量',
    loadEdge: 34,
    unloadEdge: 68,
    maxZones: 1,
    shadowRes: 512,
    shadowHalf: 22,
    shadowBias: -0.0014,
    shadowNormalBias: 0.070,
    maxDpr: 1.5,
    maxPixels: 820000,
    aniso: 2,
    useBloom: false,
    usePlanarWater: false,
    physicalGlass: false,
  },
};

let requestedTier = params.get('tier') || 'auto';
let activeProfileKey = requestedTier === 'auto' ? (isTouch ? 'mobile' : 'high') : (PROFILES[requestedTier] ? requestedTier : 'high');
let profile = PROFILES[activeProfileKey];
let giEnabled = params.get('gi') !== '0';

// Renderer: ALWAYS enable native hardware MSAA (antialias: true) so real smartphones have crisp edges with zero jaggies!
const renderer = new T.WebGLRenderer({
  canvas,
  antialias: true,
  powerPreference: 'high-performance',
});
renderer.outputColorSpace = T.SRGBColorSpace;
renderer.toneMapping = T.AgXToneMapping;
renderer.toneMappingExposure = Math.pow(2, 0.24);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = isTouch ? T.PCFShadowMap : T.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false;
renderer.shadowMap.needsUpdate = true;
renderer.info.autoReset = false;

let shadowDirty = true;
let lastShadowSnapX = 1e9, lastShadowSnapZ = 1e9;
let shadowAtmSkip = 0;
function markShadowDirty() {
  shadowDirty = true;
}

const maxDeviceAniso = renderer.capabilities.getMaxAnisotropy();
const postBloom = createPostBloom(renderer, isTouch);

const scene = new T.Scene();
const camera = new T.PerspectiveCamera(48, innerWidth / innerHeight, 0.14, 2800);
camera.rotation.order = 'YXZ';

const atmCtrl = createAtmosphere();
const atm = atmCtrl.state;
const sky = realisticSky(T, scene);

// Real-time Planar Mirror Reflection Water + Living Atmosphere FX (God-Rays, Night Halos, Seagulls, Sea-Breeze Motes)
const hqWater = createHQWater(renderer, scene, isTouch);
const atmFX = createAtmosphereFX(scene, isTouch);
let expoCrowd = null;

// Osaka Bay Fireworks & Water Plaza Fountain Show + Spatial Soundscape
const fireworks = createFireworks(scene, isTouch);
const fountainShow = createFountainShow(scene, isTouch);
const soundscape = createSoundscape();
fireworks.setAudioCallbacks(
  (pos) => soundscape.playLaunch(pos),
  (pos, scale, style) => soundscape.playBurst(pos, scale, style)
);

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
  const gDay = Math.max(0, 1.0 - atm.nightMix);
  const gNight = atm.nightMix;
  envGroundMat.color.setRGB(
    0.24 * gDay + 0.14 * gNight,
    0.20 * gDay + 0.10 * gNight,
    0.16 * gDay + 0.08 * gNight
  );
  const nextRT = pmrem.fromScene(envScene, 0.03);
  if (currentEnvRT) currentEnvRT.dispose();
  currentEnvRT = nextRT;
  scene.environment = currentEnvRT.texture;
  lastEnvClock = atm.clock;
  envCooldown = 0.18;
}

// Player-following texel-snapped directional sun/moon shadow
const dirLight = new T.DirectionalLight(0xfff2e4, 2.35);
dirLight.castShadow = true;
const shadowTarget = new T.Object3D();
scene.add(shadowTarget);
dirLight.target = shadowTarget;
scene.add(dirLight);

const hemiLight = new T.HemisphereLight(0xeef3fb, 0x92816e, 0.16);
scene.add(hemiLight);

// 29 Whole-Venue Festive Night Illumination Anchors [E, Up, -N]
const WHOLE_NIGHT_ANCHORS = [
  {pos: [426, 5.5, -62],   color: 0xffc67a, baseInt: 46, dist: 48},
  {pos: [515, 9.5, -110],  color: 0xffd59c, baseInt: 68, dist: 72},
  {pos: [408, 7.5, -155],  color: 0xffcfa0, baseInt: 52, dist: 56},
  {pos: [358, 9.0, -198],  color: 0xffd8a8, baseInt: 60, dist: 64},
  {pos: [386, 6.5, -96],   color: 0xffcf94, baseInt: 48, dist: 48},
  {pos: [388, 8.5, 86],    color: 0xffc98a, baseInt: 58, dist: 62},
  {pos: [502, 8.0, 18],    color: 0xffd4a4, baseInt: 54, dist: 58},
  {pos: [382, 8.0, 180],   color: 0xffc882, baseInt: 54, dist: 60},
  {pos: [314, 10.5, -35],  color: 0xffb862, baseInt: 78, dist: 85},
  {pos: [222, 10.5, -220], color: 0xffb862, baseInt: 72, dist: 85},
  {pos: [0, 10.5, -308],   color: 0xffb862, baseInt: 72, dist: 85},
  {pos: [-220, 10.5, -220],color: 0xffb862, baseInt: 72, dist: 85},
  {pos: [-308, 10.5, 0],   color: 0xffb862, baseInt: 78, dist: 85},
  {pos: [-215, 10.5, 222], color: 0xffb862, baseInt: 78, dist: 85},
  {pos: [-45, 11.0, 305],  color: 0xffb862, baseInt: 84, dist: 92},
  {pos: [215, 10.5, 222],  color: 0xffb862, baseInt: 72, dist: 85},
  {pos: [200, 8.5, -18],   color: 0xffd8aa, baseInt: 64, dist: 68},
  {pos: [218, 8.0, -128],  color: 0xffcf88, baseInt: 54, dist: 58},
  {pos: [148, 8.5, -210],  color: 0xffcfa0, baseInt: 60, dist: 65},
  {pos: [28, 7.5, -105],   color: 0xffca84, baseInt: 52, dist: 62},
  {pos: [76, 8.5, 36],     color: 0xffce8e, baseInt: 64, dist: 70},
  {pos: [-18, 8.0, 152],   color: 0xcfe4ff, baseInt: 66, dist: 66},
  {pos: [-66, 9.5, 198],   color: 0xffcf92, baseInt: 78, dist: 88},
  {pos: [-86, 8.5, -242],  color: 0xffc882, baseInt: 62, dist: 68},
  {pos: [-168, 8.0, 92],   color: 0xffd4a2, baseInt: 58, dist: 64},
  {pos: [-275, 8.5, -30],  color: 0xffcfa0, baseInt: 64, dist: 68},
  {pos: [-560, 9.5, -245], color: 0xffd49a, baseInt: 72, dist: 78},
  {pos: [-690, 9.5, -555], color: 0xc8deff, baseInt: 70, dist: 80},
  {pos: [-756, 9.5, -425], color: 0xffc478, baseInt: 66, dist: 74},
];

const landmarkLightPool = Array.from({length: 6}, () => {
  const pl = new T.PointLight(0xffc880, 0, 75, 1.55);
  pl.castShadow = false;
  scene.add(pl);
  return {light: pl, baseInt: 0};
});
const playerFillLights = [
  new T.PointLight(0xffcf92, 0, 44, 1.65),
  new T.PointLight(0xffba72, 0, 56, 1.55),
];
for (const pl of playerFillLights) {
  pl.castShadow = false;
  scene.add(pl);
}
const showFlashLight = new T.PointLight(0x88ccff, 0, 420, 1.1);
showFlashLight.position.set(FOUNTAIN_CENTER.x, 38, FOUNTAIN_CENTER.z);
scene.add(showFlashLight);

let lastLampEase = 0;
let lightPoolTimer = 0;
function updateDynamicNightLights() {
  const lampEase = lastLampEase;
  if (lampEase < 0.01) {
    for (const slot of landmarkLightPool) slot.light.intensity = 0;
    for (const pl of playerFillLights) pl.intensity = 0;
    return;
  }
  const cx = camera.position.x, cz = camera.position.z;
  const ranked = WHOLE_NIGHT_ANCHORS
    .map((a) => ({a, d2: (a.pos[0] - cx) ** 2 + (a.pos[2] - cz) ** 2}))
    .sort((u, v) => u.d2 - v.d2);

  for (let i = 0; i < landmarkLightPool.length; i++) {
    const pick = ranked[i].a;
    const slot = landmarkLightPool[i];
    slot.light.position.set(pick.pos[0], pick.pos[1], pick.pos[2]);
    slot.light.color.setHex(pick.color);
    slot.light.distance = pick.dist;
    slot.baseInt = pick.baseInt;
    slot.light.intensity = pick.baseInt * lampEase;
  }
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
  playerFillLights[0].position.set(cx + fx * 14, Math.min(28, camera.position.y + 6.5), cz + fz * 14);
  playerFillLights[0].intensity = 28 * lampEase;
  playerFillLights[1].position.set(cx - fx * 10 + fz * 12, Math.min(30, camera.position.y + 8.5), cz - fz * 10 - fx * 12);
  playerFillLights[1].intensity = 22 * lampEase;
}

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
  dirLight.shadow.camera.far = 280;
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
  const w = Math.max(1, innerWidth);
  const h = Math.max(1, innerHeight);
  const capDpr = Math.sqrt((profile.maxPixels || 2000000) / (w * h));
  const dpr = Math.max(1.0, Math.min(devicePixelRatio || 1, profile.maxDpr, capDpr));
  renderer.setPixelRatio(dpr);
  renderer.setSize(w, h, false);
  if (profile.useBloom) postBloom.resize(Math.round(w * dpr), Math.round(h * dpr));
  if (profile.usePlanarWater) hqWater.resize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  markShadowDirty();
}
addEventListener('resize', resize);

// --- Core State ---
let manifest = null;
let venueMeta = null;
let walkLayer = null;
let pavilionLabels = null;
let giScale = 1.6;
let blenderDaySun = new T.Vector3(0.31598, 0.4551, -0.83249).normalize();
let elapsedTime = 0;
let forceReflectNext = true;

// Multi-Floor Navigation ('ground' | 'stairs' | 'roof') + Portal Links + Auto-Walk Guide
const floors = {};
let links = null;
let currentLevel = 'ground';
let autoWaypoints = [];
let autoGoalLabel = '';
let autoGoalPt = null;
let autoGoalFacing = null;
let autoIsLap = false;
let holdLookUntil = 0;

// Map Modal Interactive Pick State
let mapZoom = false;
let fullMapUnproject = null;
let mapPickedENU = null;
let mapPickedName = '';

// Player / Camera state (Three.js: x=E, y=Up, z=-N)
let yaw = 0, pitch = 0;
let freeFly = false;
const SPEEDS = [
  {label: '🚶 歩く', speed: 3.8},
  {label: '🏃 走る', speed: 8.2},
  {label: '⚡ 全速力', speed: 17.5},
];
let speedIdx = 0;
const moveKeys = new Set();
const stickVec = {x: 0, y: 0};

// Zone Streaming & Distant LOD State
const lodZoneNodes = new Map();
const lodMaterials = [];
const zoneRecords = new Map();
let activeFetches = 0;
const MAX_CONCURRENT_FETCHES = 2;

// --- 5-Tier Whole-Venue Night Lightup & Logo Glow Classifier ---
const HERO_EMISSIVES = [
  {match: 'Downlight frosted glass', col: [1.0, 0.72, 0.36], day: 0.0, night: 5.4},
  {match: '小さな暖色電球', col: [1.0, 0.56, 0.20], day: 2.0, night: 7.5},
  {match: '看板の白い文字', col: [0.96, 0.98, 0.94], day: 0.22, night: 2.6},
  {match: '上下ライン照明', col: [1.0, 0.84, 0.58], day: 0.15, night: 4.4},
  {match: '和紙提灯', col: [1.0, 0.72, 0.36], day: 0.2, night: 5.0},
  {match: '開口越しの線照明', col: [1.0, 0.85, 0.62], day: 0.45, night: 4.5},
  {match: '乳白色の蛍光カバー', col: [1.0, 0.90, 0.76], day: 0.35, night: 4.2},
  {match: '乳白色の線形照明カバー', col: [1.0, 0.88, 0.70], day: 0.35, night: 4.2},
  {match: '作業灯の乳白色カバー', col: [1.0, 0.84, 0.58], day: 0.3, night: 3.8},
  {match: '格子の照明', col: [0.75, 0.88, 1.0], day: 0.3, night: 4.0},
  {match: '白い浮き文字', col: [1.0, 0.97, 0.92], day: 0.14, night: 2.5},
  {match: 'ブルーの案内画面', col: [0.22, 0.60, 1.0], day: 0.35, night: 2.8},
  {match: '案内モニター', col: [0.45, 0.78, 1.0], day: 0.35, night: 2.8},
  {match: 'ひさしの白い案内文字', col: [1.0, 0.98, 0.94], day: 0.16, night: 2.4},
];

const RE_LIGHT_INC = /(照明|電球|提灯|ランタン|ライト|灯|ランプ|ネオン|発光|ダウンライト|蛍光|アッパーライト|フットライト|スポットライト|ライン照明|外灯|街灯|庭園灯|足元灯|トップライト|Downlight|Lamp|Neon|Glow)/i;
const RE_LED_CS = /LED/;
const RE_LIGHT_EXC = /(ライトグレー|ライトブルー|ライトブラウン|ライトベージュ|ライトウッド|ライトグリーン|ライトオーク|ライトイエロー|器具|枠|黒い|黒亜鉛|金属|金物|台座|ポール|支柱|躯体|背面|gasket|bezel|reflector|酸化金属|淡灰色金属|パネル境界|無放映時の暗い|反射灯|鋼管|アルミ|暗灰色|チャコール|消灯時|ボディ|ケース|本体|フード|笠|アーム|塗装|照明柱|街灯の柱)/i;

const RE_SIGN_INC = /(サイン|ロゴ|館名|看板|浮き文字|立体文字|抜き文字|切り文字|案内文字|白い文字|字面|屋号|Signage|Logo|enamel|SUMITOMO|銘板|標示|紋章|ピクトグラム|案内板|モニター|画面|映像|スクリーン|表示器|文字)/i;
const RE_SIGN_EXC = /(黒い側面|文字の黒い|台座|金属|金物|枠|背面|支柱|ベンチ|ダークグレー|チャコール|パネル境界|無放映時の暗い|濃い印刷|濃色の金属|側面|黒縁|消灯時|濃色文字)/i;

const RE_GLASS = /(ガラス|Glass|glazing|窓|ショーケース|ショーウィンドウ)/i;
const RE_RING = /(大屋根リング|集成柱|集成貫|方向の貫|歩廊木材|スカイウォーク|貫木|CLT下地)/;
const RE_RING_EXC = /(金属|ボルト|金物|手すり|芝|草|植栽|露出土|階段|昇降機|開口|暗灰色|灯具|目地|柱脚|歩行面|採光膜|PVC)/;
const RE_MEMBRANE = /(膜|ETFE|オーガンジー|テント|シェード|帆|白幕|大三角幕|日除け|キャノピー)/i;
const RE_MEMBRANE_EXC = /(防水|取付部|金属|銀色の膜|ゆがむ鏡面|ミラー膜|押縁|アルミ|ガスケット|鋼管|支持金物|溶着線|不燃膜|継ぎ)/;
const RE_MIRROR = /(null|ヌル|銀色の膜|ゆがむ鏡面|ミラー膜|鏡面アルミ|鏡面ステンレス|ミラー外装|X04｜)/i;
const RE_WATER = /(水面|水域|浅い水|水盤の水|つながりの海|反射水面|水盤に映る|流水の屈折)/;
const RE_WATER_EXC = /(防水|縁|装飾|素地|青石|地中海|海側|底|玉砂利|歩行面|囲う)/;

function pickLuminousColor(mn, m, defaultCol) {
  if (/青|ブルー|シアン/.test(mn)) return [0.22, 0.70, 1.0];
  if (/赤|紅|クリムゾン/.test(mn)) return [1.0, 0.22, 0.20];
  if (/紫|バイオレット/.test(mn)) return [0.80, 0.42, 1.0];
  if (/橙|オレンジ|琥珀/.test(mn)) return [1.0, 0.54, 0.14];
  if (/緑|グリーン|エメラルド/.test(mn)) return [0.24, 0.96, 0.58];
  if (/冷白|昼白|白色/.test(mn)) return [0.96, 0.98, 1.0];
  if (/暖色|暖白|電球|提灯/.test(mn)) return [1.0, 0.72, 0.36];
  if (m.color) {
    const r = m.color.r, g = m.color.g, b = m.color.b;
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    if (lum > 0.12) {
      const boost = Math.min(1.6, 0.88 / Math.max(0.25, Math.max(r, g, b)));
      return [Math.min(1, r * boost), Math.min(1, g * boost), Math.min(1, b * boost)];
    }
  }
  return defaultCol;
}

function classifyMaterial(m) {
  const mn = m.name || '';
  const isLeaf = /葉|Leaf|Sedge|芝|草|樹冠|灌木|混植/.test(mn);
  const isMirror = RE_MIRROR.test(mn);
  const isWater = RE_WATER.test(mn) && !RE_WATER_EXC.test(mn);
  const isMetal = isMirror || (m.metalness || 0) > 0.35;
  const isGlass = !isMirror && (m.isMeshPhysicalMaterial || (RE_GLASS.test(mn) && !/白文字|抜き文字|ガラス繊維|グラスファイバー|繊維膜|繊維パネル|インターロッキング|ガラス越し/.test(mn)));

  const nativeEm = (m.emissive && m.emissiveIntensity > 0.05 && (m.emissive.r + m.emissive.g + m.emissive.b) > 0.04)
    ? {col: [m.emissive.r, m.emissive.g, m.emissive.b], val: m.emissiveIntensity}
    : null;

  let emSpec = null;
  let emTier = null;

  const hero = HERO_EMISSIVES.find((p) => mn.includes(p.match));
  if (hero) {
    emSpec = hero;
    emTier = 'light';
  } else if ((RE_LIGHT_INC.test(mn) || RE_LED_CS.test(mn)) && !RE_LIGHT_EXC.test(mn)) {
    emTier = 'light';
    if (m.map) {
      m.emissiveMap = m.map;
      emSpec = {col: [1.0, 0.96, 0.88], day: 0.25, night: 3.6};
    } else {
      emSpec = {col: pickLuminousColor(mn, m, [1.0, 0.76, 0.42]), day: 0.22, night: 4.8};
    }
  } else if (RE_SIGN_INC.test(mn) && !RE_SIGN_EXC.test(mn)) {
    emTier = 'sign';
    const isScreen = /(モニター|画面|映像|スクリーン|表示器)/.test(mn) || RE_LED_CS.test(mn);
    if (m.map) {
      m.emissiveMap = m.map;
      emSpec = {col: [1.0, 0.98, 0.95], day: isScreen ? 0.32 : 0.12, night: isScreen ? 3.2 : 2.35};
    } else {
      emSpec = {col: pickLuminousColor(mn, m, [0.98, 0.96, 0.90]), day: isScreen ? 0.30 : 0.14, night: isScreen ? 3.4 : 2.65};
    }
  } else if (nativeEm) {
    emTier = 'light';
    emSpec = {col: nativeEm.col, day: nativeEm.val, night: Math.max(2.6, nativeEm.val * 2.2)};
  } else if (isGlass) {
    emTier = 'glass';
    emSpec = {col: [1.0, 0.70, 0.34], day: 0.0, night: m.isMeshPhysicalMaterial ? 0.28 : 0.44};
  } else if (RE_RING.test(mn) && !RE_RING_EXC.test(mn)) {
    emTier = 'ring';
    if (m.map) m.emissiveMap = m.map;
    emSpec = {col: [1.0, 0.62, 0.26], day: 0.0, night: 0.24};
  } else if (RE_MEMBRANE.test(mn) && !RE_MEMBRANE_EXC.test(mn)) {
    emTier = 'membrane';
    if (m.map) m.emissiveMap = m.map;
    const mc = m.color || new T.Color(1, 0.95, 0.88);
    emSpec = {
      col: [Math.min(1, mc.r * 0.65 + 0.30), Math.min(1, mc.g * 0.56 + 0.24), Math.min(1, mc.b * 0.44 + 0.16)],
      day: 0.0,
      night: 0.20,
    };
  }

  return {isGlass, isMetal, isLeaf, isMirror, isWater, emTier, emSpec};
}

function applyZoneMaterialsLighting(rec) {
  const c = atm.clock;
  const dayFactor = Math.max(0, 1.0 - c * 0.92);
  const sunsetFactor = atm.sunsetMix;
  const nightFactor = atm.nightMix;
  const lampMix = Math.max(0, Math.min(1, (c - 0.45) / 1.45));
  const lampEase = lampMix * lampMix * (3 - 2 * lampMix);

  const lmDay = giScale * 1.28;
  const lmNow = lmDay * (Math.pow(Math.max(0, 1.0 - c * 0.54), 1.6) + 0.07 * nightFactor);
  const aoNow = 0.34 + 0.56 * Math.min(1.0, c * 0.65);
  const envBase = 0.26 * dayFactor + 0.52 * sunsetFactor * (1 - nightFactor) + 0.38 * nightFactor;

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
      if (mr.isMirror) {
        m.envMapIntensity = 2.4;
      } else if (mr.isWater) {
        m.envMapIntensity = 2.2;
      } else if (mr.isGlass) {
        m.envMapIntensity = 1.75;
        if (m.isMeshPhysicalMaterial) {
          const wantTrans = profile.physicalGlass;
          if (wantTrans && m.transmission < 0.5) {
            m.transmission = 0.9; m.transparent = false; m.opacity = 1.0; m.needsUpdate = true;
          } else if (!wantTrans && m.transmission > 0.1) {
            m.transmission = 0.0; m.transparent = true; m.opacity = 0.30; m.needsUpdate = true;
          }
        }
      } else if (mr.isMetal) {
        m.envMapIntensity = Math.max(0.65, envBase * 2.3);
      } else if (mr.isLeaf || !mr.hasLM) {
        m.envMapIntensity = Math.max(0.45, 0.85 * dayFactor + 0.48 * sunsetFactor + 0.34 * nightFactor);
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

function applyDistantLodNight(lampEase) {
  for (const lm of lodMaterials) {
    const m = lm.mat;
    if (lm.tag === 'RING') {
      m.emissive.setRGB(1.0, 0.64, 0.26, T.LinearSRGBColorSpace);
      m.emissiveIntensity = 0.44 * lampEase;
    } else if (lm.tag === 'GLOW') {
      m.emissive.setRGB(lm.col[0], lm.col[1], lm.col[2], T.LinearSRGBColorSpace);
      m.emissiveIntensity = 2.4 * lampEase;
    } else if (lm.tag === 'GLASS') {
      m.emissive.setRGB(1.0, 0.72, 0.38, T.LinearSRGBColorSpace);
      m.emissiveIntensity = 0.46 * lampEase;
    } else if (lm.tag === 'GROUND') {
      m.emissive.setRGB(0.24, 0.20, 0.16, T.LinearSRGBColorSpace);
      m.emissiveIntensity = 0.04 * lampEase;
    } else {
      m.emissive.setRGB(lm.col[0] * 0.95, lm.col[1] * 0.78, lm.col[2] * 0.56, T.LinearSRGBColorSpace);
      m.emissiveIntensity = 0.12 * lampEase;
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
    const dirColNight = new T.Color(0.46, 0.60, 0.88);
    if (c <= 1.0) {
      dirLight.color.copy(dirColDay).lerp(dirColSunset, c);
      dirLight.intensity = 2.38 * (1 - c) + 2.45 * c;
    } else if (c <= 2.0) {
      const f = c - 1.0;
      dirLight.color.copy(dirColSunset).lerp(new T.Color(0.76, 0.40, 0.52), f);
      dirLight.intensity = 2.45 * (1 - f) + 0.56 * f;
    } else {
      const f = Math.min(1, c - 2.0);
      dirLight.color.copy(new T.Color(0.76, 0.40, 0.52)).lerp(dirColNight, f);
      dirLight.intensity = 0.56 * (1 - f) + 0.42 * f;
    }
    hemiLight.color.copy(atm.hemiSky).lerp(new T.Color(0xf6f3ee), dayFactor * 0.42).lerp(new T.Color(0x425e9c), nightFactor * 0.55);
    hemiLight.groundColor.copy(atm.hemiGround).lerp(new T.Color(0x9a8874), dayFactor * 0.50).lerp(new T.Color(0x63452c), nightFactor * 0.72);
    hemiLight.intensity = 0.15 * dayFactor + 0.42 * sunsetFactor * (1 - nightFactor) + 0.58 * nightFactor;
  } else {
    dirLight.color.copy(atm.dirColor);
    dirLight.intensity = atm.dirInt * 1.05;
    hemiLight.color.copy(atm.hemiSky);
    hemiLight.groundColor.copy(atm.hemiGround);
    hemiLight.intensity = 0.92 * dayFactor + 0.62 * sunsetFactor * (1 - nightFactor) + 0.50 * nightFactor;
  }

  const lampMix = Math.max(0, Math.min(1, (c - 0.45) / 1.45));
  lastLampEase = lampMix * lampMix * (3 - 2 * lampMix);

  updateDynamicNightLights();
  applyDistantLodNight(lastLampEase);
  for (const rec of zoneRecords.values()) {
    if (rec.status === 'loaded') applyZoneMaterialsLighting(rec);
  }
  renderer.toneMappingExposure = atm.exposure * (1.0 + 0.14 * nightFactor);
  forceReflectNext = true;
  markShadowDirty();
}

const _fwd = new T.Vector3();
const _shadowDir = new T.Vector3();
function updateFollowingShadow() {
  _shadowDir.copy(atm.sunDir);
  if (_shadowDir.y < 0.13) {
    _shadowDir.y = 0.13;
    _shadowDir.normalize();
  }
  _fwd.set(-Math.sin(yaw), 0, -Math.cos(yaw));
  const lead = freeFly ? 0 : (isTouch ? 12 : 18);
  const cx = camera.position.x + _fwd.x * lead;
  const cz = camera.position.z + _fwd.z * lead;
  const snap = Math.max(2.0, (profile.shadowHalf * 2) / 24);
  const sx = Math.round(cx / snap) * snap;
  const sz = Math.round(cz / snap) * snap;
  if (sx !== lastShadowSnapX || sz !== lastShadowSnapZ) {
    lastShadowSnapX = sx;
    lastShadowSnapZ = sz;
    shadowTarget.position.set(sx, currentLevel === 'roof' ? 14.0 : 2.5, sz);
    dirLight.position.copy(shadowTarget.position).addScaledVector(_shadowDir, 120);
    shadowDirty = true;
  } else if (shadowDirty) {
    shadowTarget.position.set(sx, currentLevel === 'roof' ? 14.0 : 2.5, sz);
    dirLight.position.copy(shadowTarget.position).addScaledVector(_shadowDir, 120);
  }
  if (shadowDirty) {
    renderer.shadowMap.needsUpdate = true;
    shadowDirty = false;
  }
}

// --- Open-World 24-Zone Loader & Strict VRAM Disposer ---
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
  markShadowDirty();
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
      const isMirrorMat = RE_MIRROR.test(obj.material?.name || '');
      const isGlass = !isMirrorMat && (obj.name.includes('_glass') || obj.material?.isMeshPhysicalMaterial);
      const hasLM = obj.name.includes('_lm') && !!obj.geometry.attributes.uv1 && !isGlass && !isMirrorMat;

      obj.castShadow = !isGlass && !(isTouch && isFoliage);
      obj.receiveShadow = !isGlass;

      let m = obj.material;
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
        if (mn.includes('さざ波舗装') || mn.includes('大屋根リングへ続く灰色の平板')) {
          m.map = null;
          m.color.setHex(mn.includes('さざ波') ? 0xd2d5d1 : 0xc6c9c5);
          m.roughness = 0.85;
          m.needsUpdate = true;
        }
        const cls = classifyMaterial(m);
        if (cls.isMirror) {
          m.metalness = 0.96;
          m.roughness = 0.055;
          m.color.setHex(0xeaf0f6);
          m.needsUpdate = true;
        } else if (cls.isWater) {
          m.metalness = 0.88;
          m.roughness = 0.07;
          m.needsUpdate = true;
        }
        if (cls.isLeaf || isFoliage) {
          m.side = T.DoubleSide;
          m.roughness = Math.min(0.84, m.roughness || 0.72);
        }
        if (cls.isGlass && m.isMeshPhysicalMaterial && !profile.physicalGlass) {
          m.transmission = 0.0;
          m.transparent = true;
          m.opacity = 0.30;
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

    const lodNode = lodZoneNodes.get(zid);
    if (lodNode) lodNode.visible = false;
    forceReflectNext = true;
    markShadowDirty();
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
  while (loaded.length > profile.maxZones) {
    const far = loaded.pop();
    disposeZoneGroup(far.rec);
  }

  let inFlightOrLoaded = 0;
  for (const rec of zoneRecords.values()) {
    if (rec.status === 'loaded' || rec.status === 'loading') inFlightOrLoaded++;
  }
  for (const item of ranked) {
    if (activeFetches >= MAX_CONCURRENT_FETCHES) break;
    if (item.rec.status !== 'unloaded') continue;
    if (item.edge > profile.loadEdge && inFlightOrLoaded > 0) continue;
    if (inFlightOrLoaded >= profile.maxZones) {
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

// --- Multi-Floor Walking, Grand Ring 2km Skywalk & Collision-Free Auto-Guide ---
function enuToThree(e, n, u) {
  return new T.Vector3(e, u, -n);
}

function findNearestWalkable(nav, e, n, maxR = 16) {
  if (!nav) return [e, n];
  if (isWalkable(nav.height(e, n) * 1000)) return [e, n];
  for (let r = 1; r <= maxR; r += 1) {
    for (let a = 0; a < 16; a++) {
      const th = (a / 16) * Math.PI * 2;
      const ce = e + Math.cos(th) * r;
      const cn = n + Math.sin(th) * r;
      if (isWalkable(nav.height(ce, cn) * 1000)) return [ce, cn];
    }
  }
  return null;
}

function updateFloorUI() {
  const onRoof = currentLevel === 'roof' && !freeFly;
  btnRoofToggle.textContent = onRoof ? '⬇ 地上へ' : '🌉 屋上';
  btnRoofToggle.classList.toggle('active', onRoof);
  btnRoofLap.hidden = !onRoof;
  btnFly.textContent = freeFly ? '🕊 飛行: ON' : '🕊 飛行: OFF';
  btnFly.classList.toggle('on', freeFly);
  miniFloorEl.textContent = freeFly ? '自由飛行' : (currentLevel === 'roof' ? '大屋根リング屋上' : (currentLevel === 'stairs' ? '東階段エリア' : '地上歩行'));
}

function stopAutoGuide(silent = true) {
  if (!autoWaypoints.length && !autoIsLap) return;
  autoWaypoints = [];
  autoGoalLabel = '';
  autoGoalPt = null;
  autoGoalFacing = null;
  autoIsLap = false;
  guidePill.classList.remove('show');
  if (!silent) showToast('自動案内を停止しました');
}

function refreshGuideBanner() {
  if (!autoWaypoints.length) {
    guidePill.classList.remove('show');
    return;
  }
  const cur = [camera.position.x, -camera.position.z];
  let rem = distance(cur, autoWaypoints[0]);
  for (let i = 1; i < autoWaypoints.length; i++) rem += distance(autoWaypoints[i - 1], autoWaypoints[i]);
  guideText.textContent = autoIsLap
    ? `🔄 大屋根リング屋上 1周散歩中（残り ${Math.round(rem)}m）`
    : `🧭 ${autoGoalLabel} へ案内中（残り ${Math.round(rem)}m）`;
  guidePill.classList.add('show');
}

function enterRoofWalk(targetPt = null, lookPt = null, silent = false) {
  if (!floors.roof) return;
  stopAutoGuide(true);
  freeFly = false;
  currentLevel = 'roof';
  // Default: South Roof overlooking Water Plaza & Osaka Bay fireworks!
  const pt = targetPt ? (findNearestWalkable(floors.roof.nav, targetPt[0], targetPt[1], 14) || [-61.7, -301.9]) : [-61.7, -301.9];
  const h = floors.roof.nav.height(pt[0], pt[1]);
  const eyeY = isWalkable(h * 1000) ? h + 1.65 : 14.2;
  camera.position.set(pt[0], eyeY, -pt[1]);

  const look = lookPt ? enuToThree(lookPt[0], lookPt[1], lookPt[2]) : enuToThree(-76.0, -210.0, 12.0);
  const dir = look.sub(camera.position).normalize();
  yaw = Math.atan2(-dir.x, -dir.z);
  pitch = Math.asin(Math.max(-0.98, Math.min(0.98, dir.y)));
  camera.rotation.set(pitch, yaw, 0, 'YXZ');

  spotSheet.classList.remove('open');
  mapModal.classList.remove('open');
  updateFloorUI();
  updateStreaming();
  updateDynamicNightLights();
  forceReflectNext = true;
  if (!silent) showToast('🌉 大屋根リング屋上スカイウォーク（徒歩モード）へ上がりました');
}

function buildRoofLapFrom(startPt) {
  const lap = venueMeta?.skywalk?.lap || [];
  if (!lap.length || !floors.roof) return [];
  let bestI = 0, bestD = Infinity;
  for (let i = 0; i < lap.length; i++) {
    const d = distance(startPt, lap[i]);
    if (d < bestD) { bestD = d; bestI = i; }
  }
  const ordered = [];
  for (let k = 0; k < lap.length; k++) {
    ordered.push(lap[(bestI + k) % lap.length]);
  }
  ordered.push(lap[bestI]);
  // Join smoothly from startPt to nearest lap vertex via roof collision-free A*
  const joinFirst = floors.roof.nav.join(startPt, ordered[0]);
  return [...(joinFirst.length ? joinFirst : [ordered[0]]), ...ordered.slice(1)];
}

function startRoofLap(silent = false) {
  if (!floors.roof || !venueMeta?.skywalk?.lap?.length) return;
  if (currentLevel !== 'roof' || freeFly) {
    // Pick nearest lap point from player's current position to start the 2km panoramic walk!
    const pe = camera.position.x, pn = -camera.position.z;
    const lap = venueMeta.skywalk.lap;
    let best = lap[0], bestD = Infinity;
    for (const pt of lap) {
      const d = distance([pe, pn], pt);
      if (d < bestD) { bestD = d; best = pt; }
    }
    const idx = lap.indexOf(best);
    const next = lap[(idx + 1) % lap.length];
    enterRoofWalk(best, [next[0], next[1], 14.5], true);
  }
  const cur = [camera.position.x, -camera.position.z];
  const way = buildRoofLapFrom(cur);
  if (!way.length) return;
  autoWaypoints = way;
  autoGoalLabel = '大屋根リング屋上1周';
  autoGoalPt = way[way.length - 1];
  autoGoalFacing = null;
  autoIsLap = true;
  holdLookUntil = 0;
  spotSheet.classList.remove('open');
  mapModal.classList.remove('open');
  refreshGuideBanner();
  if (!silent) showToast('🔄 大屋根リング屋上 2km 1周散歩を開始！（ドラッグで自由に景色を見渡せます）');
}

function startAutoGuide(goalENU, label = '目的地', facingENU = null, targetLevel = 'ground') {
  if (!floors.ground) return;
  if (freeFly) {
    freeFly = false;
    currentLevel = 'ground';
  }
  if (targetLevel === 'roof' && currentLevel !== 'roof') {
    enterRoofWalk(goalENU, facingENU ? [facingENU[0], facingENU[1], 14.5] : null, true);
    return;
  }
  if (targetLevel === 'ground' && currentLevel !== 'ground') {
    // Drop cleanly to nearest ground plaza below current spot or East Ring exit before routing
    const gStart = findNearestWalkable(floors.ground.nav, camera.position.x, -camera.position.z, 26) || [336.0, 9.5];
    currentLevel = 'ground';
    const gh = floors.ground.nav.height(gStart[0], gStart[1]);
    camera.position.set(gStart[0], isWalkable(gh * 1000) ? gh + 1.65 : 1.65, -gStart[1]);
  }

  const nav = floors[currentLevel]?.nav || floors.ground.nav;
  const start = findNearestWalkable(nav, camera.position.x, -camera.position.z, 18);
  const goal = findNearestWalkable(nav, goalENU[0], goalENU[1], 18);
  if (!start || !goal) {
    showToast('その場所への歩行ルートが見つかりませんでした（瞬間移動を使えます）');
    return false;
  }
  if (distance(start, goal) < 1.8) {
    showToast(`${label} に到着しています`);
    return true;
  }
  const way = nav.join(start, goal);
  if (!way.length) {
    showToast('建物を避けるルートが見つかりませんでした（瞬間移動を使えます）');
    return false;
  }
  autoWaypoints = way;
  autoGoalLabel = label;
  autoGoalPt = goal;
  autoGoalFacing = facingENU;
  autoIsLap = false;
  holdLookUntil = 0;
  spotSheet.classList.remove('open');
  mapModal.classList.remove('open');
  updateFloorUI();
  refreshGuideBanner();
  showToast(`🧭 ${label} へ自動案内を開始（建物回避ルート）`);
  return true;
}

function warpToSpot(spot, silent = false) {
  if (!spot) return;
  stopAutoGuide(true);
  if (spot.id === 'water_ring_view' && floors.roof) {
    enterRoofWalk([spot.enu[0], spot.enu[1]], spot.look, silent);
    document.querySelectorAll('[data-spot]').forEach((b) => b.classList.toggle('active', b.dataset.spot === spot.id));
    return;
  }
  const [e, n, u] = spot.enu;
  freeFly = !!spot.fly;
  currentLevel = 'ground';
  let eyeY = u;
  if (!freeFly && floors.ground) {
    const h = floors.ground.nav.height(e, n);
    if (isWalkable(h * 1000)) eyeY = h + 1.65;
  }
  camera.position.set(e, eyeY, -n);
  const look = enuToThree(spot.look[0], spot.look[1], spot.look[2]);
  const dir = look.sub(camera.position).normalize();
  yaw = Math.atan2(-dir.x, -dir.z);
  pitch = Math.asin(Math.max(-0.98, Math.min(0.98, dir.y)));
  camera.rotation.set(pitch, yaw, 0, 'YXZ');

  document.querySelectorAll('[data-spot]').forEach((b) => {
    b.classList.toggle('active', b.dataset.spot === spot.id);
  });
  spotSheet.classList.remove('open');
  mapModal.classList.remove('open');
  updateFloorUI();
  updateStreaming();
  updateDynamicNightLights();
  forceReflectNext = true;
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

// --- Soundscape ---
function syncAudioButtons() {
  const on = soundscape.isEnabled();
  btnSound.textContent = on ? '🔊 音' : '🔇 音';
  btnSound.classList.toggle('active', on);
  btnBgm.textContent = on ? '🎵 音・BGM: ON' : '🔇 音・BGM: OFF';
  btnBgm.classList.toggle('active', on);
}
async function handleToggleAudio() {
  await soundscape.toggle();
  syncAudioButtons();
  showToast(soundscape.isEnabled() ? 'BGM・花火・噴水・波音 ON' : 'サウンド OFF');
}
btnSound.addEventListener('click', handleToggleAudio);
btnBgm.addEventListener('click', handleToggleAudio);

bgmVolEl.value = Math.round(soundscape.getBgmVolume() * 100);
bgmPctEl.textContent = `${bgmVolEl.value}%`;
sfxVolEl.value = Math.round(soundscape.getSfxVolume() * 100);
sfxPctEl.textContent = `${sfxVolEl.value}%`;

bgmVolEl.addEventListener('input', () => {
  const v = Number(bgmVolEl.value);
  bgmPctEl.textContent = `${v}%`;
  soundscape.setBgmVolume(v / 100);
});
sfxVolEl.addEventListener('input', () => {
  const v = Number(sfxVolEl.value);
  sfxPctEl.textContent = `${v}%`;
  soundscape.setSfxVolume(v / 100);
});
document.addEventListener('visibilitychange', () => soundscape.setHidden(document.hidden));

// --- Interactive Minimap & Full Map Modal ---
function renderMaps() {
  if (!venueMeta) return;
  const pe = camera.position.x;
  const pn = -camera.position.z;
  const routePts = autoWaypoints.length ? autoWaypoints : [];
  const goalPt = mapPickedENU || autoGoalPt;

  if (!isTouch && miniMapCanvas.offsetParent !== null) {
    drawHQMap(miniMapCanvas, {
      e: pe, n: pn, yaw, level: currentLevel, route: routePts, goal: autoGoalPt,
      meta: venueMeta, walkLayer, zoom: false, isMini: true,
    });
  }
  if (mapModal.classList.contains('open')) {
    fullMapUnproject = drawHQMap(fullMapCanvas, {
      e: pe, n: pn, yaw, level: currentLevel, route: routePts, goal: goalPt,
      meta: venueMeta, walkLayer, zoom: mapZoom, isMini: false,
    });
  }
}

function openMapModal() {
  spotSheet.classList.remove('open');
  mapModal.classList.add('open');
  renderMaps();
}
function closeMapModal() {
  mapModal.classList.remove('open');
}

miniMapCard.addEventListener('click', openMapModal);
btnOpenMap.addEventListener('click', openMapModal);
btnSheetMap.addEventListener('click', openMapModal);
btnMapClose.addEventListener('click', closeMapModal);
mapModal.addEventListener('click', (e) => { if (e.target === mapModal) closeMapModal(); });
btnMapZoom.addEventListener('click', () => {
  mapZoom = !mapZoom;
  btnMapZoom.textContent = mapZoom ? '🗺 全体表示' : '🔍 周辺拡大';
  btnMapZoom.classList.toggle('active', mapZoom);
  renderMaps();
});
btnMapRoof.addEventListener('click', () => enterRoofWalk());
btnMapLap.addEventListener('click', () => startRoofLap());

fullMapCanvas.addEventListener('click', (e) => {
  if (!fullMapUnproject || !venueMeta) return;
  const rect = fullMapCanvas.getBoundingClientRect();
  const cx = ((e.clientX - rect.left) / rect.width) * fullMapCanvas.width;
  const cy = ((e.clientY - rect.top) / rect.height) * fullMapCanvas.height;
  const [pe, pn] = fullMapUnproject(cx, cy);

  // Snap nicely to nearest pavilion if clicked within 22m
  let nearest = null, bestD = 22;
  for (const pl of (venueMeta.sitePlaces || [])) {
    const d = distance([pe, pn], pl.point);
    if (d < bestD) { bestD = d; nearest = pl; }
  }
  if (nearest) {
    mapPickedENU = nearest.goal || nearest.point;
    mapPickedName = nearest.name;
  } else {
    mapPickedENU = [pe, pn];
    mapPickedName = `選択地点 (E:${Math.round(pe)}, N:${Math.round(pn)})`;
  }
  const distM = Math.round(distance([camera.position.x, -camera.position.z], mapPickedENU));
  mapPickInfo.textContent = `選択中：${mapPickedName}（現在地から約 ${distM}m）`;
  btnMapWalk.disabled = false;
  btnMapWarp.disabled = false;
  renderMaps();
});

btnMapWalk.addEventListener('click', () => {
  if (!mapPickedENU) return;
  startAutoGuide(mapPickedENU, mapPickedName, null, 'ground');
});
btnMapWarp.addEventListener('click', () => {
  if (!mapPickedENU) return;
  const target = findNearestWalkable(floors.ground?.nav, mapPickedENU[0], mapPickedENU[1], 18) || mapPickedENU;
  warpToSpot({
    id: 'map_pick',
    label: mapPickedName,
    enu: [target[0], target[1], 1.65],
    look: [0, 0, 8.0],
  });
});

// --- UI Events ---
perfBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  perfPanel.classList.toggle('open');
});
btnAllSpots.addEventListener('click', (e) => {
  e.stopPropagation();
  spotSheet.classList.toggle('open');
});
btnSheetClose.addEventListener('click', () => spotSheet.classList.remove('open'));
btnSheetRoof.addEventListener('click', () => enterRoofWalk());
btnSheetLap.addEventListener('click', () => startRoofLap());
btnStopGuide.addEventListener('click', () => stopAutoGuide(false));

addEventListener('click', (e) => {
  if (!e.target.closest('#perf-wrap')) perfPanel.classList.remove('open');
  if (!e.target.closest('#spot-sheet') && !e.target.closest('#btn-all-spots')) spotSheet.classList.remove('open');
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

btnLabels.addEventListener('click', () => {
  if (!pavilionLabels) return;
  const next = !pavilionLabels.isEnabled();
  pavilionLabels.setEnabled(next);
  btnLabels.classList.toggle('on', next);
  showToast(next ? 'パビリオン名ラベル ON' : 'パビリオン名ラベル OFF');
});

btnCrowd.addEventListener('click', () => {
  if (!expoCrowd) return;
  const next = !expoCrowd.isEnabled();
  expoCrowd.setEnabled(next);
  btnCrowd.classList.toggle('on', next);
  showToast(next ? `来場者（全会場 ${expoCrowd.getTotalCount()}名）ON` : '来場者表示 OFF（無人の建築鑑賞モード）');
});

btnFX.addEventListener('click', () => {
  const next = !atmFX.isEnabled();
  atmFX.setEnabled(next);
  btnFX.textContent = next ? '🌤 光・海鳥: ON' : '🌤 光・海鳥: OFF';
  btnFX.classList.toggle('active', next);
  showToast(next ? '夕日ゴッドレイ・街灯ハロー・海辺カモメ ON' : '光・空気感エフェクト OFF');
});

document.getElementById('top-bar').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-time]');
  if (!b) return;
  const id = b.dataset.time;
  atmCtrl.setPreset(id, false);
  document.querySelectorAll('#top-bar button[data-time]').forEach((x) => x.classList.toggle('active', x === b));
  const msg = {
    day: '昼の太陽光',
    sunset: '大阪湾の夕日へ6秒移行…',
    twilight: '黄昏・全館ライトアップ＆ロゴ点灯…',
    night: '夜の万博・全館ライトアップ＆花火・噴水ショー',
  };
  showToast(msg[id] || id);
});

btnFireworks.addEventListener('click', () => {
  if (atm.targetClock < 1.8) {
    atmCtrl.setPreset('night', false);
    document.querySelectorAll('#top-bar button[data-time]').forEach((x) => x.classList.toggle('active', x.dataset.time === 'night'));
  }
  fireworks.triggerFinale(18);
  showToast('🎆 大阪湾スターマイン花火を打ち上げ！（ウォータープラザ方向）');
});

btnRoofToggle.addEventListener('click', () => {
  if (currentLevel === 'roof' && !freeFly) {
    // Return cleanly to ground directly below or Water Plaza promenade
    stopAutoGuide(true);
    const gPt = findNearestWalkable(floors.ground?.nav, camera.position.x, -camera.position.z, 34) || [-66.5, -184.0];
    warpToSpot({id: 'ground_drop', label: '地上エリア', enu: [gPt[0], gPt[1], 1.65], look: [gPt[0], gPt[1] - 40, 6.0]});
  } else {
    // Jump onto nearest point of the 2km Grand Ring Skywalk roof!
    const lap = venueMeta?.skywalk?.lap || [[-61.7, -301.9]];
    const pe = camera.position.x, pn = -camera.position.z;
    let best = lap[0], bestD = Infinity;
    for (const pt of lap) {
      const d = distance([pe, pn], pt);
      if (d < bestD) { bestD = d; best = pt; }
    }
    const idx = lap.indexOf(best);
    const next = lap[(idx + 2) % lap.length];
    enterRoofWalk(best, [next[0], next[1], 14.0]);
  }
});
btnRoofLap.addEventListener('click', () => startRoofLap());

btnSpeed.addEventListener('click', () => {
  speedIdx = (speedIdx + 1) % SPEEDS.length;
  btnSpeed.textContent = SPEEDS[speedIdx].label;
  showToast(`移動速度：${SPEEDS[speedIdx].label}`);
});

btnFly.addEventListener('click', () => {
  stopAutoGuide(true);
  freeFly = !freeFly;
  updateFloorUI();
  showToast(freeFly ? '自由飛行モード（Q/Eで昇降）' : '地上・屋上歩行モード（建物衝突判定 ON）');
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
  holdLookUntil = performance.now() + 2400;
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
  if (e.code === 'KeyF') btnFireworks.click();
  if (e.code === 'KeyM') {
    if (mapModal.classList.contains('open')) closeMapModal(); else openMapModal();
  }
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

// --- Quick Favorite Spots + Categorized Warp & Auto-Walk Sheet ---
const QUICK_SPOT_IDS = [
  'sumitomo_front', 'east_gate', 'grand_ring_east', 'water_ring_view',
  'france_usa', 'forest_center', 'null2', 'water_plaza',
  'italy_sg', 'west_gate', 'future_city', 'aerial_whole',
];

function populateSpotUI(spots) {
  const orderedQuick = QUICK_SPOT_IDS.map((id) => spots.find((s) => s.id === id)).filter(Boolean);
  for (const s of (orderedQuick.length ? orderedQuick : spots.slice(0, 10))) {
    const b = document.createElement('button');
    b.className = 'chip';
    b.dataset.spot = s.id;
    b.textContent = s.label;
    b.addEventListener('click', () => warpToSpot(s));
    spotBar.appendChild(b);
  }
  const groups = new Map();
  for (const s of spots) {
    const area = s.area || '万博会場';
    if (!groups.has(area)) groups.set(area, []);
    groups.get(area).push(s);
  }
  sheetBody.innerHTML = '';
  for (const [area, items] of groups.entries()) {
    const sec = document.createElement('div');
    sec.className = 'sheet-group';
    const lbl = document.createElement('div');
    lbl.className = 'sheet-group-lbl';
    lbl.textContent = area;
    const grid = document.createElement('div');
    grid.className = 'sheet-grid';
    for (const s of items) {
      const pair = document.createElement('div');
      pair.className = 'spot-pair';
      const bWarp = document.createElement('button');
      bWarp.dataset.spot = s.id;
      bWarp.textContent = s.label;
      bWarp.addEventListener('click', () => warpToSpot(s));
      pair.appendChild(bWarp);
      if (!s.fly) {
        const bWalk = document.createElement('button');
        bWalk.className = 'go-walk';
        bWalk.title = `${s.label} まで歩いて自動案内`;
        bWalk.textContent = '🧭 歩く';
        bWalk.addEventListener('click', () => startAutoGuide([s.enu[0], s.enu[1]], s.label, [s.look[0], s.look[1]], 'ground'));
        pair.appendChild(bWalk);
      }
      grid.appendChild(pair);
    }
    sec.append(lbl, grid);
    sheetBody.appendChild(sec);
  }
}

// --- Boot Sequence ---
async function decompressBin(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Fetch failed: ${url}`);
  const ds = new DecompressionStream('gzip');
  return await new Response(res.body.pipeThrough(ds)).arrayBuffer();
}

let loadedLodFile = '';
async function init() {
  try {
    setProgress(0.10, '全会場24ゾーン設計図と地図データを読み込んでいます…');
    const [zJson, vMeta] = await Promise.all([
      fetch('./zones.json?v=hq-public-2', {cache: 'no-cache'}).then((r) => r.json()),
      fetch('./venue-meta.json?v=hq-public-2', {cache: 'no-cache'}).then((r) => r.json()),
    ]);
    manifest = zJson;
    venueMeta = vMeta;
    giScale = manifest.giScale || 1.6;
    if (manifest.sunThree) blenderDaySun.set(...manifest.sunThree).normalize();

    // Update Planar Reflection Water with exact Blender shoreline polygons!
    if (venueMeta.landscape?.sea && venueMeta.landscape?.plaza) {
      hqWater.buildPolygons(venueMeta.landscape.sea, venueMeta.landscape.plaza);
    }

    for (const z of manifest.zones) {
      zoneRecords.set(z.id, {meta: z, status: 'unloaded', group: null, mats: [], aoTex: null, giTex: null, lastUsed: 0});
    }
    populateSpotUI(manifest.spots);

    setProgress(0.30, '遠景LOD・地上＆大屋根リング屋上（2km）歩行マップを読み込んでいます…');
    const swFloors = venueMeta.skywalk.floors;
    const lodFile = (isTouch && manifest.distantLodMobile?.file) ? manifest.distantLodMobile.file : manifest.distantLod.file;
    loadedLodFile = lodFile;
    const [walkBuf, stairBuf, roofBuf, lodGlb] = await Promise.all([
      decompressBin(`./${manifest.walkGrid.file}`),
      decompressBin(`./${swFloors.stairs.file}`),
      decompressBin(`./${swFloors.roof.file}`),
      loadGLB(`./${lodFile}?v=hq-whole-4`, {anisotropy: 2}),
    ]);

    const groundSamples = new Int16Array(walkBuf);
    const stairSamples = new Int16Array(stairBuf);
    const roofSamples = new Int16Array(roofBuf);
    floors.ground = {
      samples: groundSamples,
      grid: manifest.walkGrid,
      nav: navigatorFor(groundSamples, [[414, 60], [500, 95], [-66.5, -177.5], [-562, 218.5]], manifest.walkGrid),
    };
    floors.stairs = {
      samples: stairSamples,
      grid: swFloors.stairs,
      nav: navigatorFor(stairSamples, [venueMeta.skywalk.stairApproach, venueMeta.skywalk.roofEntry], swFloors.stairs),
    };
    floors.roof = {
      samples: roofSamples,
      grid: swFloors.roof,
      nav: navigatorFor(roofSamples, venueMeta.skywalk.lap, swFloors.roof),
    };
    links = floorLinks(floors, venueMeta.skywalk.portals);

    // Pre-render crisp walkability layer for minimap & interactive full map
    walkLayer = buildWalkLayer(groundSamples, manifest.walkGrid, 4);

    // Spawn collision-free GPU-instanced strolling visitors across ground & Grand Ring 2km Skywalk!
    expoCrowd = createExpoCrowd(scene, floors, isTouch);
    if (params.get('crowd') === '0') {
      expoCrowd.setEnabled(false);
      btnCrowd.classList.remove('on');
    }

    // Build non-overlapping 3D floating pavilion name labels (clicking a label guides you there!)
    pavilionLabels = createPavilionLabels(labelLayer, venueMeta.sitePlaces || [], (item) => {
      startAutoGuide(item.goal || [item.e, item.n], item.name, [item.e, item.n], 'ground');
    });

    // Index Distant LOD swappable zone nodes & selective night tags
    const seenLodMats = new Set();
    lodGlb.scene.traverse((obj) => {
      if (obj.isMesh) {
        obj.castShadow = false;
        obj.receiveShadow = true;
        const m = obj.material;
        if (m && !seenLodMats.has(m)) {
          seenLodMats.add(m);
          m.envMapIntensity = 0.28;
          const mn = m.name || '';
          let tag = 'STD';
          if (mn.includes('_RING_')) tag = 'RING';
          else if (mn.includes('_GLOW_')) tag = 'GLOW';
          else if (mn.includes('_GLASS_')) tag = 'GLASS';
          else if (mn.includes('Ground')) tag = 'GROUND';
          const c = m.color || new T.Color(0.7, 0.7, 0.7);
          const col = [Math.max(0.28, c.r), Math.max(0.28, c.g), Math.max(0.28, c.b)];
          lodMaterials.push({mat: m, tag, col});
        }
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
    document.querySelectorAll('#top-bar button[data-time]').forEach((b) => {
      b.classList.toggle('active', b.dataset.time === initTime);
    });
    updateEnvironmentIBL(true);
    applyGlobalLighting();

    setProgress(0.66, '現在地周囲の高画質ゾーン（PBR＋Cycles GI）を読み込んでいます…');
    const nearestId = [...zoneRecords.values()]
      .sort((a, b) => Math.hypot(camera.position.x - a.meta.center[0], -camera.position.z - a.meta.center[1])
        - Math.hypot(camera.position.x - b.meta.center[0], -camera.position.z - b.meta.center[1]))[0]?.meta.id;
    const waitStart = performance.now();
    while (nearestId && zoneRecords.get(nearestId).status !== 'loaded' && performance.now() - waitStart < 18000) {
      updateStreaming();
      await new Promise((r) => setTimeout(r, 120));
    }

    renderMaps();
    setProgress(1.0, '準備完了！');
    setTimeout(() => ldEl.classList.add('hide'), 180);

    // Diagnostic & QA hook
    window.__hqPoc = {
      warp(id) {
        const s = manifest.spots.find((x) => x.id === id);
        if (s) warpToSpot(s, true);
      },
      moveToENU(e, n, lookE, lookN, lookU = 5, flyH = null) {
        stopAutoGuide(true);
        freeFly = flyH !== null;
        currentLevel = 'ground';
        const h = floors.ground ? floors.ground.nav.height(e, n) : 0;
        const y = freeFly ? flyH : (isWalkable(h * 1000) ? h + 1.65 : 1.65);
        camera.position.set(e, y, -n);
        const dir = enuToThree(lookE, lookN, lookU).sub(camera.position).normalize();
        yaw = Math.atan2(-dir.x, -dir.z);
        pitch = Math.asin(Math.max(-0.98, Math.min(0.98, dir.y)));
        camera.rotation.set(pitch, yaw, 0, 'YXZ');
        updateFloorUI();
        updateStreaming();
        updateDynamicNightLights();
        forceReflectNext = true;
      },
      enterRoof(pt, look) { enterRoofWalk(pt, look, true); },
      startRoofLap() { startRoofLap(true); },
      startGuide(spotId) {
        const s = manifest.spots.find((x) => x.id === spotId);
        return s ? startAutoGuide([s.enu[0], s.enu[1]], s.label, [s.look[0], s.look[1]], 'ground') : false;
      },
      stopGuide() { stopAutoGuide(true); },
      openMap() { openMapModal(); },
      closeMap() { closeMapModal(); },
      setLabels(on) { pavilionLabels?.setEnabled(on); },
      setCrowd(on) {
        if (!expoCrowd) return;
        expoCrowd.setEnabled(on);
        btnCrowd.classList.toggle('on', !!on);
      },
      setFX(on) {
        atmFX.setEnabled(on);
        btnFX.textContent = on ? '🌤 光・海鳥: ON' : '🌤 光・海鳥: OFF';
        btnFX.classList.toggle('active', !!on);
      },
      setTime(id, instant = true) {
        atmCtrl.setPreset(id, instant);
        document.querySelectorAll('#top-bar button[data-time]').forEach((b) => b.classList.toggle('active', b.dataset.time === id));
        applyGlobalLighting();
        updateEnvironmentIBL(true);
        forceReflectNext = true;
      },
      setTier(t) { setQualityTier(t, true); },
      setGI(on) {
        giEnabled = !!on;
        updateEnvironmentIBL(true);
        applyGlobalLighting();
      },
      triggerFireworks(sec = 16) { fireworks.triggerFinale(sec); },
      burstFireworksNow() { fireworks.burstShowcaseNow(); forceReflectNext = true; },
      getStats() {
        const loaded = [], loading = [];
        for (const r of zoneRecords.values()) {
          if (r.status === 'loaded') loaded.push(r.meta.id);
          else if (r.status === 'loading') loading.push(r.meta.id);
        }
        return {
          ready: true,
          tier: activeProfileKey,
          dpr: +renderer.getPixelRatio().toFixed(2),
          canvasSize: [canvas.width, canvas.height],
          useBloom: profile.useBloom && postBloom.enabled,
          usePlanarWater: profile.usePlanarWater,
          lodFile: loadedLodFile,
          level: currentLevel,
          freeFly,
          autoWaypoints: autoWaypoints.length,
          reflecting: hqWater.isReflecting(),
          crowdVisible: expoCrowd ? expoCrowd.getVisibleCount() : 0,
          crowdTotal: expoCrowd ? expoCrowd.getTotalCount() : 0,
          crowdEnabled: expoCrowd ? expoCrowd.isEnabled() : false,
          fxEnabled: atmFX.isEnabled(),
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
let frameCount = 0, fpsTimer = 0, uiTimer = 0, streamTimer = 0, mapTimer = 0;
let lowFpsStreak = 0;
let autoDowngraded = false;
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
    const fl = freeFly ? '飛行' : (currentLevel === 'roof' ? '屋上' : (currentLevel === 'stairs' ? '階段' : '地上'));
    pfPos.textContent = `E:${camera.position.x.toFixed(0)} N:${(-camera.position.z).toFixed(0)} (${fl})`;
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

  // FPS tracking + gentle automatic smartphone fallback
  const instFps = Math.min(144, 1 / rawDt);
  frameCount++;
  fpsTimer += rawDt;
  if (instFps < minFpsWindow) minFpsWindow = instFps;
  if (fpsTimer >= 0.5) {
    smoothedFps = frameCount / fpsTimer;
    frameCount = 0;
    fpsTimer = 0;
    if (requestedTier === 'auto' && isTouch && elapsedTime > 8.0 && smoothedFps < 16) {
      lowFpsStreak++;
      if (lowFpsStreak >= 5 && activeProfileKey === 'mobile' && !autoDowngraded) {
        autoDowngraded = true;
        setQualityTier('ultra_light', true);
        showToast('⚡ 端末負荷に合わせて「超軽量モード」に自動最適化しました');
        lowFpsStreak = 0;
      }
    } else {
      lowFpsStreak = 0;
    }
  }

  // Manual Movement Input
  let mx = stickVec.x, mz = stickVec.y, my = 0;
  if (moveKeys.has('KeyW') || moveKeys.has('ArrowUp')) mz -= 1;
  if (moveKeys.has('KeyS') || moveKeys.has('ArrowDown')) mz += 1;
  if (moveKeys.has('KeyA') || moveKeys.has('ArrowLeft')) mx -= 1;
  if (moveKeys.has('KeyD') || moveKeys.has('ArrowRight')) mx += 1;
  if (moveKeys.has('KeyE')) my += 1;
  if (moveKeys.has('KeyQ')) my -= 1;

  const manualActive = (Math.abs(mx) > 0.04 || Math.abs(mz) > 0.04 || my !== 0);
  if (manualActive && autoWaypoints.length) {
    stopAutoGuide(true);
  }

  if (manualActive) {
    const shiftBoost = (moveKeys.has('ShiftLeft') || moveKeys.has('ShiftRight')) ? 2.2 : 1.0;
    const spd = SPEEDS[speedIdx].speed * shiftBoost;
    const len = Math.hypot(mx, mz);
    if (len > 1) { mx /= len; mz /= len; }
    _moveF.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    _moveR.set(Math.cos(yaw), 0, -Math.sin(yaw));
    const dx = (_moveF.x * -mz + _moveR.x * mx) * spd * dt;
    const dz = (_moveF.z * -mz + _moveR.z * mx) * spd * dt;

    if (freeFly || my !== 0 || !floors.ground) {
      camera.position.x = Math.max(-980, Math.min(740, camera.position.x + dx));
      camera.position.z = Math.max(-820, Math.min(430, camera.position.z + dz));
      if (my !== 0) {
        freeFly = true;
        camera.position.y = Math.max(1.2, Math.min(240, camera.position.y + my * spd * 0.9 * dt));
        updateFloorUI();
      }
    } else if (links) {
      const curE = camera.position.x, curN = -camera.position.z;
      const nextE = Math.max(-925, Math.min(675, curE + dx));
      const nextN = Math.max(-375, Math.min(760, curN - dz));
      let targetE = curE, targetN = curN, nextLevel = null;

      const tryFull = links.move(currentLevel, [curE, curN], [nextE, nextN]);
      if (tryFull !== null) {
        targetE = nextE; targetN = nextN; nextLevel = tryFull;
      } else {
        const tryE = links.move(currentLevel, [curE, curN], [nextE, curN]);
        if (tryE !== null) {
          targetE = nextE; nextLevel = tryE;
        } else {
          const tryN = links.move(currentLevel, [curE, curN], [curE, nextN]);
          if (tryN !== null) {
            targetN = nextN; nextLevel = tryN;
          }
        }
      }
      if (nextLevel && nextLevel !== currentLevel) {
        currentLevel = nextLevel;
        updateFloorUI();
        const flMsg = currentLevel === 'roof' ? '🌉 大屋根リング屋上スカイウォークへ上がりました！'
          : (currentLevel === 'stairs' ? '🪜 東階段エリアを通過中' : '🌿 地上エリアへ降りました');
        showToast(flMsg);
      }
      const nav = floors[currentLevel]?.nav || floors.ground.nav;
      const floorH = nav.height(targetE, targetN);
      camera.position.x = targetE;
      camera.position.z = -targetN;
      if (isWalkable(floorH * 1000)) {
        const wantY = floorH + 1.65;
        camera.position.y += (wantY - camera.position.y) * Math.min(1, dt * 12);
      }
    }
  } else if (autoWaypoints.length && !freeFly && floors[currentLevel]) {
    // Collision-free Automatic Guided Walking (Ground A* or 2km Grand Ring Skywalk Lap)
    const curE = camera.position.x, curN = -camera.position.z;
    const spd = SPEEDS[speedIdx].speed;
    let step = spd * dt;
    let pe = curE, pn = curN;

    while (step > 0 && autoWaypoints.length) {
      const wp = autoWaypoints[0];
      const d = distance([pe, pn], wp);
      if (d <= step + 0.15) {
        pe = wp[0]; pn = wp[1];
        step -= d;
        autoWaypoints.shift();
      } else {
        const ratio = step / d;
        pe += (wp[0] - pe) * ratio;
        pn += (wp[1] - pn) * ratio;
        step = 0;
      }
    }
    const nav = floors[currentLevel].nav;
    const floorH = nav.height(pe, pn);
    camera.position.x = pe;
    camera.position.z = -pn;
    if (isWalkable(floorH * 1000)) {
      const wantY = floorH + 1.65;
      camera.position.y += (wantY - camera.position.y) * Math.min(1, dt * 10);
    }

    // Gently steer camera toward walking direction unless user is freely looking around
    if (now > holdLookUntil) {
      const aimPt = autoWaypoints[0] || autoGoalFacing;
      if (aimPt) {
        // ENU heading (clockwise from North) -> Three.js yaw = -heading
        const targetYaw = -heading([pe, pn], aimPt);
        const diff = turn(yaw, targetYaw);
        yaw += diff * Math.min(1, dt * 3.6);
        pitch += (0.0 - pitch) * Math.min(1, dt * 2.2);
        camera.rotation.set(pitch, yaw, 0, 'YXZ');
      }
    }

    if (!autoWaypoints.length) {
      const doneMsg = autoIsLap ? '🎉 大屋根リング屋上（2km）1周を達成しました！' : `🎉 ${autoGoalLabel} に到着しました！`;
      stopAutoGuide(true);
      showToast(doneMsg);
    } else {
      refreshGuideBanner();
    }
  }

  // Periodic streaming, dynamic night lights & minimap redraw
  streamTimer += rawDt;
  if (streamTimer >= 0.25) {
    streamTimer = 0;
    updateStreaming();
  }
  lightPoolTimer += rawDt;
  if (lightPoolTimer >= 0.35) {
    lightPoolTimer = 0;
    updateDynamicNightLights();
  }
  mapTimer += rawDt;
  if (mapTimer >= 0.14) {
    mapTimer = 0;
    renderMaps();
  }

  // Smooth 6-second atmosphere transition
  if (atmCtrl.update(dt)) {
    applyGlobalLighting();
    updateEnvironmentIBL(false);
    // Throttle shadow re-bakes during transition on mobile so transitions stay silky smooth!
    shadowAtmSkip++;
    if (isTouch && (shadowAtmSkip % 4) !== 0) shadowDirty = false;
  }

  // Animate Water Plaza Fountain Show, Osaka Bay Fireworks, Strolling Crowd, Living Atmosphere FX & Sound
  fountainShow.update(elapsedTime, atm);
  fireworks.update(dt, atm.showMix);
  if (expoCrowd) expoCrowd.update(dt, camera.position, atm);
  atmFX.update(elapsedTime, camera.position, atm, lastLampEase);

  const topFlash = fireworks.flashes[0];
  if (topFlash && topFlash.intensity > 0.02) {
    showFlashLight.position.copy(topFlash.pos);
    showFlashLight.color.setRGB(
      Number.isFinite(topFlash.color.x) ? topFlash.color.x : 1.0,
      Number.isFinite(topFlash.color.y) ? topFlash.color.y : 0.82,
      Number.isFinite(topFlash.color.z) ? topFlash.color.z : 0.55
    );
    showFlashLight.intensity = Math.min(480, topFlash.intensity * 180);
  } else if (fountainShow.state.power > 0.05) {
    showFlashLight.position.set(FOUNTAIN_CENTER.x, 22, FOUNTAIN_CENTER.z);
    showFlashLight.color.copy(fountainShow.state.color);
    showFlashLight.intensity = fountainShow.state.power * 75;
  } else {
    showFlashLight.intensity = 0;
  }

  soundscape.update(elapsedTime, camera.position, yaw, currentLevel === 'roof' || camera.position.y > 9 ? 'roof' : 'ground', atm, fountainShow.state);

  updateFollowingShadow();
  const useBloom = profile.useBloom && postBloom.enabled;

  // 1. Planar Mirror Reflection Pass (PC High keeps live mirror; Mobile uses ultra-fast zero-pass analytical water!)
  hqWater.updateUniforms(elapsedTime, atm, useBloom);
  if (profile.usePlanarWater) {
    hqWater.renderReflection({
      camera,
      sky,
      atm,
      elapsed: elapsedTime,
      fireworksFlashes: fireworks.flashes,
      level: currentLevel,
      force: forceReflectNext,
    });
  } else {
    hqWater.disableReflection();
  }
  forceReflectNext = false;

  // 2. Main Scene Render (PC: HDR AgX Post-Bloom / Mobile: Crisp Native Hardware-MSAA AgX Direct Render!)
  sky.position.copy(camera.position);
  sky.applyAtmosphere(atm, elapsedTime, fireworks.flashes, useBloom);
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

  // 3. Update 3D-Projected Floating Pavilion Name Labels
  if (pavilionLabels) pavilionLabels.update(camera, currentLevel);

  uiTimer += rawDt;
  if (uiTimer >= 0.4) {
    uiTimer = 0;
    refreshPerfHUD();
    minFpsWindow = smoothedFps;
  }
}

init();
requestAnimationFrame(tick);
