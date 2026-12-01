// Kitsugen - modelo de datos del proyecto y utilidades de bitmaps.
// Este archivo NO usa el DOM: también lo usa tools/gen-default.mjs desde Node.

export const W = 64;
export const H = 32;
export const BYTES_PER_FRAME = (W * H) / 8; // 256

export const EFFECTS = [
  { id: 0, name: 'Color sólido' },
  { id: 1, name: 'Arcoíris' },
  { id: 2, name: 'Degradado vertical' },
  { id: 3, name: 'Pulso' },
];

export const ANIM_MODES = [
  { id: 0, name: 'Bucle continuo' },
  { id: 1, name: 'Parpadeo (mantiene el cuadro 1 y reproduce el resto al azar)' },
];

// ---------- Bitmaps (Uint8Array de W*H, 0/1 por pixel) ----------

export const newBitmap = () => new Uint8Array(W * H);
export const cloneBitmap = (b) => new Uint8Array(b);
export const getPx = (b, x, y) => (x >= 0 && y >= 0 && x < W && y < H ? b[y * W + x] : 0);
export function setPx(b, x, y, v = 1) {
  x = Math.round(x); y = Math.round(y);
  if (x >= 0 && y >= 0 && x < W && y < H) b[y * W + x] = v ? 1 : 0;
}

export function packBitmap(b) {
  const out = new Uint8Array(BYTES_PER_FRAME);
  for (let i = 0; i < W * H; i++) if (b[i]) out[i >> 3] |= 0x80 >> (i & 7);
  return out;
}
export function unpackBitmap(bytes) {
  const b = newBitmap();
  for (let i = 0; i < W * H; i++) b[i] = (bytes[i >> 3] >> (7 - (i & 7))) & 1;
  return b;
}

const B64 = typeof btoa === 'function'
  ? { enc: (u8) => btoa(String.fromCharCode(...u8)), dec: (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)) }
  : { enc: (u8) => Buffer.from(u8).toString('base64'), dec: (s) => new Uint8Array(Buffer.from(s, 'base64')) };
export const bitmapToB64 = (b) => B64.enc(packBitmap(b));
export const bitmapFromB64 = (s) => unpackBitmap(B64.dec(s));

// ---------- Primitivas de dibujo ----------

export function drawLine(b, x0, y0, x1, y1, v = 1, thick = 1) {
  x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
  const dx = Math.abs(x1 - x0), sx = x0 < x1 ? 1 : -1;
  const dy = -Math.abs(y1 - y0), sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    stamp(b, x0, y0, v, thick);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
  }
}
function stamp(b, x, y, v, thick) {
  if (thick <= 1) return setPx(b, x, y, v);
  const r = (thick - 1) / 2;
  for (let oy = -Math.floor(r); oy <= Math.ceil(r); oy++)
    for (let ox = -Math.floor(r); ox <= Math.ceil(r); ox++) setPx(b, x + ox, y + oy, v);
}
export function drawPolyline(b, pts, v = 1, thick = 1) {
  for (let i = 0; i < pts.length - 1; i++) drawLine(b, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], v, thick);
}
export function fillPolygon(b, pts, v = 1) {
  const ys = pts.map((p) => p[1]);
  const minY = Math.max(0, Math.floor(Math.min(...ys))), maxY = Math.min(H - 1, Math.ceil(Math.max(...ys)));
  for (let y = minY; y <= maxY; y++) {
    const cy = y + 0.5, xs = [];
    for (let i = 0; i < pts.length; i++) {
      const [ax, ay] = pts[i], [bx, by] = pts[(i + 1) % pts.length];
      if ((ay <= cy && by > cy) || (by <= cy && ay > cy)) xs.push(ax + ((cy - ay) / (by - ay)) * (bx - ax));
    }
    xs.sort((a, c) => a - c);
    for (let k = 0; k + 1 < xs.length; k += 2)
      for (let x = Math.ceil(xs[k] - 0.5); x <= Math.floor(xs[k + 1] - 0.5); x++) setPx(b, x, y, v);
  }
}
export function drawRect(b, x0, y0, x1, y1, v = 1, fill = false) {
  const [ax, bx] = [Math.min(x0, x1), Math.max(x0, x1)], [ay, by] = [Math.min(y0, y1), Math.max(y0, y1)];
  for (let y = ay; y <= by; y++)
    for (let x = ax; x <= bx; x++)
      if (fill || x === ax || x === bx || y === ay || y === by) setPx(b, x, y, v);
}
export function drawEllipse(b, x0, y0, x1, y1, v = 1, fill = false) {
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rx = Math.abs(x1 - x0) / 2 + 0.5, ry = Math.abs(y1 - y0) / 2 + 0.5;
  for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++)
    for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) {
      const d = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;
      if (fill ? d <= 1 : d <= 1 && d > ((rx - 1.2) / rx) ** 2 * 0.5 + ((ry - 1.2) / ry) ** 2 * 0.5 - 0.05)
        setPx(b, x, y, v);
    }
  if (!fill) { // contorno limpio: pixeles dentro con algún vecino fuera
    const tmp = newBitmap();
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const inside = (xx, yy) => ((xx - cx) / rx) ** 2 + ((yy - cy) / ry) ** 2 <= 1;
      if (inside(x, y) && (!inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1))) tmp[y * W + x] = 1;
    }
    for (let i = 0; i < tmp.length; i++) if (tmp[i]) b[i] = v ? 1 : 0;
  }
}
export function floodFill(b, x, y, v) {
  const target = getPx(b, x, y);
  if (target === (v ? 1 : 0)) return;
  const stack = [[x, y]];
  while (stack.length) {
    const [px, py] = stack.pop();
    if (px < 0 || py < 0 || px >= W || py >= H || b[py * W + px] !== target) continue;
    b[py * W + px] = v ? 1 : 0;
    stack.push([px + 1, py], [px - 1, py], [px, py + 1], [px, py - 1]);
  }
}
export function shiftBitmap(b, dx, dy) {
  const out = newBitmap();
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (b[y * W + x]) setPx(out, x + dx, y + dy, 1);
  return out;
}
export function flipH(b) {
  const out = newBitmap();
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) out[y * W + x] = b[y * W + (W - 1 - x)];
  return out;
}
export function flipV(b) {
  const out = newBitmap();
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) out[y * W + x] = b[(H - 1 - y) * W + x];
  return out;
}
export const invertBitmap = (b) => b.map((v) => (v ? 0 : 1));

// ---------- Caras predeterminadas ----------
// El panel que se edita es el panel IZQUIERDO visto de frente: el borde interior
// (la punta del hocico, donde se juntan los dos paneles) está en x = 63.

const scaleY = (pts, cy, s) => pts.map(([x, y]) => [x, cy + (y - cy) * s]);

function nose(b) {
  fillPolygon(b, [[52, 3], [60, 2], [62, 5], [58, 8], [54, 7]]);
}

function eyePoly() {
  return [[8, 13], [12, 6], [20, 3], [32, 3], [40, 6], [42, 11], [38, 14], [24, 15], [14, 16]];
}

function eyeFrames(shapeFn, cy = 10) {
  // Cuadro 0 = abierto; 1..3 = cerrando/abriendo (parpadeo)
  return [1, 0.45, 0.08, 0.45].map((s) => {
    const b = newBitmap();
    shapeFn(b, s, cy);
    nose(b);
    return b;
  });
}

const mouthBase = [[0, 22], [7, 25], [14, 22], [21, 25], [28, 22], [35, 25], [42, 22], [49, 25], [56, 22], [63, 25]];

function mouthFrames() {
  // Cuadro 0 = boca cerrada; 1..3 = cada vez más abierta (según el volumen)
  return [0, 2, 3, 4].map((o) => {
    const b = newBitmap();
    if (o === 0) {
      drawPolyline(b, mouthBase, 1, 2);
    } else {
      const top = mouthBase.map(([x, y]) => [x, y - o]);
      const bot = mouthBase.map(([x, y]) => [x, y + o]);
      drawPolyline(b, top, 1, 2);
      drawPolyline(b, bot, 1, 2);
      drawLine(b, 0, top[0][1], 0, bot[0][1], 1, 2);
      drawLine(b, 62, top[top.length - 1][1], 62, bot[bot.length - 1][1], 1, 2);
    }
    return b;
  });
}

const SHAPES = {
  normal: (b, s, cy) => fillPolygon(b, scaleY(eyePoly(), cy, s)),
  happy: (b, s, cy) => {
    const arc = [];
    for (let i = 0; i <= 16; i++) { const t = i / 16; arc.push([8 + t * 34, cy + 5 - Math.sin(t * Math.PI) * 9 * s]); }
    drawPolyline(b, arc, 1, 3);
  },
  angry: (b, s, cy) => fillPolygon(b, scaleY([[8, 13], [12, 8], [40, 3], [43, 8], [38, 14], [24, 15], [14, 16]], cy, s)),
  surprised: (b, s, cy) => {
    const ry = Math.max(0.6, 8 * s);
    drawEllipse(b, 14, Math.round(cy + 1 - ry), 38, Math.round(cy + 1 + ry), 1, false);
    drawEllipse(b, 15, Math.round(cy + 2 - ry), 37, Math.round(cy + ry), 1, false);
    if (s > 0.3) drawEllipse(b, 23, cy - 2, 29, cy + 4, 1, true);
  },
  boop: (b, s, cy) => drawPolyline(b, [[12, cy - 7 * s], [34, cy + 1], [12, cy + 8 * s]], 1, 4),
  love: (b, s, cy) => {
    const pts = [];
    for (let i = 0; i < 40; i++) {
      const t = (i / 40) * Math.PI * 2;
      pts.push([26 + 0.85 * 16 * Math.sin(t) ** 3, cy + 1 - s * 0.55 * (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t))]);
    }
    fillPolygon(b, pts);
  },
};

function makeExpression(name, shape, color, opts = {}) {
  const frames = eyeFrames(SHAPES[shape]);
  return {
    name,
    color,
    color2: opts.color2 || [255, 255, 255],
    effect: opts.effect ?? 0,
    animMode: opts.animMode ?? 1,
    holdMin: opts.holdMin ?? 2500,
    holdMax: opts.holdMax ?? 6000,
    frames: (opts.animMode === 0 ? frames.slice(0, 1) : frames).map((bitmap, i) => ({ bitmap, duration: i === 0 ? 100 : 45 })),
    mouth: mouthFrames(),
  };
}

export const DEFAULT_PINS = {
  r1: 25, g1: 26, b1: 27, r2: 14, g2: 12, b2: 13,
  a: 23, b: 19, c: 5, d: 17, e: -1,
  lat: 4, oe: 15, clk: 16,
  sda: 21, scl: 22,
  mic: 34, btn: 0,
  i2sSck: 32, i2sWs: 33, i2sSd: 35,
};

export function defaultProject() {
  return {
    format: 'kitsugen-project',
    version: 1,
    name: 'Mi Protogen',
    hardware: {
      chain: 2,
      mirror: true,
      swapPanels: false,
      clkPhase: false,
      fm6126a: false,
      brightness: 128,
      micType: 0, // 0 = analógico (MAX4466/MAX9814), 1 = I2S (INMP441), 2 = sin micrófono
      micThreshold: 80, // por encima del piso de ruido, que el firmware resta solo
      micMax: 900,
      proxEnabled: true,
      proxDistance: 100, // mm
      proxExpression: 4,
      proxHold: 2500, // ms
      defaultExpression: 0,
      pins: { ...DEFAULT_PINS },
    },
    expressions: [
      makeExpression('Normal', 'normal', [0, 220, 255]),
      makeExpression('Feliz', 'happy', [0, 255, 140]),
      makeExpression('Enojado', 'angry', [255, 30, 20]),
      makeExpression('Sorprendido', 'surprised', [255, 210, 0]),
      makeExpression('Boop!', 'boop', [255, 80, 200], { animMode: 0 }),
      makeExpression('Amor', 'love', [255, 40, 120], { effect: 3 }),
      makeExpression('Kitsune', 'normal', [255, 120, 0], { effect: 2, color2: [255, 240, 200] }),
      makeExpression('Arcoíris', 'happy', [255, 255, 255], { effect: 1 }),
    ],
  };
}

export function emptyExpression(name = 'Nueva') {
  return {
    name, color: [0, 220, 255], color2: [255, 255, 255], effect: 0, animMode: 0, holdMin: 2500, holdMax: 6000,
    frames: [{ bitmap: newBitmap(), duration: 150 }], mouth: [newBitmap()],
  };
}

// ---------- Serialización JSON (para Guardar/Abrir) ----------

export function projectToJSON(p) {
  return JSON.stringify({
    ...p,
    expressions: p.expressions.map((e) => ({
      ...e,
      frames: e.frames.map((f) => ({ duration: f.duration, bitmap: bitmapToB64(f.bitmap) })),
      mouth: e.mouth.map(bitmapToB64),
    })),
  }, null, 1);
}

export function projectFromJSON(text) {
  const o = JSON.parse(text);
  if (o.format !== 'kitsugen-project') throw new Error('No es un proyecto de Kitsugen');
  const def = defaultProject();
  o.hardware = { ...def.hardware, ...o.hardware, pins: { ...DEFAULT_PINS, ...(o.hardware?.pins || {}) } };
  o.expressions = o.expressions.map((e) => ({
    ...emptyExpression(), ...e,
    frames: e.frames.map((f) => ({ duration: f.duration, bitmap: bitmapFromB64(f.bitmap) })),
    mouth: e.mouth.map(bitmapFromB64),
  }));
  return o;
}
