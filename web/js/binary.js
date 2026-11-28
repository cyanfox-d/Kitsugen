// Kitsugen - formato binario "KSG1" que lee el firmware del ESP32.
// Documentado en docs/formato-y-protocolo.md. Sin DOM (se usa también desde Node).
import { packBitmap, BYTES_PER_FRAME } from './model.js';

export const HEADER_SIZE = 68;
export const EXPR_HEADER_SIZE = 32;
export const PIN_ORDER = ['r1', 'g1', 'b1', 'r2', 'g2', 'b2', 'a', 'b', 'c', 'd', 'e', 'lat', 'oe', 'clk',
  'sda', 'scl', 'mic', 'btn', 'i2sSck', 'i2sWs', 'i2sSd'];

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
export function crc32(u8, len = u8.length) {
  let c = 0xffffffff;
  for (let i = 0; i < len; i++) c = CRC_TABLE[(c ^ u8[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function writeStr(view, off, str, len) {
  const bytes = new TextEncoder().encode(str || '');
  for (let i = 0; i < len - 1 && i < bytes.length; i++) view.setUint8(off + i, bytes[i]);
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, Math.round(Number(v) || 0)));

export function encodeProject(p) {
  const hw = p.hardware;
  const exprs = p.expressions.slice(0, 32);
  let size = HEADER_SIZE + 4;
  for (const e of exprs) size += EXPR_HEADER_SIZE + e.frames.length * (2 + BYTES_PER_FRAME) + e.mouth.length * BYTES_PER_FRAME;
  const buf = new Uint8Array(size);
  const v = new DataView(buf.buffer);
  buf.set([0x4b, 0x53, 0x47, 0x31], 0); // "KSG1"
  v.setUint8(4, 1);
  v.setUint8(5, (hw.mirror ? 1 : 0) | (hw.swapPanels ? 2 : 0) | (hw.clkPhase ? 4 : 0) | (hw.fm6126a ? 8 : 0) | (hw.proxEnabled ? 16 : 0));
  v.setUint8(6, clamp(hw.brightness, 1, 255));
  v.setUint8(7, clamp(hw.chain, 1, 2));
  v.setUint8(8, clamp(hw.micType, 0, 2));
  v.setUint8(9, clamp(hw.defaultExpression, 0, exprs.length - 1));
  v.setUint8(10, clamp(hw.proxExpression, 0, exprs.length - 1));
  v.setUint8(11, exprs.length);
  v.setUint16(12, clamp(hw.micThreshold, 0, 4095), true);
  v.setUint16(14, clamp(hw.micMax, 1, 4095), true);
  v.setUint16(16, clamp(hw.proxDistance, 10, 2000), true);
  v.setUint16(18, clamp(hw.proxHold, 100, 60000), true);
  PIN_ORDER.forEach((k, i) => {
    const pin = Number(hw.pins[k]);
    v.setUint8(20 + i, Number.isInteger(pin) && pin >= 0 && pin < 40 ? pin : 255);
  });
  writeStr(v, 41, p.name, 24);

  let off = HEADER_SIZE;
  for (const e of exprs) {
    writeStr(v, off, e.name, 16);
    buf.set(e.color.map((c) => clamp(c, 0, 255)), off + 16);
    buf.set(e.color2.map((c) => clamp(c, 0, 255)), off + 19);
    v.setUint8(off + 22, clamp(e.effect, 0, 3));
    v.setUint8(off + 23, clamp(e.animMode, 0, 1));
    v.setUint16(off + 24, clamp(e.holdMin, 0, 60000), true);
    v.setUint16(off + 26, clamp(Math.max(e.holdMin, e.holdMax), 0, 60000), true);
    v.setUint8(off + 28, Math.min(255, e.frames.length));
    v.setUint8(off + 29, Math.min(255, e.mouth.length));
    off += EXPR_HEADER_SIZE;
    for (const f of e.frames) {
      v.setUint16(off, clamp(f.duration, 10, 60000), true);
      buf.set(packBitmap(f.bitmap), off + 2);
      off += 2 + BYTES_PER_FRAME;
    }
    for (const m of e.mouth) { buf.set(packBitmap(m), off); off += BYTES_PER_FRAME; }
  }
  v.setUint32(off, crc32(buf, off), true);
  return buf;
}

// Genera un header C con el proyecto incrustado (para compilarlo dentro del firmware).
export function toCHeader(bin, name = 'Kitsugen') {
  const lines = [];
  for (let i = 0; i < bin.length; i += 16)
    lines.push('  ' + Array.from(bin.slice(i, i + 16), (b) => '0x' + b.toString(16).padStart(2, '0')).join(', ') + ',');
  return `// Generado por Kitsugen - proyecto "${String(name).replace(/[^\w áéíóúñÁÉÍÓÚÑ!-]/g, '')}"
// Este proyecto se usa cuando el ESP32 no tiene un proyecto guardado en su memoria (LittleFS).
#pragma once
#include <Arduino.h>

const uint32_t DEFAULT_PROJECT_SIZE = ${bin.length};
const uint8_t DEFAULT_PROJECT[] PROGMEM = {
${lines.join('\n')}
};
`;
}
