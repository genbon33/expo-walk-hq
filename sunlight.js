import * as T from './three.module.min.js';

// Blender's East Gate sun in renderer coordinates (east, up, south).
export const sunDirection = new T.Vector3(.31598,.83249,-.45510).normalize();

const SUN_CONFIGS = [
  {key:'perimeter', center:[-48,4,-270], width:1930, height:1540, distance:1110, range:2190, mobile:1280, desktop:2560},
  {key:'venue', center:[410,2,-83], width:470, height:343, distance:275, range:545},
  {key:'entrance', center:[425,5,-53], width:62, height:62, distance:103, range:209},
  {key:'ring', center:[294,4,-45], width:105, height:96, distance:103, range:211},
];

// Store depth from static Blender meshes. Supports fast incremental rebaking
// when the sun moves across the sky during day/sunset transitions.
export function bakeVenueLighting(renderer, scene, tiles, touch, initialSun = sunDirection) {
  const depth = new T.ShaderMaterial({
    side:T.DoubleSide,
    vertexShader:`void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`
      void main(){
        float value=gl_FragCoord.z*255.;
        gl_FragColor=vec4(floor(value)/255.,fract(value),0.,1.);
      }`
  });
  const sw = Math.min(renderer.capabilities.maxTextureSize, touch ? 1024 : 2560);
  const targets = [];

  function createSlot(width, height, size) {
    const target = new T.WebGLRenderTarget(size, size, {
      minFilter:T.NearestFilter, magFilter:T.NearestFilter
    });
    targets.push(target);
    return {
      target,
      texture:target.texture,
      matrix:new T.Matrix4(),
      texel:1/size,
      size:new T.Vector2(width,height),
      camera:new T.OrthographicCamera(-width/2,width/2,height/2,-height/2,1,100),
    };
  }

  function renderSlot(slot, center, axis, distance, range, currentTiles) {
    const previous = renderer.getRenderTarget();
    const color = renderer.getClearColor(new T.Color());
    const alpha = renderer.getClearAlpha();
    const material = scene.overrideMaterial;
    const focus = new T.Vector3(...center);
    const cam = slot.camera;
    cam.far = range;
    cam.updateProjectionMatrix();
    cam.position.copy(focus).addScaledVector(axis, distance);
    cam.up.set(0, axis.y === 1 ? 0 : 1, axis.y === 1 ? -1 : 0);
    cam.lookAt(focus);
    cam.updateMatrixWorld();
    cam.layers.set(2);

    try {
      scene.overrideMaterial = depth;
      renderer.setClearColor(0xffffff, 1);
      currentTiles.forEach(tile => tile.layers.enable(2));
      renderer.setRenderTarget(slot.target);
      renderer.clear();
      renderer.render(scene, cam);
      slot.matrix.copy(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
    } finally {
      currentTiles.forEach(tile => tile.layers.disable(2));
      renderer.setRenderTarget(previous);
      renderer.setClearColor(color, alpha);
      scene.overrideMaterial = material;
    }
  }

  try {
    const result = {};
    for (const cfg of SUN_CONFIGS) {
      const size = cfg.mobile ? Math.min(renderer.capabilities.maxTextureSize, touch ? cfg.mobile : cfg.desktop) : sw;
      const slot = createSlot(cfg.width, cfg.height, size);
      renderSlot(slot, cfg.center, initialSun, cfg.distance, cfg.range, tiles);
      result[cfg.key] = slot;
    }
    const skySize = Math.min(renderer.capabilities.maxTextureSize, touch ? 768 : 1536);
    const skySlot = createSlot(432, 262, skySize);
    renderSlot(skySlot, [405, 2, -83], new T.Vector3(0, 1, 0), 57, 87, tiles);
    result.sky = skySlot;

    const lastSun = initialSun.clone().normalize();
    let pendingSlot = -1;
    const queuedSun = initialSun.clone().normalize();

    result.requestRebake = (sunDir, currentTiles) => {
      if (!currentTiles || !currentTiles.length) return;
      const dot = lastSun.dot(sunDir);
      if (dot > 0.9965 && pendingSlot < 0) return;
      queuedSun.copy(sunDir).normalize();
      if (pendingSlot < 0) pendingSlot = 0;
    };

    // Amortised 1-slot-per-frame rebake so 6-second sunset transitions never drop frames.
    result.stepRebake = (currentTiles, forceAll = false) => {
      if (pendingSlot < 0 || !currentTiles || !currentTiles.length) return false;
      if (forceAll) {
        for (let i = 0; i < SUN_CONFIGS.length; i++) {
          const cfg = SUN_CONFIGS[i];
          renderSlot(result[cfg.key], cfg.center, queuedSun, cfg.distance, cfg.range, currentTiles);
        }
        lastSun.copy(queuedSun);
        pendingSlot = -1;
        return true;
      }
      const cfg = SUN_CONFIGS[pendingSlot];
      renderSlot(result[cfg.key], cfg.center, queuedSun, cfg.distance, cfg.range, currentTiles);
      pendingSlot++;
      if (pendingSlot >= SUN_CONFIGS.length) {
        lastSun.copy(queuedSun);
        pendingSlot = -1;
      }
      return true;
    };

    result.rebakeAll = (sunDir, currentTiles) => {
      queuedSun.copy(sunDir).normalize();
      pendingSlot = 0;
      result.stepRebake(currentTiles, true);
    };

    result.dispose = () => {
      targets.forEach(t => t.dispose());
      depth.dispose();
    };

    return result;
  } catch (error) {
    targets.forEach(target => target.dispose());
    depth.dispose();
    throw error;
  }
}
