// Kitsugen - aplicación principal
import {
  W, H, EFFECTS, ANIM_MODES, DEFAULT_PINS, defaultProject, emptyExpression, newBitmap, cloneBitmap,
  shiftBitmap, flipH, flipV, invertBitmap, projectToJSON, projectFromJSON,
} from './model.js';
import { encodeProject, toCHeader } from './binary.js';
import { FaceEngine, drawLEDs } from './engine.js';
import { PixelEditor, drawThumb } from './editor.js';
import { generateWiringSVG, generateHub75PinoutSVG, listConnections, validatePins } from './wiring.js';
import { Device, flashFirmware, serialSupported } from './serial.js';
import { PCMic } from './audio.js';

const $ = (id) => document.getElementById(id);
const STORAGE_KEY = 'kitsugen-project';

const state = {
  project: null,
  ei: 0, // expresión seleccionada
  layer: 'frames', // 'frames' (ojos/nariz) o 'mouth' (boca)
  fi: 0, // cuadro seleccionado
  previewMode: 'anim',
  tab: 'editor',
};
let engine, headView;
const device = new Device();
const pcMic = new PCMic();

// ---------------- utilidades ----------------
const toHex = (c) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
const fromHex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const expr = () => state.project.expressions[state.ei];
const layerList = () => (state.layer === 'frames' ? expr().frames : expr().mouth);
const bitmapAt = (i) => (state.layer === 'frames' ? expr().frames[i]?.bitmap : expr().mouth[i]);
const cloneExpr = (e) => ({
  ...e, color: [...e.color], color2: [...e.color2],
  frames: e.frames.map((f) => ({ duration: f.duration, bitmap: cloneBitmap(f.bitmap) })),
  mouth: e.mouth.map(cloneBitmap),
});

function toast(msg, ms = 2600) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove('show'), ms);
}

function download(name, data, type) {
  const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const safeName = () => (state.project.name || 'kitsugen').replace(/[^\w\-]+/g, '_');

let saveTimer;
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { localStorage.setItem(STORAGE_KEY, projectToJSON(state.project)); } catch { /* almacenamiento lleno */ }
  }, 400);
}

// ---------------- proyecto ----------------
function loadProject(p) {
  state.project = p;
  state.ei = Math.min(state.ei, p.expressions.length - 1);
  state.fi = 0;
  engine = new FaceEngine(p);
  editor.undoStack = []; editor.redoStack = [];
  $('projectName').value = p.name;
  renderAll();
  scheduleSave();
}

function fixIndexes() {
  const hw = state.project.hardware, n = state.project.expressions.length;
  hw.defaultExpression = Math.min(hw.defaultExpression, n - 1);
  hw.proxExpression = Math.min(hw.proxExpression, n - 1);
}

// ---------------- render ----------------
function renderAll() {
  renderExprList();
  renderProps();
  renderFrames();
  renderEditor();
  renderExprSelects();
  renderHardware();
  renderWiring();
}

function composite(e) {
  const b = cloneBitmap(e.frames[0].bitmap);
  const m = e.mouth[0];
  if (m) for (let i = 0; i < b.length; i++) b[i] |= m[i];
  return b;
}

function renderExprList() {
  const ul = $('exprList');
  ul.innerHTML = '';
  const hw = state.project.hardware;
  state.project.expressions.forEach((e, i) => {
    const li = document.createElement('li');
    li.className = i === state.ei ? 'active' : '';
    const c = document.createElement('canvas');
    drawThumb(c, composite(e), e.color);
    const name = document.createElement('span');
    name.textContent = e.name;
    li.append(c, name);
    const tags = [];
    if (i === hw.defaultExpression) tags.push('inicio');
    if (hw.proxEnabled && i === hw.proxExpression) tags.push('boop');
    if (tags.length) { const t = document.createElement('span'); t.className = 'tag'; t.textContent = tags.join(' · '); li.append(t); }
    li.onclick = () => selectExpr(i);
    ul.append(li);
  });
}
function updateExprThumb() {
  const c = $('exprList').children[state.ei]?.querySelector('canvas');
  if (c) drawThumb(c, composite(expr()), expr().color);
}

function renderProps() {
  const e = expr();
  $('exprName').value = e.name;
  $('exprEffect').value = e.effect;
  $('exprColor').value = toHex(e.color);
  $('exprColor2').value = toHex(e.color2);
  $('exprAnim').value = e.animMode;
  $('exprHoldMin').value = e.holdMin;
  $('exprHoldMax').value = e.holdMax;
  $('color2Wrap').style.visibility = e.effect === 2 ? 'visible' : 'hidden';
  $('holdWrap').style.display = e.animMode === 1 ? 'flex' : 'none';
}

function renderFrames() {
  const list = layerList();
  state.fi = Math.min(state.fi, list.length - 1);
  const strip = $('frameStrip');
  strip.innerHTML = '';
  const e = expr();
  list.forEach((item, i) => {
    const d = document.createElement('div');
    d.className = 'frame-thumb' + (i === state.fi ? ' active' : '');
    const c = document.createElement('canvas');
    drawThumb(c, bitmapAt(i), e.color, onionFor(i));
    const label = document.createElement('div');
    label.textContent = state.layer === 'frames'
      ? `${i + 1} · ${e.animMode === 1 && i === 0 ? 'espera' : item.duration + ' ms'}`
      : `${i + 1} · ${i === 0 ? 'cerrada' : 'volumen ' + i}`;
    d.append(c, label);
    d.onclick = () => { state.fi = i; renderFrames(); renderEditor(); };
    strip.append(d);
  });
  $('framesTitle').textContent = state.layer === 'frames' ? 'Cuadros de ojos/nariz' : 'Cuadros de boca (según volumen)';
  $('durWrap').style.display = state.layer === 'frames' && !(e.animMode === 1 && state.fi === 0) ? '' : 'none';
  if (state.layer === 'frames') $('frameDur').value = e.frames[state.fi].duration;
  $('frameDel').disabled = list.length <= 1;
}
function updateFrameThumb() {
  const c = $('frameStrip').children[state.fi]?.querySelector('canvas');
  if (c) drawThumb(c, bitmapAt(state.fi), expr().color, onionFor(state.fi));
}

function onionFor() {
  if (!$('onion').checked) return null;
  return state.layer === 'frames' ? expr().mouth[0] : expr().frames[0].bitmap;
}

function renderEditor() {
  editor.showMirror = $('showMirror').checked;
  editor.setFrame(bitmapAt(state.fi), onionFor(state.fi), expr().color);
  if (editor.cols * editor.cell !== parseInt(editor.canvas.style.width)) editor.resize();
}

function renderExprSelects() {
  const opts = state.project.expressions.map((e, i) => `<option value="${i}">${i + 1}. ${e.name.replace(/</g, '')}</option>`).join('');
  for (const id of ['hwDefaultExpr', 'hwProxExpr', 'v3dExpr', 'devExpr']) {
    const s = $(id), v = s.value;
    s.innerHTML = opts;
    if (v !== '' && v < state.project.expressions.length) s.value = v;
  }
  $('hwDefaultExpr').value = state.project.hardware.defaultExpression;
  $('hwProxExpr').value = state.project.hardware.proxExpression;
  $('v3dExpr').value = engine.current;
}

function selectExpr(i) {
  state.ei = i;
  state.fi = 0;
  engine.setExpression(i);
  renderExprList(); renderProps(); renderFrames(); renderEditor();
  $('v3dExpr').value = i;
}

// ---------------- editor ----------------
const editor = new PixelEditor($('editorCanvas'), document.querySelector('.canvas-wrap'));
let thumbPending = false;
editor.onChange = () => {
  scheduleSave();
  if (thumbPending) return;
  thumbPending = true;
  requestAnimationFrame(() => { thumbPending = false; updateFrameThumb(); updateExprThumb(); });
};
editor.onHover = (c) => { $('coords').textContent = c ? `x: ${c.x}  y: ${c.y}` : 'x: – y: –'; };

function setupEditorUI() {
  $('exprEffect').innerHTML = EFFECTS.map((e) => `<option value="${e.id}">${e.name}</option>`).join('');
  $('exprAnim').innerHTML = ANIM_MODES.map((e) => `<option value="${e.id}">${e.name}</option>`).join('');

  $('exprName').oninput = (ev) => { expr().name = ev.target.value; renderExprList(); renderExprSelects(); scheduleSave(); };
  $('exprEffect').onchange = (ev) => { expr().effect = +ev.target.value; renderProps(); scheduleSave(); };
  $('exprColor').oninput = (ev) => { expr().color = fromHex(ev.target.value); renderEditor(); updateExprThumb(); renderFrames(); scheduleSave(); };
  $('exprColor2').oninput = (ev) => { expr().color2 = fromHex(ev.target.value); scheduleSave(); };
  $('exprAnim').onchange = (ev) => { expr().animMode = +ev.target.value; renderProps(); renderFrames(); engine.setExpression(state.ei); scheduleSave(); };
  $('exprHoldMin').onchange = (ev) => { expr().holdMin = Math.max(0, +ev.target.value); scheduleSave(); };
  $('exprHoldMax').onchange = (ev) => { expr().holdMax = Math.max(0, +ev.target.value); scheduleSave(); };

  const exprs = () => state.project.expressions;
  $('exprAdd').onclick = () => { exprs().push(emptyExpression(`Expresión ${exprs().length + 1}`)); afterExprChange(exprs().length - 1); };
  $('exprDup').onclick = () => { const c = cloneExpr(expr()); c.name = (c.name + ' 2').slice(0, 15); exprs().splice(state.ei + 1, 0, c); afterExprChange(state.ei + 1); };
  $('exprDel').onclick = () => {
    if (exprs().length <= 1) return toast('Debe haber al menos una expresión');
    if (!confirm(`¿Eliminar la expresión "${expr().name}"?`)) return;
    exprs().splice(state.ei, 1);
    afterExprChange(Math.max(0, state.ei - 1));
  };
  const move = (d) => {
    const j = state.ei + d;
    if (j < 0 || j >= exprs().length) return;
    [exprs()[state.ei], exprs()[j]] = [exprs()[j], exprs()[state.ei]];
    afterExprChange(j);
  };
  $('exprUp').onclick = () => move(-1);
  $('exprDown').onclick = () => move(1);

  document.querySelectorAll('#layerSeg button').forEach((b) => b.onclick = () => {
    state.layer = b.dataset.layer; state.fi = 0;
    document.querySelectorAll('#layerSeg button').forEach((x) => x.classList.toggle('active', x === b));
    renderFrames(); renderEditor();
  });
  const setTool = (t) => {
    editor.tool = t;
    document.querySelectorAll('#toolSeg button').forEach((x) => x.classList.toggle('active', x.dataset.tool === t));
  };
  document.querySelectorAll('#toolSeg button').forEach((b) => b.onclick = () => setTool(b.dataset.tool));
  $('brushSize').onchange = (ev) => { editor.brush = +ev.target.value; };
  $('undo').onclick = () => editor.undo();
  $('redo').onclick = () => editor.redo();
  $('onion').onchange = () => { renderEditor(); renderFrames(); };
  $('showMirror').onchange = () => { editor.showMirror = $('showMirror').checked; editor.resize(); };

  document.querySelectorAll('[data-tx]').forEach((b) => b.onclick = () => {
    const bm = bitmapAt(state.fi);
    const ops = {
      left: () => shiftBitmap(bm, -1, 0), right: () => shiftBitmap(bm, 1, 0),
      up: () => shiftBitmap(bm, 0, -1), down: () => shiftBitmap(bm, 0, 1),
      flipH: () => flipH(bm), flipV: () => flipV(bm), invert: () => invertBitmap(bm),
      clear: () => newBitmap(),
      copyEyes: () => cloneBitmap(state.layer === 'frames' ? expr().frames[0].bitmap : expr().mouth[0]),
    };
    editor.pushUndo();
    bm.set(ops[b.dataset.tx]());
    editor.draw(); editor.onChange();
  });

  // cuadros
  $('frameAdd').onclick = () => {
    if (state.layer === 'frames') expr().frames.splice(state.fi + 1, 0, { bitmap: newBitmap(), duration: 100 });
    else expr().mouth.splice(state.fi + 1, 0, newBitmap());
    state.fi++; renderFrames(); renderEditor(); scheduleSave();
  };
  $('frameDup').onclick = () => {
    if (state.layer === 'frames') { const f = expr().frames[state.fi]; expr().frames.splice(state.fi + 1, 0, { bitmap: cloneBitmap(f.bitmap), duration: f.duration }); }
    else expr().mouth.splice(state.fi + 1, 0, cloneBitmap(expr().mouth[state.fi]));
    state.fi++; renderFrames(); renderEditor(); scheduleSave();
  };
  $('frameDel').onclick = () => {
    const list = layerList();
    if (list.length <= 1) return;
    list.splice(state.fi, 1);
    state.fi = Math.max(0, state.fi - 1);
    engine.setExpression(engine.current);
    renderFrames(); renderEditor(); updateExprThumb(); scheduleSave();
  };
  const moveFrame = (d) => {
    const list = layerList(), j = state.fi + d;
    if (j < 0 || j >= list.length) return;
    [list[state.fi], list[j]] = [list[j], list[state.fi]];
    state.fi = j; renderFrames(); renderEditor(); updateExprThumb(); scheduleSave();
  };
  $('frameLeft').onclick = () => moveFrame(-1);
  $('frameRight').onclick = () => moveFrame(1);
  $('frameDur').onchange = (ev) => { expr().frames[state.fi].duration = Math.max(10, +ev.target.value || 100); renderFrames(); scheduleSave(); };

  document.querySelectorAll('#previewMode button').forEach((b) => b.onclick = () => {
    state.previewMode = b.dataset.mode;
    document.querySelectorAll('#previewMode button').forEach((x) => x.classList.toggle('active', x === b));
  });

  // atajos de teclado
  window.addEventListener('keydown', (ev) => {
    if (ev.target.matches('input, select, textarea') || state.tab !== 'editor') return;
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'z') { ev.preventDefault(); ev.shiftKey ? editor.redo() : editor.undo(); return; }
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'y') { ev.preventDefault(); editor.redo(); return; }
    const keys = { p: 'pen', e: 'eraser', l: 'line', r: 'rect', o: 'ellipse', f: 'fill' };
    if (keys[ev.key.toLowerCase()] && !ev.ctrlKey && !ev.metaKey) setTool(keys[ev.key.toLowerCase()]);
    if (ev.key === 'ArrowRight' && ev.altKey) { state.fi = Math.min(layerList().length - 1, state.fi + 1); renderFrames(); renderEditor(); }
    if (ev.key === 'ArrowLeft' && ev.altKey) { state.fi = Math.max(0, state.fi - 1); renderFrames(); renderEditor(); }
  });
}

function afterExprChange(newIndex) {
  fixIndexes();
  state.ei = newIndex; state.fi = 0;
  engine.setExpression(newIndex);
  renderExprList(); renderProps(); renderFrames(); renderEditor(); renderExprSelects();
  scheduleSave();
}

// ---------------- hardware ----------------
const PIN_LABELS = {
  r1: 'R1', g1: 'G1', b1: 'B1', r2: 'R2', g2: 'G2', b2: 'B2', a: 'A', b: 'B', c: 'C', d: 'D', e: 'E (-1 en 64×32)',
  lat: 'LAT', oe: 'OE', clk: 'CLK', sda: 'SDA (sensor)', scl: 'SCL (sensor)', mic: 'Mic analógico',
  btn: 'Botón', i2sSck: 'I2S SCK', i2sWs: 'I2S WS', i2sSd: 'I2S SD',
};

function setupHardwareUI() {
  const hw = () => state.project.hardware;
  const bindCheck = (id, key) => { $(id).onchange = (ev) => { hw()[key] = ev.target.checked; hwChanged(); }; };
  const bindNum = (id, key, ev = 'change') => { $(id).addEventListener(ev, (e) => { hw()[key] = +e.target.value; hwChanged(); }); };
  bindNum('hwChain', 'chain');
  bindCheck('hwMirror', 'mirror');
  bindCheck('hwSwap', 'swapPanels');
  bindCheck('hwClkPhase', 'clkPhase');
  bindCheck('hwFm6126', 'fm6126a');
  bindCheck('hwProx', 'proxEnabled');
  bindNum('hwBrightness', 'brightness', 'input');
  bindNum('hwMicType', 'micType');
  bindNum('hwMicThr', 'micThreshold', 'input');
  bindNum('hwMicMax', 'micMax', 'input');
  bindNum('hwProxDist', 'proxDistance');
  bindNum('hwProxHold', 'proxHold');
  bindNum('hwDefaultExpr', 'defaultExpression');
  bindNum('hwProxExpr', 'proxExpression');

  const grid = $('pinGrid');
  grid.innerHTML = Object.keys(DEFAULT_PINS).map((k) =>
    `<label>${PIN_LABELS[k]} <input type="number" min="-1" max="39" data-pin="${k}"></label>`).join('');
  grid.querySelectorAll('input').forEach((inp) => inp.onchange = () => {
    const v = parseInt(inp.value, 10);
    hw().pins[inp.dataset.pin] = Number.isInteger(v) ? v : -1;
    hwChanged();
  });
  $('pinsReset').onclick = () => { hw().pins = { ...DEFAULT_PINS }; hwChanged(); };
}

function hwChanged() {
  const hw = state.project.hardware;
  if (hw.micMax <= hw.micThreshold) hw.micMax = hw.micThreshold + 1;
  renderHardware();
  renderWiring();
  renderExprList();
  scheduleSave();
}

function renderHardware() {
  const hw = state.project.hardware;
  $('hwChain').value = hw.chain;
  $('hwMirror').checked = hw.mirror;
  $('hwSwap').checked = hw.swapPanels;
  $('hwClkPhase').checked = hw.clkPhase;
  $('hwFm6126').checked = hw.fm6126a;
  $('hwProx').checked = hw.proxEnabled;
  $('hwBrightness').value = hw.brightness;
  $('hwBrightnessVal').textContent = ` ${Math.round((hw.brightness / 255) * 100)}%`;
  $('hwMicType').value = hw.micType;
  $('hwMicThr').value = hw.micThreshold;
  $('hwMicThrVal').textContent = ` ${hw.micThreshold}`;
  $('hwMicMax').value = hw.micMax;
  $('hwMicMaxVal').textContent = ` ${hw.micMax}`;
  $('hwProxDist').value = hw.proxDistance;
  $('hwProxHold').value = hw.proxHold;
  $('hwDefaultExpr').value = hw.defaultExpression;
  $('hwProxExpr').value = hw.proxExpression;
  $('pinGrid').querySelectorAll('input').forEach((inp) => { inp.value = hw.pins[inp.dataset.pin]; });
}

// ---------------- esquema ----------------
function renderWiring() {
  const hw = state.project.hardware;
  $('wiringSvg').innerHTML = generateWiringSVG(hw);
  $('pinoutSvg').innerHTML = generateHub75PinoutSVG();
  const warns = validatePins(hw);
  $('pinWarnings').innerHTML = warns.map((w) => `<div class="warn ${w.level}">${w.level === 'error' ? '⛔' : w.level === 'warn' ? '⚠️' : 'ℹ️'} ${w.text}</div>`).join('')
    || '<div class="warn info">✅ La configuración de pines no tiene problemas.</div>';
  let html = '', group = '';
  for (const r of listConnections(hw)) {
    if (r.group !== group) { group = r.group; html += `<tr><th colspan="2">${group}</th></tr>`; }
    html += `<tr><td>${r.from}</td><td>${typeof r.pin === 'number' ? 'GPIO ' + r.pin : r.pin}</td></tr>`;
  }
  $('connTable').innerHTML = html;
}

// ---------------- dispositivo ----------------
function log(text, cls = 'rx') {
  const c = $('console');
  const line = document.createElement('div');
  line.className = cls;
  line.textContent = (cls === 'tx' ? '→ ' : '') + text;
  c.append(line);
  while (c.childElementCount > 400) c.firstChild.remove();
  c.scrollTop = c.scrollHeight;
}

function setDeviceUI(on) {
  $('deviceBadge').className = 'badge ' + (on ? 'on' : 'off');
  $('deviceBadge').textContent = on ? 'ESP32 conectado' : 'ESP32 desconectado';
  for (const id of ['btnUpload', 'btnInfo', 'btnDevBoop', 'btnDevTest', 'btnFactory', 'devExpr', 'devMonitor', 'consoleSend', 'btnDisconnect'])
    $(id).disabled = !on;
  $('btnConnect').disabled = on;
}

function setupDeviceUI() {
  device.onLine = (line, cls) => {
    if (line.startsWith('KSG MON')) {
      const m = Object.fromEntries(line.slice(8).split(' ').map((kv) => kv.split('=')));
      $('devMon').textContent = `mic: ${m.mic} (estática: ${m.ruido ?? '–'}) · distancia: ${m.dist} mm${m.sensor === '0' ? ' (sensor sin responder)' : ''} · expresión: ${+m.expr + 1}`;
      const hw = state.project.hardware;
      $('hwMicMeter').style.width = Math.min(100, (+m.mic / Math.max(1, hw.micMax)) * 100) + '%';
      $('hwMicThrMark').style.left = Math.min(100, (hw.micThreshold / Math.max(1, hw.micMax)) * 100) + '%';
      $('hwMicLive').textContent = `Voz: ${m.mic} · estática restada: ${m.ruido ?? '–'} · ${+m.mic > hw.micThreshold ? 'boca ABIERTA' : 'boca cerrada'}`;
      $('hwProxLive').textContent = m.sensor === '0' ? 'Distancia en vivo: el sensor no responde (revisa SDA, SCL, VIN y GND)'
        : `Distancia en vivo: ${m.dist} mm ${+m.dist < hw.proxDistance ? '→ BOOP' : ''}`;
      return; // no llenar la consola
    }
    log(line, cls);
  };
  device.onStatus = setDeviceUI;
  setDeviceUI(false);
  if (!serialSupported()) {
    log('Este navegador no soporta Web Serial. Usa Google Chrome o Microsoft Edge en una computadora.', 'err');
    $('btnConnect').disabled = true; $('btnFlash').disabled = true;
  } else {
    navigator.serial.addEventListener('disconnect', (ev) => {
      if (ev.target === device.port) { device.disconnect(); log('El ESP32 se desconectó', 'err'); }
    });
  }

  $('btnConnect').onclick = async () => {
    try {
      log('Conectando…');
      const pong = await device.connect();
      toast('ESP32 conectado ✔');
      log(`Conectado: ${pong}`);
    } catch (e) {
      log(e.message, 'err');
      if (device.connected && !/responde/.test(e.message)) await device.disconnect();
    }
  };
  $('btnDisconnect').onclick = () => device.disconnect();
  $('btnUpload').onclick = async () => {
    const errors = validatePins(state.project.hardware).filter((w) => w.level === 'error');
    if (errors.length && !confirm(`Hay ${errors.length} problema(s) con los pines (ver Conexiones). ¿Subir de todos modos?`)) return;
    const bin = encodeProject(state.project);
    $('btnUpload').disabled = true;
    try {
      log(`Subiendo proyecto (${bin.length} bytes)…`);
      await device.upload(bin, (f) => { $('uploadProgress').style.width = f * 100 + '%'; });
      toast('¡Caras guardadas en el ESP32! 🦊');
      log('Proyecto guardado. El ESP32 se reinicia con las caras nuevas.');
    } catch (e) {
      log('Error al subir: ' + e.message, 'err');
      toast('Error al subir: ' + e.message, 4000);
    } finally {
      $('btnUpload').disabled = !device.connected;
    }
  };
  $('btnInfo').onclick = () => device.send('KSG INFO');
  $('btnDevBoop').onclick = () => device.send('KSG BOOP');
  $('btnDevTest').onclick = () => device.send('KSG TEST');
  $('btnFactory').onclick = () => { if (confirm('¿Borrar el proyecto guardado en el ESP32?')) device.send('KSG RESET'); };
  $('devExpr').onchange = (ev) => device.send(`KSG EXPR ${ev.target.value}`);
  $('devMonitor').onchange = (ev) => device.send(`KSG MON ${ev.target.checked ? 1 : 0}`);
  $('hwMonitorBtn').onclick = () => {
    if (!device.connected) return toast('Primero conecta el ESP32 en la pestaña "Cargar al ESP32"');
    $('devMonitor').checked = true;
    device.send('KSG MON 1');
  };
  const sendConsole = () => { const v = $('consoleInput').value.trim(); if (v) { device.send(v); $('consoleInput').value = ''; } };
  $('consoleSend').onclick = sendConsole;
  $('consoleInput').onkeydown = (ev) => { if (ev.key === 'Enter') sendConsole(); };

  $('fwManual').onchange = (ev) => { $('fwManualHint').style.display = ev.target.checked ? '' : 'none'; };
  $('btnFlash').onclick = async () => {
    const file = $('fwFile').files[0];
    if (!file) return toast('Primero elige el archivo .bin del firmware');
    try {
      const data = new Uint8Array(await file.arrayBuffer());
      let port = device.connected ? await device.disconnect() : await navigator.serial.requestPort();
      log(`Flasheando ${file.name} (${data.length} bytes)… mantén presionado BOOT si no conecta.`);
      $('btnFlash').disabled = true;
      await flashFirmware(port, data, +$('fwAddr').value, (s) => log(s.trim()), (f) => { $('flashProgress').style.width = f * 100 + '%'; }, { manual: $('fwManual').checked });
      toast('Firmware instalado ✔');
      setTimeout(() => device.connect(port).then((p) => log(`Conectado: ${p}`)).catch((e) => log(e.message, 'err')), 1500);
    } catch (e) {
      log('Error al flashear: ' + e.message, 'err');
    } finally {
      $('btnFlash').disabled = false;
    }
  };
}

// ---------------- archivo ----------------
function setupFileUI() {
  $('projectName').oninput = (ev) => { state.project.name = ev.target.value; scheduleSave(); };
  $('btnNew').onclick = () => {
    if (confirm('¿Crear un proyecto nuevo? Se perderán los cambios que no hayas guardado.')) { state.ei = 0; loadProject(defaultProject()); }
  };
  $('btnSave').onclick = () => { download(`${safeName()}.kitsugen.json`, projectToJSON(state.project), 'application/json'); toast('Proyecto guardado'); };
  $('btnOpen').onclick = () => $('fileOpen').click();
  $('fileOpen').onchange = async (ev) => {
    const f = ev.target.files[0];
    if (!f) return;
    try { state.ei = 0; loadProject(projectFromJSON(await f.text())); toast(`Abierto: ${f.name}`); }
    catch (e) { toast('No se pudo abrir: ' + e.message, 4000); }
    ev.target.value = '';
  };
  document.querySelectorAll('[data-export]').forEach((b) => b.onclick = () => {
    const kind = b.dataset.export;
    if (kind === 'bin') download(`${safeName()}.ksg`, encodeProject(state.project), 'application/octet-stream');
    if (kind === 'h') download('default_project.h', toCHeader(encodeProject(state.project), state.project.name), 'text/plain');
    if (kind === 'svg') download(`${safeName()}-conexiones.svg`, generateWiringSVG(state.project.hardware), 'image/svg+xml');
    if (kind === 'png') {
      const c = document.createElement('canvas');
      const chain = state.project.hardware.chain;
      c.width = W * chain * 12 + (chain - 1) * 24; c.height = H * 12;
      const px = engine.render(expr(), state.layer === 'frames' ? bitmapAt(state.fi) : expr().frames[0].bitmap,
        state.layer === 'mouth' ? bitmapAt(state.fi) : expr().mouth[0], performance.now());
      drawLEDs(c.getContext('2d'), px, chain, { cell: 12, gap: 24 });
      c.toBlob((blob) => download(`${safeName()}-${expr().name}.png`, blob));
    }
  });
}

// ---------------- pestañas y 3D ----------------
async function setupTabs() {
  document.querySelectorAll('.tab').forEach((t) => t.onclick = async () => {
    state.tab = t.dataset.tab;
    document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('active', x === t));
    document.querySelectorAll('.tab-page').forEach((p) => p.classList.toggle('active', p.id === 'tab-' + state.tab));
    if (state.tab === 'view3d' && !headView) await init3D();
    if (state.tab === 'editor') editor.resize();
    if (state.tab === 'wiring') renderWiring();
  });
}

async function init3D() {
  try {
    const { HeadView } = await import('./three-view.js');
    headView = new HeadView($('view3d'));
    window.kitsugenHeadView = headView; // accesible desde la consola para depurar
    applyColors();
  } catch (e) {
    $('view3d').innerHTML = `<p style="padding:20px">No se pudo iniciar la vista 3D (WebGL): ${e.message}</p>`;
    return;
  }
  const PRESETS = {
    cyanfox: ['#17131d', '#9cff3a', '#e2d6f2', '#5b3c7c'],
    snow: ['#f4f1ea', '#ff8a2a', '#3a3340', '#d9c7b4'],
  };
  $('stylePreset').onchange = (ev) => {
    const p = PRESETS[ev.target.value];
    if (!p) return;
    [$('furColor').value, $('accentColor').value, $('detailColor').value, $('purpleColor').value] = p;
    applyColors();
  };
  for (const id of ['furColor', 'accentColor', 'detailColor', 'purpleColor'])
    $(id).oninput = () => { $('stylePreset').value = 'custom'; applyColors(); };
  $('autoRotate').onchange = (ev) => { headView.controls.autoRotate = ev.target.checked; };
  $('showKitsune').onchange = (ev) => headView.buildEars(ev.target.checked);
  $('showGlow').onchange = (ev) => headView.setGlow(ev.target.checked);
}

let colorTimer;
function applyColors() {
  // se agrupan los cambios para no reconstruir el pelo en cada movimiento del selector
  clearTimeout(colorTimer);
  colorTimer = setTimeout(() => headView.setColors($('furColor').value, $('accentColor').value, $('detailColor').value, $('purpleColor').value), 30);
}

function setupSimulator() {
  const toggleMic = async (btn) => {
    try {
      if (pcMic.active) pcMic.stop(); else await pcMic.start();
    } catch (e) { toast('No se pudo usar el micrófono: ' + e.message, 4000); }
    for (const id of ['micToggle', 'v3dMic']) $(id).textContent = pcMic.active ? '⏹ Detener micrófono' : (id === 'micToggle' ? '🎤 Usar el micrófono de la PC' : '🎤 Hablar con el micrófono de la PC');
  };
  $('micToggle').onclick = toggleMic;
  $('v3dMic').onclick = toggleMic;
  $('simVolume').oninput = (ev) => { $('v3dVolume').value = ev.target.value; };
  $('v3dVolume').oninput = (ev) => { $('simVolume').value = ev.target.value; };
  $('simBoop').onclick = $('v3dBoop').onclick = () => {
    if (!state.project.hardware.proxEnabled) return toast('El sensor de proximidad está desactivado (Hardware)');
    engine.boop();
  };
  $('simNext').onclick = () => { engine.boopUntil = 0; engine.setExpression((engine.current + 1) % state.project.expressions.length); $('v3dExpr').value = engine.current; };
  $('v3dExpr').onchange = (ev) => { engine.boopUntil = 0; engine.setExpression(+ev.target.value); };
}

// ---------------- bucle principal ----------------
const pctx = $('previewCanvas').getContext('2d');
function loop(now) {
  requestAnimationFrame(loop);
  const hw = state.project.hardware;
  const level = pcMic.active ? pcMic.read() : +$('simVolume').value;
  engine.micLevel = level;
  engine.forceFrame = state.tab === 'editor' && state.previewMode === 'frame'
    ? { expr: state.ei, layer: state.layer, index: state.fi } : null;
  if (engine.forceFrame && engine.current !== state.ei) engine.setExpression(state.ei, now);
  const px = engine.update(now);
  if (!px) return;
  if (state.tab === 'editor') {
    const chain = hw.chain;
    const cv = $('previewCanvas');
    const w = W * chain * 6 + (chain - 1) * 12;
    if (cv.width !== w) cv.width = w;
    drawLEDs(pctx, px, chain, { cell: 6, gap: 12 });
    $('micMeter').style.width = (level / 4095) * 100 + '%';
    $('micThrMark').style.left = (hw.micThreshold / 4095) * 100 + '%';
    $('mouthInfo').textContent = `Expresión: ${engine.expressions[engine.current].name} · boca: cuadro ${engine.mouthIdx + 1}`;
  } else if (state.tab === 'view3d' && headView) {
    headView.updateScreens(px, hw.chain, engine.expressions[engine.current].color);
    headView.render();
  }
}

// ---------------- inicio ----------------
function init() {
  setupEditorUI();
  setupHardwareUI();
  setupDeviceUI();
  setupFileUI();
  setupTabs();
  setupSimulator();
  let p;
  try { const s = localStorage.getItem(STORAGE_KEY); if (s) p = projectFromJSON(s); } catch { p = null; }
  loadProject(p || defaultProject());
  requestAnimationFrame(loop);
}
init();
