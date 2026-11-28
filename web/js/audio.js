// Kitsugen - micrófono de la PC para simular la boca en la vista previa.
export class PCMic {
  constructor() { this.active = false; this.level = 0; }
  async start() {
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true } });
    this.ctx = new AudioContext();
    const src = this.ctx.createMediaStreamSource(this.stream);
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    src.connect(this.analyser);
    this.data = new Float32Array(this.analyser.fftSize);
    this.active = true;
  }
  stop() {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.ctx?.close();
    this.active = false;
    this.level = 0;
  }
  // Devuelve un nivel en la misma escala que el firmware (0..4095, pico a pico del ADC)
  read() {
    if (!this.active) return 0;
    this.analyser.getFloatTimeDomainData(this.data);
    let mn = 1, mx = -1;
    for (const v of this.data) { if (v < mn) mn = v; if (v > mx) mx = v; }
    this.level = Math.min(4095, (mx - mn) * 4095 * 1.5);
    return this.level;
  }
}
