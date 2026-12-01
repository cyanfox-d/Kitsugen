// Kitsugen - comunicación con el ESP32 por Web Serial (Chrome / Edge).
import { crc32 } from './binary.js';

export const serialSupported = () => 'serial' in navigator;

export class Device {
  constructor() {
    this.port = null;
    this.reader = null;
    this.writer = null;
    this.waiters = [];
    this.onLine = () => {};
    this.onStatus = () => {};
    this.buffer = '';
  }
  get connected() { return !!this.port; }

  async connect(port) {
    this.port = port || (await navigator.serial.requestPort());
    await this.port.open({ baudRate: 115200, bufferSize: 8192 });
    this.writer = this.port.writable.getWriter();
    this.readLoop();
    this.onStatus(true);
    // Abrir el puerto reinicia el ESP32: esperamos a que responda
    for (let i = 0; i < 12; i++) {
      try { return await this.command('KSG PING', (l) => l.startsWith('KSG PONG'), 600); } catch { /* reintentar */ }
    }
    throw new Error('El ESP32 no responde. ¿Tiene instalado el firmware de Kitsugen?');
  }

  async readLoop() {
    const decoder = new TextDecoder();
    while (this.port?.readable && !this.closing) {
      this.reader = this.port.readable.getReader();
      try {
        for (;;) {
          const { value, done } = await this.reader.read();
          if (done) break;
          this.buffer += decoder.decode(value, { stream: true });
          let idx;
          while ((idx = this.buffer.indexOf('\n')) >= 0) {
            const line = this.buffer.slice(0, idx).replace(/\r$/, '');
            this.buffer = this.buffer.slice(idx + 1);
            if (line) this.dispatch(line);
          }
        }
      } catch (e) {
        // errores no fatales (p. ej. ruido al reiniciar): se crea un lector nuevo
        if (!this.closing) this.onLine(`[serie] ${e.message}`, 'err');
      } finally {
        this.reader.releaseLock();
        this.reader = null;
      }
    }
  }

  dispatch(line) {
    this.onLine(line, line.startsWith('KSG ERR') ? 'err' : 'rx');
    for (const w of [...this.waiters]) {
      if (line.startsWith('KSG ERR') && w.failOnError) { w.reject(new Error(line.slice(8))); this.removeWaiter(w); }
      else if (w.match(line)) { w.resolve(line); this.removeWaiter(w); }
    }
  }
  removeWaiter(w) { clearTimeout(w.timer); this.waiters = this.waiters.filter((x) => x !== w); }

  async send(line) {
    if (!this.writer) throw new Error('No conectado');
    this.onLine(line.length > 80 ? line.slice(0, 77) + '…' : line, 'tx');
    await this.writer.write(new TextEncoder().encode(line + '\n'));
  }

  command(line, match, timeout = 3000) {
    return new Promise((resolve, reject) => {
      const w = { match, resolve, reject, failOnError: true };
      w.timer = setTimeout(() => { this.removeWaiter(w); reject(new Error(`Sin respuesta a "${line.split(' ').slice(0, 2).join(' ')}"`)); }, timeout);
      this.waiters.push(w);
      this.send(line).catch((e) => { this.removeWaiter(w); reject(e); });
    });
  }

  async upload(bin, onProgress = () => {}) {
    const CHUNK = 240; // 240 bytes -> 320 caracteres base64 por línea
    await this.command(`KSG BEGIN ${bin.length} ${crc32(bin)}`, (l) => l === 'KSG OK READY');
    for (let off = 0; off < bin.length; off += CHUNK) {
      const part = bin.slice(off, off + CHUNK);
      const b64 = btoa(String.fromCharCode(...part));
      const expected = Math.min(bin.length, off + CHUNK);
      await this.command(`KSG DATA ${b64}`, (l) => l === `KSG OK ${expected}`);
      onProgress(expected / bin.length);
    }
    await this.command('KSG END', (l) => l.startsWith('KSG OK SAVED'), 8000);
  }

  async disconnect() {
    this.closing = true;
    try { await this.reader?.cancel(); } catch { /* */ }
    try { this.writer?.releaseLock(); } catch { /* */ }
    try { await this.port?.close(); } catch { /* */ }
    const port = this.port;
    this.port = null; this.writer = null; this.closing = false;
    this.onStatus(false);
    return port;
  }
}

// Flashear el firmware usando esptool-js (se carga solo cuando se necesita).
// manual = true: el usuario ya puso el ESP32 en modo de carga (BOOT + EN), así que
// no se reinicia la placa al conectar (reiniciarla la sacaría de ese modo).
export async function flashFirmware(port, data, address, log, onProgress, { manual = false } = {}) {
  const { ESPLoader, Transport } = await import('../vendor/esptool.js');
  const terminal = { clean() {}, writeLine: (s) => log(s), write: (s) => log(s) };
  const modes = manual ? ['no_reset'] : ['default_reset', 'usb_reset'];
  let lastError;
  for (const mode of modes) {
    const transport = new Transport(port, false);
    const loader = new ESPLoader({ transport, baudrate: 460800, romBaudrate: 115200, terminal, debugLogging: false });
    try {
      log(mode === 'no_reset' ? 'Conectando sin reiniciar (modo manual)…' : `Conectando (reinicio automático: ${mode})…`);
      const chip = await loader.main(mode);
      log(`Chip detectado: ${chip}`);
      await loader.writeFlash({
        fileArray: [{ data, address }],
        flashMode: 'keep', flashFreq: 'keep', flashSize: 'keep',
        eraseAll: false, compress: true,
        reportProgress: (_i, written, total) => onProgress(written / total),
      });
      log('Firmware escrito. Reiniciando el ESP32…');
      await loader.after('hard_reset');
      await transport.disconnect();
      return;
    } catch (e) {
      lastError = e;
      log(`No se pudo con ${mode}: ${e.message}`);
      try { await transport.disconnect(); } catch { /* el puerto ya estaba cerrado */ }
      await new Promise((r) => setTimeout(r, 300));
    }
  }
  const err = new Error(`${lastError?.message || 'no se pudo conectar'}
Revisa:
 1) Desconecta los paneles y sensores del ESP32 (deja solo el USB).
 2) Cierra Arduino IDE / Monitor Serie y otras pestañas de Kitsugen.
 3) Modo manual: mantén BOOT, presiona y suelta EN (RST), suelta BOOT, activa "Modo manual" y presiona Flashear.
 4) Prueba otro cable USB (algunos solo cargan) y elige el puerto USB/CP210x/CH340.`);
  throw err;
}
