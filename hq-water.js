import * as T from './three.module.min.js';
import {WATER_LEVEL} from './water-reflection.js';

// Real-time Planar Mirror Reflection Water for ExpoWalkHQ (Water Plaza + Connected Sea).
// Renders a mirrored HDR pass of the sky, Grand Ring golden lights, pavilions, 61 fountain jets & Osaka Bay fireworks,
// clipped cleanly above y = WATER_LEVEL using hardware renderer clippingPlanes (zero custom building shaders needed!).

const DEFAULT_SEA_POLY = [
  [-318.2, -130.0], [-536.1, -62.2], [-621.3, -189.2], [-560.3, -301.6],
  [-406.6, -573.3], [-360.1, -606.9], [126.5, -645.5], [334.2, -322.1],
  [201.1, -281.4], [145.1, -313.8], [71.3, -338.1], [7.0, -345.3],
  [-70.3, -337.8], [-144.0, -313.3], [-210.3, -272.9], [-265.8, -218.8],
  [-301.7, -165.1],
];

const DEFAULT_PLAZA_POLY = [
  [-264.9, -142.7], [-236.5, -186.9], [-190.7, -234.1], [-135.8, -270.1],
  [-128.1, -252.8], [-106.0, -262.6], [-114.5, -280.1], [-73.1, -293.3],
  [-68.9, -276.2], [-37.9, -282.9], [-41.3, -299.8], [4.4, -302.3],
  [56.9, -296.7], [107.5, -282.1], [143.3, -265.3], [90.0, -225.0],
  [-10.0, -215.0], [-115.0, -210.0], [-200.0, -172.0],
];

export function createHQWater(renderer, scene, touch) {
  const isWebGL2 = renderer.capabilities.isWebGL2;
  const hasHalfFloat = isWebGL2 && (
    renderer.extensions.has('EXT_color_buffer_half_float') ||
    renderer.extensions.has('EXT_color_buffer_float')
  );

  const maxSide = touch ? 300 : 680;
  let width = maxSide, height = Math.round(maxSide * 0.64);
  const target = new T.WebGLRenderTarget(width, height, {
    type: hasHalfFloat ? T.HalfFloatType : T.UnsignedByteType,
    format: T.RGBAFormat,
    minFilter: T.LinearFilter,
    magFilter: T.LinearFilter,
    depthBuffer: true,
    stencilBuffer: false,
  });

  // 1x1 dummy texture bound during mirror pass to prevent any WebGL feedback loop
  const dummyTex = new T.DataTexture(new Uint8Array([10, 22, 42, 255]), 1, 1, T.RGBAFormat);
  dummyTex.needsUpdate = true;

  const mirrorCam = new T.PerspectiveCamera(48, 1, 0.25, 2800);
  const reflectMatrix = new T.Matrix4();
  const clipPlane = new T.Plane(new T.Vector3(0, 1, 0), -(WATER_LEVEL - 0.14));
  const fwd = new T.Vector3();
  const lookAtPt = new T.Vector3();

  const uniforms = {
    uTime: {value: 0},
    uReflectMap: {value: target.texture},
    uReflectMatrix: {value: reflectMatrix},
    uReflectEnabled: {value: 0},
    uSunDir: {value: new T.Vector3(0.3, 0.5, -0.8)},
    uSunGlow: {value: new T.Color(1.4, 1.1, 0.8)},
    uSkyHoriz: {value: new T.Color(0.68, 0.81, 0.90)},
    uSkyTop: {value: new T.Color(0.04, 0.24, 0.68)},
    uWaterDeep: {value: new T.Color(0.025, 0.10, 0.20)},
    uWaterShallow: {value: new T.Color(0.07, 0.20, 0.28)},
    uSunsetMix: {value: 0},
    uNightMix: {value: 0},
    uShowMix: {value: 0},
    uOutputLinear: {value: 1},
  };

  const material = new T.ShaderMaterial({
    uniforms,
    transparent: false,
    depthWrite: true,
    depthTest: true,
    toneMapped: false,
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform sampler2D uReflectMap;
      uniform mat4 uReflectMatrix;
      uniform float uTime, uReflectEnabled, uSunsetMix, uNightMix, uShowMix, uOutputLinear;
      uniform vec3 uSunDir, uSunGlow, uSkyHoriz, uSkyTop, uWaterDeep, uWaterShallow;
      varying vec3 vWorldPos;

      // Smooth multi-directional gentle bay ripples (zero moire, clean horizontal shimmer streaks)
      vec2 waveGrad(vec2 p, float t) {
        float w1 = sin(p.x * 0.28 + p.y * 0.19 + t * 1.15);
        float w2 = cos(p.x * 0.44 - p.y * 0.37 - t * 0.92);
        float w3 = sin(p.x * 0.92 + p.y * 0.78 + t * 1.65);
        float w4 = cos(p.x * 1.48 - p.y * 1.12 + t * 2.10);
        float gx = 0.28 * cos(p.x * 0.28 + p.y * 0.19 + t * 1.15)
                 - 0.44 * sin(p.x * 0.44 - p.y * 0.37 - t * 0.92) * 0.72
                 + 0.92 * cos(p.x * 0.92 + p.y * 0.78 + t * 1.65) * 0.35
                 - 1.48 * sin(p.x * 1.48 - p.y * 1.12 + t * 2.10) * 0.18;
        float gy = 0.19 * cos(p.x * 0.28 + p.y * 0.19 + t * 1.15)
                 + 0.37 * sin(p.x * 0.44 - p.y * 0.37 - t * 0.92) * 0.72
                 + 0.78 * cos(p.x * 0.92 + p.y * 0.78 + t * 1.65) * 0.35
                 + 1.12 * sin(p.x * 1.48 - p.y * 1.12 + t * 2.10) * 0.18;
        float calm = (w1 + w2 + w3 * 0.3 + w4 * 0.15) * 0.0;
        return vec2(gx, gy) + calm;
      }

      vec3 linearToSrgb(vec3 c) {
        c = clamp(c, 0.0, 1.0);
        vec3 lo = c * 12.92;
        vec3 hi = 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055;
        return mix(lo, hi, step(vec3(0.0031308), c));
      }

      void main() {
        vec3 V = normalize(cameraPosition - vWorldPos);
        float dist = length(cameraPosition - vWorldPos);
        // Calm ripples inside Water Plaza, slightly livelier out in Osaka Bay
        float distFade = 1.0 / (1.0 + dist * 0.0045);
        vec2 g = waveGrad(vWorldPos.xz, uTime) * (0.042 * (0.45 + 0.55 * distFade));
        vec3 N = normalize(vec3(-g.x, 1.0, -g.y));

        float ndotv = clamp(dot(N, V), 0.0, 1.0);
        // Realistic water Schlick Fresnel lifted slightly at twilight/night so mirror fireworks & Grand Ring gleam vividly
        float f0 = mix(0.045, 0.14, max(uSunsetMix * 0.6, uNightMix));
        float fresnel = f0 + (1.0 - f0) * pow(1.0 - ndotv, 4.0);
        fresnel = clamp(fresnel * mix(0.95, 1.12, uNightMix), 0.12, 0.94);

        // Rich analytical sky + sunset/Grand Ring horizon reflection when fast mobile mode skips the mirror pass
        vec3 R = reflect(-V, N);
        vec3 skyFallback = mix(uSkyHoriz, uSkyTop, clamp(pow(max(R.y, 0.0), 0.52), 0.0, 1.0));
        // Deepen analytical night reflection so the bay stays rich dark indigo instead of pale cyan
        skyFallback *= mix(1.0, 0.48, uNightMix);
        // Subtle warm golden Grand Ring silhouette reflection streaks along southern horizon at dusk/night
        float shimmerWave = 0.55 + 0.45 * sin(vWorldPos.x * 0.75 + g.x * 22.0 + uTime * 1.9);
        float ringBand = exp(-pow((R.y - 0.065) * 15.0, 2.0)) * smoothstep(-140.0, -290.0, -vWorldPos.z);
        skyFallback += vec3(0.95, 0.48, 0.16) * ringBand * shimmerWave * (0.28 * uSunsetMix + 0.26 * uNightMix);
        // Delicate rippled Water Plaza fountain reflection shimmer at twilight/night
        float fDist = length(vWorldPos.xz - vec2(-84.0, 248.0));
        float fRipple = pow(0.5 + 0.5 * sin(vWorldPos.x * 1.1 + g.x * 28.0 + uTime * 2.6), 2.4);
        float fountainRefl = exp(-fDist * 0.024) * uShowMix * (0.25 + 0.75 * uNightMix);
        skyFallback += vec3(0.08, 0.34, 0.56) * fountainRefl * (0.35 + 0.65 * fRipple);

        vec3 reflCol = skyFallback;
        if (uReflectEnabled > 0.5) {
          vec4 proj = uReflectMatrix * vec4(vWorldPos, 1.0);
          if (proj.w > 0.05) {
            vec2 baseUv = (proj.xy / proj.w) * 0.5 + 0.5;
            // Subtle ripple UV distortion proportional to wave slope (more vertical shimmer for realistic water reflection)
            vec2 distUv = vec2(g.x * 0.34, g.y * 0.58) * (0.45 + 0.55 * distFade);
            vec2 uv1 = clamp(baseUv + distUv, vec2(0.003), vec2(0.997));
            vec2 uv2 = clamp(baseUv + distUv * 0.45 + vec2(0.0018, -0.0022), vec2(0.003), vec2(0.997));
            vec3 s1 = texture2D(uReflectMap, uv1).rgb;
            vec3 s2 = texture2D(uReflectMap, uv2).rgb;
            s1 = vec3(s1.r >= 0.0 ? s1.r : 0.0, s1.g >= 0.0 ? s1.g : 0.0, s1.b >= 0.0 ? s1.b : 0.0);
            s2 = vec3(s2.r >= 0.0 ? s2.r : 0.0, s2.g >= 0.0 ? s2.g : 0.0, s2.b >= 0.0 ? s2.b : 0.0);
            vec3 sampleRefl = min((s1 * 0.68 + s2 * 0.32), vec3(14.0));
            // Smooth edge fade near screen boundary so reflection never clips harshly
            float edge = smoothstep(0.0, 0.04, baseUv.x) * smoothstep(1.0, 0.96, baseUv.x)
                       * smoothstep(0.0, 0.04, baseUv.y) * smoothstep(1.0, 0.96, baseUv.y);
            reflCol = mix(skyFallback, sampleRefl, edge);
          }
        }

        // Shallow turquoise tint near Water Plaza shore, deeper navy out in Connected Sea
        float shallowMask = smoothstep(-280.0, -175.0, -vWorldPos.z);
        vec3 bodyCol = mix(uWaterDeep, uWaterShallow, shallowMask * 0.65) * mix(1.0, 0.42, uNightMix);

        // Combine water body + planar mirror reflection
        vec3 col = mix(bodyCol, reflCol * mix(0.92, 1.02, uNightMix), fresnel);

        // Crisp solar / sunset glitter ribbon dancing on waves
        vec3 L = normalize(vec3(uSunDir.x, max(uSunDir.y, 0.035), uSunDir.z));
        vec3 H = normalize(L + V);
        float specTight = pow(max(dot(N, H), 0.0), mix(180.0, 72.0, uSunsetMix));
        float specBroad = pow(max(dot(N, H), 0.0), 18.0) * 0.14;
        float sunVis = (1.0 - uNightMix * 0.92) * smoothstep(-0.08, 0.04, uSunDir.y + 0.05);
        col += uSunGlow * (specTight * 1.45 + specBroad) * sunVis;

        // Subtle cyan-gold Water Plaza underwater rim shimmer during night show
        float basinDist = length(vWorldPos.xz - vec2(-84.0, 252.0));
        float basinGlow = exp(-basinDist * basinDist / 5200.0) * uShowMix * (0.25 + 0.75 * uNightMix);
        col += vec3(0.025, 0.13, 0.22) * basinGlow * (1.0 - fresnel * 0.5);

        col = clamp(col, vec3(0.0), vec3(16.0));
        if (uOutputLinear > 0.5) {
          gl_FragColor = vec4(col, 1.0);
        } else {
          // Clean filmic + sRGB output for native hardware-MSAA mobile rendering
          vec3 x = col * mix(1.05, 0.86, uNightMix);
          vec3 mapped = (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14);
          gl_FragColor = vec4(linearToSrgb(mapped), 1.0);
        }
      }
    `,
  });

  const group = new T.Group();
  group.name = 'HQ_PlanarWater';
  scene.add(group);

  function buildPolygons(seaPoly = DEFAULT_SEA_POLY, plazaPoly = DEFAULT_PLAZA_POLY) {
    while (group.children.length) {
      const ch = group.children.pop();
      if (ch.geometry) ch.geometry.dispose();
    }
    const addPoly = (pts, yOff) => {
      const shape = new T.Shape();
      pts.forEach(([e, n], i) => (i === 0 ? shape.moveTo(e, n) : shape.lineTo(e, n)));
      shape.closePath();
      const geo = new T.ShapeGeometry(shape, 1);
      geo.rotateX(-Math.PI / 2);
      const mesh = new T.Mesh(geo, material);
      mesh.position.y = WATER_LEVEL + yOff;
      mesh.renderOrder = 2;
      group.add(mesh);
    };
    addPoly(seaPoly, -0.02);
    addPoly(plazaPoly, 0.01);
  }
  buildPolygons();

  let frameTick = 0;
  let qualityScale = 1.0;
  let disabled = false;

  function resize(viewW, viewH) {
    const aspect = Math.max(0.45, Math.min(2.4, viewW / Math.max(1, viewH)));
    const cap = Math.round(maxSide * qualityScale);
    if (aspect >= 1) {
      width = cap;
      height = Math.max(128, Math.round(cap / aspect));
    } else {
      height = cap;
      width = Math.max(128, Math.round(cap * aspect));
    }
    if (target.width !== width || target.height !== height) {
      target.setSize(width, height);
    }
  }

  function downgrade() {
    if (disabled) return;
    if (qualityScale > 0.66) {
      qualityScale = Math.max(0.60, qualityScale * 0.78);
    } else if (touch) {
      disabled = true;
    }
  }

  function shouldRender(camera, level, force) {
    if (disabled) return false;
    if (camera.position.y < WATER_LEVEL + 0.06) return false;
    const e = camera.position.x;
    const n = -camera.position.z;
    // Render planar mirror whenever on roof, flying, or in south/west/water-plaza half where bay/water is in view
    if (!force && level === 'ground' && camera.position.y < 10 && n > 20 && e > -180) return false;
    camera.getWorldDirection(fwd);
    if (!force && fwd.y > 0.68) return false;
    return true;
  }

  function updateUniforms(elapsed, atm, useBloom) {
    uniforms.uTime.value = elapsed;
    uniforms.uSunDir.value.copy(atm.sunDir);
    uniforms.uSunGlow.value.copy(atm.sunGlow);
    uniforms.uSkyHoriz.value.copy(atm.skyHoriz);
    uniforms.uSkyTop.value.copy(atm.skyTop);
    uniforms.uWaterDeep.value.copy(atm.waterDeep);
    uniforms.uWaterShallow.value.copy(atm.waterShallow);
    uniforms.uSunsetMix.value = atm.sunsetMix;
    uniforms.uNightMix.value = atm.nightMix;
    uniforms.uShowMix.value = atm.showMix;
    uniforms.uOutputLinear.value = useBloom ? 1.0 : 0.0;
  }

  function renderReflection({camera, sky, atm, elapsed, fireworksFlashes, level, force = false}) {
    if (!shouldRender(camera, level, force)) {
      uniforms.uReflectEnabled.value = 0.0;
      return false;
    }
    frameTick++;
    // On mobile, update every 2nd frame unless forced (warp/QA)
    if (!force && touch && (frameTick & 1) === 1 && uniforms.uReflectEnabled.value > 0.5) {
      return true;
    }

    mirrorCam.fov = camera.fov;
    mirrorCam.aspect = camera.aspect;
    mirrorCam.near = Math.max(0.25, camera.near);
    mirrorCam.far = camera.far;
    mirrorCam.updateProjectionMatrix();

    mirrorCam.position.set(camera.position.x, 2 * WATER_LEVEL - camera.position.y, camera.position.z);
    camera.getWorldDirection(fwd);
    lookAtPt.set(
      mirrorCam.position.x + fwd.x,
      mirrorCam.position.y - fwd.y,
      mirrorCam.position.z + fwd.z
    );
    mirrorCam.up.set(0, 1, 0);
    mirrorCam.lookAt(lookAtPt);
    mirrorCam.updateMatrixWorld();

    reflectMatrix.copy(mirrorCam.projectionMatrix).multiply(mirrorCam.matrixWorldInverse);

    const prevTarget = renderer.getRenderTarget();
    const prevClips = renderer.clippingPlanes;
    const prevLocalClip = renderer.localClippingEnabled;
    const prevSkyPos = sky.position.clone();
    const prevVis = group.visible;

    // Hide water + unbind mirror texture during mirror pass -> zero WebGL feedback loop!
    group.visible = false;
    uniforms.uReflectMap.value = dummyTex;
    sky.position.copy(mirrorCam.position);
    sky.applyAtmosphere(atm, elapsed, fireworksFlashes, true);

    renderer.clippingPlanes = [clipPlane];
    renderer.localClippingEnabled = true;

    try {
      renderer.setRenderTarget(target);
      renderer.clear(true, true, false);
      renderer.render(scene, mirrorCam);
      uniforms.uReflectEnabled.value = 1.0;
    } finally {
      renderer.clippingPlanes = prevClips;
      renderer.localClippingEnabled = prevLocalClip;
      sky.position.copy(prevSkyPos);
      group.visible = prevVis;
      uniforms.uReflectMap.value = target.texture;
      renderer.setRenderTarget(prevTarget);
    }
    return true;
  }

  function disableReflection() {
    uniforms.uReflectEnabled.value = 0.0;
  }

  return {
    group,
    buildPolygons,
    resize,
    downgrade,
    updateUniforms,
    renderReflection,
    disableReflection,
    isReflecting: () => uniforms.uReflectEnabled.value > 0.5,
    dispose() {
      target.dispose();
      dummyTex.dispose();
      material.dispose();
      while (group.children.length) {
        const ch = group.children.pop();
        if (ch.geometry) ch.geometry.dispose();
      }
    },
  };
}
