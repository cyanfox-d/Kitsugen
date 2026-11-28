// Kitsugen - vista 3D de una cabeza Protogen estilo "Cyan Fox" (según la hoja de
// referencia): visor negro con hocico, audífonos laterales con luz, orejas altas,
// melena abundante negra/morada con mechones lima y lavanda, y flor en la oreja.
// Las pantallas del visor muestran la animación en tiempo real con brillo selectivo.
import * as THREE from 'three';
import { OrbitControls } from '../vendor/OrbitControls.js';
import { EffectComposer } from '../vendor/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from '../vendor/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from '../vendor/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from '../vendor/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from '../vendor/jsm/postprocessing/ShaderPass.js';
import { W, H } from './model.js';

const CELL = 8;
const VC = new THREE.Vector3(0, -0.02, 0.12); // centro del visor
const SKULL = new THREE.Vector3(0, 0.22, -0.38); // centro del cráneo
const SCREEN_PHI = 1.0; // ancho angular de cada panel
const SCREEN_THETA = 0.72; // alto angular de los paneles

// Deforma una esfera unitaria en un visor de protogen: hocico alargado hacia
// adelante (más en la mitad inferior) y más angosto hacia la punta.
function visorPoint(x, y, z, out = new THREE.Vector3()) {
  const f = Math.max(0, z), f2 = f * f;
  const low = 0.5 - 0.5 * y; // 0 arriba, 1 abajo
  out.set(
    x * 0.96 * (1 - 0.4 * f2 * (0.35 + 0.65 * low)) * (1 - 0.2 * low * low),
    y * 0.84 - 0.12 * f2 * low,
    z * 0.95 + 0.78 * f2 * (0.5 + 0.5 * low),
  );
  return out.add(VC);
}
function deformToVisor(geo, radius = 1) {
  const p = geo.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    visorPoint(v.x * radius, v.y * radius, v.z * radius, v);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

// Generador pseudoaleatorio con semilla: la melena sale igual cada vez
function rng(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function disposeGroup(g) {
  g.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
  g.clear();
}

export class HeadView {
  constructor(container) {
    this.container = container;
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x111116);
    this.camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
    this.camera.position.set(3.2, 0.9, 6.6);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 0.1, -0.2);
    this.controls.enableDamping = true;
    this.controls.autoRotate = true;
    this.controls.autoRotateSpeed = 1.1;
    this.controls.minDistance = 2.6;
    this.controls.maxDistance = 12;

    this.scene.add(new THREE.HemisphereLight(0xd8d0ff, 0x16121c, 0.75));
    const key = new THREE.DirectionalLight(0xffffff, 1.5);
    key.position.set(3, 4, 5);
    this.scene.add(key);
    this.rimLight = new THREE.DirectionalLight(0x9cff3a, 1.2);
    this.rimLight.position.set(-3, 2.5, -4);
    this.scene.add(this.rimLight);
    const fill = new THREE.DirectionalLight(0xb9a8ff, 0.6);
    fill.position.set(4, -1, -3);
    this.scene.add(fill);
    this.faceLight = new THREE.PointLight(0x9cff3a, 1.2, 2.2, 2);
    // (no se agrega a la escena: su reflejo en el visor brillante se veía como una mancha)

    this.colors = {
      fur: new THREE.Color(0x17131d), accent: new THREE.Color(0x9cff3a),
      detail: new THREE.Color(0xe2d6f2), purple: new THREE.Color(0x5b3c7c),
    };
    this.furMat = new THREE.MeshStandardMaterial({ color: this.colors.fur, roughness: 0.75, metalness: 0.05 });
    this.hairMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.05, side: THREE.DoubleSide });
    this.accentMat = new THREE.MeshStandardMaterial({ color: this.colors.accent, roughness: 0.5, emissive: this.colors.accent, emissiveIntensity: 0.06 });
    this.purpleMat = new THREE.MeshStandardMaterial({ color: this.colors.purple, roughness: 0.6 });
    this.petalMat = new THREE.MeshStandardMaterial({ color: 0xeaffd6, roughness: 0.5, side: THREE.DoubleSide });
    this.darkMat = new THREE.MeshStandardMaterial({ color: 0x0d0c11, roughness: 0.35, metalness: 0.35 });
    this.visorMat = new THREE.MeshPhysicalMaterial({ color: 0x020203, roughness: 0.3, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.2 });
    this.yellowMat = new THREE.MeshStandardMaterial({ color: 0xffc83a, emissive: 0xffa000, emissiveIntensity: 0.05, roughness: 0.5 });
    this.podGlowMat = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: this.colors.accent, emissiveIntensity: 0.5, roughness: 0.25 });
    this.podBloomMat = new THREE.MeshBasicMaterial({ color: this.colors.accent.clone().multiplyScalar(0.3) });

    this.head = new THREE.Group();
    this.scene.add(this.head);

    this.unlit = this.makeUnlitGrid();
    this.screens = [0, 1].map(() => {
      const canvas = document.createElement('canvas');
      canvas.width = W * CELL; canvas.height = H * CELL;
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      return { canvas, ctx: canvas.getContext('2d'), tex };
    });

    this.buildHead();
    this.ears = new THREE.Group();
    this.hair = new THREE.Group();
    this.flower = new THREE.Group();
    this.head.add(this.ears, this.hair, this.flower);
    this.kitsuneEars = true;
    this.buildEars(true);
    this.buildHair();
    this.buildFlower();
    this.setupBloom();

    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();
  }

  // ---------- cabeza, visor y audífonos ----------
  buildHead() {
    const g = this.head;
    const skull = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), this.furMat);
    skull.scale.set(1.0, 0.98, 1.05);
    skull.position.copy(SKULL);
    g.add(skull);

    g.add(new THREE.Mesh(deformToVisor(new THREE.SphereGeometry(1, 96, 64)), this.visorMat));

    // pantallas curvas que siguen la forma del visor (izquierda = panel 0)
    for (const p of [0, 1]) {
      const phiStart = p === 0 ? Math.PI / 2 - SCREEN_PHI : Math.PI / 2;
      const geo = new THREE.SphereGeometry(1, 56, 28, phiStart, SCREEN_PHI, Math.PI / 2 - SCREEN_THETA / 2 + 0.03, SCREEN_THETA);
      deformToVisor(geo, 1.008);
      const mat = new THREE.MeshPhysicalMaterial({
        color: 0x000000, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.2,
        emissive: 0xffffff, emissiveMap: this.screens[p].tex, emissiveIntensity: 1,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.userData.bloomMat = new THREE.MeshBasicMaterial({ map: this.screens[p].tex });
      g.add(mesh);
    }

    // audífonos laterales con centro luminoso
    for (const s of [-1, 1]) {
      const pod = new THREE.Group();
      const shell = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.4, 0.2, 40), this.darkMat);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.045, 12, 40), this.darkMat);
      rim.rotation.x = Math.PI / 2;
      rim.position.y = 0.11;
      const glow = new THREE.Mesh(new THREE.SphereGeometry(0.27, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), this.podGlowMat);
      glow.scale.y = 0.35;
      glow.position.y = 0.1;
      glow.userData.bloomMat = this.podBloomMat;
      pod.add(shell, rim, glow);
      pod.rotation.z = s * -Math.PI / 2; // el eje del cilindro apunta hacia afuera
      const holder = new THREE.Group();
      holder.add(pod);
      holder.position.set(s * 0.98, 0.12, -0.12);
      holder.rotation.y = s * 0.22;
      g.add(holder);
    }
    // diadema que une los audífonos por encima de la cabeza
    const band = new THREE.Mesh(new THREE.TorusGeometry(1.1, 0.07, 12, 64, Math.PI), this.darkMat);
    band.position.set(0, 0.12, -0.2);
    band.rotation.x = -0.12;
    g.add(band);

    // cuello y collar con estoperoles
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.8, 0.85, 32), this.furMat);
    neck.position.set(0, -1.1, -0.4);
    g.add(neck);
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.72, 0.1, 14, 56), this.darkMat);
    collar.rotation.x = Math.PI / 2;
    collar.position.set(0, -0.98, -0.4);
    g.add(collar);
    const studGeo = new THREE.SphereGeometry(0.035, 10, 8);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const stud = new THREE.Mesh(studGeo, this.accentMat);
      stud.position.set(Math.sin(a) * 0.82, -0.98, -0.4 + Math.cos(a) * 0.82);
      g.add(stud);
    }
  }

  // ---------- orejas ----------
  earGeometry(scale = 1, depth = 0.1) {
    const s = new THREE.Shape();
    s.moveTo(-0.36 * scale, 0);
    s.quadraticCurveTo(-0.44 * scale, 0.8 * scale, 0.04 * scale, 1.55 * scale);
    s.quadraticCurveTo(0.32 * scale, 0.8 * scale, 0.36 * scale, 0);
    s.quadraticCurveTo(0, -0.12 * scale, -0.36 * scale, 0);
    const geo = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelSize: 0.04, bevelThickness: 0.04, bevelSegments: 3, curveSegments: 18 });
    geo.translate(0, 0, -depth / 2);
    return geo;
  }

  buildEars(kitsune) {
    this.kitsuneEars = kitsune;
    disposeGroup(this.ears);
    for (const s of [-1, 1]) {
      const ear = new THREE.Group();
      if (kitsune) {
        ear.add(new THREE.Mesh(this.earGeometry(1), this.furMat));
        const edge = new THREE.Mesh(this.earGeometry(0.76, 0.03), this.accentMat);
        edge.position.set(0, 0.1, 0.07);
        const inner = new THREE.Mesh(this.earGeometry(0.58, 0.03), this.purpleMat);
        inner.position.set(0.01, 0.13, 0.1);
        ear.add(edge, inner);
        const tufts = { pos: [], col: [], idx: [] };
        for (let k = 0; k < 4; k++) {
          const x = (k - 1.5) * 0.08;
          this.tube(tufts, [new THREE.Vector3(x, 0.02, 0.13), new THREE.Vector3(x * 1.6, 0.32, 0.22), new THREE.Vector3(x * 2.2, 0.62, 0.18)],
            0.06, (t, c) => c.copy(this.colors.purple).lerp(this.colors.detail, t));
        }
        ear.add(this.meshFrom(tufts));
      } else {
        const panel = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.9, 0.12), this.darkMat);
        panel.geometry.translate(0, 0.45, 0);
        const plate = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.7, 0.13), this.accentMat);
        plate.geometry.translate(0, 0.42, 0.01);
        ear.add(panel, plate);
      }
      const holder = new THREE.Group();
      holder.add(ear);
      holder.position.set(s * 0.6, 1.0, -0.45);
      holder.rotation.set(-0.22, s * -0.3, s * -0.36);
      this.ears.add(holder);
    }
  }

  // ---------- pelo ----------
  // Agrega a `buf` un mechón cónico a lo largo de una curva. colorAt(t, color) da el color.
  tube(buf, points, r0, colorAt, segments = 22, radial = 8) {
    const curve = new THREE.CatmullRomCurve3(points);
    const frames = curve.computeFrenetFrames(segments, false);
    const base = buf.pos.length / 3;
    const c = new THREE.Color();
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const p = curve.getPointAt(t);
      const r = r0 * Math.pow(1 - t, 0.8) + 0.003;
      const N = frames.normals[i], B = frames.binormals[i];
      colorAt(t, c);
      for (let j = 0; j < radial; j++) {
        const a = (j / radial) * Math.PI * 2;
        const ca = Math.cos(a) * r, sa = Math.sin(a) * r * 0.45; // mechón aplanado
        buf.pos.push(p.x + ca * N.x + sa * B.x, p.y + ca * N.y + sa * B.y, p.z + ca * N.z + sa * B.z);
        buf.col.push(c.r, c.g, c.b);
      }
    }
    for (let i = 0; i < segments; i++)
      for (let j = 0; j < radial; j++) {
        const a = base + i * radial + j, b = base + i * radial + ((j + 1) % radial);
        buf.idx.push(a, a + radial, b, b, a + radial, b + radial);
      }
  }

  meshFrom(buf) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(buf.pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(buf.col, 3));
    geo.setIndex(buf.idx);
    geo.computeVertexNormals();
    return new THREE.Mesh(geo, this.hairMat);
  }

  buildHair() {
    disposeGroup(this.hair);
    const rand = rng(7);
    const R = (a, b) => a + rand() * (b - a);
    const { fur, accent, detail, purple } = this.colors;
    const tips = [accent, accent, detail, purple, purple, fur];
    const buf = { pos: [], col: [], idx: [] };
    const V = (x, y, z) => new THREE.Vector3(x, y, z);

    // Mechón: sale de `start`, avanza en `dir` y cae por la gravedad
    const strand = (start, dir, len, droop, r, tip, mid) => {
      const d = dir.clone().normalize();
      const p1 = start.clone().addScaledVector(d, len * 0.3).add(V(0, 0.06, 0));
      const p2 = p1.clone().addScaledVector(d, len * 0.32).add(V(0, -droop * 0.35, 0));
      const p3 = p2.clone().addScaledVector(d, len * 0.38).add(V(0, -droop * 0.65, 0));
      this.tube(buf, [start, p1, p2, p3], r, (t, c) => {
        c.copy(fur).lerp(mid, THREE.MathUtils.smoothstep(t, 0.15, 0.55));
        c.lerp(tip, THREE.MathUtils.smoothstep(t, 0.55, 0.97));
      });
    };
    const onSkull = (az, el, k = 0.98) => V(
      SKULL.x + Math.sin(az) * Math.cos(el) * k,
      SKULL.y + Math.sin(el) * k,
      SKULL.z + Math.cos(az) * Math.cos(el) * k * 1.05,
    );
    const pick = (arr) => arr[Math.floor(rand() * arr.length)];

    // 1) melena larga y con volumen: lados y espalda (sube un poco y cae)
    for (let i = 0; i < 64; i++) {
      const side = i % 2 ? 1 : -1;
      const az = side * R(1.6, Math.PI);
      const el = R(0.05, 1.05);
      const start = onSkull(az, el, 0.94);
      const dir = V(Math.sin(az) * 0.6, R(0.25, 0.5), Math.cos(az) * 0.65);
      strand(start, dir, R(0.85, 1.3), R(1.7, 2.5), R(0.2, 0.3), pick(tips), rand() < 0.55 ? purple : fur);
    }
    // 2) mechones que enmarcan el visor, por detrás de los audífonos
    for (const s of [-1, 1]) for (let k = 0; k < 6; k++) {
      const start = V(s * R(0.72, 0.88), R(0.45, 0.75), R(-0.62, -0.4));
      strand(start, V(s * R(0.5, 0.7), 0.12, R(-0.2, 0.05)), R(0.6, 0.85), R(1.8, 2.3), R(0.22, 0.28), pick([accent, detail, accent, purple]), purple);
    }
    // 3) coronilla: puntas peinadas hacia atrás
    for (let i = 0; i < 22; i++) {
      const az = (i % 2 ? 1 : -1) * R(0.3, Math.PI);
      const el = R(0.9, 1.35);
      const start = onSkull(az, el, 0.93);
      strand(start, V(Math.sin(az) * 0.45, R(0.5, 0.8), -0.9), R(0.8, 1.15), R(0.35, 0.75), R(0.14, 0.2), pick([accent, detail, purple, detail, fur]), rand() < 0.5 ? purple : fur);
    }
    // 4) flequillo corto sobre la frente del visor
    for (let i = 0; i < 7; i++) {
      const x = (i - 3) * 0.13;
      strand(V(x * 0.6, 1.1, -0.28), V(x * 1.4, 0.35, 1), R(0.55, 0.75), R(0.3, 0.5), R(0.13, 0.17), pick([detail, accent, purple]), fur);
    }
    // 5) pelo bajo los audífonos y bajo la barbilla
    for (const s of [-1, 1]) for (let k = 0; k < 4; k++)
      strand(V(s * R(0.72, 0.88), R(-0.45, -0.28), R(-0.35, -0.05)), V(s * 0.6, 0.1, R(0, 0.3)), R(0.45, 0.65), R(0.7, 1.0), R(0.15, 0.2), pick([accent, detail]), purple);
    for (let k = 0; k < 6; k++) {
      const x = (k - 2.5) * 0.18;
      strand(V(x, -0.76, R(-0.15, 0.05)), V(x * 0.5, 0.15, 1), R(0.3, 0.4), R(0.35, 0.5), R(0.2, 0.24), pick([accent, detail, purple]), purple);
    }
    this.hair.add(this.meshFrom(buf));
  }

  // ---------- flor ----------
  buildFlower() {
    disposeGroup(this.flower);
    const petal = new THREE.Shape();
    petal.moveTo(0, 0);
    petal.quadraticCurveTo(0.09, 0.13, 0, 0.32);
    petal.quadraticCurveTo(-0.09, 0.13, 0, 0);
    const petalGeo = new THREE.ShapeGeometry(petal, 8);
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(petalGeo, this.petalMat);
      m.rotation.z = (i / 6) * Math.PI * 2;
      m.rotation.x = 0.25;
      this.flower.add(m);
    }
    const center = new THREE.Mesh(new THREE.SphereGeometry(0.06, 16, 12), this.yellowMat);
    center.position.z = 0.03;
    this.flower.add(center);
    for (const a of [-0.6, 2.2]) {
      const leaf = new THREE.Mesh(petalGeo, this.accentMat);
      leaf.scale.set(1.1, 1.3, 1);
      leaf.rotation.z = a;
      leaf.position.z = -0.02;
      this.flower.add(leaf);
    }
    // en la oreja del lado derecho visto de frente, como en la referencia
    this.flower.position.set(0.74, 1.18, -0.08);
    this.flower.rotation.set(-0.15, 0.55, -0.2);
    this.flower.scale.setScalar(1.3);
  }

  // ---------- brillo selectivo ----------
  setupBloom() {
    this.blackMat = new THREE.MeshBasicMaterial({ color: 0x000000 });
    this.bloomComposer = new EffectComposer(this.renderer);
    this.bloomComposer.renderToScreen = false;
    this.bloomComposer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.85, 0.35, 0.0);
    this.bloomComposer.addPass(this.bloom);
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.mixPass = new ShaderPass(new THREE.ShaderMaterial({
      uniforms: { baseTexture: { value: null }, bloomTexture: { value: this.bloomComposer.renderTarget2.texture }, amount: { value: 1 } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform sampler2D baseTexture; uniform sampler2D bloomTexture; uniform float amount; varying vec2 vUv;' +
        'void main() { gl_FragColor = texture2D(baseTexture, vUv) + amount * texture2D(bloomTexture, vUv); }',
    }), 'baseTexture');
    this.mixPass.needsSwap = true;
    this.composer.addPass(this.mixPass);
    this.composer.addPass(new OutputPass());
  }

  makeUnlitGrid() {
    const c = document.createElement('canvas');
    c.width = W * CELL; c.height = H * CELL;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.fillStyle = '#060608';
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      ctx.beginPath(); ctx.arc(x * CELL + CELL / 2, y * CELL + CELL / 2, CELL * 0.3, 0, Math.PI * 2); ctx.fill();
    }
    return c;
  }

  // ---------- opciones ----------
  setColors(fur, accent, detail, purple) {
    this.colors.fur.set(fur);
    this.colors.accent.set(accent);
    if (detail) this.colors.detail.set(detail);
    if (purple) this.colors.purple.set(purple);
    this.furMat.color.copy(this.colors.fur);
    this.accentMat.color.copy(this.colors.accent);
    this.accentMat.emissive.copy(this.colors.accent);
    this.purpleMat.color.copy(this.colors.purple);
    this.podGlowMat.emissive.copy(this.colors.accent);
    this.podBloomMat.color.copy(this.colors.accent).multiplyScalar(0.3);
    this.petalMat.color.copy(this.colors.detail).lerp(this.colors.accent, 0.25);
    this.rimLight.color.copy(this.colors.accent);
    this.buildHair();
    this.buildEars(this.kitsuneEars);
  }
  setFlower(on) { this.flower.visible = on; }
  setGlow(on) { this.glow = on; this.mixPass.uniforms.amount.value = on ? 1 : 0; }

  // pixels: salida de FaceEngine (RGB, ancho W*chain)
  updateScreens(pixels, chain, faceColor) {
    if (!pixels) return;
    for (let p = 0; p < 2; p++) {
      const { ctx, tex } = this.screens[p];
      ctx.drawImage(this.unlit, 0, 0);
      if (p < chain) {
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
          const o = (y * W * chain + p * W + x) * 3;
          const r = pixels[o], g = pixels[o + 1], b = pixels[o + 2];
          if (!(r | g | b)) continue;
          ctx.fillStyle = `rgb(${r},${g},${b})`;
          ctx.fillRect(x * CELL + 1, y * CELL + 1, CELL - 2, CELL - 2);
        }
      }
      tex.needsUpdate = true;
    }
    if (faceColor) this.faceLight.color.setRGB(faceColor[0] / 255, faceColor[1] / 255, faceColor[2] / 255);
  }

  resize() {
    const r = this.container.getBoundingClientRect();
    if (!r.width || !r.height) return;
    this.renderer.setSize(r.width, r.height);
    this.composer.setSize(r.width, r.height);
    this.bloomComposer.setSize(r.width, r.height);
    this.camera.aspect = r.width / r.height;
    this.camera.updateProjectionMatrix();
  }

  render() {
    this.controls.update();
    if (this.glow !== false) {
      const saved = new Map();
      this.scene.traverse((o) => {
        if (!o.isMesh) return;
        saved.set(o, o.material);
        o.material = o.userData.bloomMat || this.blackMat;
      });
      const bg = this.scene.background;
      this.scene.background = null;
      this.bloomComposer.render();
      this.scene.background = bg;
      for (const [o, m] of saved) o.material = m;
    }
    this.composer.render();
  }
}
