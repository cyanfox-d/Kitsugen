// Kitsugen - generador del esquema de conexión (SVG) y validación de pines.

// ESP32 DevKit V1 (DOIT, 30 pines), visto desde arriba con la antena arriba y el USB abajo.
export const DEVKIT_LEFT = ['EN', 36, 39, 34, 35, 32, 33, 25, 26, 27, 14, 12, 13, 'GND', 'VIN'];
export const DEVKIT_RIGHT = [23, 22, 1, 3, 21, 19, 18, 5, 17, 16, 4, 2, 15, 'GND', '3V3'];
const PIN_ALIAS = { 36: 'VP', 39: 'VN', 1: 'TX0', 3: 'RX0', 17: 'TX2', 16: 'RX2' };

export const HUB75_SIGNALS = [
  ['r1', 'R1', '#ff4d4d'], ['g1', 'G1', '#3ddc84'], ['b1', 'B1', '#4d8dff'],
  ['r2', 'R2', '#ff8080'], ['g2', 'G2', '#7ee8a8'], ['b2', 'B2', '#80aaff'],
  ['a', 'A', '#ffd34d'], ['b', 'B', '#ffb84d'], ['c', 'C', '#ff9d4d'], ['d', 'D', '#ff824d'],
  ['e', 'E', '#c98bff'],
  ['clk', 'CLK', '#ff66cc'], ['lat', 'LAT', '#66e0ff'], ['oe', 'OE', '#e0e0e0'],
];

// Conector HUB75 2x8 (visto de frente, muesca arriba)
export const HUB75_PINOUT = [
  ['R1', 'G1'], ['B1', 'GND'], ['R2', 'G2'], ['B2', 'E/GND'], ['A', 'B'], ['C', 'D'], ['CLK', 'LAT'], ['OE', 'GND'],
];

const MIC_NAMES = ['Analógico (MAX4466 / MAX9814)', 'I2S digital (INMP441)', 'Sin micrófono'];

export function listConnections(hw) {
  const p = hw.pins, rows = [];
  for (const [k, label] of HUB75_SIGNALS) {
    if (k === 'e' && (p.e ?? -1) < 0) continue;
    rows.push({ group: 'Panel HUB75 (entrada del panel 1)', from: label, pin: p[k], key: k });
  }
  if (hw.proxEnabled) {
    rows.push({ group: 'Sensor láser VL53L0X', from: 'SDA', pin: p.sda, key: 'sda' });
    rows.push({ group: 'Sensor láser VL53L0X', from: 'SCL', pin: p.scl, key: 'scl' });
    rows.push({ group: 'Sensor láser VL53L0X', from: 'VIN', pin: '3V3', power: true });
    rows.push({ group: 'Sensor láser VL53L0X', from: 'GND', pin: 'GND', power: true });
  }
  if (hw.micType === 0) {
    rows.push({ group: 'Micrófono analógico', from: 'OUT', pin: p.mic, key: 'mic' });
    rows.push({ group: 'Micrófono analógico', from: 'VCC', pin: '3V3', power: true });
    rows.push({ group: 'Micrófono analógico', from: 'GND', pin: 'GND', power: true });
  } else if (hw.micType === 1) {
    rows.push({ group: 'Micrófono INMP441', from: 'SCK', pin: p.i2sSck, key: 'i2sSck' });
    rows.push({ group: 'Micrófono INMP441', from: 'WS', pin: p.i2sWs, key: 'i2sWs' });
    rows.push({ group: 'Micrófono INMP441', from: 'SD', pin: p.i2sSd, key: 'i2sSd' });
    rows.push({ group: 'Micrófono INMP441', from: 'L/R', pin: 'GND', power: true });
    rows.push({ group: 'Micrófono INMP441', from: 'VDD', pin: '3V3', power: true });
    rows.push({ group: 'Micrófono INMP441', from: 'GND', pin: 'GND', power: true });
  }
  if (p.btn >= 0) {
    rows.push({ group: 'Botón (cambiar expresión)', from: 'Pata 1', pin: p.btn, key: 'btn' });
    rows.push({ group: 'Botón (cambiar expresión)', from: 'Pata 2', pin: 'GND', power: true });
  }
  rows.push({ group: 'Alimentación', from: 'Fuente 5V (+)', pin: 'VIN', power: true });
  rows.push({ group: 'Alimentación', from: 'Fuente 5V (-)', pin: 'GND', power: true });
  return rows;
}

export function validatePins(hw) {
  const warn = [], used = new Map();
  for (const r of listConnections(hw)) {
    if (r.power) continue;
    const pin = Number(r.pin);
    if (!Number.isInteger(pin) || pin < 0) { warn.push({ level: 'error', text: `${r.group} ${r.from}: pin sin asignar.` }); continue; }
    const name = `${r.group.split(' (')[0]} ${r.from}`;
    if (used.has(pin)) warn.push({ level: 'error', text: `GPIO${pin} está usado dos veces (${used.get(pin)} y ${name}).` });
    used.set(pin, name);
    if (pin >= 6 && pin <= 11) warn.push({ level: 'error', text: `GPIO${pin} (${name}) está conectado a la memoria flash interna: no lo uses.` });
    if (pin >= 34 && !['mic', 'i2sSd'].includes(r.key)) warn.push({ level: 'error', text: `GPIO${pin} (${name}) es solo de entrada y no puede usarse para esta señal.` });
    if (r.key === 'mic' && !(pin >= 32 && pin <= 39)) warn.push({ level: 'error', text: `El micrófono analógico debe ir a un pin ADC1 (GPIO32-39); GPIO${pin} no sirve con el resto del sistema.` });
    if (pin === 1 || pin === 3) warn.push({ level: 'error', text: `GPIO${pin} (${name}) es el puerto USB-serie: impediría subir proyectos desde la app.` });
    if ([0, 2, 5, 12, 15].includes(pin) && r.key !== 'btn')
      warn.push({ level: 'warn', text: `GPIO${pin} (${name}) es un pin de arranque (strapping). Suele funcionar, pero si el ESP32 no arranca con el panel conectado, desconéctalo al encender.` });
    if (!DEVKIT_LEFT.includes(pin) && !DEVKIT_RIGHT.includes(pin) && pin !== 0)
      warn.push({ level: 'warn', text: `GPIO${pin} (${name}) no está disponible en la placa ESP32 DevKit de 30 pines.` });
  }
  if (hw.pins.btn === 0) warn.push({ level: 'info', text: 'El botón usa GPIO0: puedes usar el botón BOOT que ya trae la placa, sin cablear nada.' });
  return warn;
}

// ---------------- SVG ----------------
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const pinLabel = (p) => (typeof p === 'number' ? `D${p}` + (PIN_ALIAS[p] ? ` ${PIN_ALIAS[p]}` : '') : p);

export function generateWiringSVG(hw) {
  const BX0 = 440, BX1 = 580, PY0 = 190, PST = 28;
  const pinPos = (gpio) => {
    let i = DEVKIT_LEFT.indexOf(gpio);
    if (i >= 0) return { x: BX0, y: PY0 + i * PST, side: 'L' };
    i = DEVKIT_RIGHT.indexOf(gpio);
    if (i >= 0) return { x: BX1, y: PY0 + i * PST, side: 'R' };
    return null;
  };
  const els = [], wires = [], notes = [];
  let laneR = 0, laneL = 0, laneB = 0, laneT = 0;
  const nextR = () => 600 + 12 * laneR++;
  const nextL = () => 420 - 12 * laneL++;
  const nextB = () => 676 + 9 * laneB++;
  const nextT = () => 108 - 8 * laneT++;

  function wire(gpio, dst, color, label) {
    const s = pinPos(gpio);
    if (!s) { notes.push(`${label}: GPIO${gpio} no está en el conector de la placa`); return; }
    let pts;
    const dstRight = dst.x > BX1; // destino a la derecha de la placa
    if (s.side === 'R' && dstRight) { const lx = nextR(); pts = [[s.x, s.y], [lx, s.y], [lx, dst.y], [dst.x, dst.y]]; }
    else if (s.side === 'L' && !dstRight) { const lx = nextL(); pts = [[s.x, s.y], [lx, s.y], [lx, dst.y], [dst.x, dst.y]]; }
    else if (s.side === 'L') { const l1 = nextL(), yb = nextB(), l2 = nextR(); pts = [[s.x, s.y], [l1, s.y], [l1, yb], [l2, yb], [l2, dst.y], [dst.x, dst.y]]; }
    else { const l1 = nextR(), yt = nextT(), l2 = nextL(); pts = [[s.x, s.y], [l1, s.y], [l1, yt], [l2, yt], [l2, dst.y], [dst.x, dst.y]]; }
    wires.push(`<polyline points="${pts.map((p) => p.join(',')).join(' ')}" fill="none" stroke="${color}" stroke-width="2.6" stroke-linejoin="round"><title>${esc(label)} → GPIO${gpio}</title></polyline>`);
    wires.push(`<circle cx="${s.x}" cy="${s.y}" r="4" fill="${color}"/><circle cx="${dst.x}" cy="${dst.y}" r="4" fill="${color}"/>`);
  }

  // --- placa ESP32 ---
  els.push(`<rect x="${BX0}" y="120" width="${BX1 - BX0}" height="520" rx="10" fill="#1d2a3a" stroke="#4a6a8a" stroke-width="2"/>`);
  els.push(`<rect x="${BX0 + 30}" y="128" width="80" height="44" rx="3" fill="#b8c2cc"/><text x="${(BX0 + BX1) / 2}" y="155" class="t-dark" text-anchor="middle">ESP32</text>`);
  els.push(`<text x="${(BX0 + BX1) / 2}" y="420" class="t-sm" text-anchor="middle" transform="rotate(-90 ${(BX0 + BX1) / 2} 420)">ESP32 DevKit V1 (30 pines)</text>`);
  els.push(`<rect x="${(BX0 + BX1) / 2 - 18}" y="620" width="36" height="26" rx="3" fill="#8a96a3"/><text x="${(BX0 + BX1) / 2}" y="662" class="t-sm" text-anchor="middle">USB → PC</text>`);
  DEVKIT_LEFT.forEach((p, i) => {
    els.push(`<circle cx="${BX0}" cy="${PY0 + i * PST}" r="5" fill="#d4af37"/><text x="${BX0 + 10}" y="${PY0 + i * PST + 4}" class="t-pin">${esc(pinLabel(p))}</text>`);
  });
  DEVKIT_RIGHT.forEach((p, i) => {
    els.push(`<circle cx="${BX1}" cy="${PY0 + i * PST}" r="5" fill="#d4af37"/><text x="${BX1 - 10}" y="${PY0 + i * PST + 4}" class="t-pin" text-anchor="end">${esc(pinLabel(p))}</text>`);
  });
  if (hw.pins.btn === 0) els.push(`<rect x="${BX0 + 12}" y="600" width="34" height="14" rx="2" fill="#333"/><text x="${BX0 + 29}" y="611" class="t-xs" text-anchor="middle">BOOT</text>`);

  // --- entrada HUB75 del panel 1 ---
  const sigs = HUB75_SIGNALS.filter(([k]) => k !== 'e' || hw.pins.e >= 0);
  const HX = 900, HY0 = 150, HST = 26;
  els.push(`<rect x="${HX - 6}" y="${HY0 - 40}" width="150" height="${sigs.length * HST + 70}" rx="8" fill="#22222c" stroke="#666" stroke-width="2"/>`);
  els.push(`<text x="${HX + 69}" y="${HY0 - 20}" class="t-b" text-anchor="middle">PANEL 1 · HUB75 IN</text>`);
  sigs.forEach(([k, label, color], i) => {
    const y = HY0 + i * HST;
    els.push(`<rect x="${HX}" y="${y - 9}" width="18" height="18" fill="#111" stroke="#888"/><text x="${HX + 28}" y="${y + 5}" class="t-pin" fill="${color}">${label}</text>`);
    els.push(`<text x="${HX + 136}" y="${y + 5}" class="t-xs" text-anchor="end">pin ${hubPinNumber(label)}</text>`);
    wire(Number(hw.pins[k]), { x: HX, y }, color, label);
  });
  const gy = HY0 + sigs.length * HST;
  els.push(`<rect x="${HX}" y="${gy - 9}" width="18" height="18" fill="#111" stroke="#888"/><text x="${HX + 28}" y="${gy + 5}" class="t-pin">GND</text><text x="${HX + 136}" y="${gy + 5}" class="t-xs" text-anchor="end">pin 4/8/16</text>`);
  els.push(netFlag(HX - 20, gy, 'GND', '#9aa', 'L'));
  els.push(`<line x1="${HX - 20}" y1="${gy}" x2="${HX}" y2="${gy}" stroke="#9aa" stroke-width="2.6"/>`);

  // --- paneles e indicador de cadena ---
  const PX = 1090;
  els.push(panelPic(PX, 120, 'Panel 1 (izquierdo)', 'IN ←'));
  els.push(panelPic(PX, 330, hw.chain === 2 ? 'Panel 2 (derecho)' : '(sin panel 2)', 'IN ←'));
  els.push(`<path d="M ${PX + 150} 175 C ${PX + 200} 175, ${PX + 200} 385, ${PX + 150} 385" fill="none" stroke="#aaa" stroke-width="5" stroke-dasharray="${hw.chain === 2 ? '0' : '6 6'}"/>`);
  els.push(`<text x="${PX + 75}" y="470" class="t-xs" text-anchor="middle">cable plano HUB75:</text><text x="${PX + 75}" y="484" class="t-xs" text-anchor="middle">OUT del panel 1 → IN del panel 2</text>`);
  els.push(`<line x1="${HX + 144}" y1="${HY0 + 60}" x2="${PX}" y2="175" stroke="#666" stroke-width="3" stroke-dasharray="4 4"/>`);

  // --- sensor VL53L0X ---
  if (hw.proxEnabled) {
    const SX = 110, SY = 120;
    els.push(moduleBox(SX, SY, 'VL53L0X', 'sensor láser (boop)', ['VIN', 'GND', 'SCL', 'SDA'], '#6b3fa0'));
    els.push(netFlag(SX + 170, SY + 50, '3V3', '#f5a623', 'R'));
    els.push(netFlag(SX + 170, SY + 76, 'GND', '#9aa', 'R'));
    wire(Number(hw.pins.scl), { x: SX + 150, y: SY + 102 }, '#00e5ff', 'SCL');
    wire(Number(hw.pins.sda), { x: SX + 150, y: SY + 128 }, '#ffea00', 'SDA');
  }

  // --- micrófono ---
  const MX = 110, MY = 330;
  if (hw.micType === 0) {
    els.push(moduleBox(MX, MY, 'MAX4466', 'micrófono analógico', ['VCC', 'GND', 'OUT'], '#a0522d'));
    els.push(netFlag(MX + 170, MY + 50, '3V3', '#f5a623', 'R'));
    els.push(netFlag(MX + 170, MY + 76, 'GND', '#9aa', 'R'));
    wire(Number(hw.pins.mic), { x: MX + 150, y: MY + 102 }, '#ff7043', 'Micrófono OUT');
  } else if (hw.micType === 1) {
    els.push(moduleBox(MX, MY, 'INMP441', 'micrófono I2S', ['VDD', 'GND', 'L/R', 'SCK', 'WS', 'SD'], '#a0522d'));
    els.push(netFlag(MX + 170, MY + 50, '3V3', '#f5a623', 'R'));
    els.push(netFlag(MX + 170, MY + 76, 'GND', '#9aa', 'R'));
    els.push(netFlag(MX + 170, MY + 102, 'GND', '#9aa', 'R'));
    wire(Number(hw.pins.i2sSck), { x: MX + 150, y: MY + 128 }, '#ff7043', 'SCK');
    wire(Number(hw.pins.i2sWs), { x: MX + 150, y: MY + 154 }, '#ffab40', 'WS');
    wire(Number(hw.pins.i2sSd), { x: MX + 150, y: MY + 180 }, '#ffd180', 'SD');
  }

  // --- botón ---
  if (hw.pins.btn > 0) {
    const BY = 560;
    els.push(`<rect x="110" y="${BY}" width="150" height="70" rx="8" fill="#2a2a33" stroke="#777" stroke-width="2"/><text x="185" y="${BY + 22}" class="t-b" text-anchor="middle">Botón</text><text x="185" y="${BY + 40}" class="t-xs" text-anchor="middle">cambiar expresión</text>`);
    els.push(`<circle cx="185" cy="${BY + 55}" r="7" fill="#c33"/>`);
    els.push(netFlag(110, BY + 55, 'GND', '#9aa', 'L'));
    wire(Number(hw.pins.btn), { x: 260, y: BY + 55 }, '#ff5252', 'Botón');
  }

  // --- alimentación (etiquetas de red) ---
  const vinY = PY0 + DEVKIT_LEFT.indexOf('VIN') * PST, gndLY = PY0 + DEVKIT_LEFT.indexOf('GND') * PST;
  const v33Y = PY0 + DEVKIT_RIGHT.indexOf('3V3') * PST, gndRY = PY0 + DEVKIT_RIGHT.indexOf('GND') * PST;
  els.push(netFlag(BX0 - 70, vinY, '5V', '#ff3b30', 'L'), `<line x1="${BX0 - 70}" y1="${vinY}" x2="${BX0}" y2="${vinY}" stroke="#ff3b30" stroke-width="2.6"/>`);
  els.push(netFlag(BX0 - 70, gndLY, 'GND', '#9aa', 'L'), `<line x1="${BX0 - 70}" y1="${gndLY}" x2="${BX0}" y2="${gndLY}" stroke="#9aa" stroke-width="2.6"/>`);
  els.push(netFlag(BX1 + 70, v33Y, '3V3', '#f5a623', 'R'), `<line x1="${BX1}" y1="${v33Y}" x2="${BX1 + 70}" y2="${v33Y}" stroke="#f5a623" stroke-width="2.6"/>`);
  els.push(netFlag(BX1 + 70, gndRY, 'GND', '#9aa', 'R'), `<line x1="${BX1}" y1="${gndRY}" x2="${BX1 + 70}" y2="${gndRY}" stroke="#9aa" stroke-width="2.6"/>`);

  // fuente de poder
  const FX = 850, FY = 640;
  els.push(`<rect x="${FX}" y="${FY}" width="230" height="96" rx="8" fill="#2b1d1d" stroke="#ff3b30" stroke-width="2"/>`);
  els.push(`<text x="${FX + 115}" y="${FY + 24}" class="t-b" text-anchor="middle">FUENTE 5V · mín. ${hw.chain * 2}A</text>`);
  els.push(`<text x="${FX + 115}" y="${FY + 42}" class="t-xs" text-anchor="middle">(powerbank USB-C PD o regulador step-down)</text>`);
  els.push(`<circle cx="${FX + 60}" cy="${FY + 70}" r="7" fill="#ff3b30"/><text x="${FX + 75}" y="${FY + 75}" class="t-pin">+5V</text>`);
  els.push(`<circle cx="${FX + 150}" cy="${FY + 70}" r="7" fill="#9aa"/><text x="${FX + 165}" y="${FY + 75}" class="t-pin">GND</text>`);
  els.push(`<path d="M ${FX + 230} ${FY + 50} C ${PX + 60} ${FY + 50}, ${PX + 30} 520, ${PX + 30} 440" fill="none" stroke="#ff3b30" stroke-width="3"/>`);
  els.push(`<path d="M ${FX + 230} ${FY + 60} C ${PX - 10} ${FY + 60}, ${PX + 10} 300, ${PX + 20} 230" fill="none" stroke="#ff3b30" stroke-width="3" opacity="0.7"/>`);
  els.push(`<text x="${PX + 30}" y="${FY + 92}" class="t-xs">→ cable de poder de cada panel</text>`);
  els.push(netFlag(FX + 60, FY + 70 + 22, '5V', '#ff3b30', 'D'));
  els.push(netFlag(FX + 150, FY + 70 + 22, 'GND', '#9aa', 'D'));

  // leyenda
  els.push(`<text x="20" y="760" class="t-xs">Las etiquetas iguales (5V, 3V3, GND) van conectadas entre sí. Todas las tierras (GND) deben estar unidas.</text>`);
  if (notes.length) els.push(`<text x="20" y="742" class="t-xs" fill="#ff8080">⚠ ${esc(notes.join(' · '))}</text>`);

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1300 780" class="wiring-svg" font-family="system-ui, sans-serif">
<style>
 .t-pin{font-size:12px;fill:#e8e8f0;font-weight:600}
 .t-sm{font-size:13px;fill:#cfd8e3}
 .t-xs{font-size:11px;fill:#aab}
 .t-b{font-size:14px;fill:#fff;font-weight:700}
 .t-dark{font-size:14px;fill:#222;font-weight:800}
</style>
<rect width="1300" height="780" fill="#14141a"/>
<text x="20" y="34" font-size="22" font-weight="800" fill="#ff9d3c">Kitsugen · Esquema de conexión</text>
<text x="20" y="56" class="t-xs">Micrófono: ${esc(MIC_NAMES[hw.micType])} · Sensor láser: ${hw.proxEnabled ? 'VL53L0X' : 'desactivado'} · Paneles: ${hw.chain} × P3 64×32</text>
${wires.join('\n')}
${els.join('\n')}
</svg>`;
}

function hubPinNumber(label) {
  for (let r = 0; r < HUB75_PINOUT.length; r++)
    for (let c = 0; c < 2; c++) if (HUB75_PINOUT[r][c].split('/')[0] === label) return r * 2 + c + 1;
  return '?';
}

function netFlag(x, y, name, color, dir) {
  const w = name.length * 8 + 14;
  let rx = dir === 'L' ? x - w : x, ry = y - 10;
  if (dir === 'D') { rx = x - w / 2; ry = y - 6; }
  return `<g><rect x="${rx}" y="${ry}" width="${w}" height="20" rx="10" fill="${color}" opacity="0.9"/><text x="${rx + w / 2}" y="${ry + 14}" font-size="11" font-weight="800" fill="#111" text-anchor="middle">${name}</text></g>`;
}

function moduleBox(x, y, title, sub, pins, color) {
  const h = 40 + pins.length * 26 + 6;
  let s = `<rect x="${x}" y="${y}" width="150" height="${h}" rx="8" fill="${color}" stroke="#ddd" stroke-width="1.5"/>`;
  s += `<text x="${x + 10}" y="${y + 20}" class="t-b">${title}</text><text x="${x + 10}" y="${y + 34}" class="t-xs" fill="#eee">${sub}</text>`;
  pins.forEach((p, i) => {
    const py = y + 50 + i * 26;
    s += `<circle cx="${x + 150}" cy="${py}" r="5" fill="#d4af37"/><text x="${x + 140}" y="${py + 4}" class="t-pin" text-anchor="end">${p}</text>`;
    if (['VIN', 'VCC', 'VDD', 'GND', 'L/R'].includes(p)) s += `<line x1="${x + 150}" y1="${py}" x2="${x + 170}" y2="${py}" stroke="${p === 'GND' || p === 'L/R' ? '#9aa' : '#f5a623'}" stroke-width="2.6"/>`;
  });
  return s;
}

function panelPic(x, y, title, port) {
  let s = `<rect x="${x}" y="${y}" width="150" height="110" rx="4" fill="#0b0b0f" stroke="#555" stroke-width="2"/>`;
  for (let i = 0; i < 12; i++) for (let j = 0; j < 6; j++)
    s += `<circle cx="${x + 12 + i * 11.5}" cy="${y + 14 + j * 11}" r="2.4" fill="${(i + j) % 5 === 0 ? '#ff9d3c' : '#22222a'}"/>`;
  s += `<text x="${x + 75}" y="${y + 92}" class="t-sm" text-anchor="middle">${title}</text>`;
  s += `<text x="${x + 75}" y="${y + 106}" class="t-xs" text-anchor="middle">P3 64×32 · ${port}</text>`;
  return s;
}

export function generateHub75PinoutSVG() {
  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 260 330" class="pinout-svg" font-family="system-ui, sans-serif">
<rect width="260" height="330" fill="#14141a"/><text x="130" y="24" font-size="14" font-weight="800" fill="#fff" text-anchor="middle">Conector HUB75 (de frente)</text>
<rect x="60" y="40" width="140" height="270" rx="6" fill="#222" stroke="#888" stroke-width="2"/><rect x="110" y="34" width="40" height="10" fill="#14141a" stroke="#888"/>
<text x="130" y="58" font-size="10" fill="#aaa" text-anchor="middle">muesca</text>`;
  const colors = Object.fromEntries(HUB75_SIGNALS.map(([, l, c]) => [l, c]));
  HUB75_PINOUT.forEach((row, r) => row.forEach((label, c) => {
    const x = c ? 160 : 100, y = 80 + r * 30, col = colors[label.split('/')[0]] || '#9aa';
    s += `<rect x="${x - 9}" y="${y - 9}" width="18" height="18" fill="#111" stroke="${col}" stroke-width="2"/><text x="${x}" y="${y + 4}" font-size="9" fill="#ccc" text-anchor="middle">${r * 2 + c + 1}</text>`;
    s += `<text x="${c ? x + 16 : x - 16}" y="${y + 4}" font-size="12" font-weight="700" fill="${col}" text-anchor="${c ? 'start' : 'end'}">${label}</text>`;
  }));
  return s + '</svg>';
}
