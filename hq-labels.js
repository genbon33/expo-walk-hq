import * as T from './three.module.min.js';

// Non-overlapping 3D-projected floating pavilion name badges for ExpoWalkHQ.
// Projects real Expo 2025 facility anchors above rooflines with clean distance filtering and tap-to-guide support.

const PRIORITY_SITES = [
  {id: 'sumitomo', name: '住友館', e: 417.0, n: 34.7, z: 16.5, range: 165},
  {id: 'eastgate', name: '東ゲート', e: 555.5, n: 146.3, z: 10.0, range: 170},
  {id: 'east_info', name: '東ゲート広場案内所', e: 498.8, n: 84.6, z: 6.5, range: 115},
  {id: 'electric_pavilion', name: '電力館', e: 368.8, n: 30.4, z: 16.5, range: 140},
  {id: 'ntt', name: 'NTTパビリオン', e: 407.2, n: 175.0, z: 13.0, range: 150},
  {id: 'healthcare', name: '大阪ヘルスケア', e: 341.2, n: 172.2, z: 18.0, range: 165},
  {id: 'japan_pavilion', name: '日本館', e: 390.0, n: -86.0, z: 15.0, range: 170},
  {id: 'nomo_pavilion', name: 'ノモの国', e: 501.3, n: -18.3, z: 12.5, range: 140},
  {id: 'fr_pavilion', name: 'フランス館', e: 184.8, n: -3.9, z: 16.5, range: 145},
  {id: 'usa_pavilion', name: 'アメリカ館', e: 173.4, n: 28.7, z: 17.5, range: 145},
  {id: 'my_pavilion', name: 'マレーシア館', e: 215.0, n: 128.1, z: 14.5, range: 135},
  {id: 'china_pavilion', name: '中国館', e: 68.6, n: -20.0, z: 16.0, range: 150},
  {id: 'de_pavilion', name: 'ドイツ館', e: 161.0, n: 209.1, z: 14.5, range: 145},
  {id: 'kr_pavilion', name: '韓国館', e: 128.9, n: 213.5, z: 15.0, range: 145},
  {id: 'nu_pavilion', name: 'null²', e: -17.0, n: -151.5, z: 14.5, range: 155},
  {id: 'water_plaza', name: 'ウォータープラザ', e: -66.7, n: -215.0, z: 15.5, range: 230},
  {id: 'saudi_pavilion', name: 'サウジアラビア館', e: -70.6, n: 235.3, z: 15.0, range: 145},
  {id: 'au_pavilion', name: 'オーストラリア館', e: -127.6, n: 252.4, z: 14.0, range: 140},
  {id: 'uk_pavilion', name: '英国館', e: -173.4, n: -102.6, z: 14.5, range: 140},
  {id: 'italy_pavilion', name: 'イタリア館', e: -240.7, n: 60.3, z: 16.5, range: 160},
  {id: 'singapore_pavilion', name: 'シンガポール館', e: -279.0, n: 3.5, z: 17.0, range: 155},
  {id: 'nl_pavilion', name: 'オランダ館', e: -277.8, n: -35.0, z: 15.0, range: 140},
  {id: 'westgate', name: '西ゲート', e: -589.7, n: 285.8, z: 11.0, range: 180},
  {id: 'fc_pavilion', name: '未来の都市', e: -672.9, n: 607.0, z: 14.5, range: 195},
  {id: 'matsuri_arena', name: 'Matsuri', e: -757.0, n: 418.2, z: 13.0, range: 170},
];

export function createPavilionLabels(layerEl, sitePlaces = [], onClickPlace = null) {
  const seen = new Set();
  const entries = [];

  const addEntry = (item) => {
    const key = item.name.replace(/パビリオン$/, '館');
    if (seen.has(key)) return;
    seen.add(key);
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'hq-label';
    el.textContent = item.name;
    el.hidden = true;
    if (onClickPlace && item.goal) {
      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        onClickPlace(item);
      });
    }
    layerEl.appendChild(el);
    entries.push({
      ...item,
      el,
      pt: new T.Vector3(item.e, item.z, -item.n),
    });
  };

  const placeById = new Map(sitePlaces.map((p) => [p.id, p]));
  for (const ps of PRIORITY_SITES) {
    const match = placeById.get(ps.id);
    addEntry({...ps, goal: match?.goal || [ps.e, ps.n], priority: 1});
  }
  for (const pl of sitePlaces) {
    if (!pl.name || /トイレ|フードトラック|e Mover|休憩所|停留所/.test(pl.name)) continue;
    addEntry({
      id: pl.id,
      name: pl.name.replace(/パビリオン$/, '館'),
      e: pl.point[0],
      n: pl.point[1],
      z: 11.5,
      range: 105,
      goal: pl.goal,
      priority: 0,
    });
  }

  let enabled = true;
  const proj = new T.Vector3();
  const measureCtx = document.createElement('canvas').getContext('2d');

  function setEnabled(on) {
    enabled = !!on;
    layerEl.hidden = !enabled;
  }

  function update(camera, level) {
    if (!enabled) return;
    const w = innerWidth, h = innerHeight;
    const small = w < 720;
    const maxLabels = small ? 3 : 5;
    const roofBoost = level === 'roof' ? 1.45 : 1.0;
    const camE = camera.position.x;
    const camN = -camera.position.z;

    const candidates = [];
    for (const a of entries) {
      a.el.hidden = true;
      const d = Math.hypot(a.e - camE, a.n - camN);
      if (d < 10 || d > a.range * roofBoost) continue;
      proj.copy(a.pt).project(camera);
      if (proj.z < 0 || proj.z > 1 || Math.abs(proj.x) > 0.94 || proj.y < -0.58 || proj.y > 0.78) continue;
      const sx = (proj.x * 0.5 + 0.5) * w;
      const sy = (0.5 - proj.y * 0.5) * h;
      if (sy < 68 || sy > h - 108) continue;
      candidates.push({a, d, sx, sy});
    }

    candidates.sort((u, v) => (v.a.priority - u.a.priority) * 35 + (u.d - v.d));

    measureCtx.font = `700 ${small ? 11.5 : 12.5}px "Hiragino Sans","Yu Gothic UI",sans-serif`;
    const placed = [];
    let count = 0;
    for (const {a, sx, sy} of candidates) {
      const tw = measureCtx.measureText(a.name).width + 22;
      const th = 26;
      const left = Math.max(10, Math.min(w - tw - 10, sx - tw * 0.5));
      const top = sy - th - 8;
      if (top < 62) continue;
      if (placed.some((b) => left < b.r + 8 && left + tw > b.l - 8 && top < b.b + 8 && top + th > b.t - 8)) continue;
      placed.push({l: left, r: left + tw, t: top, b: top + th});
      a.el.hidden = false;
      a.el.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
      count++;
      if (count >= maxLabels) break;
    }
  }

  return {
    update,
    setEnabled,
    isEnabled: () => enabled,
  };
}
