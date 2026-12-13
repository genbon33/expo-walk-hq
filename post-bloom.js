import * as T from './three.module.min.js';

// Mobile-friendly lightweight HDR Dual-Filter Bloom + AgX Tone Mapping pipeline.
// Keeps sunset glow, Grand Ring lights, fireworks & fountain LEDs cinematic without heavy GPU cost.
export function createPostBloom(renderer, touch) {
  const isWebGL2 = renderer.capabilities.isWebGL2;
  const hasHalfFloat = isWebGL2 && (
    renderer.extensions.has('EXT_color_buffer_half_float') ||
    renderer.extensions.has('EXT_color_buffer_float')
  );

  if (!hasHalfFloat) {
    return {
      enabled: false,
      resize() {},
      downgrade() {},
      render(scene, camera) { renderer.render(scene, camera); },
      dispose() {},
    };
  }

  const opts = {
    type: T.HalfFloatType,
    format: T.RGBAFormat,
    minFilter: T.LinearFilter,
    magFilter: T.LinearFilter,
    depthBuffer: false,
    stencilBuffer: false,
  };

  let sceneTarget = new T.WebGLRenderTarget(1, 1, {
    ...opts,
    depthBuffer: true,
    samples: (!touch && isWebGL2) ? 4 : 0,
  });

  // 4 progressive mip levels for silky-smooth wide bloom at minimal fillrate
  const levels = touch ? 3 : 4;
  const mipTargets = Array.from({length: levels}, () => new T.WebGLRenderTarget(1, 1, opts));

  const fsScene = new T.Scene();
  const fsCam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quadGeo = new T.PlaneGeometry(2, 2);

  const vert = `
    varying vec2 vUv;
    void main(){
      vUv=uv;
      gl_Position=vec4(position.xy,0.,1.);
    }`;

  const prefilterMat = new T.ShaderMaterial({
    uniforms: {
      tInput: {value: null},
      uTexel: {value: new T.Vector2()},
      uThreshold: {value: 0.9},
      uKnee: {value: 0.45},
    },
    depthTest: false, depthWrite: false, toneMapped: false,
    vertexShader: vert,
    fragmentShader: `
      uniform sampler2D tInput;
      uniform vec2 uTexel;
      uniform float uThreshold,uKnee;
      varying vec2 vUv;
      vec3 sampleClamped(vec2 uv){
        vec3 s=texture2D(tInput,uv).rgb;
        s=vec3(s.r>=0.0?s.r:0.0, s.g>=0.0?s.g:0.0, s.b>=0.0?s.b:0.0);
        return min(s,vec3(18.0));
      }
      void main(){
        // 4-tap box filter during downsample reduces firefly shimmer on mobile
        vec3 c=0.25*(
          sampleClamped(vUv+uTexel*vec2(-0.5,-0.5))+
          sampleClamped(vUv+uTexel*vec2( 0.5,-0.5))+
          sampleClamped(vUv+uTexel*vec2(-0.5, 0.5))+
          sampleClamped(vUv+uTexel*vec2( 0.5, 0.5))
        );
        float br=max(c.r,max(c.g,c.b));
        float soft=clamp(br-uThreshold+uKnee,0.,2.*uKnee);
        soft=(soft*soft)/(4.*uKnee+1e-5);
        float contrib=max(soft,br-uThreshold)/max(br,1e-5);
        gl_FragColor=vec4(c*contrib,1.);
      }`
  });

  const downMat = new T.ShaderMaterial({
    uniforms: {
      tInput: {value: null},
      uTexel: {value: new T.Vector2()},
    },
    depthTest: false, depthWrite: false, toneMapped: false,
    vertexShader: vert,
    fragmentShader: `
      uniform sampler2D tInput;
      uniform vec2 uTexel;
      varying vec2 vUv;
      void main(){
        vec3 sum=texture2D(tInput,vUv).rgb*0.5;
        sum+=texture2D(tInput,vUv+vec2( uTexel.x, uTexel.y)).rgb*0.125;
        sum+=texture2D(tInput,vUv+vec2(-uTexel.x, uTexel.y)).rgb*0.125;
        sum+=texture2D(tInput,vUv+vec2( uTexel.x,-uTexel.y)).rgb*0.125;
        sum+=texture2D(tInput,vUv+vec2(-uTexel.x,-uTexel.y)).rgb*0.125;
        gl_FragColor=vec4(sum,1.);
      }`
  });

  const upMat = new T.ShaderMaterial({
    uniforms: {
      tInput: {value: null},
      uTexel: {value: new T.Vector2()},
    },
    depthTest: false, depthWrite: false, toneMapped: false,
    transparent: true,
    blending: T.AdditiveBlending,
    vertexShader: vert,
    fragmentShader: `
      uniform sampler2D tInput;
      uniform vec2 uTexel;
      varying vec2 vUv;
      void main(){
        // 8-tap tent upsample for artifact-free cinematic halo
        vec3 sum=
          texture2D(tInput,vUv+vec2(-uTexel.x*2.,0.)).rgb+
          texture2D(tInput,vUv+vec2( uTexel.x*2.,0.)).rgb+
          texture2D(tInput,vUv+vec2(0.,-uTexel.y*2.)).rgb+
          texture2D(tInput,vUv+vec2(0., uTexel.y*2.)).rgb;
        sum+=2.*(
          texture2D(tInput,vUv+vec2(-uTexel.x,-uTexel.y)).rgb+
          texture2D(tInput,vUv+vec2( uTexel.x,-uTexel.y)).rgb+
          texture2D(tInput,vUv+vec2(-uTexel.x, uTexel.y)).rgb+
          texture2D(tInput,vUv+vec2( uTexel.x, uTexel.y)).rgb
        );
        gl_FragColor=vec4(sum*(1./12.)*0.62,1.);
      }`
  });

  // Final AgX Tone Mapping + Bloom Composite + Subtle Atmospheric Vignette + sRGB output
  const compositeMat = new T.ShaderMaterial({
    uniforms: {
      tScene: {value: null},
      tBloom: {value: null},
      uBloomStrength: {value: 0.25},
      uExposure: {value: Math.pow(2, 0.24)},
      uVignette: {value: 0.08},
    },
    depthTest: false, depthWrite: false, toneMapped: false,
    vertexShader: vert,
    fragmentShader: `
      uniform sampler2D tScene,tBloom;
      uniform float uBloomStrength,uExposure,uVignette;
      varying vec2 vUv;

      // Exact Three.js AgX tone mapping (Rec2020 inset/outset + pow 2.2 linearization)
      const mat3 LINEAR_SRGB_TO_LINEAR_REC2020=mat3(
        vec3(0.6274, 0.0691, 0.0164),
        vec3(0.3293, 0.9195, 0.0880),
        vec3(0.0433, 0.0113, 0.8956)
      );
      const mat3 LINEAR_REC2020_TO_LINEAR_SRGB=mat3(
        vec3( 1.6605,-0.1246,-0.0182),
        vec3(-0.5876, 1.1329,-0.1006),
        vec3(-0.0728,-0.0083, 1.1187)
      );
      const mat3 AgXInsetMatrix=mat3(
        vec3(0.856627153315983,  0.137318972929847,  0.11189821299995),
        vec3(0.0951212405381588, 0.761241990602591,  0.0767994186031903),
        vec3(0.0482516061458583, 0.101439036467562,  0.811302368396859)
      );
      const mat3 AgXOutsetMatrix=mat3(
        vec3( 1.1271005818144368, -0.1413297634984383, -0.14132976349843826),
        vec3(-0.11060664309660323, 1.157823702216272,  -0.11060664309660294),
        vec3(-0.016493938717834573,-0.016493938717834257, 1.2519364065950405)
      );
      vec3 agxDefaultContrastApprox(vec3 x){
        vec3 x2=x*x, x4=x2*x2;
        return +15.5*x4*x2 - 40.14*x4*x + 31.96*x4 - 6.868*x2*x + 0.4298*x2 + 0.1191*x - 0.00232;
      }
      vec3 agx(vec3 color){
        color=LINEAR_SRGB_TO_LINEAR_REC2020*max(color,vec3(0.));
        color=AgXInsetMatrix*color;
        color=max(color,vec3(1e-10));
        color=log2(color);
        color=(color-(-12.47393))/(4.026069-(-12.47393));
        color=clamp(color,0.,1.);
        color=agxDefaultContrastApprox(color);
        color=AgXOutsetMatrix*color;
        color=pow(max(vec3(0.),color),vec3(2.2));
        color=LINEAR_REC2020_TO_LINEAR_SRGB*color;
        return clamp(color,0.,1.);
      }
      vec3 linearToSrgb(vec3 c){
        c=clamp(c,0.,1.);
        vec3 lo=c*12.92;
        vec3 hi=1.055*pow(c,vec3(1./2.4))-0.055;
        return mix(lo,hi,step(vec3(0.0031308),c));
      }

      void main(){
        vec3 sceneCol=texture2D(tScene,vUv).rgb;
        vec3 bloomCol=texture2D(tBloom,vUv).rgb;
        sceneCol=vec3(sceneCol.r>=0.0?sceneCol.r:0.0, sceneCol.g>=0.0?sceneCol.g:0.0, sceneCol.b>=0.0?sceneCol.b:0.0);
        bloomCol=vec3(bloomCol.r>=0.0?bloomCol.r:0.0, bloomCol.g>=0.0?bloomCol.g:0.0, bloomCol.b>=0.0?bloomCol.b:0.0);
        vec3 hdr=(sceneCol+bloomCol*uBloomStrength)*uExposure;
        vec3 mapped=agx(hdr);
        // Gentle vibrancy preservation on saturated fireworks & sunset
        float lum=dot(mapped,vec3(0.2126,0.7152,0.0722));
        mapped=clamp(mix(vec3(lum),mapped,1.08),0.,1.);
        // Subtle cinematic vignette
        vec2 centered=vUv-0.5;
        float vig=1.-dot(centered,centered)*uVignette;
        mapped*=clamp(vig,0.76,1.0);
        gl_FragColor=vec4(linearToSrgb(mapped),1.);
      }`
  });

  const quad = new T.Mesh(quadGeo, prefilterMat);
  quad.frustumCulled = false;
  fsScene.add(quad);

  let bloomScale = touch ? 0.8 : 1.0;
  let activeLevels = levels;
  let disabled = false;
  let lastW = 1, lastH = 1;

  function resize(pixelW, pixelH) {
    lastW = Math.max(1, Math.round(pixelW));
    lastH = Math.max(1, Math.round(pixelH));
    sceneTarget.setSize(lastW, lastH);
    let mw = Math.max(2, Math.round(lastW * 0.5 * bloomScale));
    let mh = Math.max(2, Math.round(lastH * 0.5 * bloomScale));
    for (let i = 0; i < levels; i++) {
      mipTargets[i].setSize(mw, mh);
      mw = Math.max(2, Math.round(mw * 0.5));
      mh = Math.max(2, Math.round(mh * 0.5));
    }
  }

  function downgrade() {
    if (disabled) return;
    if (bloomScale > 0.6) {
      bloomScale = 0.55;
      activeLevels = Math.max(2, levels - 1);
      resize(lastW, lastH);
    } else if (touch) {
      disabled = true;
    }
  }

  function render(scene, camera, atm) {
    if (disabled) {
      renderer.render(scene, camera);
      return;
    }
    const drawW = renderer.domElement.width;
    const drawH = renderer.domElement.height;
    if (drawW !== lastW || drawH !== lastH) resize(drawW, drawH);

    // 1. Render full HDR scene
    renderer.setRenderTarget(sceneTarget);
    renderer.clear(true, true, true);
    renderer.render(scene, camera);

    // 2. Prefilter + Downsample chain
    const prevAutoClear = renderer.autoClear;
    renderer.autoClear = false;
    try {
      prefilterMat.uniforms.tInput.value = sceneTarget.texture;
      prefilterMat.uniforms.uTexel.value.set(1 / lastW, 1 / lastH);
      prefilterMat.uniforms.uThreshold.value = atm.bloomThreshold;
      quad.material = prefilterMat;
      renderer.setRenderTarget(mipTargets[0]);
      renderer.render(fsScene, fsCam);

      quad.material = downMat;
      for (let i = 1; i < activeLevels; i++) {
        const prev = mipTargets[i - 1];
        downMat.uniforms.tInput.value = prev.texture;
        downMat.uniforms.uTexel.value.set(1 / prev.width, 1 / prev.height);
        renderer.setRenderTarget(mipTargets[i]);
        renderer.render(fsScene, fsCam);
      }

      // 3. Progressive Additive Upsample chain (preserve existing mip content!)
      quad.material = upMat;
      for (let i = activeLevels - 1; i >= 1; i--) {
        const src = mipTargets[i];
        const dst = mipTargets[i - 1];
        upMat.uniforms.tInput.value = src.texture;
        upMat.uniforms.uTexel.value.set(1 / src.width, 1 / src.height);
        renderer.setRenderTarget(dst);
        renderer.render(fsScene, fsCam);
      }

      // 4. Composite HDR scene + bloom -> AgX tone map -> screen
      compositeMat.uniforms.tScene.value = sceneTarget.texture;
      compositeMat.uniforms.tBloom.value = mipTargets[0].texture;
      compositeMat.uniforms.uBloomStrength.value = atm.bloomStrength;
      compositeMat.uniforms.uExposure.value = atm.exposure;
      compositeMat.uniforms.uVignette.value = 0.08 + 0.34 * Math.max(atm.sunsetMix, atm.nightMix);
      quad.material = compositeMat;
      renderer.setRenderTarget(null);
      renderer.render(fsScene, fsCam);
    } finally {
      renderer.autoClear = prevAutoClear;
    }
  }

  return {
    get enabled() { return !disabled; },
    resize,
    downgrade,
    render,
    dispose() {
      sceneTarget.dispose();
      mipTargets.forEach(t => t.dispose());
      quadGeo.dispose();
      prefilterMat.dispose();
      downMat.dispose();
      upMat.dispose();
      compositeMat.dispose();
    },
  };
}
