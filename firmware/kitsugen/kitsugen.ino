/*
 * Kitsugen - firmware para cabezas Protogen
 * ESP32 + 2 paneles HUB75 P3 64x32 + sensor láser VL53L0X + micrófono
 *
 * El firmware se compila UNA sola vez. Después, las caras/animaciones y la
 * configuración de pines se envían desde la app Kitsugen por USB (Web Serial)
 * y se guardan en la memoria flash (LittleFS) del ESP32.
 *
 * Librerías necesarias (Arduino IDE -> Gestor de librerías):
 *   - "ESP32 HUB75 LED MATRIX PANEL DMA Display" (mrcodetastic)
 *   - "Adafruit GFX Library"
 *   - "VL53L0X" (Pololu)
 */
#include <Arduino.h>
#include <Wire.h>
#include <FS.h>
#include <LittleFS.h>
#include <ESP32-HUB75-MatrixPanel-I2S-DMA.h>
#include <VL53L0X.h>
#include <esp_arduino_version.h>
#if ESP_ARDUINO_VERSION_MAJOR >= 3
#include <driver/i2s_std.h>  // núcleo ESP32 3.x: driver I2S nuevo
#else
#include <driver/i2s.h>  // núcleo ESP32 2.x: driver I2S clásico
#endif
#include "mbedtls/base64.h"
#include "project.h"
#include "default_project.h"

#define KSG_VERSION "1.0.0"
#define PROJECT_FILE "/project.ksg"
#define TEMP_FILE "/upload.tmp"
// La librería HUB75 usa el periférico I2S1 del ESP32; el micrófono INMP441 usa I2S0
#define MIC_I2S_PORT I2S_NUM_0

MatrixPanel_I2S_DMA *display = nullptr;
VL53L0X proxSensor;
bool proxOk = false;
bool i2sOk = false;

Project proj;
void initProximity();
uint8_t *projData = nullptr;  // buffer en RAM con el proyecto cargado

// ---------- estado de la animación ----------
uint8_t curExpr = 0, beforeBoop = 0;
uint8_t frameIdx = 0;
uint32_t frameStart = 0, holdTime = 1000, boopUntil = 0;
float envelope = 0;
uint16_t micLevel = 0, lastDistance = 0;
bool monitor = false;
uint32_t lastMonitor = 0;

// ---------- carga del proyecto ----------
bool loadProject() {
  if (LittleFS.exists(PROJECT_FILE)) {
    File f = LittleFS.open(PROJECT_FILE, "r");
    size_t len = f.size();
    uint8_t *buf = (uint8_t *)malloc(len);
    if (buf && f.read(buf, len) == len && parseProject(buf, len, proj)) {
      f.close();
      projData = buf;
      Serial.printf("KSG INFO proyecto cargado de flash: %s (%d expresiones)\n", proj.name, proj.numExpr);
      return true;
    }
    f.close();
    free(buf);
    Serial.println("KSG INFO proyecto en flash dañado, usando el predeterminado");
  }
  // PROGMEM en ESP32 está mapeado en memoria, se puede leer directamente
  if (parseProject(DEFAULT_PROJECT, DEFAULT_PROJECT_SIZE, proj)) {
    Serial.printf("KSG INFO usando proyecto predeterminado: %s\n", proj.name);
    return true;
  }
  return false;
}

int8_t pinOf(uint8_t idx) { return proj.pins[idx] == 255 ? -1 : (int8_t)proj.pins[idx]; }

void setupDisplay() {
  HUB75_I2S_CFG::i2s_pins pins = {
    pinOf(P_R1), pinOf(P_G1), pinOf(P_B1), pinOf(P_R2), pinOf(P_G2), pinOf(P_B2),
    pinOf(P_A), pinOf(P_B), pinOf(P_C), pinOf(P_D), pinOf(P_E),
    pinOf(P_LAT), pinOf(P_OE), pinOf(P_CLK)};
  HUB75_I2S_CFG cfg(PANEL_W, PANEL_H, proj.chain, pins);
  cfg.double_buff = true;
  cfg.clkphase = proj.flags & F_CLKPHASE;
  if (proj.flags & F_FM6126A) cfg.driver = HUB75_I2S_CFG::FM6126A;
  display = new MatrixPanel_I2S_DMA(cfg);
  if (!display->begin()) Serial.println("KSG ERR no se pudo iniciar la pantalla (revisa los pines)");
  else Serial.printf("KSG INFO pantalla iniciada: %d panel(es) de %dx%d, brillo %d, pines R1=%d CLK=%d LAT=%d OE=%d\n", proj.chain,
                     PANEL_W, PANEL_H, proj.brightness, pinOf(P_R1), pinOf(P_CLK), pinOf(P_LAT), pinOf(P_OE));
  display->setBrightness8(proj.brightness);
  display->clearScreen();
  display->flipDMABuffer();
  display->clearScreen();
}

// Prueba de colores: rojo, verde, azul y blanco en todos los paneles.
// Si esto se ve, el cableado y la alimentación de los paneles están bien.
void screenTest() {
  Serial.println("KSG INFO prueba de colores: rojo, verde, azul, blanco");
  const uint8_t cols[4][3] = {{255, 0, 0}, {0, 255, 0}, {0, 0, 255}, {255, 255, 255}};
  for (auto &c : cols) {
    display->fillScreen(display->color565(c[0], c[1], c[2]));
    display->flipDMABuffer();
    delay(500);
  }
  display->fillScreen(0);
  display->flipDMABuffer();
  display->fillScreen(0);
}

// ---------- micrófono I2S (INMP441) ----------
#if ESP_ARDUINO_VERSION_MAJOR >= 3
i2s_chan_handle_t micChan = nullptr;

bool micI2sBegin(int sck, int ws, int sd) {
  i2s_chan_config_t cc = I2S_CHANNEL_DEFAULT_CONFIG(MIC_I2S_PORT, I2S_ROLE_MASTER);
  if (i2s_new_channel(&cc, NULL, &micChan) != ESP_OK) return false;
  i2s_std_config_t sc = {};
  sc.clk_cfg = I2S_STD_CLK_DEFAULT_CONFIG(16000);
  sc.slot_cfg = I2S_STD_PHILIPS_SLOT_DEFAULT_CONFIG(I2S_DATA_BIT_WIDTH_32BIT, I2S_SLOT_MODE_MONO);
  sc.slot_cfg.slot_mask = I2S_STD_SLOT_LEFT;  // pin L/R del INMP441 a GND
  sc.gpio_cfg.mclk = I2S_GPIO_UNUSED;
  sc.gpio_cfg.bclk = (gpio_num_t)sck;
  sc.gpio_cfg.ws = (gpio_num_t)ws;
  sc.gpio_cfg.dout = I2S_GPIO_UNUSED;
  sc.gpio_cfg.din = (gpio_num_t)sd;
  return i2s_channel_init_std_mode(micChan, &sc) == ESP_OK && i2s_channel_enable(micChan) == ESP_OK;
}

void micI2sRead(void *buf, size_t size, size_t *got) {
  *got = 0;
  i2s_channel_read(micChan, buf, size, got, 0);  // sin esperar: no frena la animación
}
#else
bool micI2sBegin(int sck, int ws, int sd) {
  i2s_config_t ic = {};
  ic.mode = (i2s_mode_t)(I2S_MODE_MASTER | I2S_MODE_RX);
  ic.sample_rate = 16000;
  ic.bits_per_sample = I2S_BITS_PER_SAMPLE_32BIT;
  ic.channel_format = I2S_CHANNEL_FMT_ONLY_LEFT;
  ic.communication_format = I2S_COMM_FORMAT_STAND_I2S;
  ic.dma_buf_count = 4;
  ic.dma_buf_len = 256;
  i2s_pin_config_t ip = {};
  ip.mck_io_num = I2S_PIN_NO_CHANGE;
  ip.bck_io_num = sck;
  ip.ws_io_num = ws;
  ip.data_out_num = I2S_PIN_NO_CHANGE;
  ip.data_in_num = sd;
  return i2s_driver_install(MIC_I2S_PORT, &ic, 0, NULL) == ESP_OK && i2s_set_pin(MIC_I2S_PORT, &ip) == ESP_OK;
}

void micI2sRead(void *buf, size_t size, size_t *got) {
  *got = 0;
  i2s_read(MIC_I2S_PORT, buf, size, got, 0);
}
#endif

void setupSensors() {
  if ((proj.flags & F_PROX) && pinOf(P_SDA) >= 0 && pinOf(P_SCL) >= 0) {
    Wire.begin(pinOf(P_SDA), pinOf(P_SCL));
    Wire.setClock(100000);
    Wire.setTimeOut(20);  // que un fallo del I2C no congele la animación
    initProximity();
  }
  if (proj.micType == MIC_ANALOG && pinOf(P_MIC) >= 0) {
    analogReadResolution(12);
    analogSetPinAttenuation(pinOf(P_MIC), ADC_11db);
  } else if (proj.micType == MIC_I2S) {
    i2sOk = micI2sBegin(pinOf(P_I2S_SCK), pinOf(P_I2S_WS), pinOf(P_I2S_SD));
    Serial.printf("KSG INFO micrófono I2S: %s\n", i2sOk ? "OK" : "error");
  }
  if (pinOf(P_BTN) >= 0) pinMode(pinOf(P_BTN), INPUT_PULLUP);
}

// ---------- animación ----------
uint32_t randomHold(const Expression &e) { return e.holdMin + (e.holdMax > e.holdMin ? random(e.holdMax - e.holdMin) : 0); }

void setExpression(uint8_t i) {
  if (i >= proj.numExpr) i = 0;
  curExpr = i;
  frameIdx = 0;
  frameStart = millis();
  holdTime = randomHold(proj.expr[i]);
}

void boop() {
  uint32_t now = millis();
  if (boopUntil == 0) beforeBoop = curExpr;
  boopUntil = now + proj.proxHold;
  if (curExpr != proj.proxExpr) setExpression(proj.proxExpr);
}

// ---------- micrófono ----------
// Cada ventana (~25 ms) produce un nivel "crudo". Se resta un piso de ruido que se
// ajusta solo: baja rápido en los silencios y sube muy lento, así la estática
// constante (del micrófono o de los paneles) no deja la boca abierta.
float noiseFloor = -1;
uint16_t micRaw = 0;

void onMicWindow(uint16_t raw) {
  micRaw = raw;
  if (noiseFloor < 0) noiseFloor = raw;
  else if (raw < noiseFloor) noiseFloor += (raw - noiseFloor) * 0.3f;
  else noiseFloor += (raw - noiseFloor) * 0.003f;
  micLevel = raw > noiseFloor ? (uint16_t)(raw - noiseFloor) : 0;
}

void readMic() {
  if (proj.micType == MIC_ANALOG && pinOf(P_MIC) >= 0) {
    // desviación media respecto al nivel de reposo: aguanta mejor los picos sueltos
    // de ruido eléctrico que la medida pico a pico
    static float dc = 2048;
    static uint32_t acc = 0, n = 0, winStart = 0;
    for (int i = 0; i < 32; i++) {
      int sample = analogRead(pinOf(P_MIC));
      dc += (sample - dc) * 0.002f;
      acc += (uint32_t)fabsf(sample - dc);
      n++;
    }
    if (millis() - winStart >= 25) {
      onMicWindow(n ? min<uint32_t>(4095, acc * 4 / n) : 0);
      acc = n = 0;
      winStart = millis();
    }
  } else if (proj.micType == MIC_I2S && i2sOk) {
    static int32_t samples[128];
    size_t got = 0;
    micI2sRead(samples, sizeof(samples), &got);
    if (got) {
      uint64_t acc = 0;
      size_t n = got / 4;
      for (size_t i = 0; i < n; i++) acc += abs(samples[i] >> 14);  // datos de 24 bits alineados a la izquierda
      onMicWindow(min<uint64_t>(4095, acc * 4 / n / 8));
    }
  }
}

// ---------- sensor de proximidad (boop) ----------
uint32_t proxLastData = 0, proxRetryAt = 0;
uint8_t proxClose = 0;

void initProximity() {
  proxSensor.setTimeout(60);
  proxOk = proxSensor.init();
  if (proxOk) {
    proxSensor.setMeasurementTimingBudget(33000);
    proxSensor.startContinuous(40);
    proxLastData = millis();
  }
  Serial.printf("KSG INFO sensor VL53L0X: %s\n", proxOk ? "OK" : "no encontrado (se reintenta cada 3 s)");
}

void readProximity() {
  if (!(proj.flags & F_PROX) || pinOf(P_SDA) < 0) return;
  uint32_t now = millis();
  if (!proxOk) {
    // si no respondió al encender (cable flojo, arranque lento), se vuelve a intentar
    if (now >= proxRetryAt) { proxRetryAt = now + 3000; initProximity(); }
    return;
  }
  // solo leemos si hay un dato nuevo, para no bloquear la animación
  if ((proxSensor.readReg(VL53L0X::RESULT_INTERRUPT_STATUS) & 0x07) == 0) {
    if (now - proxLastData > 1500) {  // dejó de responder: se reinicia
      Serial.println("KSG INFO el sensor VL53L0X dejó de responder, reiniciando");
      proxOk = false;
      proxRetryAt = 0;
    }
    return;
  }
  uint16_t d = proxSensor.readRangeContinuousMillimeters();
  proxLastData = now;
  if (proxSensor.timeoutOccurred() || d >= 8000) { proxClose = 0; return; }
  lastDistance = d;
  // dos lecturas seguidas cerca (~80 ms) para evitar boops falsos por una lectura mala
  if (d < proj.proxDistance) {
    if (++proxClose >= 2) boop();
  } else {
    proxClose = 0;
  }
}

void readButton() {
  if (pinOf(P_BTN) < 0) return;
  static bool lastState = HIGH;
  static uint32_t lastChange = 0;
  bool s = digitalRead(pinOf(P_BTN));
  if (s != lastState && millis() - lastChange > 40) {
    lastChange = millis();
    lastState = s;
    if (s == LOW) {
      boopUntil = 0;
      setExpression((curExpr + 1) % proj.numExpr);
      Serial.printf("KSG EXPR %d\n", curExpr);
    }
  }
}

uint16_t wheel565(uint8_t pos) {
  uint8_t r, g, b;
  if (pos < 85) { r = 255 - pos * 3; g = pos * 3; b = 0; }
  else if (pos < 170) { pos -= 85; r = 0; g = 255 - pos * 3; b = pos * 3; }
  else { pos -= 170; r = pos * 3; g = 0; b = 255 - pos * 3; }
  return display->color565(r, g, b);
}

void renderFrame() {
  uint32_t now = millis();
  envelope = max<float>(micLevel, envelope * 0.8f);  // la boca se cierra suave
  if (boopUntil && now > boopUntil) {
    boopUntil = 0;
    setExpression(beforeBoop);
  }
  const Expression &e = proj.expr[curExpr];
  if (frameIdx >= e.numFrames) frameIdx = 0;
  uint32_t elapsed = now - frameStart;
  if (e.animMode == ANIM_BLINK) {
    uint32_t dur = frameIdx == 0 ? holdTime : frameDuration(e, frameIdx);
    if (elapsed >= dur) {
      frameIdx = (frameIdx + 1) % e.numFrames;
      frameStart = now;
      if (frameIdx == 0) holdTime = randomHold(e);
    }
  } else if (e.numFrames > 1 && elapsed >= frameDuration(e, frameIdx)) {
    frameIdx = (frameIdx + 1) % e.numFrames;
    frameStart = now;
  }

  // boca según el volumen
  uint8_t mi = 0;
  if (proj.micType != MIC_NONE && e.numMouth > 1) {
    float l = (envelope - proj.micThreshold) / max(1.0f, (float)(proj.micMax - proj.micThreshold));
    if (l > 0) mi = 1 + min<int>(e.numMouth - 2, (int)(l * (e.numMouth - 1)));
  }
  const uint8_t *base = frameBitmap(e, frameIdx);
  const uint8_t *mouth = e.numMouth ? mouthBitmap(e, mi) : nullptr;

  float pulse = 0.3f + 0.7f * (0.5f + 0.5f * sinf(now / 1000.0f * PI * 2 * 0.7f));
  uint16_t solid = display->color565(e.color[0], e.color[1], e.color[2]);
  uint16_t pulsed = display->color565(e.color[0] * pulse, e.color[1] * pulse, e.color[2] * pulse);
  uint16_t grad[PANEL_H];
  for (int y = 0; y < PANEL_H; y++) {
    float t = y / (float)(PANEL_H - 1);
    grad[y] = display->color565(e.color[0] + (e.color2[0] - e.color[0]) * t,
                                e.color[1] + (e.color2[1] - e.color[1]) * t,
                                e.color[2] + (e.color2[2] - e.color[2]) * t);
  }
  uint8_t shift = now / 12;

  for (int p = 0; p < proj.chain; p++) {
    bool mirrored = proj.chain == 2 && (proj.flags & F_MIRROR) && ((proj.flags & F_SWAP) ? p == 0 : p == 1);
    for (int y = 0; y < PANEL_H; y++) {
      for (int x = 0; x < PANEL_W; x++) {
        int sx = mirrored ? PANEL_W - 1 - x : x;
        int i = y * PANEL_W + sx;
        bool on = bitAt(base, i) || (mouth && bitAt(mouth, i));
        uint16_t c = 0;
        if (on) {
          switch (e.effect) {
            case FX_RAINBOW: c = wheel565((uint8_t)(sx * 2 + shift)); break;
            case FX_GRADIENT: c = grad[y]; break;
            case FX_PULSE: c = pulsed; break;
            default: c = solid;
          }
        }
        display->drawPixel(p * PANEL_W + x, y, c);
      }
    }
  }
  display->flipDMABuffer();
}

// ---------- protocolo serie con la app ----------
// KSG PING            -> KSG PONG kitsugen <versión>
// KSG INFO            -> información del proyecto
// KSG EXPR <n>        -> cambia de expresión
// KSG BOOP            -> simula el sensor
// KSG TEST            -> prueba de colores en los paneles
// KSG MON <0|1>       -> envía nivel de micrófono y distancia cada 100 ms
// KSG BEGIN <len> <crc32> / KSG DATA <base64> / KSG END  -> sube un proyecto
// KSG RESET           -> borra el proyecto guardado y vuelve al predeterminado
File upFile;
uint32_t upExpected = 0, upCrc = 0, upReceived = 0;
uint32_t runCrc = 0xFFFFFFFF;

void handleLine(char *line) {
  if (strncmp(line, "KSG ", 4) != 0) return;
  char *cmd = line + 4;
  if (!strcmp(cmd, "PING")) {
    Serial.printf("KSG PONG kitsugen %s\n", KSG_VERSION);
  } else if (!strcmp(cmd, "INFO")) {
    Serial.printf("KSG INFO nombre=%s expresiones=%d cadena=%d sensor=%s mic=%d\n", proj.name, proj.numExpr, proj.chain,
                  proxOk ? "ok" : "no", proj.micType);
    for (int i = 0; i < proj.numExpr; i++) Serial.printf("KSG INFO expr %d %s\n", i, proj.expr[i].name);
  } else if (!strncmp(cmd, "EXPR ", 5)) {
    boopUntil = 0;
    setExpression(atoi(cmd + 5));
    Serial.printf("KSG EXPR %d\n", curExpr);
  } else if (!strcmp(cmd, "TEST")) {
    screenTest();
    Serial.println("KSG OK TEST");
  } else if (!strcmp(cmd, "BOOP")) {
    boop();
    Serial.println("KSG OK BOOP");
  } else if (!strncmp(cmd, "MON ", 4)) {
    monitor = atoi(cmd + 4) != 0;
    Serial.println("KSG OK MON");
  } else if (!strncmp(cmd, "BEGIN ", 6)) {
    upExpected = strtoul(cmd + 6, &cmd, 10);
    upCrc = strtoul(cmd, nullptr, 10);
    upReceived = 0;
    runCrc = 0xFFFFFFFF;
    if (upFile) upFile.close();
    upFile = LittleFS.open(TEMP_FILE, "w");
    if (!upFile || upExpected == 0 || upExpected > 900000) Serial.println("KSG ERR no se pudo empezar la carga");
    else Serial.println("KSG OK READY");
  } else if (!strncmp(cmd, "DATA ", 5)) {
    static uint8_t chunk[512];
    size_t olen = 0;
    if (!upFile || mbedtls_base64_decode(chunk, sizeof(chunk), &olen, (const uint8_t *)cmd + 5, strlen(cmd + 5)) != 0) {
      Serial.println("KSG ERR datos inválidos");
      return;
    }
    upFile.write(chunk, olen);
    runCrc = crc32Update(runCrc, chunk, olen);
    upReceived += olen;
    Serial.printf("KSG OK %u\n", upReceived);
  } else if (!strcmp(cmd, "END")) {
    if (!upFile) { Serial.println("KSG ERR no hay carga activa"); return; }
    upFile.close();
    uint32_t crc = runCrc ^ 0xFFFFFFFF;
    if (upReceived != upExpected || crc != upCrc) {
      Serial.printf("KSG ERR verificación fallida (%u/%u bytes)\n", upReceived, upExpected);
      LittleFS.remove(TEMP_FILE);
      return;
    }
    // validamos el contenido antes de reemplazar el proyecto actual
    File f = LittleFS.open(TEMP_FILE, "r");
    uint8_t *buf = (uint8_t *)malloc(upReceived);
    Project test;
    bool ok = buf && f.read(buf, upReceived) == upReceived && parseProject(buf, upReceived, test);
    f.close();
    free(buf);
    if (!ok) {
      Serial.println("KSG ERR el proyecto no es válido");
      LittleFS.remove(TEMP_FILE);
      return;
    }
    LittleFS.remove(PROJECT_FILE);
    LittleFS.rename(TEMP_FILE, PROJECT_FILE);
    Serial.println("KSG OK SAVED reiniciando...");
    Serial.flush();
    delay(200);
    ESP.restart();
  } else if (!strcmp(cmd, "RESET")) {
    LittleFS.remove(PROJECT_FILE);
    Serial.println("KSG OK SAVED reiniciando...");
    Serial.flush();
    delay(200);
    ESP.restart();
  } else {
    Serial.println("KSG ERR comando desconocido");
  }
}

void readSerial() {
  static char line[700];
  static size_t len = 0;
  while (Serial.available()) {
    char c = Serial.read();
    if (c == '\n' || c == '\r') {
      if (len) { line[len] = 0; handleLine(line); len = 0; }
    } else if (len < sizeof(line) - 1) {
      line[len++] = c;
    }
  }
}

void setup() {
  Serial.setRxBufferSize(2048);
  Serial.begin(115200);
  delay(50);
  Serial.printf("\nKSG HELLO kitsugen %s\n", KSG_VERSION);
  if (!LittleFS.begin(true)) Serial.println("KSG ERR LittleFS no disponible");
  if (!loadProject()) {
    Serial.println("KSG ERR no hay ningún proyecto válido");
    while (true) { readSerial(); delay(5); }
  }
  setupDisplay();
  screenTest();  // al encender, para comprobar paneles y cables
  setupSensors();
  randomSeed(esp_random());
  setExpression(proj.defaultExpr);
}

void loop() {
  readSerial();
  readMic();
  readProximity();
  readButton();
  static uint32_t lastFrame = 0;
  if (millis() - lastFrame >= 16) {  // ~60 FPS
    lastFrame = millis();
    renderFrame();
  }
  if (monitor && millis() - lastMonitor > 100) {
    lastMonitor = millis();
    Serial.printf("KSG MON mic=%u env=%u raw=%u ruido=%u dist=%u sensor=%u expr=%u\n", micLevel, (unsigned)envelope, micRaw,
                  (unsigned)max(0.0f, noiseFloor), lastDistance, proxOk ? 1 : 0, curExpr);
  }
}
