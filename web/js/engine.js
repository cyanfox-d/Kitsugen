// Kitsugen - motor de animación. Replica la lógica del firmware para que la
// vista previa (2D y 3D) se vea igual que en las pantallas reales.
import { W, H } from './model.js';

export function hsv(h, s, v) {
  const i = Math.floor(h * 6), f = h * 6 - i, p = v * (1 - s), q = v * (1 - f * s), t = v * (1 - (1 - f) * s);
  const [r, g, b] = [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][((i % 6) + 6) % 6];
  return [r * 255, g * 255, b * 255];
}

export function mouthIndex(level, thr, max, n) {
  if (n <= 1) return 0;
  const l = (level - thr) / Math.max(1, max - thr);
  if (l <= 0) return 0;
  return 1 + Math.min(n - 2, Math.floor(l * (n - 1)));
}

export class FaceEngine {
  constructor(project) {
    this.project = project;
    this.micLevel = 0; // escala 0..4095 como en el firmware
    this.envelope = 0;
    this.boopUntil = 0;
    this.forceFrame = null; // {layer, index} para mostrar el cuadro que se está editando
    this.setExpression(project.hardware.defaultExpression || 0);
  }
  get expressions() { return this.project.expressions; }
  setExpression(i, now = performance.now()) {
    this.current = Math.max(0, Math.min(this.expressions.length - 1, i));
    this.frame = 0;
    this.frameStart = now;
    this.holdTime = this.randomHold(this.expressions[this.current]);
  }
  randomHold(e) { return e ? e.holdMin + Math.random() * Math.max(0, e.holdMax - e.holdMin) : 1000; }
  boop(now = performance.now()) {
    const hw = this.project.hardware;
    if (!hw.proxEnabled) return;
    if (this.boopUntil < now) this.beforeBoop = this.current;
    this.boopUntil = now + hw.proxHold;
    if (this.current !== hw.proxExpression) this.setExpression(hw.proxExpression, now);
  }

  update(now = performance.now()) {
    const hw = this.project.hardware;
    if (this.boopUntil && now > this.boopUntil) {
      this.boopUntil = 0;
      this.setExpression(this.beforeBoop ?? 0, now);
    }
    if (this.current >= this.expressions.length) this.setExpression(0, now);
    const e = this.expressions[this.current];
    if (!e) return null;
    if (this.frame >= e.frames.length) this.frame = 0;

    // Avance de cuadros
    const elapsed = now - this.frameStart;
    if (e.animMode === 1) {
      const dur = this.frame === 0 ? this.holdTime : e.frames[this.frame].duration;
      if (elapsed >= dur) {
        this.frame = (this.frame + 1) % e.frames.length;
        this.frameStart = now;
        if (this.frame === 0) this.holdTime = this.randomHold(e);
      }
    } else if (e.frames.length > 1 && elapsed >= e.frames[this.frame].duration) {
      this.frame = (this.frame + 1) % e.frames.length;
      this.frameStart = now;
    }

    // Envolvente del micrófono: ataque rápido, caída suave (igual que el firmware)
    this.envelope = Math.max(this.micLevel, this.envelope * 0.85);
    const mi = hw.micType === 2 ? 0 : mouthIndex(this.envelope, hw.micThreshold, hw.micMax, e.mouth.length);

    let base = e.frames[this.frame].bitmap;
    let mouth = e.mouth[mi];
    if (this.forceFrame) {
      const { expr, layer, index } = this.forceFrame;
      const fe = this.expressions[expr];
      if (fe) {
        if (layer === 'frames') base = fe.frames[index]?.bitmap || base;
        else { mouth = fe.mouth[index] || mouth; base = fe.frames[0].bitmap; }
      }
    }
    this.mouthIdx = mi;
    return this.render(e, base, mouth, now);
  }

  render(e, base, mouth, now) {
    const hw = this.project.hardware;
    const chain = hw.chain;
    const out = new Uint8ClampedArray(W * chain * H * 3);
    const pulse = 0.3 + 0.7 * (0.5 + 0.5 * Math.sin((now / 1000) * Math.PI * 2 * 0.7));
    for (let p = 0; p < chain; p++) {
      const mirrored = chain === 2 && hw.mirror && (hw.swapPanels ? p === 0 : p === 1);
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const sx = mirrored ? W - 1 - x : x;
          const i = y * W + sx;
          if (!(base[i] || (mouth && mouth[i]))) continue;
          let c;
          switch (e.effect) {
            case 1: c = hsv((((sx * 2 + Math.floor(now / 12)) & 255) / 256), 1, 1); break;
            case 2: { const t = y / (H - 1); c = e.color.map((v, k) => v + (e.color2[k] - v) * t); break; }
            case 3: c = e.color.map((v) => v * pulse); break;
            default: c = e.color;
          }
          const o = (y * W * chain + p * W + x) * 3;
          out[o] = c[0]; out[o + 1] = c[1]; out[o + 2] = c[2];
        }
      }
    }
    return out;
  }
}

// Dibuja los LEDs (estilo matriz P3) en un canvas 2D.
// panel: índice del panel a dibujar, o -1 para toda la cadena.
export function drawLEDs(ctx, pixels, chain, { cell = 6, panel = -1, glow = true, gap = 0 } = {}) {
  const cols = panel < 0 ? W * chain : W;
  const x0 = panel < 0 ? 0 : panel * W;
  ctx.fillStyle = '#050507';
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  const r = cell * 0.38;
  for (let pass = glow ? 0 : 1; pass < 2; pass++) {
    for (let y = 0; y < H; y++) {
      for (let xx = 0; xx < cols; xx++) {
        const px = x0 + xx;
        const o = (y * W * chain + px) * 3;
        const R = pixels[o], G = pixels[o + 1], B = pixels[o + 2];
        const lit = R | G | B;
        const gx = (panel < 0 && xx >= W ? gap : 0);
        const cx = xx * cell + cell / 2 + gx, cy = y * cell + cell / 2;
        if (pass === 0) {
          if (!lit) continue;
          ctx.fillStyle = `rgba(${R},${G},${B},0.22)`;
          ctx.beginPath(); ctx.arc(cx, cy, cell * 0.95, 0, Math.PI * 2); ctx.fill();
        } else {
          ctx.fillStyle = lit ? `rgb(${R},${G},${B})` : '#15151b';
          ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
        }
      }
    }
  }
}
