import * as T from './three.module.min.js';

// Planar reflection renderer for Water Plaza & Connected Sea (y ≈ +0.034 m).
// Renders a mirrored low-res HDR pass of the sky, Grand Ring, pavilions, fireworks & fountains.
export const WATER_LEVEL = 0.034;

export function createWaterReflection(renderer, touch) {
  const isWebGL2 = renderer.capabilities.isWebGL2;
  const hasHalfFloat = isWebGL2 && (
    renderer.extensions.has('EXT_color_buffer_half_float') ||
    renderer.extensions.has('EXT_color_buffer_float')
  );

  const maxSide = touch ? 280 : 680;
  let width = maxSide, height = Math.round(maxSide * 0.65);

  const target = new T.WebGLRenderTarget(width, height, {
    type: hasHalfFloat ? T.HalfFloatType : T.UnsignedByteType,
    format: T.RGBAFormat,
    minFilter: T.LinearFilter,
    magFilter: T.LinearFilter,
    depthBuffer: true,
    stencilBuffer: false,
  });

  const mirrorCam = new T.PerspectiveCamera(58, 1, 0.25, 2600);
  const reflectMatrix = new T.Matrix4();
  const fwd = new T.Vector3();
  const lookAtPt = new T.Vector3();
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
    if (qualityScale > 0.68) {
      qualityScale = Math.max(0.62, qualityScale * 0.78);
    } else if (touch) {
      disabled = true;
    }
  }

  function shouldRender(camera, level, force) {
    if (disabled) return false;
    if (camera.position.y < WATER_LEVEL + 0.05) return false;
    // Always reflect on roof or in the southern/western half where Water Plaza / Osaka Bay is visible
    const e = camera.position.x;
    const n = -camera.position.z;
    if (!force && level === 'ground' && n > -20 && e > -180) return false;
    camera.getWorldDirection(fwd);
    if (!force && fwd.y > 0.62) return false;
    return true;
  }

  function render({scene, camera, skybox, venueMat, hiddenNodes, level, force = false}) {
    if (!shouldRender(camera, level, force)) {
      venueMat.uniforms.uReflectEnabled.value = 0.0;
      return false;
    }

    frameTick++;
    // On mobile, update the mirror every 2nd frame unless forced (e.g. jump/QA)
    if (!force && touch && (frameTick & 1) === 1 && venueMat.uniforms.uReflectEnabled.value > 0.5) {
      return true;
    }

    // Build mirrored camera across y = WATER_LEVEL (keeps right-handed winding!)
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
    venueMat.uniforms.uReflectMatrix.value.copy(reflectMatrix);

    // Prepare reflection pass state (unbind target.texture before rendering into target to prevent WebGL feedback loop!)
    const prevTarget = renderer.getRenderTarget();
    const prevSkyPos = skybox.position.clone();
    const prevStates = hiddenNodes.map(node => [node, node.visible]);
    for (const node of hiddenNodes) node.visible = false;

    const prevLinear = venueMat.uniforms.uOutputLinear.value;
    const prevSkyLinear = skybox.material.uniforms.uOutputLinear.value;
    if (venueMat.userData?.dummyReflect) {
      venueMat.uniforms.uReflectMap.value = venueMat.userData.dummyReflect;
    }
    venueMat.uniforms.uReflecting.value = 1.0;
    venueMat.uniforms.uClipY.value = WATER_LEVEL - 0.12;
    venueMat.uniforms.uOutputLinear.value = 1.0;
    skybox.material.uniforms.uOutputLinear.value = 1.0;
    skybox.position.copy(mirrorCam.position);

    try {
      renderer.setRenderTarget(target);
      renderer.clear(true, true, false);
      renderer.render(scene, mirrorCam);
      venueMat.uniforms.uReflectEnabled.value = 1.0;
    } finally {
      venueMat.uniforms.uReflecting.value = 0.0;
      venueMat.uniforms.uClipY.value = -999.0;
      venueMat.uniforms.uOutputLinear.value = prevLinear;
      skybox.material.uniforms.uOutputLinear.value = prevSkyLinear;
      skybox.position.copy(prevSkyPos);
      for (const [node, vis] of prevStates) node.visible = vis;
      renderer.setRenderTarget(prevTarget);
      venueMat.uniforms.uReflectMap.value = target.texture;
    }
    return true;
  }

  return {
    texture: target.texture,
    reflectMatrix,
    resize,
    render,
    downgrade,
    dispose() { target.dispose(); },
  };
}
