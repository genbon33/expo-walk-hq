import {isWalkable, canStep, distance} from './navigation.js';

// Sleek Dark-Glass Minimap + Interactive Full-Venue Map for ExpoWalkHQ
// Renders real venue coastline, Connected Sea, Water Plaza, Forest of Tranquility, Grand Ring (2km),
// precision walkable plaza layer, live guided route, goal pin, and player yaw arrow.

const KEY_LABELS = [
  ['eastgate', '東ゲート'],
  ['sumitomo', '住友館'],
  ['japan_pavilion', '日本館'],
  ['healthcare', '大阪ヘルスケア'],
  ['fr_pavilion', 'フランス'],
  ['usa_pavilion', 'アメリカ'],
  ['nu_pavilion', 'null²'],
  ['italy_pavilion', 'イタリア'],
  ['westgate', '西ゲート'],
  ['fc_pavilion', '未来の都市'],
  ['matsuri_arena', 'Matsuri'],
  ['wind_plaza', '風の広場'],
];

export function buildWalkLayer(samples, {width, height, minE, maxN, cell}, stride = 4) {
  const cw = Math.ceil(width / stride);
  const ch = Math.ceil(height / stride);
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(cw, ch);
  for (let j = 0; j < height; j += stride) {
    for (let i = 0; i < width; i += stride) {
      const id = j * width + i;
      const v = samples[id];
      if (!isWalkable(v)) continue;
      const at = ((j / stride) * cw + (i / stride)) * 4;
      const edge = i === 0 || j === 0 || i + stride >= width || j + stride >= height ||
        !canStep(v, samples[id - 1]) || !canStep(v, samples[id + 1]) ||
        !canStep(v, samples[id - width]) || !canStep(v, samples[id + width]);
      if (edge) {
        img.data[at] = 192; img.data[at + 1] = 152; img.data[at + 2] = 96; img.data[at + 3] = 145;
      } else {
        img.data[at] = 74; img.data[at + 1] = 166; img.data[at + 2] = 152; img.data[at + 3] = 108;
      }
    }
  }
  ctx.putImageData(img, 0, 0);
  const step = cell * stride;
  return {canvas, cell: step, west: minE - step * 0.5, north: maxN + step * 0.5};
}

export function drawHQMap(canvas, {
  e, n, yaw, level, route = [], goal = null,
  meta, walkLayer, zoom = false, isMini = false,
}) {
  if (!canvas || !meta) return null;
  const ctx = canvas.getContext('2d');
  const w = canvas.width, h = canvas.height;

  const west = -880, east = 660, south = -360, north = 720;
  let s, e0, n0;
  if (isMini) {
    s = level === 'roof' ? w / 760 : w / 340;
    e0 = level === 'roof' ? 0 : e;
    n0 = level === 'roof' ? 0 : n;
  } else if (zoom) {
    s = Math.min(w, h) / 360;
    e0 = e;
    n0 = n;
  } else {
    s = Math.min((w - 36) / (east - west), (h - 36) / (north - south));
    e0 = (west + east) * 0.5;
    n0 = (south + north) * 0.5;
  }

  const X = (ex) => w * 0.5 + (ex - e0) * s;
  const Y = (ny) => h * 0.5 + (n0 - ny) * s;

  const tracePoly = (pts) => {
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const [px, py] = pts[i];
      if (i) ctx.lineTo(X(px), Y(py)); else ctx.moveTo(X(px), Y(py));
    }
    ctx.closePath();
  };

  // Deep maritime dark-slate theme matching ExpoWalkHQ HUD
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#0e2538';
  ctx.fillRect(0, 0, w, h);

  // Yumeshima coastline land
  if (meta.coastline?.length) {
    tracePoly(meta.coastline);
    ctx.fillStyle = '#1b2b39';
    ctx.fill();
    ctx.strokeStyle = 'rgba(130, 178, 210, 0.25)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  // Connected Sea + Water Plaza + Forest of Tranquility
  if (meta.landscape?.sea) {
    tracePoly(meta.landscape.sea);
    ctx.fillStyle = '#11344d';
    ctx.fill();
  }
  if (meta.landscape?.plaza) {
    tracePoly(meta.landscape.plaza);
    ctx.fillStyle = '#164564';
    ctx.fill();
  }
  if (meta.landscape?.forest) {
    tracePoly(meta.landscape.forest);
    ctx.fillStyle = '#1f4a3c';
    ctx.fill();
  }

  // Walkable precision plaza layer
  if (walkLayer && meta.coastline?.length) {
    ctx.save();
    tracePoly(meta.coastline);
    ctx.clip();
    const span = walkLayer.cell * s;
    ctx.drawImage(
      walkLayer.canvas,
      X(walkLayer.west),
      Y(walkLayer.north),
      walkLayer.canvas.width * span,
      walkLayer.canvas.height * span
    );
    ctx.restore();
  }

  // Re-draw water basin cleanly on top
  if (meta.landscape?.plaza) {
    tracePoly(meta.landscape.plaza);
    ctx.fillStyle = '#154666';
    ctx.fill();
  }

  // 2km Grand Ring (golden glow when on roof!)
  ctx.beginPath();
  ctx.arc(X(0), Y(0), 322 * s, 0, Math.PI * 2);
  ctx.strokeStyle = level === 'roof' ? 'rgba(255, 206, 118, 0.92)' : 'rgba(232, 184, 112, 0.72)';
  ctx.lineWidth = Math.max(2.5, 29 * s);
  ctx.stroke();
  ctx.strokeStyle = level === 'roof' ? '#fff3d4' : 'rgba(255, 232, 186, 0.45)';
  ctx.lineWidth = Math.max(1.0, 2.0);
  ctx.stroke();

  // Pavilion anchor dots
  const places = meta.sitePlaces || [];
  ctx.fillStyle = 'rgba(220, 238, 255, 0.48)';
  for (const pl of places) {
    const px = X(pl.point[0]), py = Y(pl.point[1]);
    if (px < -4 || px > w + 4 || py < -4 || py > h + 4) continue;
    ctx.beginPath();
    ctx.arc(px, py, isMini ? 1.8 : 2.6, 0, Math.PI * 2);
    ctx.fill();
  }

  // Active auto-walk route line
  if (route && route.length > 1) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(X(e), Y(n));
    for (const pt of route) ctx.lineTo(X(pt[0]), Y(pt[1]));
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = isMini ? 4.2 : 6.0;
    ctx.stroke();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = isMini ? 2.4 : 3.6;
    ctx.stroke();
    ctx.restore();
  }

  // Destination Goal Pin
  if (goal) {
    const gx = X(goal[0]), gy = Y(goal[1]);
    ctx.beginPath();
    ctx.arc(gx, gy, isMini ? 5.5 : 8.0, 0, Math.PI * 2);
    ctx.fillStyle = '#38bdf8';
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.2;
    ctx.stroke();
  }

  // Clean non-overlapping area & pavilion labels
  const occupied = [];
  const drawLabel = (text, ex, ny, px) => {
    const lx = X(ex), ly = Y(ny);
    ctx.font = `700 ${px}px "Hiragino Sans","Yu Gothic UI",sans-serif`;
    const hw = ctx.measureText(text).width * 0.5 + 5;
    if (lx - hw < 6 || lx + hw > w - 6 || ly < 14 || ly > h - 10) return;
    if (occupied.some((b) => lx + hw > b.l && lx - hw < b.r && Math.abs(ly - b.y) < px + 3)) return;
    occupied.push({l: lx - hw, r: lx + hw, y: ly});
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = 'rgba(8, 16, 26, 0.90)';
    ctx.strokeText(text, lx, ly);
    ctx.fillStyle = '#f2f7ff';
    ctx.fillText(text, lx, ly);
  };

  if (!isMini) {
    if (!zoom) {
      drawLabel('大屋根リング', 0, -25, 16);
      drawLabel('ウォータープラザ', -62, -225, 14);
      drawLabel('静けさの森', 24, 108, 13);
      for (const [id, name] of KEY_LABELS) {
        const pl = places.find((x) => x.id === id);
        if (pl) drawLabel(name, pl.point[0], pl.point[1] + 18, 13);
      }
    } else {
      const near = places
        .filter((pl) => distance(pl.point, [e, n]) < 210)
        .sort((a, b) => distance(a.point, [e, n]) - distance(b.point, [e, n]))
        .slice(0, 12);
      for (const pl of near) drawLabel(pl.name, pl.point[0], pl.point[1] + 12, 13);
    }
  } else {
    const near = places
      .filter((pl) => distance(pl.point, [e, n]) < 160)
      .sort((a, b) => distance(a.point, [e, n]) - distance(b.point, [e, n]))
      .slice(0, 3);
    for (const pl of near) drawLabel(pl.name, pl.point[0], pl.point[1] + 12, 11);
  }

  // Player direction cone + red position arrow
  // Note: Three.js camera forward is (-sin(yaw), 0, -cos(yaw)) in (E, Up, -N),
  // which in ENU is (-sin(yaw), +cos(yaw)), so canvas clockwise rotation from North (-Y) is -yaw!
  const px = X(e), py = Y(n);
  const headingRad = -yaw;
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(headingRad);
  // Subtle FOV view cone
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.arc(0, 0, isMini ? 24 : 34, -Math.PI * 0.5 - 0.42, -Math.PI * 0.5 + 0.42);
  ctx.closePath();
  ctx.fillStyle = 'rgba(245, 193, 108, 0.28)';
  ctx.fill();
  // Crisp red-gold arrow
  const r = isMini ? 8.5 : 11.5;
  ctx.beginPath();
  ctx.moveTo(0, -r);
  ctx.lineTo(r * 0.68, r * 0.72);
  ctx.lineTo(0, r * 0.36);
  ctx.lineTo(-r * 0.68, r * 0.72);
  ctx.closePath();
  ctx.fillStyle = '#ff5a3c';
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = isMini ? 1.8 : 2.4;
  ctx.stroke();
  ctx.restore();

  // North indicator badge
  const nx = isMini ? 16 : 26, ny = isMini ? 16 : 26;
  ctx.beginPath();
  ctx.arc(nx, ny, isMini ? 10 : 14, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(10, 18, 30, 0.86)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.fillStyle = '#ffe2ad';
  ctx.font = `700 ${isMini ? 10 : 13}px system-ui,sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('N', nx, ny + 0.5);

  // Return screen pixel -> ENU mapper for interactive tap-to-route!
  return (cx, cy) => [e0 + (cx - w * 0.5) / s, n0 - (cy - h * 0.5) / s];
}
