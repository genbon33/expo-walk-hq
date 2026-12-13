import * as T from './three.module.min.js';
import {WATER_LEVEL} from './water-reflection.js';

// Water Plaza Photorealistic Fountain & Light Spectacle
// 4-layer GPU architecture (minimal draw calls, crisp mobile 60fps):
//  1. 61 continuous parabolic high-pressure water jet streams (37 tall main jets + 24 front dancer jets)
//     with scrolling high-speed frothy water-filament texture and crystal-white specular core
//  2. Thousands of ultra-fine sparkling water droplets & splash mist falling from each jet crest
//  3. Crisp underwater LED light beams rising from the basin around the main jets
//  4. Radial high-speed water-screen fan with delicate streaming filaments & clean night-rainbow illumination
export const FOUNTAIN_CENTER = new T.Vector3(-84, WATER_LEVEL, 252);

// Curated lighting designer palettes (each pair blends cleanly without muddy green/brown midtones)
const SHOW_THEMES = [
  {a: new T.Color(0.06, 0.42, 1.00), b: new T.Color(0.10, 0.88, 1.00)}, // Deep Sapphire -> Crystal Cyan
  {a: new T.Color(0.08, 0.78, 1.00), b: new T.Color(0.12, 0.96, 0.76)}, // Aqua -> Emerald Turquoise
  {a: new T.Color(0.32, 0.24, 1.00), b: new T.Color(0.95, 0.18, 0.68)}, // Royal Indigo -> Vivid Magenta
  {a: new T.Color(1.00, 0.62, 0.14), b: new T.Color(1.00, 0.88, 0.42)}, // Champagne Gold -> Warm Amber
  {a: new T.Color(0.10, 0.56, 1.00), b: new T.Color(0.88, 0.30, 0.92)}, // Expo Blue -> Aurora Violet
];

// Shared GLSL choreography block so continuous water streams and falling droplet sparks stay 100% locked together.
// Slow, stately, architectural choreography (96s cycle) — crisp vertical & gently arched water columns without squirming.
const CHOREOGRAPHY_GLSL = `
  void evalJet(float u, float row, float t, float showMix, out float speed, out float tiltTan, out float tiltIn){
    float actClock = mod(t, 96.0);
    float wWave   = smoothstep(0.0, 5.0, actClock)   * (1.0 - smoothstep(19.0, 24.0, actClock));
    float wArch   = smoothstep(19.0, 24.0, actClock) * (1.0 - smoothstep(39.0, 44.0, actClock));
    float wCross  = smoothstep(39.0, 44.0, actClock) * (1.0 - smoothstep(58.0, 63.0, actClock));
    float wPulse  = smoothstep(58.0, 63.0, actClock) * (1.0 - smoothstep(76.0, 81.0, actClock));
    float wClimax = smoothstep(76.0, 81.0, actClock) * (1.0 - smoothstep(91.0, 96.0, actClock));
    // Smooth wrap-around blend at 91..96s
    wWave += smoothstep(91.0, 96.0, actClock);

    float boost = mix(0.48, 1.0, showMix);
    float hWave   = 15.0 + 9.0  * (0.5 + 0.5 * sin(u * 3.2 - t * 0.42));
    float hArch   = 12.5 + 16.5 * cos(u * 1.40) * (0.94 + 0.06 * sin(t * 0.35));
    float hCross  = 16.5 + 7.5  * (0.5 + 0.5 * cos(u * 6.0 + t * 0.38));
    float hPulse  = 12.5 + 15.5 * pow(0.5 + 0.5 * sin(t * 0.48 - abs(u) * 2.8), 1.6);
    float hClimax = 21.5 + 11.0 * cos(u * 1.25) + 1.8 * sin(t * 0.45 + u * 2.4);

    speed = (hWave*wWave + hArch*wArch + hCross*wCross + hPulse*wPulse + hClimax*wClimax) * boost;
    // Tall centerpiece geyser column behind the Water Plaza frame
    speed += exp(-u * u * 26.0) * 6.5 * boost;

    // Front row (row > 0.5): calm lower framing jets drifting smoothly
    if(row > 0.5){
      speed = speed * 0.56 + 2.6 * (0.5 + 0.5 * sin(u * 4.5 + t * 0.52));
    }

    // Gentle, stately fan & cross angles that shift slowly (never whipping or wriggling)
    float oddSign = mod(floor((u + 1.0) * 18.0 + 0.5), 2.0) * 2.0 - 1.0;
    tiltTan = (0.14 * oddSign * (0.55 + 0.45 * sin(t * 0.22)) * wCross)
            + (0.13 * u * (0.65 + 0.35 * sin(t * 0.20)) * (wArch + wClimax))
            + (0.05 * sin(u * 2.2 + t * 0.30) * wWave);
    tiltIn = (row > 0.5 ? 0.10 : 0.025) + 0.015 * sin(t * 0.25 + u * 1.5);
  }
`;

export function createFountainShow(scene, touch) {
  const root = new T.Group();
  root.name = 'ウォータープラザ｜噴水と光のショー';
  scene.add(root);

  // Build 2 layered curved rows of nozzles inside the Water Plaza basin
  const nozzles = [];
  const MAIN_COUNT = 37;
  const FRONT_COUNT = 24;
  for (let i = 0; i < MAIN_COUNT; i++) {
    const u = (i / (MAIN_COUNT - 1)) * 2 - 1;
    const angle = -0.34 + u * 0.22;
    const radius = 259 + Math.cos(u * Math.PI * 0.5) * 9;
    nozzles.push({
      x: Math.sin(angle) * radius,
      z: Math.cos(angle) * radius,
      u, row: 0,
      inX: -Math.sin(angle), inZ: -Math.cos(angle),
      tanX: Math.cos(angle), tanZ: -Math.sin(angle),
      seed: Math.random(),
    });
  }
  for (let i = 0; i < FRONT_COUNT; i++) {
    const u = (i / (FRONT_COUNT - 1)) * 2 - 1;
    const angle = -0.34 + u * 0.19;
    const radius = 244 + Math.cos(u * Math.PI * 0.5) * 7;
    nozzles.push({
      x: Math.sin(angle) * radius,
      z: Math.cos(angle) * radius,
      u, row: 1,
      inX: -Math.sin(angle), inZ: -Math.cos(angle),
      tanX: Math.cos(angle), tanZ: -Math.sin(angle),
      seed: Math.random(),
    });
  }

  const uniforms = {
    uTime: {value: 0},
    uShowMix: {value: 0},
    uNightMix: {value: 0},
    uSunsetMix: {value: 0},
    uColorA: {value: SHOW_THEMES[0].a.clone()},
    uColorB: {value: SHOW_THEMES[0].b.clone()},
    uSunColor: {value: new T.Color(1.0, 0.95, 0.88)},
  };

  // === LAYER 1: 61 Continuous High-Pressure Parabolic Water Columns (1 draw call!) ===
  const SEGMENTS = touch ? 20 : 28;
  const ribbonGeo = new T.InstancedBufferGeometry();
  const rPos = [], rUv = [], rIdx = [];
  for (let s = 0; s <= SEGMENTS; s++) {
    const v = s / SEGMENTS; // 0 = nozzle base -> 1 = falling splash end
    rPos.push(-0.5, v, 0,  0.5, v, 0);
    rUv.push(0, v,  1, v);
    if (s < SEGMENTS) {
      const b = s * 2;
      rIdx.push(b, b + 1, b + 2,  b + 1, b + 3, b + 2);
    }
  }
  ribbonGeo.setIndex(rIdx);
  ribbonGeo.setAttribute('position', new T.Float32BufferAttribute(rPos, 3));
  ribbonGeo.setAttribute('uv', new T.Float32BufferAttribute(rUv, 2));
  ribbonGeo.instanceCount = nozzles.length;

  const nPos = new Float32Array(nozzles.length * 3);
  const nAxes = new Float32Array(nozzles.length * 4);
  const nMeta = new Float32Array(nozzles.length * 4); // (u, row, seed, 0)
  nozzles.forEach((nz, i) => {
    nPos.set([nz.x, WATER_LEVEL + 0.04, nz.z], i * 3);
    nAxes.set([nz.tanX, nz.tanZ, nz.inX, nz.inZ], i * 4);
    nMeta.set([nz.u, nz.row, nz.seed, 0], i * 4);
  });
  ribbonGeo.setAttribute('aNozzlePos', new T.InstancedBufferAttribute(nPos, 3));
  ribbonGeo.setAttribute('aNozzleAxes', new T.InstancedBufferAttribute(nAxes, 4));
  ribbonGeo.setAttribute('aMeta', new T.InstancedBufferAttribute(nMeta, 4));

  const streamMat = new T.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: T.AdditiveBlending,
    toneMapped: false,
    side: T.DoubleSide,
    vertexShader: `
      attribute vec3 aNozzlePos;
      attribute vec4 aNozzleAxes;
      attribute vec4 aMeta;
      uniform float uTime, uShowMix, uNightMix, uSunsetMix;
      uniform vec3 uColorA, uColorB, uSunColor;
      varying vec2 vUv;
      varying vec3 vTint, vWhite;
      varying float vSeed, vCrest, vHeightNorm;
      ${CHOREOGRAPHY_GLSL}

      void main(){
        float u = aMeta.x;
        float row = aMeta.y;
        vSeed = aMeta.z;
        float frac = position.y; // 0 .. 1 along the full jet arc

        float speed, tiltTan, tiltIn;
        evalJet(u, row, uTime, uShowMix, speed, tiltTan, tiltIn);

        float grav = 14.8;
        // Total airborne time until the jet drops back to water level
        float totalTime = (2.0 * speed) / grav;
        float age = frac * totalTime;

        vec3 tanDir = vec3(aNozzleAxes.x, 0.0, aNozzleAxes.y);
        vec3 inDir = vec3(aNozzleAxes.z, 0.0, aNozzleAxes.w);
        vec3 v0 = vec3(0.0, speed, 0.0) + tanDir * (speed * tiltTan) + inDir * (speed * tiltIn);

        vec3 p = aNozzlePos + v0 * age + vec3(0.0, -0.5 * grav * age * age, 0.0);
        vec3 vel = v0 + vec3(0.0, -grav * age, 0.0);
        // Gentle uniform bay breeze drift at the top of the arc (pure parabola — no S-curve wriggling!)
        float breeze = sin(uTime * 0.18) * 0.12 * frac * frac;
        p += tanDir * breeze;

        vec3 toCam = normalize(cameraPosition - p);
        vec3 tangent = normalize(vel + vec3(0.0, 0.001, 0.0));
        vec3 side = cross(tangent, toCam);
        float sLen = length(side);
        side = sLen > 0.001 ? (side / sLen) : vec3(1.0, 0.0, 0.0);

        // Razor-tight high-pressure jet at the nozzle (0.14m), gently fanning into aerated spray at crest & descent
        float baseW = row > 0.5 ? 0.13 : 0.19;
        float crestFan = smoothstep(0.18, 0.62, frac) * (row > 0.5 ? 0.42 : 0.64);
        float dist = length(cameraPosition - p);
        float minPxWidth = dist * 0.0022;
        float width = max(minPxWidth, baseW + crestFan);

        vec3 worldPos = p + side * (position.x * width * 2.0);
        vUv = uv;
        vCrest = frac;
        vHeightNorm = clamp(p.y / 24.0, 0.0, 1.0);

        // Crisp illuminated water palette: pure sparkling white core + clean LED tint
        float blend = clamp(0.5 + 0.5 * sin(u * 2.0 + uTime * 0.18), 0.0, 1.0);
        vec3 led = mix(uColorA, uColorB, blend);
        vec3 dayWater = mix(vec3(0.84, 0.92, 0.98), uSunColor * 1.12, uSunsetMix * 0.85);
        vTint = mix(dayWater, led, uNightMix * 0.86 + uShowMix * 0.22);
        vWhite = mix(dayWater, vec3(0.95, 0.98, 1.0), 0.72);
        gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
      }`,
    fragmentShader: `
      uniform float uTime, uShowMix, uNightMix;
      varying vec2 vUv;
      varying vec3 vTint, vWhite;
      varying float vSeed, vCrest, vHeightNorm;

      float hash21(vec2 p){
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }
      float vnoise(vec2 p){
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
          mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }

      void main(){
        float across = abs(vUv.x - 0.5) * 2.0; // 0 at center core, 1 at outer spray edge
        // High-speed rushing water filaments flowing upward along the column
        float flow = vUv.y * 15.0 - uTime * 5.2 + vSeed * 23.0;
        float n1 = vnoise(vec2(vUv.x * 5.5 + vSeed * 11.0, flow));
        float n2 = vnoise(vec2(vUv.x * 13.0 - vSeed * 7.0, flow * 1.85));
        float streak = 0.52 + 0.48 * (n1 * 0.65 + n2 * 0.35);

        // Tight pressurized high-velocity column while RISING (0..0.50),
        // then dissolve the hard tube at the apex so gravity breaks it into sparkling falling spray!
        float riseCore = 1.0 - smoothstep(0.44, 0.64, vCrest);
        float coreSharp = mix(11.5, 3.6, smoothstep(0.12, 0.58, vCrest));
        float core = exp(-across * across * coreSharp) * (0.22 + 0.78 * riseCore);
        float sprayCurtain = exp(-across * across * 1.9) * (0.24 + 0.62 * streak) * smoothstep(0.32, 0.58, vCrest);

        // Strongest luminance near underwater LEDs at base & foaming crest; gracefully fades into falling mist
        float baseGlow = exp(-vCrest * 4.0) * (0.65 + 0.95 * uNightMix);
        float arcFade = smoothstep(0.0, 0.025, vCrest) * (1.0 - smoothstep(0.58, 0.94, vCrest));
        float breakup = mix(1.0, smoothstep(0.24, 0.78, n2 + 0.22), smoothstep(0.40, 0.78, vCrest));

        // Crisp crystal-white pressurized core + vivid LED illumination on surrounding froth & mist
        vec3 col = mix(vTint * 1.32, vWhite * 1.36, clamp(core * 0.58 + baseGlow * 0.20, 0.0, 0.76));
        float power = (core * (0.90 + 0.55 * streak) + sprayCurtain * 0.45 + baseGlow * core * 0.60)
                    * arcFade * breakup * mix(0.48, 0.94, uShowMix);

        if(power < 0.008) discard;
        gl_FragColor = vec4(col * power, 1.0);
      }`
  });

  const streamMesh = new T.Mesh(ribbonGeo, streamMat);
  streamMesh.frustumCulled = false;
  streamMesh.renderOrder = 12;
  root.add(streamMesh);

  // === LAYER 2: Ultra-Fine Sparkling Water Droplets & Splash Crown (thousands of crisp glints!) ===
  const DROPS_PER_NOZZLE = touch ? 58 : 104;
  const TOTAL_DROPS = nozzles.length * DROPS_PER_NOZZLE;
  const dropQuad = new T.PlaneGeometry(1, 1);
  const dropGeo = new T.InstancedBufferGeometry();
  dropGeo.index = dropQuad.index;
  dropGeo.attributes.position = dropQuad.attributes.position;
  dropGeo.attributes.uv = dropQuad.attributes.uv;
  dropGeo.instanceCount = TOTAL_DROPS;

  const dPos = new Float32Array(TOTAL_DROPS * 3);
  const dAxes = new Float32Array(TOTAL_DROPS * 4);
  const dMeta = new Float32Array(TOTAL_DROPS * 4);   // (u, row, phase, spreadAngle)
  const dRand = new Float32Array(TOTAL_DROPS * 3);   // (radialSpread, speedJitter, sizeSeed)
  let ptr = 0;
  for (let n = 0; n < nozzles.length; n++) {
    const nz = nozzles[n];
    for (let d = 0; d < DROPS_PER_NOZZLE; d++) {
      dPos.set([nz.x, WATER_LEVEL + 0.06, nz.z], ptr * 3);
      dAxes.set([nz.tanX, nz.tanZ, nz.inX, nz.inZ], ptr * 4);
      dMeta.set([nz.u, nz.row, (d + Math.random()) / DROPS_PER_NOZZLE, Math.random() * Math.PI * 2], ptr * 4);
      dRand.set([0.35 + Math.random() * 1.45, 0.88 + Math.random() * 0.22, Math.random()], ptr * 3);
      ptr++;
    }
  }
  dropGeo.setAttribute('aNozzlePos', new T.InstancedBufferAttribute(dPos, 3));
  dropGeo.setAttribute('aNozzleAxes', new T.InstancedBufferAttribute(dAxes, 4));
  dropGeo.setAttribute('aMeta', new T.InstancedBufferAttribute(dMeta, 4));
  dropGeo.setAttribute('aRand', new T.InstancedBufferAttribute(dRand, 3));

  const dropMat = new T.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: T.AdditiveBlending,
    toneMapped: false,
    side: T.DoubleSide,
    vertexShader: `
      attribute vec3 aNozzlePos, aRand;
      attribute vec4 aNozzleAxes, aMeta;
      uniform float uTime, uShowMix, uNightMix, uSunsetMix;
      uniform vec3 uColorA, uColorB, uSunColor;
      varying vec2 vUv;
      varying vec3 vCol;
      varying float vAlpha, vIsSplash;
      ${CHOREOGRAPHY_GLSL}

      void main(){
        float u = aMeta.x;
        float row = aMeta.y;
        float phase = fract(aMeta.z + uTime * (0.42 + 0.14 * aRand.z));
        float ang = aMeta.w;

        float speed, tiltTan, tiltIn;
        evalJet(u, row, uTime, uShowMix, speed, tiltTan, tiltIn);

        float grav = 14.8;
        float totalTime = (2.0 * speed) / grav;
        // 15% of particles form crisp white splash-crown droplets erupting right at the water surface
        bool splash = aRand.z > 0.85;
        vIsSplash = splash ? 1.0 : 0.0;

        vec3 tanDir = vec3(aNozzleAxes.x, 0.0, aNozzleAxes.y);
        vec3 inDir = vec3(aNozzleAxes.z, 0.0, aNozzleAxes.w);
        vec3 p, vel;
        float fade;

        if(splash){
          float spAge = phase * 0.72;
          float spSpd = 2.6 + aRand.x * 2.8;
          vec3 radial = vec3(cos(ang) * spSpd * 0.65, spSpd, sin(ang) * spSpd * 0.65);
          p = aNozzlePos + radial * spAge + vec3(0.0, -0.5 * 12.0 * spAge * spAge, 0.0);
          vel = radial + vec3(0.0, -12.0 * spAge, 0.0);
          fade = smoothstep(0.0, 0.08, phase) * (1.0 - smoothstep(0.62, 1.0, phase));
        } else {
          float age = phase * totalTime * 1.06;
          float spd = speed * aRand.y;
          vec3 spray = vec3(cos(ang), 0.0, sin(ang)) * (aRand.x * 1.35);
          vec3 v0 = vec3(0.0, spd, 0.0) + tanDir * (spd * tiltTan) + inDir * (spd * tiltIn) + spray;
          p = aNozzlePos + v0 * age + vec3(0.0, -0.5 * grav * age * age, 0.0);
          vel = v0 + vec3(0.0, -grav * age, 0.0);
          fade = smoothstep(0.04, 0.16, phase) * (1.0 - smoothstep(0.82, 1.0, phase));
        }

        if(p.y < aNozzlePos.y - 0.12){
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          vAlpha = 0.0;
          return;
        }

        vec3 toCam = normalize(cameraPosition - p);
        float dist = length(cameraPosition - p);
        vec3 dir = normalize(vel + vec3(0.0, 0.001, 0.0));
        vec3 side = cross(dir, toCam);
        float sLen = length(side);
        side = sLen > 0.001 ? (side / sLen) : vec3(1.0, 0.0, 0.0);

        // Crisp, tiny glistening water droplets & streaks (never fat blurry cotton balls!)
        float w = max(dist * 0.0014, splash ? 0.075 : (0.045 + 0.065 * aRand.z));
        float len = splash ? (0.18 + 0.03 * length(vel)) : (0.28 + 0.055 * length(vel));
        vec3 worldPos = p + side * (position.x * w * 2.0) + dir * (position.y * len);

        float blend = clamp(0.5 + 0.5 * sin(u * 2.0 + uTime * 0.18), 0.0, 1.0);
        vec3 led = mix(uColorA, uColorB, blend);
        vec3 dayWater = mix(vec3(0.88, 0.95, 1.0), uSunColor * 1.2, uSunsetMix * 0.85);
        // Specular sparkle glint on individual droplets
        float glint = 0.72 + 0.65 * pow(0.5 + 0.5 * sin(uTime * 16.0 + ang * 7.0 + u * 29.0), 4.0);
        vec3 baseCol = mix(dayWater, mix(led, vec3(0.96, 0.99, 1.0), 0.56), uNightMix * 0.88 + uShowMix * 0.20);
        vCol = baseCol * glint * (splash ? 1.25 : 1.05);
        vAlpha = fade * mix(0.45, 0.82, uShowMix);
        vUv = uv;
        gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
      }`,
    fragmentShader: `
      varying vec2 vUv;
      varying vec3 vCol;
      varying float vAlpha, vIsSplash;
      void main(){
        if(vAlpha < 0.01) discard;
        vec2 c = (vUv - 0.5) * 2.0;
        float r2 = dot(c, c);
        if(r2 > 1.0) discard;
        // Sharp glistening droplet highlight
        float drop = exp(-r2 * (vIsSplash > 0.5 ? 5.5 : 7.5));
        gl_FragColor = vec4(vCol * drop * vAlpha, 1.0);
      }`
  });

  const dropMesh = new T.Mesh(dropGeo, dropMat);
  dropMesh.frustumCulled = false;
  dropMesh.renderOrder = 13;
  root.add(dropMesh);

  // === LAYER 3: Subtle Underwater Spotlights (rising light cones around the main jets at night) ===
  const beamQuad = new T.PlaneGeometry(1, 1);
  beamQuad.translate(0, 0.5, 0);
  const beamGeo = new T.InstancedBufferGeometry();
  beamGeo.index = beamQuad.index;
  beamGeo.attributes.position = beamQuad.attributes.position;
  beamGeo.attributes.uv = beamQuad.attributes.uv;
  beamGeo.instanceCount = MAIN_COUNT;

  const bPos = new Float32Array(MAIN_COUNT * 3);
  const bU = new Float32Array(MAIN_COUNT);
  for (let i = 0; i < MAIN_COUNT; i++) {
    bPos.set([nozzles[i].x, WATER_LEVEL + 0.06, nozzles[i].z], i * 3);
    bU[i] = nozzles[i].u;
  }
  beamGeo.setAttribute('aPos', new T.InstancedBufferAttribute(bPos, 3));
  beamGeo.setAttribute('aU', new T.InstancedBufferAttribute(bU, 1));

  const beamMat = new T.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: T.AdditiveBlending,
    toneMapped: false,
    side: T.DoubleSide,
    vertexShader: `
      attribute vec3 aPos;
      attribute float aU;
      uniform float uTime, uShowMix, uNightMix;
      uniform vec3 uColorA, uColorB;
      varying vec2 vUv;
      varying vec3 vCol;
      varying float vVis;
      void main(){
        vVis = uShowMix * uNightMix;
        if(vVis < 0.02){
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          return;
        }
        vec3 toCam = normalize(vec3(cameraPosition.x - aPos.x, 0.0, cameraPosition.z - aPos.z));
        vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), toCam));
        float h = 11.5 + 2.2 * sin(uTime * 0.38 + aU * 2.8);
        float w = mix(0.65, 2.5, uv.y);
        vec3 worldPos = aPos + right * (position.x * w) + vec3(0.0, position.y * h, 0.0);
        float blend = clamp(0.5 + 0.5 * sin(aU * 2.0 + uTime * 0.18), 0.0, 1.0);
        vCol = mix(uColorA, uColorB, blend);
        vUv = uv;
        gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
      }`,
    fragmentShader: `
      varying vec2 vUv;
      varying vec3 vCol;
      varying float vVis;
      void main(){
        if(vVis < 0.02) discard;
        float across = abs(vUv.x - 0.5) * 2.0;
        float cone = exp(-across * across * 4.5);
        float falloff = pow(max(0.0, 1.0 - vUv.y), 2.1) * smoothstep(0.0, 0.08, vUv.y);
        gl_FragColor = vec4(vCol * cone * falloff * vVis * 0.24, 1.0);
      }`
  });
  const beamMesh = new T.Mesh(beamGeo, beamMat);
  beamMesh.frustumCulled = false;
  beamMesh.renderOrder = 10;
  root.add(beamMesh);

  // === LAYER 4: Radial Filament Water-Screen Fan (crisp streaming fan behind the plaza frame) ===
  const screenGeo = new T.PlaneGeometry(58, 20, 1, 1);
  screenGeo.translate(0, 10, 0);
  const screenMat = new T.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: T.AdditiveBlending,
    toneMapped: false,
    side: T.DoubleSide,
    vertexShader: `
      varying vec2 vUv;
      void main(){
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform float uTime, uShowMix, uNightMix;
      uniform vec3 uColorA, uColorB;
      varying vec2 vUv;
      float hash(float n){return fract(sin(n)*43758.5453);}
      void main(){
        float vis = uShowMix * (0.18 + 0.82 * uNightMix);
        if(vis < 0.02) discard;
        vec2 p = vec2((vUv.x - 0.5) * 2.0, vUv.y);
        float r = length(p);
        float fanMask = (1.0 - smoothstep(0.78, 0.99, r)) * smoothstep(0.0, 0.12, vUv.y);
        float angle = atan(p.y, p.x);
        // Fine radial high-speed water spray streaks fanning out from center nozzle
        float rayId = floor(angle * 46.0);
        float rayFrac = fract(angle * 46.0) - 0.5;
        float filaments = exp(-rayFrac * rayFrac * 18.0) * (0.45 + 0.55 * sin(r * 34.0 - uTime * 6.5 + hash(rayId) * 6.28));
        float outerRim = exp(-pow((r - 0.84) * 16.0, 2.0)) * 0.45;
        // Clean night-rainbow aurora illumination across the water mist screen
        vec3 aurora = mix(uColorA, uColorB, 0.5 + 0.5 * sin(angle * 2.0 + uTime * 0.22));
        vec3 col = mix(aurora, vec3(0.92, 0.98, 1.0), 0.36);
        float intensity = fanMask * (0.06 + 0.34 * filaments + outerRim) * vis;
        gl_FragColor = vec4(col * intensity, 1.0);
      }`
  });
  const screenMesh = new T.Mesh(screenGeo, screenMat);
  screenMesh.position.set(FOUNTAIN_CENTER.x, WATER_LEVEL + 0.06, FOUNTAIN_CENTER.z + 6);
  screenMesh.rotation.y = -0.34;
  screenMesh.renderOrder = 11;
  root.add(screenMesh);

  // Underwater illuminated ripple pool at base of the nozzles
  const poolGeo = new T.PlaneGeometry(134, 38);
  poolGeo.rotateX(-Math.PI / 2);
  const poolMat = new T.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: T.AdditiveBlending,
    toneMapped: false,
    vertexShader: `
      varying vec2 vUv;
      void main(){
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform float uTime, uShowMix, uNightMix;
      uniform vec3 uColorA, uColorB;
      varying vec2 vUv;
      void main(){
        float vis = uShowMix * (0.18 + 0.82 * uNightMix);
        if(vis < 0.01) discard;
        vec2 c = (vUv - 0.5) * 2.0;
        float glow = exp(-dot(c * vec2(1.05, 1.6), c * vec2(1.05, 1.6)) * 3.0);
        float rings = 0.55 + 0.45 * sin(length(c * vec2(5.5, 2.2)) * 9.0 - uTime * 2.1);
        float spots = 0.65 + 0.35 * sin(vUv.x * 37.0 * 3.14159);
        vec3 col = mix(uColorA, uColorB, vUv.x);
        gl_FragColor = vec4(col * glow * rings * spots * vis * 0.58, 1.0);
      }`
  });
  const poolMesh = new T.Mesh(poolGeo, poolMat);
  poolMesh.position.set(FOUNTAIN_CENTER.x, WATER_LEVEL + 0.09, FOUNTAIN_CENTER.z);
  poolMesh.rotation.y = -0.34;
  poolMesh.renderOrder = 9;
  root.add(poolMesh);

  const state = {
    color: SHOW_THEMES[0].a.clone(),
    power: 0,
    center: FOUNTAIN_CENTER,
  };

  function update(time, atm) {
    uniforms.uTime.value = time;
    uniforms.uShowMix.value = atm.showMix;
    uniforms.uNightMix.value = atm.nightMix;
    uniforms.uSunsetMix.value = atm.sunsetMix;
    uniforms.uSunColor.value.copy(atm.sunGlow);

    // Smoothly transition between curated clean show lighting themes every ~20 seconds
    const phase = (time / 20.0) % SHOW_THEMES.length;
    const i0 = Math.floor(phase);
    const i1 = (i0 + 1) % SHOW_THEMES.length;
    const f = phase - i0;
    const smooth = f * f * (3 - 2 * f);
    uniforms.uColorA.value.copy(SHOW_THEMES[i0].a).lerp(SHOW_THEMES[i1].a, smooth);
    uniforms.uColorB.value.copy(SHOW_THEMES[i0].b).lerp(SHOW_THEMES[i1].b, smooth);

    const actClock = time % 96.0;
    const climaxBoost = actClock > 76.0 ? 1.30 : 0.90 + 0.14 * Math.sin(time * 0.45);
    state.color.copy(uniforms.uColorA.value).lerp(uniforms.uColorB.value, 0.5);
    state.power = atm.showMix * climaxBoost;
  }

  return {
    root,
    state,
    update,
    dispose() {
      ribbonGeo.dispose(); streamMat.dispose();
      dropQuad.dispose(); dropGeo.dispose(); dropMat.dispose();
      beamQuad.dispose(); beamGeo.dispose(); beamMat.dispose();
      screenGeo.dispose(); screenMat.dispose();
      poolGeo.dispose(); poolMat.dispose();
    },
  };
}
