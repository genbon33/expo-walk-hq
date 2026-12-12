import * as T from './three.module.min.js';

const COMP_INFO = {
  5120: {Ctor: Int8Array, size: 1},
  5121: {Ctor: Uint8Array, size: 1},
  5122: {Ctor: Int16Array, size: 2},
  5123: {Ctor: Uint16Array, size: 2},
  5125: {Ctor: Uint32Array, size: 4},
  5126: {Ctor: Float32Array, size: 4},
};

const TYPE_COUNTS = {
  SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16,
};

const WRAP_MAP = {
  33071: T.ClampToEdgeWrapping,
  33648: T.MirroredRepeatWrapping,
  10497: T.RepeatWrapping,
};

const FILTER_MAP = {
  9728: T.NearestFilter,
  9729: T.LinearFilter,
  9984: T.NearestMipmapNearestFilter,
  9985: T.LinearMipmapNearestFilter,
  9986: T.NearestMipmapLinearFilter,
  9987: T.LinearMipmapLinearFilter,
};

async function decodeImageBlob(blob) {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(blob);
    } catch (_) {}
  }
  return await new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = (e) => { URL.revokeObjectURL(url); reject(e); };
    img.src = url;
  });
}

export async function loadTextureWebP(url, {colorSpace = T.SRGBColorSpace, flipY = false, channel = 0, anisotropy = 4} = {}) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Texture load failed (${res.status}): ${url}`);
  const blob = await res.blob();
  const bmp = await decodeImageBlob(blob);
  const tex = new T.Texture(bmp);
  tex.flipY = flipY;
  tex.colorSpace = colorSpace;
  tex.channel = channel;
  tex.wrapS = T.ClampToEdgeWrapping;
  tex.wrapT = T.ClampToEdgeWrapping;
  tex.minFilter = T.LinearMipmapLinearFilter;
  tex.magFilter = T.LinearFilter;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Compact, zero-dependency GLB 2.0 loader for Blender-exported PBR + UV2 architectures.
 * Supports EXT_texture_webp, KHR_materials_transmission, KHR_materials_ior,
 * KHR_materials_emissive_strength, KHR_texture_transform, TEXCOORD_0/1, and node extras.
 */
export async function loadGLB(url, {anisotropy = 8, onProgress = null} = {}) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`GLB load failed (${res.status}): ${url}`);
  let buf = await res.arrayBuffer();
  if (onProgress) onProgress(0.35);

  // Transparently decompress gzip-wrapped GLB (.glb.bin) via native DecompressionStream
  const sig = new Uint8Array(buf, 0, 2);
  if (sig[0] === 0x1f && sig[1] === 0x8b) {
    const ds = new DecompressionStream('gzip');
    buf = await new Response(new Blob([buf]).stream().pipeThrough(ds)).arrayBuffer();
  }
  if (onProgress) onProgress(0.5);

  const dv = new DataView(buf);
  const magic = dv.getUint32(0, true);
  const version = dv.getUint32(4, true);
  if (magic !== 0x46546C67 || version !== 2) {
    throw new Error('Invalid GLB 2.0 file');
  }

  let offset = 12;
  let gltf = null;
  let binOffset = 0;
  let binLength = 0;
  while (offset < buf.byteLength) {
    const chunkLen = dv.getUint32(offset, true);
    const chunkType = dv.getUint32(offset + 4, true);
    offset += 8;
    if (chunkType === 0x4E4F534A) { // JSON
      const jsonBytes = new Uint8Array(buf, offset, chunkLen);
      gltf = JSON.parse(new TextDecoder('utf-8').decode(jsonBytes));
    } else if (chunkType === 0x004E4942) { // BIN
      binOffset = offset;
      binLength = chunkLen;
    }
    offset += chunkLen;
  }
  if (!gltf) throw new Error('Missing JSON chunk in GLB');

  const bufferViews = gltf.bufferViews || [];
  const accessors = gltf.accessors || [];
  const imagesDef = gltf.images || [];
  const samplersDef = gltf.samplers || [];
  const texturesDef = gltf.textures || [];
  const materialsDef = gltf.materials || [];
  const meshesDef = gltf.meshes || [];
  const nodesDef = gltf.nodes || [];

  function readAccessor(idx) {
    const acc = accessors[idx];
    const bv = bufferViews[acc.bufferView];
    const info = COMP_INFO[acc.componentType];
    const itemSize = TYPE_COUNTS[acc.type];
    const count = acc.count;
    const elemBytes = info.size * itemSize;
    const stride = bv.byteStride || elemBytes;
    const start = binOffset + (bv.byteOffset || 0) + (acc.byteOffset || 0);

    let array;
    if (stride === elemBytes && (start % info.size === 0)) {
      array = new info.Ctor(buf, start, count * itemSize);
    } else {
      array = new info.Ctor(count * itemSize);
      for (let i = 0; i < count; i++) {
        const base = start + i * stride;
        for (let k = 0; k < itemSize; k++) {
          const p = base + k * info.size;
          let v = 0;
          switch (acc.componentType) {
            case 5120: v = dv.getInt8(p); break;
            case 5121: v = dv.getUint8(p); break;
            case 5122: v = dv.getInt16(p, true); break;
            case 5123: v = dv.getUint16(p, true); break;
            case 5125: v = dv.getUint32(p, true); break;
            case 5126: v = dv.getFloat32(p, true); break;
          }
          array[i * itemSize + k] = v;
        }
      }
    }
    return {array, itemSize, normalized: !!acc.normalized};
  }

  // Decode all embedded images in parallel (supports WebP, PNG, JPEG)
  const decodedImages = await Promise.all(imagesDef.map(async (imgDef) => {
    const bv = bufferViews[imgDef.bufferView];
    const bytes = new Uint8Array(buf, binOffset + (bv.byteOffset || 0), bv.byteLength);
    const blob = new Blob([bytes], {type: imgDef.mimeType || 'image/webp'});
    return await decodeImageBlob(blob);
  }));
  if (onProgress) onProgress(0.75);

  const texCache = new Map();
  function getTexture(texInfo, colorSpace) {
    if (!texInfo) return null;
    const key = `${texInfo.index}_${colorSpace}_${texInfo.texCoord || 0}_${JSON.stringify(texInfo.extensions || null)}`;
    if (texCache.has(key)) return texCache.get(key);

    const texDef = texturesDef[texInfo.index];
    if (!texDef) return null;
    const imgIdx = texDef.extensions?.EXT_texture_webp?.source ?? texDef.source;
    const img = decodedImages[imgIdx];
    if (!img) return null;

    const tex = new T.Texture(img);
    tex.flipY = false;
    tex.colorSpace = colorSpace;
    tex.channel = texInfo.texCoord || 0;

    const samp = samplersDef[texDef.sampler] || {};
    tex.wrapS = WRAP_MAP[samp.wrapS] ?? T.RepeatWrapping;
    tex.wrapT = WRAP_MAP[samp.wrapT] ?? T.RepeatWrapping;
    tex.minFilter = FILTER_MAP[samp.minFilter] ?? T.LinearMipmapLinearFilter;
    tex.magFilter = FILTER_MAP[samp.magFilter] ?? T.LinearFilter;
    tex.anisotropy = anisotropy;

    const xform = texInfo.extensions?.KHR_texture_transform;
    if (xform) {
      if (xform.offset) tex.offset.set(xform.offset[0], xform.offset[1]);
      if (xform.scale) tex.repeat.set(xform.scale[0], xform.scale[1]);
      if (xform.rotation) tex.rotation = xform.rotation;
      if (xform.texCoord !== undefined) tex.channel = xform.texCoord;
    }

    tex.needsUpdate = true;
    texCache.set(key, tex);
    return tex;
  }

  // Build Three.js PBR materials
  const materials = materialsDef.map((md) => {
    const pbr = md.pbrMetallicRoughness || {};
    const ext = md.extensions || {};
    const trans = ext.KHR_materials_transmission;
    const iorExt = ext.KHR_materials_ior;
    const emExt = ext.KHR_materials_emissive_strength;
    const usePhysical = !!(trans && trans.transmissionFactor > 0.01);

    const params = {
      name: md.name || '',
      side: md.doubleSided ? T.DoubleSide : T.FrontSide,
      metalness: pbr.metallicFactor !== undefined ? pbr.metallicFactor : 1.0,
      roughness: pbr.roughnessFactor !== undefined ? pbr.roughnessFactor : 1.0,
    };

    const bc = pbr.baseColorFactor || [1, 1, 1, 1];
    params.color = new T.Color().setRGB(bc[0], bc[1], bc[2], T.LinearSRGBColorSpace);
    if (bc[3] < 1.0) params.opacity = bc[3];

    if (md.alphaMode === 'BLEND') {
      params.transparent = true;
    } else if (md.alphaMode === 'MASK') {
      params.alphaTest = md.alphaCutoff !== undefined ? md.alphaCutoff : 0.5;
    }

    if (pbr.baseColorTexture) {
      params.map = getTexture(pbr.baseColorTexture, T.SRGBColorSpace);
    }
    if (pbr.metallicRoughnessTexture) {
      const mrTex = getTexture(pbr.metallicRoughnessTexture, T.NoColorSpace);
      params.roughnessMap = mrTex;
      params.metalnessMap = mrTex;
    }
    if (md.normalTexture) {
      params.normalMap = getTexture(md.normalTexture, T.NoColorSpace);
      const ns = md.normalTexture.scale !== undefined ? md.normalTexture.scale : 1.0;
      params.normalScale = new T.Vector2(ns, ns);
    }
    if (md.occlusionTexture) {
      params.aoMap = getTexture(md.occlusionTexture, T.NoColorSpace);
      params.aoMapIntensity = md.occlusionTexture.strength !== undefined ? md.occlusionTexture.strength : 1.0;
    }
    if (md.emissiveFactor) {
      params.emissive = new T.Color().setRGB(md.emissiveFactor[0], md.emissiveFactor[1], md.emissiveFactor[2], T.LinearSRGBColorSpace);
      params.emissiveIntensity = emExt?.emissiveStrength ?? 1.0;
    }
    if (md.emissiveTexture) {
      params.emissiveMap = getTexture(md.emissiveTexture, T.SRGBColorSpace);
    }

    if (usePhysical) {
      params.transmission = trans.transmissionFactor;
      params.ior = iorExt?.ior ?? 1.5;
      params.thickness = 0.06;
      params.specularIntensity = 1.0;
      return new T.MeshPhysicalMaterial(params);
    }
    return new T.MeshStandardMaterial(params);
  });

  const defaultMat = new T.MeshStandardMaterial({color: 0xcccccc, roughness: 0.7});

  // Build BufferGeometries per mesh primitive
  const meshPrimitives = meshesDef.map((meshDef) => {
    return (meshDef.primitives || []).map((prim) => {
      const geo = new T.BufferGeometry();
      const attrs = prim.attributes || {};
      const attrMap = {
        POSITION: 'position',
        NORMAL: 'normal',
        TANGENT: 'tangent',
        TEXCOORD_0: 'uv',
        TEXCOORD_1: 'uv1',
        COLOR_0: 'color',
      };
      for (const [gName, tName] of Object.entries(attrMap)) {
        if (attrs[gName] === undefined) continue;
        const {array, itemSize, normalized} = readAccessor(attrs[gName]);
        geo.setAttribute(tName, new T.BufferAttribute(array, itemSize, normalized));
      }
      if (prim.indices !== undefined) {
        const {array} = readAccessor(prim.indices);
        geo.setIndex(new T.BufferAttribute(array, 1));
      }
      if (!geo.attributes.normal) {
        geo.computeVertexNormals();
      }
      geo.computeBoundingSphere();
      const mat = prim.material !== undefined ? materials[prim.material] : defaultMat;
      return {geo, mat};
    });
  });

  // Build scene graph
  function buildNode(nodeIdx) {
    const nd = nodesDef[nodeIdx];
    let obj;
    if (nd.mesh !== undefined) {
      const prims = meshPrimitives[nd.mesh];
      if (prims.length === 1) {
        obj = new T.Mesh(prims[0].geo, prims[0].mat);
      } else {
        obj = new T.Group();
        for (const p of prims) {
          const m = new T.Mesh(p.geo, p.mat);
          m.name = nd.name || '';
          if (nd.extras) m.userData = {...nd.extras};
          obj.add(m);
        }
      }
    } else {
      obj = new T.Group();
    }
    obj.name = nd.name || '';
    if (nd.extras) obj.userData = {...nd.extras};

    if (nd.matrix) {
      const m4 = new T.Matrix4().fromArray(nd.matrix);
      m4.decompose(obj.position, obj.quaternion, obj.scale);
    } else {
      if (nd.translation) obj.position.fromArray(nd.translation);
      if (nd.rotation) obj.quaternion.fromArray(nd.rotation);
      if (nd.scale) obj.scale.fromArray(nd.scale);
    }
    if (nd.children) {
      for (const cIdx of nd.children) {
        obj.add(buildNode(cIdx));
      }
    }
    return obj;
  }

  const root = new T.Group();
  root.name = 'GLBRoot';
  const sceneDef = (gltf.scenes || [])[gltf.scene || 0];
  if (sceneDef && sceneDef.nodes) {
    for (const ni of sceneDef.nodes) {
      root.add(buildNode(ni));
    }
  }
  if (onProgress) onProgress(1.0);
  return {scene: root, materials, textures: [...texCache.values()]};
}
