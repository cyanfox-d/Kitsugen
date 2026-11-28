# 🦊 Kitsugen

**Editor visual de caras y animaciones para Protogen** (kitsune + protogen).
Dibuja las expresiones pixel por pixel, pruébalas con tu voz en un simulador 2D/3D, genera el esquema de conexión y súbelas al ESP32 por USB desde el navegador, sin recompilar.

| Hardware soportado | |
|---|---|
| Controlador | ESP32 DevKit (ESP32-WROOM-32, 30 o 38 pines) |
| Pantallas | 1 o 2 paneles HUB75 **P3 64×32** encadenados |
| Sensor de proximidad | VL53L0X (láser ToF, I2C) → reacción "boop" |
| Micrófono | MAX4466 / MAX9814 (analógico) o INMP441 (I2S) → la boca se mueve al hablar |
| Botón | opcional (por defecto el botón BOOT de la placa) → cambia de expresión |

## Funciones

- **Editor de pixeles 64×32** con lápiz, borrador, línea, rectángulo, elipse, relleno, deshacer/rehacer, mover, voltear e invertir. Se puede dibujar también sobre el panel reflejado.
- **Expresiones con dos capas**:
  - *Ojos/nariz*: animación en bucle o en modo **parpadeo** (mantiene el primer cuadro un tiempo aleatorio y reproduce el resto).
  - *Boca*: el cuadro 1 es la boca cerrada; los siguientes se eligen según el volumen del micrófono.
- **Efectos de color**: sólido, arcoíris, degradado y pulso.
- **8 caras de ejemplo**: Normal, Feliz, Enojado, Sorprendido, Boop!, Amor, Kitsune y Arcoíris.
- **Simulador**: vista previa en vivo, micrófono de la PC para probar la boca, botón de boop.
- **Vista 3D** de una cabeza protogen estilo "Cyan Fox": visor negro en forma de cuña con una pantalla en cada lado (separadas de la punta del hocico, como los paneles reales), audífonos laterales con luz y orejas altas. Incluye el estilo "Kitsune de nieve" y colores personalizables; las pantallas muestran la animación en tiempo real con brillo.
- **Esquema de conexión generado** según tus pines, con validación (pines de solo entrada, pines de arranque, duplicados, etc.), tabla de conexiones y pinout del conector HUB75. Se puede exportar como SVG.
- **Carga directa al ESP32** por Web Serial: sube las caras, cambia de expresión en vivo, monitorea micrófono y distancia para calibrar, y flashea el firmware desde la misma app.
- Se guarda automáticamente en el navegador; también puedes guardar/abrir proyectos `.kitsugen.json`.

## Uso rápido

1. **Abrir la app**
   ```bash
   npm start            # o: python3 -m http.server 8080 --directory web
   ```
   Abre <http://localhost:8080> en **Chrome o Edge** (Web Serial no funciona en Firefox/Safari).
   También se publica sola en GitHub Pages con el workflow `pages.yml`.

2. **Instalar el firmware en el ESP32 (una sola vez)** – elige una opción:
   - **Desde la app**: descarga `kitsugen-firmware-merged.bin` de los artefactos del workflow *Firmware* en GitHub Actions y usa *Cargar al ESP32 → Flashear firmware*.
   - **PlatformIO**: `cd firmware && pio run -t upload`
   - **Arduino IDE**: abre `firmware/kitsugen/kitsugen.ino`, instala las librerías
     *ESP32 HUB75 LED MATRIX PANEL DMA Display* (mrcodetastic), *Adafruit GFX Library* y *VL53L0X* (Pololu),
     elige **ESP32 Dev Module**, esquema de partición **Minimal SPIFFS** y sube.

3. **Conectar el hardware** siguiendo la pestaña **Conexiones**.

4. **Diseñar tus caras** en el **Editor** y pulsar **Cargar al ESP32 → Conectar → Subir proyecto**. El ESP32 guarda las caras en su memoria flash y se reinicia con ellas.

## Conexiones predeterminadas

| Señal | GPIO | | Señal | GPIO |
|---|---|---|---|---|
| R1 | 25 | | A | 23 |
| G1 | 26 | | B | 19 |
| B1 | 27 | | C | 5 |
| R2 | 14 | | D | 17 |
| G2 | 12 | | CLK | 16 |
| B2 | 13 | | LAT | 4 |
| OE | 15 | | E | no se usa (64×32) |
| VL53L0X SDA | 21 | | VL53L0X SCL | 22 |
| Micrófono analógico | 34 | | Botón | 0 (BOOT) |
| INMP441 SCK / WS / SD | 32 / 33 / 35 | | | |

⚠️ Alimenta los paneles con una **fuente de 5 V aparte** (2–4 A por panel) y une todas las tierras. Micrófono y sensor van a **3V3**.
Todos los pines se pueden cambiar en la pestaña **Hardware**, sin recompilar el firmware.

## Estructura

```
web/                 App (HTML + JS sin compilación)
  js/model.js        Modelo de datos, bitmaps y caras de ejemplo
  js/engine.js       Motor de animación (igual al del firmware)
  js/editor.js       Editor de pixeles
  js/three-view.js   Vista 3D (Three.js)
  js/wiring.js       Esquema de conexión y validación de pines
  js/serial.js       Web Serial + flasheo con esptool-js
  js/binary.js       Formato binario KSG1
firmware/            Firmware del ESP32 (PlatformIO / Arduino IDE)
tools/               Generador de default_project.h y prueba del formato
docs/                Formato binario y protocolo serie
```

`npm test` regenera `firmware/kitsugen/default_project.h` desde las caras de ejemplo y comprueba con g++ que el parser del firmware lee correctamente lo que genera la app.

## Licencia

MIT. Incluye [three.js](https://threejs.org) (MIT, con sus módulos de postprocesado en `web/vendor/jsm/`) y [esptool-js](https://github.com/espressif/esptool-js) (Apache-2.0) en `web/vendor/`.
