// Kitsugen - lectura del formato binario "KSG1" (ver docs/formato-y-protocolo.md)
#pragma once
#include <Arduino.h>

#define PANEL_W 64
#define PANEL_H 32
#define FRAME_BYTES (PANEL_W * PANEL_H / 8)
#define MAX_EXPR 32
#define HEADER_SIZE 68
#define EXPR_HEADER_SIZE 32

enum { F_MIRROR = 1, F_SWAP = 2, F_CLKPHASE = 4, F_FM6126A = 8, F_PROX = 16 };
enum { MIC_ANALOG = 0, MIC_I2S = 1, MIC_NONE = 2 };
enum { FX_SOLID = 0, FX_RAINBOW = 1, FX_GRADIENT = 2, FX_PULSE = 3 };
enum { ANIM_LOOP = 0, ANIM_BLINK = 1 };
enum {
  P_R1, P_G1, P_B1, P_R2, P_G2, P_B2, P_A, P_B, P_C, P_D, P_E, P_LAT, P_OE, P_CLK,
  P_SDA, P_SCL, P_MIC, P_BTN, P_I2S_SCK, P_I2S_WS, P_I2S_SD, P_COUNT
};

struct Expression {
  char name[17];
  uint8_t color[3], color2[3];
  uint8_t effect, animMode;
  uint16_t holdMin, holdMax;
  uint8_t numFrames, numMouth;
  const uint8_t *frames;  // numFrames * (2 + FRAME_BYTES)
  const uint8_t *mouth;   // numMouth * FRAME_BYTES
};

struct Project {
  uint8_t flags, brightness, chain, micType, defaultExpr, proxExpr, numExpr;
  uint16_t micThreshold, micMax, proxDistance, proxHold;
  uint8_t pins[P_COUNT];
  char name[25];
  Expression expr[MAX_EXPR];
};

static inline uint16_t rd16(const uint8_t *p) { return p[0] | (p[1] << 8); }
static inline uint32_t rd32(const uint8_t *p) { return p[0] | (p[1] << 8) | (p[2] << 16) | ((uint32_t)p[3] << 24); }

static uint32_t crc32Update(uint32_t c, const uint8_t *d, size_t n) {
  for (size_t i = 0; i < n; i++) {
    c ^= d[i];
    for (int k = 0; k < 8; k++) c = (c & 1) ? 0xEDB88320 ^ (c >> 1) : c >> 1;
  }
  return c;
}

static inline bool bitAt(const uint8_t *bm, int i) { return bm[i >> 3] & (0x80 >> (i & 7)); }
static inline uint16_t frameDuration(const Expression &e, int i) { return rd16(e.frames + i * (2 + FRAME_BYTES)); }
static inline const uint8_t *frameBitmap(const Expression &e, int i) { return e.frames + i * (2 + FRAME_BYTES) + 2; }
static inline const uint8_t *mouthBitmap(const Expression &e, int i) { return e.mouth + i * FRAME_BYTES; }

// Valida y "apunta" la estructura Project dentro del buffer (no copia los bitmaps).
static bool parseProject(const uint8_t *d, size_t len, Project &p) {
  if (len < HEADER_SIZE + 4 || memcmp(d, "KSG1", 4) != 0 || d[4] != 1) return false;
  if (crc32Update(0xFFFFFFFF, d, len - 4) ^ 0xFFFFFFFF ^ rd32(d + len - 4)) return false;
  p.flags = d[5];
  p.brightness = d[6];
  p.chain = d[7] == 2 ? 2 : 1;
  p.micType = d[8];
  p.defaultExpr = d[9];
  p.proxExpr = d[10];
  p.numExpr = d[11];
  p.micThreshold = rd16(d + 12);
  p.micMax = rd16(d + 14);
  p.proxDistance = rd16(d + 16);
  p.proxHold = rd16(d + 18);
  memcpy(p.pins, d + 20, P_COUNT);
  memcpy(p.name, d + 41, 24);
  p.name[24] = 0;
  if (p.numExpr == 0 || p.numExpr > MAX_EXPR) return false;
  size_t off = HEADER_SIZE;
  for (int i = 0; i < p.numExpr; i++) {
    if (off + EXPR_HEADER_SIZE > len - 4) return false;
    Expression &e = p.expr[i];
    const uint8_t *h = d + off;
    memcpy(e.name, h, 16);
    e.name[16] = 0;
    memcpy(e.color, h + 16, 3);
    memcpy(e.color2, h + 19, 3);
    e.effect = h[22];
    e.animMode = h[23];
    e.holdMin = rd16(h + 24);
    e.holdMax = rd16(h + 26);
    e.numFrames = h[28];
    e.numMouth = h[29];
    off += EXPR_HEADER_SIZE;
    e.frames = d + off;
    off += (size_t)e.numFrames * (2 + FRAME_BYTES);
    e.mouth = d + off;
    off += (size_t)e.numMouth * FRAME_BYTES;
    if (e.numFrames == 0 || off > len - 4) return false;
  }
  if (p.defaultExpr >= p.numExpr) p.defaultExpr = 0;
  if (p.proxExpr >= p.numExpr) p.proxExpr = 0;
  return true;
}
