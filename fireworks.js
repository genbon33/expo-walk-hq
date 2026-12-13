import * as T from './three.module.min.js';

// Grand Osaka Bay Fireworks system with instanced luminous trails, multi-layered shells
// (Expo tricolor chrysanthemum, golden kamuro willow, vibrant peony, ring, senrin & starmine finale),
// core explosion flashes, dynamic scene illumination & sound event callbacks.

// 5 offshore barges south / southwest of the Grand Ring over Connected Sea & Osaka Bay
// Renderer coords: (x = E, y = Up, z = -N)
const LAUNCH_SITES = [
  new T.Vector3(-205, 0.8, 455),
  new T.Vector3(-130, 0.8, 472),
  new T.Vector3( -62, 0.8, 482),
  new T.Vector3(  14, 0.8, 472),
  new T.Vector3(  88, 0.8, 448),
];

const PALETTES = [
  // 0: Expo Tricolor (crimson red / crisp white / deep expo blue)
  [new T.Color(1.0, 0.14, 0.22), new T.Color(0.98, 0.98, 1.0), new T.Color(0.14, 0.48, 1.0)],
  // 1: Golden Kamuro (rich warm gold -> amber ember)
  [new T.Color(1.0, 0.84, 0.36), new T.Color(1.0, 0.62, 0.18), new T.Color(1.0, 0.94, 0.72)],
  // 2: Sunset Rose & Gold
  [new T.Color(1.0, 0.24, 0.56), new T.Color(1.0, 0.78, 0.26), new T.Color(1.0, 0.45, 0.18)],
  // 3: Aqua Emerald & Violet
  [new T.Color(0.12, 0.98, 0.82), new T.Color(0.58, 0.34, 1.0), new T.Color(0.24, 0.76, 1.0)],
  // 4: Royal Gold & Crimson
  [new T.Color(1.0, 0.86, 0.38), new T.Color(1.0, 0.16, 0.14), new T.Color(1.0, 0.52, 0.14)],
  // 5: Silver Glitter & Cyan
  [new T.Color(0.86, 0.95, 1.0), new T.Color(0.16, 0.82, 1.0), new T.Color(0.98, 0.86, 0.48)],
];

export function createFireworks(scene, touch) {
  const MAX_SPARKS = touch ? 3600 : 6200;
  const MAX_FLASHES = 28;
  const root = new T.Group();
  root.name = '大阪湾・万博花火大会';
  scene.add(root);

  // --- 1. Instanced luminous trail ribbons (each spark renders a camera-aligned glowing streak!) ---
  const baseQuad = new T.PlaneGeometry(1, 1);
  const sparkGeo = new T.InstancedBufferGeometry();
  sparkGeo.index = baseQuad.index;
  sparkGeo.attributes.position = baseQuad.attributes.position;
  sparkGeo.attributes.uv = baseQuad.attributes.uv;
  sparkGeo.instanceCount = MAX_SPARKS;

  const aOrigin = new Float32Array(MAX_SPARKS * 3);
  const aVel = new Float32Array(MAX_SPARKS * 3);
  const aColorA = new Float32Array(MAX_SPARKS * 3);
  const aColorB = new Float32Array(MAX_SPARKS * 3);
  // aTiming: (birthTime, life, drag, gravity)
  const aTiming = new Float32Array(MAX_SPARKS * 4);
  // aStyle: (size, trailSec, strobeFreq, brightness)
  const aStyle = new Float32Array(MAX_SPARKS * 4);
  // Initialize all as expired
  for (let i = 0; i < MAX_SPARKS; i++) aTiming[i * 4] = -999;

  const attrOrigin = new T.InstancedBufferAttribute(aOrigin, 3);
  const attrVel = new T.InstancedBufferAttribute(aVel, 3);
  const attrColorA = new T.InstancedBufferAttribute(aColorA, 3);
  const attrColorB = new T.InstancedBufferAttribute(aColorB, 3);
  const attrTiming = new T.InstancedBufferAttribute(aTiming, 4);
  const attrStyle = new T.InstancedBufferAttribute(aStyle, 4);
  for (const attr of [attrOrigin, attrVel, attrColorA, attrColorB, attrTiming, attrStyle]) {
    attr.setUsage(T.DynamicDrawUsage);
  }

  sparkGeo.setAttribute('aOrigin', attrOrigin);
  sparkGeo.setAttribute('aVel', attrVel);
  sparkGeo.setAttribute('aColorA', attrColorA);
  sparkGeo.setAttribute('aColorB', attrColorB);
  sparkGeo.setAttribute('aTiming', attrTiming);
  sparkGeo.setAttribute('aStyle', attrStyle);

  const sparkUniforms = {
    uTime: {value: 0},
    uAlpha: {value: 1},
  };

  const sparkMat = new T.ShaderMaterial({
    uniforms: sparkUniforms,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: T.AdditiveBlending,
    toneMapped: false,
    side: T.DoubleSide,
    vertexShader: `
      attribute vec3 aOrigin, aVel, aColorA, aColorB;
      attribute vec4 aTiming, aStyle;
      uniform float uTime, uAlpha;
      varying vec2 vUv;
      varying vec3 vColor;
      varying float vFade;

      vec3 evalPos(vec3 o, vec3 v, float t, float drag, float g){
        float k = max(drag, 0.001);
        float d = (1.0 - exp(-k * t)) / k;
        return o + v * d + vec3(0.0, -0.5 * g * t * t, 0.0);
      }

      void main(){
        float age = uTime - aTiming.x;
        float life = aTiming.y;
        if(age < 0.0 || age > life || uAlpha < 0.005){
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          vFade = 0.0;
          return;
        }
        float norm = age / max(life, 0.001);
        float drag = aTiming.z;
        float grav = aTiming.w;
        float trailSec = aStyle.y * (0.45 + 0.55 * smoothstep(0.0, 0.16, norm));

        vec3 head = evalPos(aOrigin, aVel, age, drag, grav);
        vec3 tail = evalPos(aOrigin, aVel, max(0.0, age - trailSec), drag, grav);

        vec3 delta = head - tail;
        float len = length(delta);
        vec3 toCam = normalize(cameraPosition - head);
        float dist = length(cameraPosition - head);
        // Minimum apparent angular size so distant shells stay vivid on phone screens
        float width = max(aStyle.x, dist * 0.0036) * (1.0 - 0.52 * norm);

        vec3 dir = len > 0.05 ? (delta / len) : vec3(0.0, 1.0, 0.0);
        vec3 side = cross(dir, toCam);
        float sLen = length(side);
        side = sLen > 0.001 ? (side / sLen) : vec3(1.0, 0.0, 0.0);

        // Stretch quad smoothly from tail (uv.y=0) to head (uv.y=1), plus round head cap
        vec3 baseTail = tail - dir * (width * 0.45);
        vec3 baseHead = head + dir * (width * 0.65);
        vec3 worldPos = mix(baseTail, baseHead, uv.y) + side * (position.x * width * 2.0);

        // Color transition along lifetime (e.g. bright core -> secondary color / golden ember)
        vec3 col = mix(aColorA, aColorB, smoothstep(0.22, 0.85, norm));
        // Sparkling glitter / strobe near the tail of life
        float strobe = 1.0;
        if(aStyle.z > 0.5){
          float shimmer = 0.5 + 0.5 * sin(uTime * aStyle.z + aOrigin.x * 1.7 + aVel.y * 3.1);
          strobe = mix(1.0, 0.18 + 1.45 * pow(shimmer, 3.0), smoothstep(0.32, 0.72, norm));
        }
        float fadeIn = smoothstep(0.0, 0.04, norm);
        float fadeOut = pow(max(0.0, 1.0 - norm), 1.45);
        vFade = fadeIn * fadeOut * strobe * aStyle.w * uAlpha;
        vColor = col;
        vUv = uv;
        gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
      }`,
    fragmentShader: `
      varying vec2 vUv;
      varying vec3 vColor;
      varying float vFade;
      void main(){
        if(vFade < 0.004) discard;
        // Soft luminous streak: deeply saturated firework hues with crisp sparkling head
        float across = abs(vUv.x - 0.5) * 2.0;
        float core = exp(-across * across * 7.8);
        float along = pow(clamp(vUv.y, 0.0, 1.0), 1.65);
        float headOrb = exp(-dot((vUv - vec2(0.5, 0.90)) * vec2(2.9, 6.8), (vUv - vec2(0.5, 0.90)) * vec2(2.9, 6.8)));
        float intensity = (core * (0.14 + 0.86 * along) + headOrb * 0.92) * vFade * 0.72;
        vec3 vivid = pow(max(vColor, vec3(0.0)), vec3(1.18)) * 1.25;
        vec3 col = mix(vivid, vec3(1.0, 0.97, 0.88), clamp(headOrb * 0.26, 0.0, 0.28));
        gl_FragColor = vec4(col * intensity, 1.0);
      }`
  });

  const sparkMesh = new T.Mesh(sparkGeo, sparkMat);
  sparkMesh.frustumCulled = false;
  sparkMesh.renderOrder = 15;
  root.add(sparkMesh);

  // --- 2. Core explosion flash + soft illuminated smoke halo billboards ---
  const flashGeo = new T.InstancedBufferGeometry();
  flashGeo.index = baseQuad.index;
  flashGeo.attributes.position = baseQuad.attributes.position;
  flashGeo.attributes.uv = baseQuad.attributes.uv;
  flashGeo.instanceCount = MAX_FLASHES;

  const fPos = new Float32Array(MAX_FLASHES * 3);
  const fCol = new Float32Array(MAX_FLASHES * 3);
  const fMeta = new Float32Array(MAX_FLASHES * 4); // (birth, duration, radius, power)
  for (let i = 0; i < MAX_FLASHES; i++) fMeta[i * 4] = -999;

  const attrFPos = new T.InstancedBufferAttribute(fPos, 3).setUsage(T.DynamicDrawUsage);
  const attrFCol = new T.InstancedBufferAttribute(fCol, 3).setUsage(T.DynamicDrawUsage);
  const attrFMeta = new T.InstancedBufferAttribute(fMeta, 4).setUsage(T.DynamicDrawUsage);
  flashGeo.setAttribute('aPos', attrFPos);
  flashGeo.setAttribute('aCol', attrFCol);
  flashGeo.setAttribute('aMeta', attrFMeta);

  const flashMat = new T.ShaderMaterial({
    uniforms: sparkUniforms,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: T.AdditiveBlending,
    toneMapped: false,
    side: T.DoubleSide,
    vertexShader: `
      attribute vec3 aPos, aCol;
      attribute vec4 aMeta;
      uniform float uTime, uAlpha;
      varying vec2 vUv;
      varying vec3 vCol;
      varying float vPower, vNorm;
      void main(){
        float age = uTime - aMeta.x;
        float dur = aMeta.y;
        if(age < 0.0 || age > dur || uAlpha < 0.005){
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          vPower = 0.0;
          return;
        }
        float norm = age / max(dur, 0.001);
        float radius = aMeta.z * (0.28 + 0.95 * sqrt(norm));
        vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        vec3 worldPos = aPos + (right * position.x + up * position.y) * radius * 2.0;
        vUv = uv;
        vCol = aCol;
        vNorm = norm;
        vPower = aMeta.w * pow(max(0.0, 1.0 - norm), 2.1) * uAlpha;
        gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
      }`,
    fragmentShader: `
      varying vec2 vUv;
      varying vec3 vCol;
      varying float vPower, vNorm;
      void main(){
        if(vPower < 0.004) discard;
        vec2 c = (vUv - 0.5) * 2.0;
        float r2 = dot(c, c);
        if(r2 > 1.0) discard;
        float flash = exp(-r2 * 10.5) * (1.0 - smoothstep(0.0, 0.24, vNorm));
        float halo = exp(-r2 * 3.8) * 0.22;
        vec3 col = mix(vCol, vec3(1.0, 0.95, 0.84), clamp(flash * 0.45, 0.0, 0.48));
        gl_FragColor = vec4(col * (flash * 1.15 + halo) * vPower, 1.0);
      }`
  });

  const flashMesh = new T.Mesh(flashGeo, flashMat);
  flashMesh.frustumCulled = false;
  flashMesh.renderOrder = 14;
  root.add(flashMesh);

  let sparkCursor = 0;
  let flashCursor = 0;
  let dirtySparks = false;
  let dirtyFlashes = false;

  function emitSpark(ox, oy, oz, vx, vy, vz, cA, cB, birth, life, drag, grav, size, trail, strobe, bright) {
    const i = sparkCursor;
    sparkCursor = (sparkCursor + 1) % MAX_SPARKS;
    const i3 = i * 3, i4 = i * 4;
    aOrigin[i3] = ox; aOrigin[i3 + 1] = oy; aOrigin[i3 + 2] = oz;
    aVel[i3] = vx; aVel[i3 + 1] = vy; aVel[i3 + 2] = vz;
    aColorA[i3] = cA.r; aColorA[i3 + 1] = cA.g; aColorA[i3 + 2] = cA.b;
    aColorB[i3] = cB.r; aColorB[i3 + 1] = cB.g; aColorB[i3 + 2] = cB.b;
    aTiming[i4] = birth; aTiming[i4 + 1] = life; aTiming[i4 + 2] = drag; aTiming[i4 + 3] = grav;
    aStyle[i4] = size; aStyle[i4 + 1] = trail; aStyle[i4 + 2] = strobe; aStyle[i4 + 3] = bright;
    dirtySparks = true;
  }

  function emitFlash(pos, color, birth, duration, radius, power) {
    const i = flashCursor;
    flashCursor = (flashCursor + 1) % MAX_FLASHES;
    const i3 = i * 3, i4 = i * 4;
    fPos[i3] = pos.x; fPos[i3 + 1] = pos.y; fPos[i3 + 2] = pos.z;
    fCol[i3] = color.r; fCol[i3 + 1] = color.g; fCol[i3 + 2] = color.b;
    fMeta[i4] = birth; fMeta[i4 + 1] = duration; fMeta[i4 + 2] = radius; fMeta[i4 + 3] = power;
    dirtyFlashes = true;
  }

  // Active light flashes exported to venue / sky / ocean shaders (max 4 strongest)
  const activeLights = [];
  const exportedFlashes = Array.from({length: 4}, () => ({
    pos: new T.Vector3(), color: new T.Vector3(), intensity: 0,
  }));

  // Pending shells rising before detonation
  const rockets = [];
  let simTime = 0;
  let nextAutoAt = 0.8;
  let finaleRemaining = 0;
  let nextFinaleAt = 0;
  let showPhase = 0;
  const listeners = {launch: null, burst: null};

  function rand(a, b) { return a + Math.random() * (b - a); }

  function launchShell({siteIdx, style, paletteIdx, scale = 1.0, delay = 0} = {}) {
    const idx = siteIdx ?? Math.floor(Math.random() * LAUNCH_SITES.length);
    const base = LAUNCH_SITES[idx];
    const start = new T.Vector3(base.x + rand(-18, 18), base.y, base.z + rand(-16, 16));
    const apexY = rand(98, 178) * (0.88 + 0.16 * scale);
    const flight = rand(1.35, 1.95);
    const grav = 16.5;
    const vy = (apexY - start.y + 0.5 * grav * flight * flight) / flight;
    const vx = rand(-14, 14);
    const vz = rand(-12, 12);
    const pIdx = paletteIdx ?? Math.floor(Math.random() * PALETTES.length);
    const chosenStyle = style ?? ['chrysanthemum', 'kamuro', 'peony', 'ring', 'senrin', 'expo'][Math.floor(Math.random() * 6)];
    const birth = simTime + delay;

    // Emit rising comet tail spark immediately (if delay === 0, or on schedule)
    rockets.push({
      start, vx, vy, vz, grav, flight, birth, launched: false,
      style: chosenStyle, palette: PALETTES[pIdx], scale,
    });
  }

  function detonate(rocket) {
    const t = rocket.birth + rocket.flight;
    const bx = rocket.start.x + rocket.vx * rocket.flight;
    const by = rocket.start.y + rocket.vy * rocket.flight - 0.5 * rocket.grav * rocket.flight * rocket.flight;
    const bz = rocket.start.z + rocket.vz * rocket.flight;
    const pos = new T.Vector3(bx, by, bz);
    const [c0, c1, c2] = rocket.palette;
    const sc = rocket.scale;
    const style = rocket.style;
    const density = touch ? 0.68 : 1.0;

    // Core explosion flash & dynamic illumination light
    emitFlash(pos, c0, t, style === 'kamuro' ? 1.35 : 0.92, 26 * sc, 1.35 * sc);
    activeLights.push({
      pos: pos.clone(),
      color: new T.Vector3(c0.r, c0.g, c0.b),
      birth: t,
      duration: style === 'kamuro' ? 2.2 : 1.35,
      peak: (style === 'kamuro' ? 3.2 : 2.6) * sc,
    });

    if (listeners.burst) listeners.burst(pos, sc, style);

    const sphereDir = () => {
      const u = Math.random() * 2 - 1;
      const phi = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.max(0, 1 - u * u));
      return [r * Math.cos(phi), u, r * Math.sin(phi)];
    };

    if (style === 'kamuro') {
      // Majestic golden weeping willow filling the sky with long shimmering golden tails
      const goldHead = new T.Color(1.0, 0.92, 0.58);
      const goldTail = new T.Color(1.0, 0.48, 0.12);
      const count = Math.round(170 * density * sc);
      for (let i = 0; i < count; i++) {
        const [dx, dy, dz] = sphereDir();
        const spd = rand(46, 68) * sc;
        emitSpark(bx, by, bz, dx * spd, dy * spd + 5, dz * spd,
          goldHead, goldTail, t, rand(3.1, 4.4), 0.72, 13.5,
          rand(0.55, 0.95), rand(0.42, 0.68), rand(18, 34), rand(3.4, 5.2));
      }
      // Inner ruby/sapphire pistil
      const coreCount = Math.round(52 * density);
      for (let i = 0; i < coreCount; i++) {
        const [dx, dy, dz] = sphereDir();
        const spd = rand(22, 32) * sc;
        emitSpark(bx, by, bz, dx * spd, dy * spd, dz * spd,
          c0, c2, t, rand(1.6, 2.3), 1.05, 8.5,
          rand(0.5, 0.8), 0.24, 0, 4.2);
      }
    } else if (style === 'expo') {
      // Iconic Expo 3-layer tricolor chrysanthemum (Red core -> White mid -> Blue outer ring)
      const [red, white, blue] = PALETTES[0];
      const layers = [
        [Math.round(55 * density), 28 * sc, red, white, 2.0, 0.30, 0],
        [Math.round(85 * density), 48 * sc, white, blue, 2.5, 0.36, 16],
        [Math.round(135 * density), 68 * sc, blue, white, 3.0, 0.44, 24],
      ];
      for (const [count, spdBase, ca, cb, lifeBase, trail, strobe] of layers) {
        for (let i = 0; i < count; i++) {
          const [dx, dy, dz] = sphereDir();
          const spd = spdBase * rand(0.90, 1.08);
          emitSpark(bx, by, bz, dx * spd, dy * spd, dz * spd,
            ca, cb, t, lifeBase * rand(0.88, 1.15), 0.88, 9.6,
            rand(0.55, 0.9), trail, strobe, rand(3.8, 5.4));
        }
      }
    } else if (style === 'ring') {
      // Tilted luminous Saturn ring + sparkling central peony
      const tiltX = rand(-0.6, 0.6), tiltZ = rand(-0.6, 0.6);
      const q = new T.Quaternion().setFromEuler(new T.Euler(tiltX, rand(0, 6.28), tiltZ));
      const v = new T.Vector3();
      const ringCount = Math.round(92 * density * sc);
      for (let i = 0; i < ringCount; i++) {
        const ang = (i / ringCount) * Math.PI * 2 + rand(-0.02, 0.02);
        v.set(Math.cos(ang), rand(-0.04, 0.04), Math.sin(ang)).applyQuaternion(q);
        const spd = rand(56, 63) * sc;
        emitSpark(bx, by, bz, v.x * spd, v.y * spd, v.z * spd,
          c0, c1, t, rand(2.2, 2.9), 0.92, 8.2,
          rand(0.65, 1.0), 0.30, 22, 4.8);
      }
      const coreCount = Math.round(68 * density);
      for (let i = 0; i < coreCount; i++) {
        const [dx, dy, dz] = sphereDir();
        const spd = rand(24, 34) * sc;
        emitSpark(bx, by, bz, dx * spd, dy * spd, dz * spd,
          c2, c1, t, rand(1.9, 2.6), 0.96, 8.8,
          rand(0.55, 0.85), 0.25, 0, 4.4);
      }
    } else if (style === 'senrin') {
      // Bouquet of 6-8 simultaneous miniature sub-flowers bursting across the sky
      const subCount = touch ? 5 : 7;
      for (let s = 0; s < subCount; s++) {
        const [dx, dy, dz] = sphereDir();
        const subX = bx + dx * rand(22, 44) * sc;
        const subY = by + dy * rand(16, 34) * sc;
        const subZ = bz + dz * rand(18, 36) * sc;
        const subT = t + rand(0.18, 0.48);
        const pal = PALETTES[(s + Math.floor(Math.random() * PALETTES.length)) % PALETTES.length];
        emitFlash(new T.Vector3(subX, subY, subZ), pal[0], subT, 0.75, 18 * sc, 1.45);
        const n = Math.round(28 * density);
        for (let i = 0; i < n; i++) {
          const [sx, sy, sz] = sphereDir();
          const spd = rand(24, 36) * sc;
          emitSpark(subX, subY, subZ, sx * spd, sy * spd, sz * spd,
            pal[0], pal[1], subT, rand(1.6, 2.4), 0.98, 9.5,
            rand(0.5, 0.8), 0.24, 24, 4.4);
        }
      }
    } else if (style === 'peony') {
      // Vivid double-shell color-changing peony with dazzling strobe tips
      const outer = Math.round(145 * density * sc);
      for (let i = 0; i < outer; i++) {
        const [dx, dy, dz] = sphereDir();
        const spd = rand(50, 62) * sc;
        emitSpark(bx, by, bz, dx * spd, dy * spd, dz * spd,
          c0, c1, t, rand(2.2, 3.0), 0.95, 9.4,
          rand(0.65, 1.05), 0.22, 26, 4.9);
      }
      const inner = Math.round(68 * density * sc);
      for (let i = 0; i < inner; i++) {
        const [dx, dy, dz] = sphereDir();
        const spd = rand(26, 36) * sc;
        emitSpark(bx, by, bz, dx * spd, dy * spd, dz * spd,
          c2, c0, t, rand(1.8, 2.4), 1.0, 9.0,
          rand(0.55, 0.85), 0.18, 0, 4.5);
      }
    } else {
      // Classic grand chrysanthemum with long silky trails + glowing inner pistil
      const outer = Math.round(160 * density * sc);
      for (let i = 0; i < outer; i++) {
        const [dx, dy, dz] = sphereDir();
        const spd = rand(54, 68) * sc;
        emitSpark(bx, by, bz, dx * spd, dy * spd, dz * spd,
          c0, c1, t, rand(2.6, 3.5), 0.84, 10.2,
          rand(0.58, 0.95), rand(0.36, 0.52), 18, 4.7);
      }
      const pistil = Math.round(64 * density * sc);
      for (let i = 0; i < pistil; i++) {
        const [dx, dy, dz] = sphereDir();
        const spd = rand(26, 35) * sc;
        emitSpark(bx, by, bz, dx * spd, dy * spd, dz * spd,
          c2, c1, t, rand(1.9, 2.6), 0.92, 9.2,
          rand(0.5, 0.82), 0.30, 0, 4.5);
      }
    }
  }

  function triggerFinale() {
    finaleRemaining = 14.0;
    nextFinaleAt = simTime;
    // Opening grand salvo across all 5 barges immediately!
    const styles = ['expo', 'kamuro', 'peony', 'kamuro', 'expo'];
    for (let i = 0; i < 5; i++) {
      launchShell({
        siteIdx: i,
        style: styles[i],
        paletteIdx: i % PALETTES.length,
        scale: i === 2 ? 1.32 : 1.12,
        delay: i * 0.16,
      });
    }
  }

  // Instant burst helper for QA / screenshot inspection so fireworks are guaranteed visible on demand
  function burstShowcaseNow() {
    const specs = [
      {siteIdx: 1, style: 'expo', paletteIdx: 0, scale: 1.24, xOff: -12, y: 148},
      {siteIdx: 2, style: 'kamuro', paletteIdx: 1, scale: 1.38, xOff: 0, y: 172},
      {siteIdx: 3, style: 'peony', paletteIdx: 2, scale: 1.18, xOff: 14, y: 136},
      {siteIdx: 4, style: 'ring', paletteIdx: 3, scale: 1.12, xOff: 6, y: 122},
    ];
    for (const sp of specs) {
      const base = LAUNCH_SITES[sp.siteIdx];
      const fakeRocket = {
        start: new T.Vector3(base.x + sp.xOff, sp.y, base.z),
        vx: 0, vy: 0, vz: 0, grav: 0, flight: 0,
        birth: simTime - 0.55,
        style: sp.style,
        palette: PALETTES[sp.paletteIdx],
        scale: sp.scale,
      };
      detonate(fakeRocket);
    }
    syncBuffers();
  }

  function syncBuffers() {
    if (dirtySparks) {
      attrOrigin.needsUpdate = true;
      attrVel.needsUpdate = true;
      attrColorA.needsUpdate = true;
      attrColorB.needsUpdate = true;
      attrTiming.needsUpdate = true;
      attrStyle.needsUpdate = true;
      dirtySparks = false;
    }
    if (dirtyFlashes) {
      attrFPos.needsUpdate = true;
      attrFCol.needsUpdate = true;
      attrFMeta.needsUpdate = true;
      dirtyFlashes = false;
    }
  }

  function update(dt, showMix) {
    simTime += dt;
    const active = showMix > 0.35 || finaleRemaining > 0;
    const visAlpha = Math.max(finaleRemaining > 0 ? 1 : 0, Math.min(1, (showMix - 0.25) / 0.5));
    sparkUniforms.uTime.value = simTime;
    sparkUniforms.uAlpha.value = visAlpha;
    root.visible = visAlpha > 0.005 || rockets.length > 0;

    // Choreographed continuous lavish firework show during twilight/night
    if (finaleRemaining > 0) {
      finaleRemaining = Math.max(0, finaleRemaining - dt);
      if (simTime >= nextFinaleAt) {
        const isLast = finaleRemaining < 2.2;
        if (isLast) {
          // Triple golden Kamuro grand finale!
          for (const s of [1, 2, 3]) {
            launchShell({siteIdx: s, style: 'kamuro', paletteIdx: 1, scale: 1.38, delay: (s - 1) * 0.14});
          }
          nextFinaleAt = simTime + 2.6;
        } else {
          const left = Math.floor(Math.random() * 5);
          const right = (left + 2) % 5;
          launchShell({siteIdx: left, scale: rand(1.05, 1.28)});
          launchShell({siteIdx: right, scale: rand(1.05, 1.28), delay: 0.18});
          nextFinaleAt = simTime + rand(0.65, 1.05);
        }
      }
    } else if (active && simTime >= nextAutoAt) {
      showPhase = (showPhase + 1) % 6;
      if (showPhase === 0) {
        // Grand 3-barge synchronized volley
        launchShell({siteIdx: 1, style: 'chrysanthemum', paletteIdx: 4, scale: 1.12});
        launchShell({siteIdx: 2, style: 'expo', paletteIdx: 0, scale: 1.26, delay: 0.18});
        launchShell({siteIdx: 3, style: 'chrysanthemum', paletteIdx: 3, scale: 1.12, delay: 0.36});
        nextAutoAt = simTime + 3.2;
      } else if (showPhase === 3) {
        // Emotional Golden Kamuro duet
        launchShell({siteIdx: 1, style: 'kamuro', paletteIdx: 1, scale: 1.22});
        launchShell({siteIdx: 3, style: 'kamuro', paletteIdx: 1, scale: 1.28, delay: 0.35});
        nextAutoAt = simTime + 3.6;
      } else if (showPhase === 5) {
        // Starmine wave left-to-right across all 5 barges!
        for (let i = 0; i < 5; i++) {
          launchShell({siteIdx: i, style: i === 2 ? 'senrin' : 'peony', paletteIdx: i % PALETTES.length, scale: 1.05, delay: i * 0.22});
        }
        nextAutoAt = simTime + 3.8;
      } else {
        // Paired colorful shells
        const a = Math.floor(Math.random() * 5);
        const b = (a + 1 + Math.floor(Math.random() * 3)) % 5;
        launchShell({siteIdx: a, scale: rand(1.02, 1.22)});
        launchShell({siteIdx: b, scale: rand(0.96, 1.18), delay: rand(0.25, 0.55)});
        nextAutoAt = simTime + rand(2.1, 2.9);
      }
    }

    // Advance pending launch rockets & emit ascending comet tails
    const cometHead = new T.Color(1.0, 0.88, 0.52);
    const cometTail = new T.Color(1.0, 0.44, 0.12);
    for (let i = rockets.length - 1; i >= 0; i--) {
      const r = rockets[i];
      if (!r.launched && simTime >= r.birth) {
        r.launched = true;
        // Rising golden comet streak
        emitSpark(r.start.x, r.start.y, r.start.z, r.vx, r.vy, r.vz,
          cometHead, cometTail, r.birth, r.flight, 0.02, r.grav,
          0.95, 0.34, 24, 3.8);
        if (listeners.launch) listeners.launch(r.start);
      }
      if (simTime >= r.birth + r.flight) {
        detonate(r);
        rockets.splice(i, 1);
      }
    }

    // Update dynamic illumination flashes for venue / water / sky shaders
    for (let i = activeLights.length - 1; i >= 0; i--) {
      const l = activeLights[i];
      const age = simTime - l.birth;
      if (age > l.duration) {
        activeLights.splice(i, 1);
      } else if (age >= 0) {
        const norm = age / l.duration;
        const env = Math.sin(Math.min(1, norm * 7.5) * Math.PI * 0.5) * Math.pow(1 - norm, 1.75);
        l.current = l.peak * env * visAlpha;
      } else {
        l.current = 0;
      }
    }
    activeLights.sort((a, b) => (b.current || 0) - (a.current || 0));
    for (let i = 0; i < 4; i++) {
      const src = activeLights[i];
      if (src && src.current > 0.01) {
        exportedFlashes[i].pos.copy(src.pos);
        exportedFlashes[i].color.copy(src.color);
        exportedFlashes[i].intensity = src.current;
      } else {
        exportedFlashes[i].intensity = 0;
      }
    }

    syncBuffers();
  }

  return {
    root,
    flashes: exportedFlashes,
    update,
    triggerFinale,
    burstShowcaseNow,
    setAudioCallbacks(onLaunch, onBurst) {
      listeners.launch = onLaunch;
      listeners.burst = onBurst;
    },
    isFinaleActive: () => finaleRemaining > 0,
    dispose() {
      baseQuad.dispose();
      sparkGeo.dispose();
      sparkMat.dispose();
      flashGeo.dispose();
      flashMat.dispose();
    },
  };
}
