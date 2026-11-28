// Prueba en la PC: el parser del firmware lee correctamente el proyecto generado por la app.
// g++ -std=c++17 -I tools/host-test -I firmware/kitsugen tools/host-test/test_parser.cpp -o /tmp/t && /tmp/t
#include <cstdio>
#include "project.h"
#include "default_project.h"

int main() {
  static Project p;
  if (!parseProject(DEFAULT_PROJECT, DEFAULT_PROJECT_SIZE, p)) { puts("FALLO: parseProject"); return 1; }
  printf("Proyecto '%s': %d expresiones, cadena=%d, brillo=%d, mic=%d umbral=%d max=%d\n", p.name, p.numExpr, p.chain,
         p.brightness, p.micType, p.micThreshold, p.micMax);
  printf("Pines: R1=%d CLK=%d LAT=%d OE=%d E=%d SDA=%d SCL=%d MIC=%d BTN=%d\n", p.pins[P_R1], p.pins[P_CLK], p.pins[P_LAT],
         p.pins[P_OE], p.pins[P_E], p.pins[P_SDA], p.pins[P_SCL], p.pins[P_MIC], p.pins[P_BTN]);
  for (int i = 0; i < p.numExpr; i++) {
    const Expression &e = p.expr[i];
    int lit = 0;
    for (int k = 0; k < PANEL_W * PANEL_H; k++) lit += bitAt(frameBitmap(e, 0), k);
    printf("  %d %-12s color=%3d,%3d,%3d fx=%d anim=%d frames=%d boca=%d dur1=%d lit=%d\n", i, e.name, e.color[0], e.color[1],
           e.color[2], e.effect, e.animMode, e.numFrames, e.numMouth, frameDuration(e, e.numFrames - 1), lit);
  }
  // un byte corrupto debe ser rechazado por el CRC
  static uint8_t copy[DEFAULT_PROJECT_SIZE];
  memcpy(copy, DEFAULT_PROJECT, DEFAULT_PROJECT_SIZE);
  copy[200] ^= 1;
  if (parseProject(copy, DEFAULT_PROJECT_SIZE, p)) { puts("FALLO: aceptó datos corruptos"); return 1; }
  puts("OK: CRC detecta datos corruptos");
  return 0;
}
