# Formato binario KSG1 y protocolo serie

## Archivo `.ksg` (little-endian)

| Offset | Tamaño | Campo |
|---|---|---|
| 0 | 4 | `KSG1` |
| 4 | 1 | versión (1) |
| 5 | 1 | flags: bit0 reflejar, bit1 intercambiar paneles, bit2 clkphase, bit3 FM6126A, bit4 sensor activo |
| 6 | 1 | brillo (1-255) |
| 7 | 1 | paneles encadenados (1-2) |
| 8 | 1 | micrófono: 0 analógico, 1 I2S, 2 ninguno |
| 9 | 1 | expresión inicial |
| 10 | 1 | expresión de boop |
| 11 | 1 | número de expresiones (≤ 32) |
| 12 | 2 | umbral del micrófono (0-4095) |
| 14 | 2 | nivel máximo del micrófono |
| 16 | 2 | distancia de boop (mm) |
| 18 | 2 | duración del boop (ms) |
| 20 | 21 | pines: R1 G1 B1 R2 G2 B2 A B C D E LAT OE CLK SDA SCL MIC BTN I2S_SCK I2S_WS I2S_SD (255 = sin usar) |
| 41 | 24 | nombre del proyecto (UTF-8, terminado en 0) |
| 65 | 3 | reservado |

Cada expresión (cabecera de 32 bytes):

| Offset | Tamaño | Campo |
|---|---|---|
| 0 | 16 | nombre |
| 16 | 3 | color RGB |
| 19 | 3 | color 2 RGB (degradado) |
| 22 | 1 | efecto: 0 sólido, 1 arcoíris, 2 degradado, 3 pulso |
| 23 | 1 | animación: 0 bucle, 1 parpadeo |
| 24 | 2 | espera mínima (ms) |
| 26 | 2 | espera máxima (ms) |
| 28 | 1 | cuadros de ojos (N) |
| 29 | 1 | cuadros de boca (M) |

Seguida de N × (2 bytes de duración + 256 bytes de bitmap) y M × 256 bytes de bitmap.
Cada bitmap es de 64×32, por filas, 8 pixeles por byte, bit más significativo primero.
El archivo termina con un CRC32 (IEEE) de todo lo anterior.

## Protocolo serie (115200 baudios, líneas de texto)

| Comando | Respuesta |
|---|---|
| `KSG PING` | `KSG PONG kitsugen <versión>` |
| `KSG INFO` | líneas `KSG INFO …` |
| `KSG EXPR <n>` | `KSG EXPR <n>` |
| `KSG BOOP` | `KSG OK BOOP` |
| `KSG TEST` | prueba de colores en los paneles, luego `KSG OK TEST` |
| `KSG MON 1` / `KSG MON 0` | `KSG MON mic=… env=… dist=… expr=…` cada 100 ms |
| `KSG BEGIN <bytes> <crc32>` | `KSG OK READY` |
| `KSG DATA <base64>` (≤ 240 bytes) | `KSG OK <bytes recibidos>` |
| `KSG END` | `KSG OK SAVED …` y reinicio, o `KSG ERR …` |
| `KSG RESET` | borra el proyecto guardado y reinicia |

El proyecto se guarda en LittleFS (`/project.ksg`). Si no existe o está dañado, el firmware usa el proyecto incrustado en `default_project.h`.
