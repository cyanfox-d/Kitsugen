// Kitsugen - editor de pixeles 64x32 (estilo matriz LED).
import { W, H, drawLine, drawRect, drawEllipse, floodFill } from './model.js';

const GAP = 2; // celdas de separación entre paneles en la vista doble

export class PixelEditor {
  constructor(canvas, wrap) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.wrap = wrap;
    this.bitmap = null;
    this.onion = null;
    this.color = [0, 220, 255];
    this.tool = 'pen';
    this.brush = 1;
    this.showMirror = false;
    this.undoStack = [];
    this.redoStack = [];
    this.onChange = () => {};
    this.onHover = () => {};
    this.drag = null;

    canvas.addEventListener('pointerdown', (e) => this.down(e));
    canvas.addEventListener('pointermove', (e) => this.move(e));
    window.addEventListener('pointerup', (e) => this.up(e));
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('pointerleave', () => this.onHover(null));
    new ResizeObserver(() => this.resize()).observe(wrap);
  }

  get cols() { return this.showMirror ? W * 2 + GAP : W; }

  resize() {
    const r = this.wrap.getBoundingClientRect();
    const cell = Math.max(4, Math.floor(Math.min((r.width - 20) / this.cols, (r.height - 20) / H)));
    this.cell = cell;
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = this.cols * cell * dpr;
    this.canvas.height = H * cell * dpr;
    this.canvas.style.width = this.cols * cell + 'px';
    this.canvas.style.height = H * cell + 'px';
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.draw();
  }

  setFrame(bitmap, onion, color) {
    this.bitmap = bitmap;
    this.onion = onion;
    this.color = color;
    this.draw();
  }

  draw() {
    const { ctx, cell } = this;
    if (!cell) return;
    ctx.fillStyle = '#060609';
    ctx.fillRect(0, 0, this.cols * cell, H * cell);
    const [r, g, b] = this.color;
    const panels = this.showMirror ? 2 : 1;
    for (let p = 0; p < panels; p++) {
      const ox = p * (W + GAP) * cell;
      // guías cada 8 pixeles
      ctx.strokeStyle = '#ffffff0c';
      ctx.lineWidth = 1;
      for (let x = 8; x < W; x += 8) { ctx.beginPath(); ctx.moveTo(ox + x * cell + 0.5, 0); ctx.lineTo(ox + x * cell + 0.5, H * cell); ctx.stroke(); }
      for (let y = 8; y < H; y += 8) { ctx.beginPath(); ctx.moveTo(ox, y * cell + 0.5); ctx.lineTo(ox + W * cell, y * cell + 0.5); ctx.stroke(); }
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const sx = p === 1 ? W - 1 - x : x;
          const i = y * W + sx;
          const on = this.bitmap && this.bitmap[i];
          const ghost = !on && this.onion && this.onion[i];
          const cx = ox + x * cell + cell / 2, cy = y * cell + cell / 2;
          if (on) {
            ctx.fillStyle = `rgba(${r},${g},${b},${p === 1 ? 0.75 : 1})`;
            ctx.fillRect(ox + x * cell + 1, y * cell + 1, cell - 1, cell - 1);
          } else if (ghost) {
            ctx.fillStyle = `rgba(${r},${g},${b},0.22)`;
            ctx.fillRect(ox + x * cell + 1, y * cell + 1, cell - 1, cell - 1);
          } else {
            ctx.fillStyle = '#17171f';
            ctx.beginPath(); ctx.arc(cx, cy, cell * 0.28, 0, Math.PI * 2); ctx.fill();
          }
        }
      }
    }
    if (this.showMirror) {
      ctx.fillStyle = '#ff8a2a';
      ctx.font = '600 12px system-ui';
      ctx.fillText('Panel 1 (editable)', 6, 14);
      ctx.fillText('Panel 2 (reflejo)', (W + GAP) * cell + 6, 14);
      ctx.fillStyle = '#ff8a2a55';
      ctx.fillRect(W * cell + (GAP * cell) / 2 - 1, 0, 2, H * cell);
    }
  }

  cellAt(e) {
    const r = this.canvas.getBoundingClientRect();
    let x = Math.floor((e.clientX - r.left) / this.cell);
    const y = Math.floor((e.clientY - r.top) / this.cell);
    if (this.showMirror && x >= W) {
      if (x < W + GAP) return null;
      x = W - 1 - (x - W - GAP); // dibujar en el reflejo edita el original
    }
    if (x < 0 || y < 0 || x >= W || y >= H) return null;
    return { x, y };
  }

  pushUndo() {
    this.undoStack.push({ ref: this.bitmap, data: new Uint8Array(this.bitmap) });
    if (this.undoStack.length > 200) this.undoStack.shift();
    this.redoStack = [];
  }
  undo() { this.swap(this.undoStack, this.redoStack); }
  redo() { this.swap(this.redoStack, this.undoStack); }
  swap(from, to) {
    const s = from.pop();
    if (!s) return;
    to.push({ ref: s.ref, data: new Uint8Array(s.ref) });
    s.ref.set(s.data);
    this.draw();
    this.onChange();
  }

  down(e) {
    if (!this.bitmap) return;
    const c = this.cellAt(e);
    if (!c) return;
    this.canvas.setPointerCapture(e.pointerId);
    const value = e.button === 2 || this.tool === 'eraser' ? 0 : 1;
    this.pushUndo();
    this.drag = { start: c, last: c, value, snapshot: new Uint8Array(this.bitmap) };
    if (this.tool === 'fill') {
      floodFill(this.bitmap, c.x, c.y, value);
      this.drag = null;
    } else if (this.tool === 'pen' || this.tool === 'eraser') {
      drawLine(this.bitmap, c.x, c.y, c.x, c.y, value, this.brush);
    }
    this.draw();
    this.onChange();
  }

  move(e) {
    const c = this.cellAt(e);
    this.onHover(c);
    if (!this.drag || !c) return;
    const d = this.drag;
    if (this.tool === 'pen' || this.tool === 'eraser') {
      drawLine(this.bitmap, d.last.x, d.last.y, c.x, c.y, d.value, this.brush);
    } else {
      this.bitmap.set(d.snapshot);
      const { x: x0, y: y0 } = d.start;
      switch (this.tool) {
        case 'line': drawLine(this.bitmap, x0, y0, c.x, c.y, d.value, this.brush); break;
        case 'rect': drawRect(this.bitmap, x0, y0, c.x, c.y, d.value, false); break;
        case 'rectFill': drawRect(this.bitmap, x0, y0, c.x, c.y, d.value, true); break;
        case 'ellipse': drawEllipse(this.bitmap, x0, y0, c.x, c.y, d.value, false); break;
        case 'ellipseFill': drawEllipse(this.bitmap, x0, y0, c.x, c.y, d.value, true); break;
      }
    }
    d.last = c;
    this.draw();
    this.onChange();
  }

  up() { this.drag = null; }
}

// Miniatura de un bitmap (para la lista de expresiones y la tira de cuadros)
export function drawThumb(canvas, bitmap, color, onion) {
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(W, H);
  for (let i = 0; i < W * H; i++) {
    const o = i * 4;
    if (bitmap[i]) { img.data[o] = color[0]; img.data[o + 1] = color[1]; img.data[o + 2] = color[2]; }
    else if (onion && onion[i]) { img.data[o] = color[0] * 0.3; img.data[o + 1] = color[1] * 0.3; img.data[o + 2] = color[2] * 0.3; }
    img.data[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}
