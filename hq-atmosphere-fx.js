import * as T from './three.module.min.js';

// Living Expo 2025 Atmosphere FX (only 4 ultra-lightweight GPU draw calls total!):
// 1. Volumetric Sunset God-Rays streaming diagonally through the 2km Grand Ring timber & East/Water plazas
// 2. Soft Volumetric Night Light Halos / Atmospheric Lantern Glows across the 2km Grand Ring & landmark plazas
// 3. GPU-Instanced Flapping & Gliding Osaka Bay Seagulls soaring above Water Plaza, Connected Sea & South Ring
// 4. Subtle Drifting Golden Sea-Breeze Sunlit Motes around the visitor for tangible living depth

export function createAtmosphereFX(scene, touch) {
  const root = new T.Group();
  root.name = '万博会場｜光と空気の演出';
  scene.add(root);

  const shared = {
    uTime: {value: 0},
    uSunsetMix: {value: 0},
    uNightMix: {value: 0},
    uLampEase: {value: 0},
    uSunDir: {value: new T.Vector3(-0.88, 0.14, 0.45)},
    uSunCol: {value: new T.Color(1.0, 0.56, 0.22)},
    uCamPos: {value: new T.Vector3()},
  };

  // =========================================================================
  // 1. VOLUMETRIC SUNSET GOD-RAYS (Grand Ring timber beams + iconic plazas)
  // =========================================================================
  const rayAnchors = [];
  // 28 shafts distributed evenly along the 2km Grand Ring timber bays (r = 315m, y = 13m)
  for (let i = 0; i < 28; i++) {
    const th = (i / 28) * Math.PI * 2;
    rayAnchors.push({
      pos: [Math.cos(th) * 315, 13.5, -Math.sin(th) * 315],
      w: 11.5, h: 28.0, phase: i * 1.37,
    });
  }
  // 10 hero shafts around East Gate, Sumitomo eaves, Water Plaza & West Gate
  const heroRays = [
    [438, 13.0, -76, 13, 26], [412, 12.5, -56, 12, 24], [492, 13.5, -108, 14, 28],
    [358, 13.5, -182, 13, 27], [198, 13.0, -14, 12, 25], [32, 12.5, -106, 14, 26],
    [-68, 15.0, 215, 16, 32], [-140, 14.5, 245, 15, 30], [-255, 13.0, -42, 13, 26],
    [-555, 13.5, -238, 14, 28],
  ];
  heroRays.forEach(([x, y, z, w, h], idx) => rayAnchors.push({pos: [x, y, z], w, h, phase: idx * 2.1}));

  const rayBase = new T.PlaneGeometry(1, 1);
  const rayGeo = new T.InstancedBufferGeometry();
  rayGeo.index = rayBase.index;
  rayGeo.attributes.position = rayBase.attributes.position;
  rayGeo.attributes.uv = rayBase.attributes.uv;
  rayGeo.instanceCount = rayAnchors.length;

  const rPos = new Float32Array(rayAnchors.length * 3);
  const rMeta = new Float32Array(rayAnchors.length * 3);
  rayAnchors.forEach((a, i) => {
    rPos[i * 3] = a.pos[0]; rPos[i * 3 + 1] = a.pos[1]; rPos[i * 3 + 2] = a.pos[2];
    rMeta[i * 3] = a.w; rMeta[i * 3 + 1] = a.h; rMeta[i * 3 + 2] = a.phase;
  });
  rayGeo.setAttribute('aPos', new T.InstancedBufferAttribute(rPos, 3));
  rayGeo.setAttribute('aMeta', new T.InstancedBufferAttribute(rMeta, 3));

  const rayMat = new T.ShaderMaterial({
    uniforms: shared,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: T.AdditiveBlending,
    toneMapped: false,
    side: T.DoubleSide,
    vertexShader: `
      attribute vec3 aPos, aMeta;
      uniform vec3 uSunDir;
      uniform float uSunsetMix, uNightMix;
      varying vec2 vUv;
      varying float vVis;
      void main() {
        float fxStrength = uSunsetMix * (1.0 - smoothstep(0.45, 0.92, uNightMix));
        if (fxStrength < 0.01) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          vVis = 0.0;
          return;
        }
        // Align shaft axis diagonally opposite to sun direction (streaming down from sun!)
        vec3 rayAxis = normalize(vec3(-uSunDir.x, -max(uSunDir.y, 0.24) * 1.45, -uSunDir.z));
        vec3 toCam = normalize(cameraPosition - aPos);
        vec3 side = normalize(cross(rayAxis, toCam) + vec3(0.001, 0.0, 0.001));
        vec3 worldPos = aPos + side * (position.x * aMeta.x) + rayAxis * ((position.y + 0.5) * aMeta.y);
        float dist = length(cameraPosition - aPos);
        // Gentle fade when too close or very far so rays feel dreamy & volumetric
        float distFade = smoothstep(8.0, 26.0, dist) * (1.0 - smoothstep(180.0, 420.0, dist));
        // Stronger when looking somewhat toward the low sun (forward Mie scattering)
        float sunLook = 0.52 + 0.48 * pow(max(0.0, dot(normalize(aPos - cameraPosition), uSunDir)), 1.4);
        vUv = uv;
        vVis = fxStrength * distFade * sunLook;
        gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uSunCol;
      uniform float uTime;
      varying vec2 vUv;
      varying float vVis;
      void main() {
        if (vVis < 0.004) discard;
        float across = abs(vUv.x - 0.5) * 2.0;
        float beam = exp(-across * across * 4.8);
        // Subtle parallel timber-slat shaft striations
        float slats = 0.72 + 0.28 * sin(vUv.x * 15.7 + uTime * 0.22);
        float along = smoothstep(0.0, 0.26, vUv.y) * smoothstep(1.0, 0.14, vUv.y);
        float intensity = beam * slats * along * vVis * 0.28;
        vec3 col = clamp(uSunCol * intensity, vec3(0.0), vec3(2.2));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const rayMesh = new T.Mesh(rayGeo, rayMat);
  rayMesh.frustumCulled = false;
  rayMesh.renderOrder = 10;
  root.add(rayMesh);

  // =========================================================================
  // 2. VOLUMETRIC NIGHT STREETLAMP & GRAND RING ATMOSPHERIC HALO GLOWS
  // =========================================================================
  const halos = [];
  // 40 warm golden architectural light-aura halos lining the 2km Grand Ring underside!
  for (let i = 0; i < 40; i++) {
    const th = (i / 40) * Math.PI * 2;
    halos.push({
      pos: [Math.cos(th) * 314, 11.4, -Math.sin(th) * 314],
      col: [1.0, 0.68, 0.30],
      rad: 8.8, power: 0.42, phase: i * 0.7,
    });
  }
  // 42 curated landmark streetlamp & pavilion plaza glows across the entire venue
  const plazaHalos = [
    [426, 7.2, -62, 1.0, 0.76, 0.42, 7.2, 0.46],  // Sumitomo entrance
    [416, 7.0, -56, 1.0, 0.74, 0.38, 6.6, 0.42],
    [468, 8.2, -96, 1.0, 0.80, 0.48, 7.5, 0.44],  // East Gate promenade
    [504, 9.2, -108, 1.0, 0.82, 0.54, 8.4, 0.48],
    [546, 9.5, -142, 1.0, 0.82, 0.54, 9.0, 0.46], // East Gate canopy
    [388, 7.6, -98, 1.0, 0.78, 0.46, 7.2, 0.44],  // Pop-up Stage East
    [406, 8.2, -155, 0.85, 0.90, 1.0, 7.5, 0.42], // NTT Pavilion
    [354, 9.5, -198, 1.0, 0.86, 0.62, 8.8, 0.46], // Osaka Healthcare
    [392, 9.0, 84, 1.0, 0.76, 0.42, 8.5, 0.46],   // Japan Pavilion
    [500, 8.5, 18, 1.0, 0.80, 0.52, 8.0, 0.44],   // Nomo no Kuni
    [382, 8.5, 178, 1.0, 0.74, 0.40, 8.2, 0.42],  // Shine Hat
    [206, 9.0, -14, 1.0, 0.84, 0.58, 8.2, 0.48],  // France Pavilion
    [176, 9.5, -30, 0.65, 0.82, 1.0, 8.5, 0.46],  // USA Pavilion
    [216, 8.2, -126, 1.0, 0.78, 0.44, 7.4, 0.42], // Malaysia
    [156, 8.5, -206, 1.0, 0.78, 0.48, 8.0, 0.44], // Germany / Korea
    [36, 7.2, -108, 1.0, 0.75, 0.40, 7.6, 0.40],  // Forest of Tranquility
    [68, 8.5, 22, 1.0, 0.68, 0.34, 8.2, 0.44],    // China
    [94, 8.5, 68, 1.0, 0.82, 0.56, 8.0, 0.44],    // Kuwait
    [-18, 9.0, 152, 0.72, 0.88, 1.0, 8.8, 0.48],  // null2 cool-silver digital aura
    [-66, 9.5, 192, 1.0, 0.82, 0.52, 9.5, 0.46],  // Water Plaza terrace
    [-112, 9.2, 198, 1.0, 0.82, 0.52, 8.5, 0.42],
    [-22, 9.2, 200, 1.0, 0.82, 0.52, 8.5, 0.42],
    [-70, 8.5, -238, 1.0, 0.74, 0.40, 8.2, 0.44], // Saudi
    [-132, 8.5, -252, 1.0, 0.78, 0.46, 7.8, 0.42],// Australia
    [-172, 8.5, 102, 1.0, 0.82, 0.52, 8.0, 0.44], // UK / Poland
    [-248, 9.0, -58, 1.0, 0.80, 0.48, 8.6, 0.46], // Italy
    [-280, 9.5, -4, 1.0, 0.48, 0.38, 8.4, 0.48],  // Singapore red Dream Sphere aura!
    [-276, 8.5, 38, 1.0, 0.82, 0.54, 7.8, 0.44],  // Netherlands
    [-556, 9.5, -242, 1.0, 0.82, 0.52, 9.2, 0.48],// West Gate
    [-584, 9.5, -280, 1.0, 0.82, 0.52, 8.8, 0.46],
    [-678, 10.0, -585, 0.74, 0.88, 1.0, 9.8, 0.48],// Future City
    [-695, 9.2, -525, 0.80, 0.90, 1.0, 8.5, 0.44],
    [-756, 9.8, -422, 1.0, 0.74, 0.40, 9.4, 0.46], // Matsuri
  ];
  plazaHalos.forEach(([x, y, z, r, g, b, rad, p], idx) => {
    halos.push({pos: [x, y, z], col: [r, g, b], rad, power: p, phase: idx * 1.13});
  });

  const haloGeo = new T.InstancedBufferGeometry();
  haloGeo.index = rayBase.index;
  haloGeo.attributes.position = rayBase.attributes.position;
  haloGeo.attributes.uv = rayBase.attributes.uv;
  haloGeo.instanceCount = halos.length;

  const hPos = new Float32Array(halos.length * 3);
  const hCol = new Float32Array(halos.length * 3);
  const hMeta = new Float32Array(halos.length * 3);
  halos.forEach((h, i) => {
    hPos[i * 3] = h.pos[0]; hPos[i * 3 + 1] = h.pos[1]; hPos[i * 3 + 2] = h.pos[2];
    hCol[i * 3] = h.col[0]; hCol[i * 3 + 1] = h.col[1]; hCol[i * 3 + 2] = h.col[2];
    hMeta[i * 3] = h.rad; hMeta[i * 3 + 1] = h.power; hMeta[i * 3 + 2] = h.phase;
  });
  haloGeo.setAttribute('aPos', new T.InstancedBufferAttribute(hPos, 3));
  haloGeo.setAttribute('aCol', new T.InstancedBufferAttribute(hCol, 3));
  haloGeo.setAttribute('aMeta', new T.InstancedBufferAttribute(hMeta, 3));

  const haloMat = new T.ShaderMaterial({
    uniforms: shared,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: T.AdditiveBlending,
    toneMapped: false,
    side: T.DoubleSide,
    vertexShader: `
      attribute vec3 aPos, aCol, aMeta;
      uniform float uLampEase, uTime;
      varying vec2 vUv;
      varying vec3 vCol;
      varying float vAlpha;
      void main() {
        if (uLampEase < 0.01) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          vAlpha = 0.0;
          return;
        }
        vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        float dist = length(cameraPosition - aPos);
        // Softly scale & fade near camera so halos feel like natural humid air glow, never harsh sprites
        float size = aMeta.x * (0.85 + 0.0022 * min(dist, 500.0));
        vec3 worldPos = aPos + (right * position.x + up * position.y) * size * 2.0;
        float nearFade = smoothstep(5.0, 18.0, dist);
        float breath = 0.93 + 0.07 * sin(uTime * 1.4 + aMeta.z);
        vUv = uv;
        vCol = aCol;
        vAlpha = uLampEase * aMeta.y * nearFade * breath;
        gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      varying vec3 vCol;
      varying float vAlpha;
      void main() {
        if (vAlpha < 0.003) discard;
        vec2 c = (vUv - 0.5) * 2.0;
        float r2 = dot(c, c);
        if (r2 > 1.0) discard;
        // Soft Mie-scattering atmospheric light halo with seamless zero-edge falloff
        float edgeFade = smoothstep(1.0, 0.22, r2);
        float glow = (exp(-r2 * 10.0) * 0.88 + exp(-r2 * 3.0) * 0.30) * edgeFade;
        vec3 col = clamp(vCol * glow * vAlpha * 1.25, vec3(0.0), vec3(3.0));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const haloMesh = new T.Mesh(haloGeo, haloMat);
  haloMesh.frustumCulled = false;
  haloMesh.renderOrder = 11;
  root.add(haloMesh);

  // =========================================================================
  // 3. SOARING OSAKA BAY SEAGULLS (1 GPU Instanced Draw Call with Wing Flapping!)
  // =========================================================================
  const GULL_COUNT = touch ? 16 : 30;
  // Crisp sculpted gull silhouette geometry (slender fuselage + swept left & right wings)
  const gullPositions = new Float32Array([
    // Fuselage top triangle
    0.0, 0.02, 0.36,  -0.06, 0.0, -0.32,   0.06, 0.0, -0.32,
    // Left inner wing
    0.0, 0.01, 0.14,  -0.46, 0.03, 0.04,  -0.02, 0.0, -0.14,
    // Left outer swept wingtip
    -0.46, 0.03, 0.04,  -0.88, -0.02, -0.16,  -0.36, 0.01, -0.14,
    -0.46, 0.03, 0.04,  -0.36, 0.01, -0.14,  -0.02, 0.0, -0.14,
    // Right inner wing
    0.0, 0.01, 0.14,   0.02, 0.0, -0.14,   0.46, 0.03, 0.04,
    // Right outer swept wingtip
    0.46, 0.03, 0.04,   0.36, 0.01, -0.14,   0.88, -0.02, -0.16,
    0.46, 0.03, 0.04,   0.02, 0.0, -0.14,   0.36, 0.01, -0.14,
  ]);
  const gullGeo = new T.InstancedBufferGeometry();
  gullGeo.setAttribute('position', new T.BufferAttribute(gullPositions, 3));
  gullGeo.instanceCount = GULL_COUNT;

  const gOrbit = new Float32Array(GULL_COUNT * 4); // centerX, centerZ, radius, altY
  const gParam = new Float32Array(GULL_COUNT * 4); // speed, phase, flapSpeed, scale
  // Clusters over Water Plaza, South Grand Ring, Connected Sea & West Coast
  const gullZones = [
    [-80, 245, 75, 22], [-180, 290, 90, 28], [40, 260, 80, 26],
    [-340, 120, 85, 30], [320, -40, 90, 32], [-580, -340, 95, 28],
  ];
  for (let i = 0; i < GULL_COUNT; i++) {
    const z = gullZones[i % gullZones.length];
    const r = 0.72 + ((i * 37) % 100) / 140;
    gOrbit[i * 4]     = z[0] + (((i * 53) % 100) - 50) * 0.9;
    gOrbit[i * 4 + 1] = z[1] + (((i * 97) % 100) - 50) * 0.9;
    gOrbit[i * 4 + 2] = z[2] * r;
    gOrbit[i * 4 + 3] = z[3] + ((i * 29) % 24);
    const dir = (i % 2 === 0) ? 1 : -1;
    gParam[i * 4]     = dir * (0.11 + ((i * 19) % 100) * 0.0012);
    gParam[i * 4 + 1] = (i / GULL_COUNT) * Math.PI * 2;
    gParam[i * 4 + 2] = 4.6 + ((i * 41) % 100) * 0.026;
    gParam[i * 4 + 3] = 1.05 + ((i * 17) % 100) * 0.0055;
  }
  gullGeo.setAttribute('aOrbit', new T.InstancedBufferAttribute(gOrbit, 4));
  gullGeo.setAttribute('aParam', new T.InstancedBufferAttribute(gParam, 4));

  const gullMat = new T.ShaderMaterial({
    uniforms: shared,
    transparent: true,
    depthWrite: true,
    depthTest: true,
    side: T.DoubleSide,
    toneMapped: false,
    vertexShader: `
      attribute vec4 aOrbit, aParam;
      uniform float uTime, uNightMix;
      varying float vWing, vAlpha;
      void main() {
        float vis = 1.0 - smoothstep(0.42, 0.85, uNightMix);
        if (vis < 0.01) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          vAlpha = 0.0;
          return;
        }
        float ang = aParam.y + uTime * aParam.x;
        float rad = aOrbit.z;
        // Graceful thermal figure/circle glide with gentle altitude wave
        vec3 center = vec3(
          aOrbit.x + cos(ang) * rad,
          aOrbit.w + sin(uTime * 0.45 + aParam.y * 2.0) * 3.8,
          aOrbit.y + sin(ang) * rad
        );
        float dirSign = aParam.x >= 0.0 ? 1.0 : -1.0;
        vec3 fwd = normalize(vec3(-sin(ang) * dirSign, 0.0, cos(ang) * dirSign));
        vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), fwd));
        vec3 up = cross(fwd, right);

        // Articulated wing flapping alternating naturally with serene gliding pauses!
        float glideCycle = smoothstep(-0.2, 0.45, sin(uTime * 0.65 + aParam.y * 3.7));
        float flap = sin(uTime * aParam.z + aParam.y * 5.0) * glideCycle;
        vec3 lp = position * aParam.w;
        float span = abs(position.x);
        lp.y += span * (flap * 0.42 + (1.0 - glideCycle) * 0.14);
        // Subtle inward banking tilt while circling
        float bank = -0.22 * dirSign;
        float cb = cos(bank), sb = sin(bank);
        vec3 banked = vec3(lp.x * cb - lp.y * sb, lp.x * sb + lp.y * cb, lp.z);

        vec3 worldPos = center + right * banked.x + up * banked.y + fwd * banked.z;
        vWing = clamp(span * 1.15, 0.0, 1.0);
        vAlpha = vis;
        gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uSunsetMix;
      uniform vec3 uSunCol;
      varying float vWing, vAlpha;
      void main() {
        if (vAlpha < 0.01) discard;
        // Crisp ivory-white body transitioning to slate-gray wingtips, kissed warm gold at sunset
        vec3 dayCol = mix(vec3(0.95, 0.96, 0.98), vec3(0.32, 0.36, 0.42), smoothstep(0.55, 0.98, vWing));
        vec3 sunsetTint = mix(vec3(1.0), uSunCol * 1.15 + vec3(0.18), uSunsetMix * 0.72);
        vec3 col = clamp(dayCol * sunsetTint, vec3(0.0), vec3(2.4));
        gl_FragColor = vec4(col, vAlpha);
      }
    `,
  });
  const gullMesh = new T.Mesh(gullGeo, gullMat);
  gullMesh.frustumCulled = false;
  root.add(gullMesh);

  // =========================================================================
  // 4. DRIFTING GOLDEN SUNLIT SEA-BREEZE MOTES (1 Draw Call following camera!)
  // =========================================================================
  const MOTE_COUNT = touch ? 70 : 140;
  const moteGeo = new T.BufferGeometry();
  const mOff = new Float32Array(MOTE_COUNT * 3);
  const mSeed = new Float32Array(MOTE_COUNT);
  for (let i = 0; i < MOTE_COUNT; i++) {
    mOff[i * 3]     = (((i * 73) % 1000) / 1000 - 0.5) * 44;
    mOff[i * 3 + 1] = (((i * 191) % 1000) / 1000) * 14 + 0.8;
    mOff[i * 3 + 2] = (((i * 317) % 1000) / 1000 - 0.5) * 44;
    mSeed[i] = (i * 1.6180339) % 6.283;
  }
  moteGeo.setAttribute('position', new T.BufferAttribute(mOff, 3));
  moteGeo.setAttribute('aSeed', new T.BufferAttribute(mSeed, 1));

  const moteMat = new T.ShaderMaterial({
    uniforms: shared,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: T.AdditiveBlending,
    toneMapped: false,
    vertexShader: `
      attribute float aSeed;
      uniform float uTime, uSunsetMix, uNightMix;
      uniform vec3 uCamPos;
      varying float vAlpha;
      void main() {
        float box = 44.0;
        vec3 drift = vec3(uTime * 0.55 + sin(uTime * 0.4 + aSeed) * 1.6, sin(uTime * 0.65 + aSeed * 2.0) * 0.7, uTime * 0.32);
        vec3 rel = mod(position + drift - uCamPos + box * 0.5, box) - box * 0.5;
        vec3 wp = vec3(uCamPos.x + rel.x, max(0.6, uCamPos.y - 2.0 + mod(position.y + drift.y, 14.0)), uCamPos.z + rel.z);
        float dist = length(wp - uCamPos);
        float twinkle = 0.45 + 0.55 * sin(uTime * 2.2 + aSeed * 5.0);
        float fxStrength = 0.32 + 0.68 * max(uSunsetMix, uNightMix * 0.78);
        vAlpha = smoothstep(2.0, 7.0, dist) * (1.0 - smoothstep(14.0, 22.0, dist)) * twinkle * fxStrength * 0.58;
        vec4 mv = viewMatrix * vec4(wp, 1.0);
        gl_PointSize = clamp(26.0 / max(-mv.z, 1.0), 1.5, 4.5);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform float uSunsetMix, uNightMix;
      varying float vAlpha;
      void main() {
        vec2 c = (gl_PointCoord - 0.5) * 2.0;
        float r2 = dot(c, c);
        if (r2 > 1.0) discard;
        float soft = exp(-r2 * 5.0);
        vec3 col = mix(vec3(1.0, 0.94, 0.78), vec3(1.0, 0.68, 0.30), max(uSunsetMix, uNightMix * 0.65));
        gl_FragColor = vec4(col * soft * vAlpha, 1.0);
      }
    `,
  });
  const motePoints = new T.Points(moteGeo, moteMat);
  motePoints.frustumCulled = false;
  motePoints.renderOrder = 12;
  root.add(motePoints);

  let enabled = true;
  function setEnabled(on) {
    enabled = !!on;
    root.visible = enabled;
  }

  function update(elapsed, cameraPos, atm, lampEase) {
    if (!enabled) return;
    shared.uTime.value = elapsed;
    shared.uSunsetMix.value = atm.sunsetMix;
    shared.uNightMix.value = atm.nightMix;
    shared.uLampEase.value = lampEase;
    shared.uSunDir.value.copy(atm.sunDir);
    shared.uSunCol.value.copy(atm.dirColor).lerp(new T.Color(1.0, 0.54, 0.18), atm.sunsetMix * 0.7);
    shared.uCamPos.value.copy(cameraPos);
  }

  return {
    root,
    update,
    setEnabled,
    isEnabled: () => enabled,
    dispose() {
      rayBase.dispose();
      rayGeo.dispose(); rayMat.dispose();
      haloGeo.dispose(); haloMat.dispose();
      gullGeo.dispose(); gullMat.dispose();
      moteGeo.dispose(); moteMat.dispose();
    },
  };
}
