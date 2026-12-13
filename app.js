import * as T from './three.module.min.js';
import {createAtmosphere} from './atmosphere.js';
import {realisticSky} from './sky-real.js';
import {createPostBloom} from './post-bloom.js';
import {navigatorFor, isWalkable} from './navigation.js';
import {loadGLB, loadTextureWebP} from './glb-loader.js';
import {createFireworks} from './fireworks.js';
import {createFountainShow, FOUNTAIN_CENTER} from './fountain-show.js';
import {WATER_LEVEL} from './water-reflection.js';
import {createSoundscape} from './soundscape.js';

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
const spotSheet = document.getElementById('spot-sheet');
const sheetBody = document.getElementById('sheet-body');
const btnAllSpots = document.getElementById('btn-all-spots');
const btnSheetClose = document.getElementById('btn-sheet-close');
const btnSpeed = document.getElementById('btn-walk-speed');
const btnFly = document.getElementById('btn-fly');
const btnGI = document.getElementById('btn-gi');
const btnBgm = document.getElementById('btn-bgm');
const btnSound = document.getElementById('btn-sound');
const btnFireworks = document.getElementById('btn-fireworks');
const bgmVolEl = document.getElementById('bgm-vol');
const bgmPctEl = document.getElementById('bgm-pct');
const sfxVolEl = document.getElementById('sfx-vol');
const sfxPctEl = document.getElementById('sfx-pct');

let toastTimer = null;
function showToast(text) {
  toastEl.textContent = text;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2700);
}
function setProgress(pct, msg) {
  ldFill.style.width = `${Math.round(pct * 100)}%`;
  if (msg) ldMsg.textContent = msg;
}

// Quality profiles: PC High (5 simultaneous HQ zones + 4K shadow) vs Smartphone Auto-Light (3 zones + 2K shadow)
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
    aniso: 8,
    useBloom: true,
    physicalGlass: true,
  },
  mobile: {
    label: 'スマホ軽量',
    loadEdge: 64,
    unloadEdge: 114,
    maxZones: 3,
    shadowRes: 2048,
    shadowHalf: 38,
    shadowBias: -0.00068,
    shadowNormalBias: 0.048,
    maxDpr: 1.3,
    aniso: 4,
    useBloom: true,
    physicalGlass: false,
  },
  ultra_light: {
    label: '超軽量',
    loadEdge: 42,
    unloadEdge: 88,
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
const camera = new T.PerspectiveCamera(48, innerWidth / innerHeight, 0.14, 2800);
camera.rotation.order = 'YXZ';

const atmCtrl = createAtmosphere();
const atm = atmCtrl.state;
const sky = realisticSky(T, scene);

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
  // Keep warm night plaza ground reflection in IBL so metallic facades & null2 mirror stay lively at night!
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

// Player-following texel-snapped high-res directional sun/moon shadow
const dirLight = new T.DirectionalLight(0xfff2e4, 2.35);
dirLight.castShadow = true;
const shadowTarget = new T.Object3D();
scene.add(shadowTarget);
dirLight.target = shadowTarget;
scene.add(dirLight);

const hemiLight = new T.HemisphereLight(0xeef3fb, 0x92816e, 0.16);
scene.add(hemiLight);

// --- Whole-Venue Festive Night Illumination Anchors (28 landmarks across 1.6km Expo) ---
// Coordinates in Three.js: [E, Up, -N]
const WHOLE_NIGHT_ANCHORS = [
  // East Area & Domestic Pavilions
  {pos: [426, 5.5, -62],   color: 0xffc67a, baseInt: 46, dist: 48},   // Sumitomo entrance & louvers
  {pos: [515, 9.5, -110],  color: 0xffd59c, baseInt: 68, dist: 72},   // East Gate plaza & canopy
  {pos: [408, 7.5, -155],  color: 0xffcfa0, baseInt: 52, dist: 56},   // NTT Pavilion
  {pos: [358, 9.0, -198],  color: 0xffd8a8, baseInt: 60, dist: 64},   // Osaka Healthcare
  {pos: [386, 6.5, -96],   color: 0xffcf94, baseInt: 48, dist: 48},   // Pop-up Stage East Outer
  {pos: [388, 8.5, 86],    color: 0xffc98a, baseInt: 58, dist: 62},   // Japan Pavilion
  {pos: [502, 8.0, 18],    color: 0xffd4a4, baseInt: 54, dist: 58},   // Nomo no Kuni / Mitsubishi
  {pos: [382, 8.0, 180],   color: 0xffc882, baseInt: 54, dist: 60},   // Shine Hat / Ray Garden
  // 2km Grand Ring 8 Compass Uplight Hubs
  {pos: [314, 10.5, -35],  color: 0xffb862, baseInt: 78, dist: 85},   // Grand Ring East
  {pos: [222, 10.5, -220], color: 0xffb862, baseInt: 72, dist: 85},   // Grand Ring NE
  {pos: [0, 10.5, -308],   color: 0xffb862, baseInt: 72, dist: 85},   // Grand Ring North
  {pos: [-220, 10.5, -220],color: 0xffb862, baseInt: 72, dist: 85},   // Grand Ring NW
  {pos: [-308, 10.5, 0],   color: 0xffb862, baseInt: 78, dist: 85},   // Grand Ring West
  {pos: [-215, 10.5, 222], color: 0xffb862, baseInt: 78, dist: 85},   // Grand Ring SW
  {pos: [-45, 11.0, 305],  color: 0xffb862, baseInt: 84, dist: 92},   // Grand Ring South (Water Plaza)
  {pos: [215, 10.5, 222],  color: 0xffb862, baseInt: 72, dist: 85},   // Grand Ring SE
  // Inner Ring International & Signature Pavilions
  {pos: [200, 8.5, -18],   color: 0xffd8aa, baseInt: 64, dist: 68},   // France / USA
  {pos: [218, 8.0, -128],  color: 0xffcf88, baseInt: 54, dist: 58},   // Malaysia / Ireland
  {pos: [148, 8.5, -210],  color: 0xffcfa0, baseInt: 60, dist: 65},   // Germany / Korea
  {pos: [28, 7.5, -105],   color: 0xffca84, baseInt: 52, dist: 62},   // Forest of Tranquility
  {pos: [76, 8.5, 36],     color: 0xffce8e, baseInt: 64, dist: 70},   // China / Kuwait
  {pos: [-18, 8.0, 152],   color: 0xcfe4ff, baseInt: 66, dist: 66},   // null2 (cool-silver plaza highlight)
  {pos: [-66, 9.5, 198],   color: 0xffcf92, baseInt: 78, dist: 88},   // Water Plaza Bleachers & Promenade
  {pos: [-86, 8.5, -242],  color: 0xffc882, baseInt: 62, dist: 68},   // Saudi / Australia / Spain
  {pos: [-168, 8.0, 92],   color: 0xffd4a2, baseInt: 58, dist: 64},   // UK / Poland / Earth Mart
  {pos: [-275, 8.5, -30],  color: 0xffcfa0, baseInt: 64, dist: 68},   // Italy / Singapore / Netherlands
  // West Area
  {pos: [-560, 9.5, -245], color: 0xffd49a, baseInt: 72, dist: 78},   // West Gate Plaza
  {pos: [-690, 9.5, -555], color: 0xc8deff, baseInt: 70, dist: 80},   // Future City / Kaze-no-Hiroba
  {pos: [-756, 9.5, -425], color: 0xffc478, baseInt: 66, dist: 74},   // Matsuri Arena
];

// Pool of 6 relocating landmark warm lights + 2 player-neighborhood warm street-fill lights + 1 firework/fountain sky flash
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
  // Gentle warm streetlamp-like aura around the player's neighborhood so walking anywhere at night feels warm & inviting
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
  playerFillLights[0].position.set(cx + fx * 14, Math.min(18, camera.position.y + 6.5), cz + fz * 14);
  playerFillLights[0].intensity = 28 * lampEase;
  playerFillLights[1].position.set(cx - fx * 10 + fz * 12, Math.min(22, camera.position.y + 8.5), cz - fz * 10 - fx * 12);
  playerFillLights[1].intensity = 22 * lampEase;
}

// --- Animated Reflective Connected Sea & Water Plaza Ocean Surface ---
let waterNormalTex = null;
let seaWaterMat = null;
function buildConnectedSeaWater() {
  // Procedural tileable ocean ripple normal map (256x256)
  const sz = 256;
  const data = new Uint8Array(sz * sz * 4);
  for (let y = 0; y < sz; y++) {
    for (let x = 0; x < sz; x++) {
      const u = (x / sz) * Math.PI * 2;
      const v = (y / sz) * Math.PI * 2;
      const dx = Math.cos(u * 3 + v * 2) * 0.35 + Math.cos(u * 7 - v * 4) * 0.22 + Math.cos(u * 11 + v * 9) * 0.14;
      const dy = Math.sin(v * 4 - u * 2) * 0.35 + Math.sin(v * 6 + u * 5) * 0.22 + Math.sin(v * 13 - u * 8) * 0.14;
      const nx = -dx * 0.18, ny = -dy * 0.18, nz = 1.0;
      const inv = 1 / Math.hypot(nx, ny, nz);
      const idx = (y * sz + x) * 4;
      data[idx] = Math.round((nx * inv * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((ny * inv * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((nz * inv * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }
  waterNormalTex = new T.DataTexture(data, sz, sz, T.RGBAFormat);
  waterNormalTex.wrapS = waterNormalTex.wrapT = T.RepeatWrapping;
  waterNormalTex.repeat.set(6, 6);
  waterNormalTex.needsUpdate = true;

  // Exact Connected Sea + Water Plaza polygon in ENU (E, N) from Blender shoreline survey
  const seaPoly = [
    [-318.2, -130.0], [-536.1, -62.2], [-621.3, -189.2], [-560.3, -301.6],
    [-406.6, -573.3], [-360.1, -606.9], [126.5, -645.5], [334.2, -322.1],
    [201.1, -281.4], [145.1, -313.8], [71.3, -338.1], [7.0, -345.3],
    [-70.3, -337.8], [-144.0, -313.3], [-210.3, -272.9], [-265.8, -218.8],
    [-301.7, -165.1],
  ];
  const plazaPoly = [
    [-264.9, -142.7], [-236.5, -186.9], [-190.7, -234.1], [-135.8, -270.1],
    [-128.1, -252.8], [-106.0, -262.6], [-114.5, -280.1], [-73.1, -293.3],
    [-68.9, -276.2], [-37.9, -282.9], [-41.3, -299.8], [4.4, -302.3],
    [56.9, -296.7], [107.5, -282.1], [143.3, -265.3], [90.0, -225.0],
    [-10.0, -215.0], [-115.0, -210.0], [-200.0, -172.0],
  ];

  seaWaterMat = new T.MeshStandardMaterial({
    color: new T.Color(0x163854),
    roughness: 0.08,
    metalness: 0.88,
    normalMap: waterNormalTex,
    normalScale: new T.Vector2(0.18, 0.18),
    envMapIntensity: 2.35,
  });

  const makeWaterMesh = (pts, yOff) => {
    const shape = new T.Shape();
    pts.forEach(([e, n], i) => (i === 0 ? shape.moveTo(e, n) : shape.lineTo(e, n)));
    shape.closePath();
    const geo = new T.ShapeGeometry(shape, 1);
    geo.rotateX(-Math.PI / 2);
    // Normalize UV to world scale (~24m tile)
    const pos = geo.attributes.position;
    const uv = geo.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      uv.setXY(i, pos.getX(i) / 48, pos.getZ(i) / 48);
    }
    uv.needsUpdate = true;
    const mesh = new T.Mesh(geo, seaWaterMat);
    mesh.position.y = WATER_LEVEL + yOff;
    mesh.receiveShadow = true;
    scene.add(mesh);
    return mesh;
  };
  makeWaterMesh(seaPoly, -0.02);
  makeWaterMesh(plazaPoly, 0.01);
}
buildConnectedSeaWater();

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
      // Lift vibrant colors while keeping hue authentic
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
  const isGlass = m.isMeshPhysicalMaterial || (RE_GLASS.test(mn) && !/白文字|抜き文字/.test(mn));

  // Preserve any native Blender emissive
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
  // Retain a touch of baked GI bounce even at dusk/night so architectural eaves stay legible and rich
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
      // Subtle warm evening venue silhouette glow on far pavilions so horizon never feels dead/lonely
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
    // Warm, festive night hemisphere bounce so plazas & greenery stay lively instead of pitch-black!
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

  if (seaWaterMat) {
    seaWaterMat.color.copy(atm.waterDeep).lerp(atm.waterShallow, 0.45);
    seaWaterMat.envMapIntensity = 2.0 + 0.8 * Math.max(sunsetFactor, nightFactor);
  }

  updateDynamicNightLights();
  applyDistantLodNight(lastLampEase);
  for (const rec of zoneRecords.values()) {
    if (rec.status === 'loaded') applyZoneMaterialsLighting(rec);
  }
  // Gently lift night exposure so night pavilion architecture & glowing logos feel luminous and rich
  renderer.toneMappingExposure = atm.exposure * (1.0 + 0.14 * nightFactor);
}

// Texel-snapped shadow camera following player smoothly across the entire 1.6km Expo venue
const _fwd = new T.Vector3();
const _shadowDir = new T.Vector3();
function updateFollowingShadow() {
  _shadowDir.copy(atm.sunDir);
  if (_shadowDir.y < 0.13) {
    _shadowDir.y = 0.13;
    _shadowDir.normalize();
  }
  _fwd.set(-Math.sin(yaw), 0, -Math.cos(yaw));
  const lead = freeFly ? 0 : 18;
  const cx = camera.position.x + _fwd.x * lead;
  const cz = camera.position.z + _fwd.z * lead;
  const snap = Math.max(1.0, (profile.shadowHalf * 2) / 32);
  const sx = Math.round(cx / snap) * snap;
  const sz = Math.round(cz / snap) * snap;
  shadowTarget.position.set(sx, 2.5, sz);
  dirLight.position.copy(shadowTarget.position).addScaledVector(_shadowDir, 120);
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

      obj.castShadow = !isGlass;
      obj.receiveShadow = !isGlass;

      let m = obj.material;
      // CRITICAL: Isolate lightmapped materials from non-uv1 meshes to prevent WebGL uv1 shader errors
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
        // Fix Blender multi-TEX_IMAGE conflict on East promenade paving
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

  // 2. Enforce maxZones cap
  while (loaded.length > profile.maxZones) {
    const far = loaded.pop();
    disposeZoneGroup(far.rec);
  }

  // 3. Load nearest unloaded zones with distance-priority eviction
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
  document.querySelectorAll('[data-spot]').forEach((b) => {
    b.classList.toggle('active', b.dataset.spot === spot.id);
  });
  spotSheet.classList.remove('open');
  updateStreaming();
  updateDynamicNightLights();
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

// --- Soundscape (BGM + Spatial Fireworks + Fountain + Waves) ---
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
  if (e.code === 'KeyF') btnFireworks.click();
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

// --- Quick favorite spots shown directly on the bottom bar ---
const QUICK_SPOT_IDS = [
  'sumitomo_front', 'east_gate', 'grand_ring_east', 'france_usa',
  'forest_center', 'null2', 'water_plaza', 'italy_sg',
  'west_gate', 'future_city', 'aerial_whole',
];

function populateSpotUI(spots) {
  // Bottom quick chips
  const quickSet = new Set(QUICK_SPOT_IDS);
  const orderedQuick = QUICK_SPOT_IDS.map((id) => spots.find((s) => s.id === id)).filter(Boolean);
  for (const s of (orderedQuick.length ? orderedQuick : spots.slice(0, 10))) {
    const b = document.createElement('button');
    b.className = 'chip';
    b.dataset.spot = s.id;
    b.textContent = s.label;
    b.addEventListener('click', () => warpToSpot(s));
    spotBar.appendChild(b);
  }
  // Categorized All-20-Spots Modal Sheet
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
      const b = document.createElement('button');
      b.className = 'chip';
      b.dataset.spot = s.id;
      b.textContent = s.label;
      b.addEventListener('click', () => warpToSpot(s));
      grid.appendChild(b);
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

async function init() {
  try {
    setProgress(0.12, '全会場24ゾーン設計図（zones.json）を読み込んでいます…');
    manifest = await fetch('./zones.json?v=hq-whole-1', {cache: 'no-cache'}).then((r) => r.json());
    giScale = manifest.giScale || 1.6;
    if (manifest.sunThree) blenderDaySun.set(...manifest.sunThree).normalize();

    for (const z of manifest.zones) {
      zoneRecords.set(z.id, {meta: z, status: 'unloaded', group: null, mats: [], aoTex: null, giTex: null, lastUsed: 0});
    }

    populateSpotUI(manifest.spots);

    setProgress(0.32, '万博全会場の遠景LODと精密歩行マップを読み込んでいます…');
    const [walkBuf, lodGlb] = await Promise.all([
      decompressBin(`./${manifest.walkGrid.file}`),
      loadGLB(`./${manifest.distantLod.file}?v=${manifest.version}`, {anisotropy: 2}),
    ]);

    walkNav = navigatorFor(new Int16Array(walkBuf), [[414, 60], [500, 95], [-66.5, -177.5], [-562, 218.5]], manifest.walkGrid);

    // Index swappable zone LOD nodes & classify Distant LOD materials for whole-venue night glow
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

    setProgress(1.0, '準備完了！');
    setTimeout(() => ldEl.classList.add('hide'), 180);

    // Diagnostic & QA hook
    window.__hqPoc = {
      warp(id) {
        const s = manifest.spots.find((x) => x.id === id);
        if (s) warpToSpot(s, true);
      },
      moveToENU(e, n, lookE, lookN, lookU = 5, flyH = null) {
        freeFly = flyH !== null;
        const h = walkNav ? walkNav.height(e, n) : 0;
        const y = freeFly ? flyH : (isWalkable(h * 1000) ? h + 1.65 : 1.65);
        camera.position.set(e, y, -n);
        const dir = enuToThree(lookE, lookN, lookU).sub(camera.position).normalize();
        yaw = Math.atan2(-dir.x, -dir.z);
        pitch = Math.asin(Math.max(-0.98, Math.min(0.98, dir.y)));
        camera.rotation.set(pitch, yaw, 0, 'YXZ');
        updateStreaming();
        updateDynamicNightLights();
      },
      setTime(id, instant = true) {
        atmCtrl.setPreset(id, instant);
        document.querySelectorAll('#top-bar button[data-time]').forEach((b) => b.classList.toggle('active', b.dataset.time === id));
        applyGlobalLighting();
        updateEnvironmentIBL(true);
      },
      setTier(t) { setQualityTier(t, true); },
      setGI(on) {
        giEnabled = !!on;
        updateEnvironmentIBL(true);
        applyGlobalLighting();
      },
      triggerFireworks(sec = 16) { fireworks.triggerFinale(sec); },
      burstFireworksNow() { fireworks.burstShowcaseNow(); },
      getMaterialStats() {
        const c = {light: 0, sign: 0, glass: 0, ring: 0, membrane: 0, mirror: 0, water: 0, total: 0};
        for (const r of zoneRecords.values()) {
          if (r.status !== 'loaded') continue;
          for (const mr of r.mats) {
            c.total++;
            if (mr.emTier && c[mr.emTier] !== undefined) c[mr.emTier]++;
            if (mr.isMirror) c.mirror++;
            if (mr.isWater) c.water++;
          }
        }
        return c;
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

  // FPS tracking
  const instFps = Math.min(144, 1 / rawDt);
  frameCount++;
  fpsTimer += rawDt;
  if (instFps < minFpsWindow) minFpsWindow = instFps;
  if (fpsTimer >= 0.5) {
    smoothedFps = frameCount / fpsTimer;
    frameCount = 0;
    fpsTimer = 0;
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

  // Whole-Venue Movement (E: -925..675, N: -375..760)
  let mx = stickVec.x, mz = stickVec.y, my = 0;
  if (moveKeys.has('KeyW') || moveKeys.has('ArrowUp')) mz -= 1;
  if (moveKeys.has('KeyS') || moveKeys.has('ArrowDown')) mz += 1;
  if (moveKeys.has('KeyA') || moveKeys.has('ArrowLeft')) mx -= 1;
  if (moveKeys.has('KeyD') || moveKeys.has('ArrowRight')) mx += 1;
  if (moveKeys.has('KeyE')) my += 1;
  if (moveKeys.has('KeyQ')) my -= 1;

  if (mx !== 0 || mz !== 0 || my !== 0) {
    const shiftBoost = (moveKeys.has('ShiftLeft') || moveKeys.has('ShiftRight')) ? 2.2 : 1.0;
    const spd = SPEEDS[speedIdx].speed * shiftBoost;
    const len = Math.hypot(mx, mz);
    if (len > 1) { mx /= len; mz /= len; }
    _moveF.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    _moveR.set(Math.cos(yaw), 0, -Math.sin(yaw));
    const dx = (_moveF.x * -mz + _moveR.x * mx) * spd * dt;
    const dz = (_moveF.z * -mz + _moveR.z * mx) * spd * dt;

    if (freeFly || my !== 0 || !walkNav) {
      camera.position.x = Math.max(-980, Math.min(740, camera.position.x + dx));
      camera.position.z = Math.max(-820, Math.min(430, camera.position.z + dz));
      if (my !== 0) {
        freeFly = true;
        camera.position.y = Math.max(1.2, Math.min(240, camera.position.y + my * spd * 0.9 * dt));
      }
    } else {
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
      targetE = Math.max(-925, Math.min(675, targetE));
      targetN = Math.max(-375, Math.min(760, targetN));
      const floorH = walkNav.height(targetE, targetN);
      camera.position.x = targetE;
      camera.position.z = -targetN;
      if (isWalkable(floorH * 1000)) {
        const wantY = floorH + 1.65;
        camera.position.y += (wantY - camera.position.y) * Math.min(1, dt * 12);
      }
    }
  }

  // Periodic streaming + dynamic night light anchor reallocation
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

  // Smooth 6-second atmosphere transition
  if (atmCtrl.update(dt)) {
    applyGlobalLighting();
    updateEnvironmentIBL(false);
  }

  // Animate Connected Sea ripples, Water Plaza Fountain Show, Osaka Bay Fireworks & Spatial Sound
  if (waterNormalTex) {
    waterNormalTex.offset.x = (elapsedTime * 0.014) % 1;
    waterNormalTex.offset.y = (elapsedTime * 0.010) % 1;
  }
  fountainShow.update(elapsedTime, atm);
  fireworks.update(dt, atm.showMix);

  // Drive Water Plaza dynamic firework / fountain sky-flash light (topFlash.color is Vector3 {x,y,z}!)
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

  soundscape.update(elapsedTime, camera.position, yaw, camera.position.y > 9 ? 'roof' : 'ground', atm, fountainShow.state);

  updateFollowingShadow();
  sky.position.copy(camera.position);
  const useBloom = profile.useBloom && postBloom.enabled;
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

  uiTimer += rawDt;
  if (uiTimer >= 0.4) {
    uiTimer = 0;
    refreshPerfHUD();
    minFpsWindow = smoothedFps;
  }
}

init();
requestAnimationFrame(tick);
