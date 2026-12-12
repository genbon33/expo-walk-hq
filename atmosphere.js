import * as T from './three.module.min.js';
import {sunDirection as DAY_SUN} from './sunlight.js';

// Time-of-day presets along a continuous clock:
// 0 = 昼 (Day), 1 = 夕日 (Rich Sunset), 2 = 黄昏 (Twilight), 3 = 夜 (Night Show)
export const TIME_PRESETS = [
  {id:'day', label:'昼', icon:'sun', clock:0, toast:'昼の万博会場'},
  {id:'sunset', label:'夕日', icon:'sunset', clock:1, toast:'大阪湾に沈む夕日'},
  {id:'twilight', label:'黄昏', icon:'twilight', clock:2, toast:'マジックアワー・ライトアップ点灯'},
  {id:'night', label:'夜', icon:'night', clock:3, toast:'夜の万博・花火と噴水ショー'},
];

const TRANSITION_SECONDS = 6.0;

// Three.js renderer coords: +x = East, +y = Up, +z = South (-North).
// Sunset drops over Osaka Bay to the west-southwest (-x, +z) so both the
// Grand Ring south/southwest skywalk and Water Plaza get a dramatic sun path.
const SUN_KEYS = [
  DAY_SUN.clone().normalize(),                                  // 0: Day
  new T.Vector3(-0.915, 0.095, 0.392).normalize(),              // 1: Rich low sunset over Osaka Bay
  new T.Vector3(-0.942, -0.028, 0.335).normalize(),             // 2: Just below horizon (twilight)
  new T.Vector3(-0.930, -0.220, 0.295).normalize(),             // 3: Deep night (sun well below)
];

const MOON_DIR = new T.Vector3(0.42, 0.44, 0.79).normalize();

// Linear-space lighting palettes per keyframe (tuned for exact AgX + Bloom).
const PALETTES = [
  { // 0: Day (matches original vibrant Expo daylight)
    solar: new T.Color(0.84, 0.78, 0.70),
    zenith: new T.Color(0.29, 0.34, 0.42),
    horizon: new T.Color(0.64, 0.75, 0.83),
    ground: new T.Color(0.16, 0.141, 0.117),
    fog: new T.Color(0.62, 0.77, 0.87),
    fogDensity: 0.0022,
    skyTop: new T.Color(0.036, 0.24, 0.68),
    skyMid: new T.Color(0.26, 0.54, 0.84),
    skyHoriz: new T.Color(0.68, 0.81, 0.90),
    sunGlow: new T.Color(1.45, 1.18, 0.84),
    cloudLit: new T.Color(1.04, 1.01, 0.95),
    cloudShade: new T.Color(0.44, 0.54, 0.66),
    waterDeep: new T.Color(0.028, 0.115, 0.215),
    waterShallow: new T.Color(0.075, 0.225, 0.295),
    islandTint: new T.Color(0.76, 0.77, 0.71),
    dirColor: new T.Color(0xffefe0), dirInt: 2.12,
    hemiSky: new T.Color(0xe9f2ff), hemiGround: new T.Color(0xd2bfab), hemiInt: 0.80,
    exposure: Math.pow(2, 0.24),
    bloomStrength: 0.14,
    bloomThreshold: 1.15,
    sunsetMix: 0.0,
    twilightMix: 0.0,
    nightMix: 0.0,
    starMix: 0.0,
    showMix: 0.0,
    sunStrength: 1.0,
    shadowStrength: 1.0,
    metaTheme: '#8dd3f6',
  },
  { // 1: Rich Sunset (dramatic deep crimson / molten gold sky & long shadows)
    solar: new T.Color(1.85, 0.52, 0.12),
    zenith: new T.Color(0.14, 0.08, 0.22),
    horizon: new T.Color(1.35, 0.36, 0.09),
    ground: new T.Color(0.11, 0.055, 0.042),
    fog: new T.Color(0.66, 0.21, 0.09),
    fogDensity: 0.00145,
    skyTop: new T.Color(0.025, 0.045, 0.19),
    skyMid: new T.Color(0.42, 0.11, 0.16),
    skyHoriz: new T.Color(1.45, 0.30, 0.055),
    sunGlow: new T.Color(4.5, 1.15, 0.20),
    cloudLit: new T.Color(2.05, 0.56, 0.16),
    cloudShade: new T.Color(0.14, 0.058, 0.13),
    waterDeep: new T.Color(0.032, 0.024, 0.072),
    waterShallow: new T.Color(0.11, 0.055, 0.078),
    islandTint: new T.Color(0.42, 0.24, 0.18),
    dirColor: new T.Color(0xff7d38), dirInt: 2.35,
    hemiSky: new T.Color(0xff8e58), hemiGround: new T.Color(0x3f201e), hemiInt: 0.62,
    exposure: Math.pow(2, 0.14),
    bloomStrength: 0.44,
    bloomThreshold: 0.92,
    sunsetMix: 1.0,
    twilightMix: 0.32,
    nightMix: 0.22,
    starMix: 0.05,
    showMix: 0.25,
    sunStrength: 1.0,
    shadowStrength: 0.94,
    metaTheme: '#d45a33',
  },
  { // 2: Magic Hour / Twilight (deep indigo-violet sky, fiery horizon rim, lights come alive)
    solar: new T.Color(0.48, 0.14, 0.08),
    zenith: new T.Color(0.035, 0.042, 0.135),
    horizon: new T.Color(0.42, 0.12, 0.17),
    ground: new T.Color(0.036, 0.032, 0.056),
    fog: new T.Color(0.11, 0.065, 0.15),
    fogDensity: 0.00125,
    skyTop: new T.Color(0.007, 0.012, 0.062),
    skyMid: new T.Color(0.085, 0.035, 0.135),
    skyHoriz: new T.Color(0.58, 0.14, 0.10),
    sunGlow: new T.Color(1.65, 0.34, 0.10),
    cloudLit: new T.Color(0.54, 0.16, 0.15),
    cloudShade: new T.Color(0.032, 0.024, 0.068),
    waterDeep: new T.Color(0.010, 0.015, 0.046),
    waterShallow: new T.Color(0.022, 0.026, 0.060),
    islandTint: new T.Color(0.14, 0.12, 0.18),
    dirColor: new T.Color(0xb85c74), dirInt: 0.55,
    hemiSky: new T.Color(0x474578), hemiGround: new T.Color(0x21191e), hemiInt: 0.42,
    exposure: Math.pow(2, 0.12),
    bloomStrength: 0.50,
    bloomThreshold: 0.82,
    sunsetMix: 0.70,
    twilightMix: 1.0,
    nightMix: 0.80,
    starMix: 0.55,
    showMix: 0.82,
    sunStrength: 0.28,
    shadowStrength: 0.32,
    metaTheme: '#2b244b',
  },
  { // 3: Night Showtime (deep velvet navy sky, warm glowing Grand Ring, vivid fireworks & fountains)
    solar: new T.Color(0.048, 0.072, 0.14),
    zenith: new T.Color(0.011, 0.018, 0.052),
    horizon: new T.Color(0.028, 0.042, 0.095),
    ground: new T.Color(0.016, 0.015, 0.024),
    fog: new T.Color(0.012, 0.020, 0.048),
    fogDensity: 0.00105,
    skyTop: new T.Color(0.0018, 0.004, 0.016),
    skyMid: new T.Color(0.007, 0.014, 0.042),
    skyHoriz: new T.Color(0.028, 0.040, 0.088),
    sunGlow: new T.Color(0.20, 0.26, 0.42),
    cloudLit: new T.Color(0.042, 0.055, 0.105),
    cloudShade: new T.Color(0.006, 0.009, 0.024),
    waterDeep: new T.Color(0.003, 0.008, 0.022),
    waterShallow: new T.Color(0.008, 0.016, 0.034),
    islandTint: new T.Color(0.05, 0.06, 0.08),
    dirColor: new T.Color(0x5572ab), dirInt: 0.24,
    hemiSky: new T.Color(0x1f2f54), hemiGround: new T.Color(0x1c1512), hemiInt: 0.32,
    exposure: Math.pow(2, 0.18),
    bloomStrength: 0.56,
    bloomThreshold: 0.78,
    sunsetMix: 0.0,
    twilightMix: 0.08,
    nightMix: 1.0,
    starMix: 1.0,
    showMix: 1.0,
    sunStrength: 0.14,
    shadowStrength: 0.20,
    metaTheme: '#0a1226',
  },
];

function lerp(a, b, t) { return a + (b - a) * t; }
function easeInOut(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }

function sampleSunArc(clock, out) {
  const c = Math.max(0, Math.min(3, clock));
  const i = Math.min(2, Math.floor(c));
  const f = c - i;
  // Arc smoothly across the southern sky as day turns to sunset (0 -> 1)
  if (i === 0) {
    const a = SUN_KEYS[0], b = SUN_KEYS[1];
    const azA = Math.atan2(a.z, a.x), azB = Math.atan2(b.z, b.x);
    // Walk clockwise through south (+z) so the sun sweeps naturally across the sky
    let dAz = azB - azA;
    if (dAz < 0) dAz += Math.PI * 2;
    const az = azA + dAz * f;
    const elA = Math.asin(a.y), elB = Math.asin(b.y);
    const el = lerp(elA, elB, Math.pow(f, 0.85));
    const ce = Math.cos(el);
    return out.set(Math.cos(az) * ce, Math.sin(el), Math.sin(az) * ce).normalize();
  }
  return out.copy(SUN_KEYS[i]).lerp(SUN_KEYS[i + 1], f).normalize();
}

export function createAtmosphere() {
  const state = {
    presetId: 'day',
    clock: 0,
    fromClock: 0,
    targetClock: 0,
    progress: 1,
    duration: TRANSITION_SECONDS,
    sunDir: DAY_SUN.clone().normalize(),
    lightDir: DAY_SUN.clone().normalize(),
    moonDir: MOON_DIR.clone(),
    solar: new T.Color(),
    zenith: new T.Color(),
    horizon: new T.Color(),
    ground: new T.Color(),
    fog: new T.Color(),
    fogDensity: 0.0021,
    skyTop: new T.Color(),
    skyMid: new T.Color(),
    skyHoriz: new T.Color(),
    sunGlow: new T.Color(),
    cloudLit: new T.Color(),
    cloudShade: new T.Color(),
    waterDeep: new T.Color(),
    waterShallow: new T.Color(),
    islandTint: new T.Color(),
    dirColor: new T.Color(),
    dirInt: 2.12,
    hemiSky: new T.Color(),
    hemiGround: new T.Color(),
    hemiInt: 0.80,
    exposure: Math.pow(2, 0.24),
    bloomStrength: 0.22,
    bloomThreshold: 1.08,
    sunsetMix: 0,
    twilightMix: 0,
    nightMix: 0,
    starMix: 0,
    showMix: 0,
    sunStrength: 1,
    shadowStrength: 1,
    transitioning: false,
  };

  let lastMetaTheme = '';
  const tmpShadowSun = new T.Vector3();

  function evaluate(clock) {
    const c = Math.max(0, Math.min(3, clock));
    const i = Math.min(2, Math.floor(c));
    const f = c - i;
    const A = PALETTES[i], B = PALETTES[i + 1];

    sampleSunArc(c, state.sunDir);
    // For scene directional shading & shadows, smoothly hand over to moon direction at deep night
    const moonBlend = Math.max(0, Math.min(1, (c - 2.2) / 0.7));
    state.lightDir.copy(state.sunDir).lerp(MOON_DIR, moonBlend).normalize();
    if (state.lightDir.y < 0.06) {
      state.lightDir.y = 0.06;
      state.lightDir.normalize();
    }

    for (const key of [
      'solar', 'zenith', 'horizon', 'ground', 'fog',
      'skyTop', 'skyMid', 'skyHoriz', 'sunGlow', 'cloudLit', 'cloudShade',
      'waterDeep', 'waterShallow', 'islandTint', 'dirColor', 'hemiSky', 'hemiGround',
    ]) {
      state[key].copy(A[key]).lerp(B[key], f);
    }

    for (const key of [
      'fogDensity', 'dirInt', 'hemiInt', 'exposure', 'bloomStrength', 'bloomThreshold',
      'sunsetMix', 'twilightMix', 'nightMix', 'starMix', 'showMix', 'sunStrength', 'shadowStrength',
    ]) {
      state[key] = lerp(A[key], B[key], f);
    }

    const theme = PALETTES[Math.round(c)].metaTheme;
    if (theme !== lastMetaTheme && typeof document !== 'undefined') {
      lastMetaTheme = theme;
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.setAttribute('content', theme);
    }
  }

  evaluate(0);

  function setPreset(id, instant = false) {
    const preset = TIME_PRESETS.find(p => p.id === id) ?? TIME_PRESETS[0];
    state.presetId = preset.id;
    state.fromClock = state.clock;
    state.targetClock = preset.clock;
    if (instant || Math.abs(state.targetClock - state.fromClock) < 0.001) {
      state.clock = state.targetClock;
      state.progress = 1;
      state.transitioning = false;
      evaluate(state.clock);
    } else {
      state.progress = 0;
      state.duration = TRANSITION_SECONDS;
      state.transitioning = true;
    }
    return preset;
  }

  function cyclePreset() {
    const idx = TIME_PRESETS.findIndex(p => p.id === state.presetId);
    const next = TIME_PRESETS[(idx + 1) % TIME_PRESETS.length];
    return setPreset(next.id, false);
  }

  function update(dt) {
    if (!state.transitioning) return false;
    state.progress = Math.min(1, state.progress + dt / state.duration);
    const eased = easeInOut(state.progress);
    state.clock = lerp(state.fromClock, state.targetClock, eased);
    evaluate(state.clock);
    if (state.progress >= 1) {
      state.clock = state.targetClock;
      state.transitioning = false;
      evaluate(state.clock);
    }
    return true;
  }

  function shadowDirection() {
    // Keep shadow camera elevation high enough to avoid grazing-angle artifacts while preserving dramatic long shadows.
    tmpShadowSun.copy(state.lightDir);
    if (tmpShadowSun.y < 0.17) {
      const horiz = Math.hypot(tmpShadowSun.x, tmpShadowSun.z) || 1;
      const scale = Math.sqrt(1 - 0.17 * 0.17) / horiz;
      tmpShadowSun.set(tmpShadowSun.x * scale, 0.17, tmpShadowSun.z * scale);
    }
    return tmpShadowSun;
  }

  return {
    state,
    presets: TIME_PRESETS,
    setPreset,
    cyclePreset,
    update,
    shadowDirection,
    setClock(value) {
      state.clock = Math.max(0, Math.min(3, value));
      state.fromClock = state.targetClock = state.clock;
      state.progress = 1;
      state.transitioning = false;
      state.presetId = TIME_PRESETS[Math.round(state.clock)].id;
      evaluate(state.clock);
    },
  };
}
