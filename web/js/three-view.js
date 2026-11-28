// Kitsugen - vista 3D de una cabeza Protogen estilo "Cyan Fox": pelaje oscuro,
// mechones largos con puntas de color, orejas altas, visor negro brillante y flor.
// Las pantallas del visor muestran la animación en tiempo real con brillo (bloom).
import * as THREE from 'three';
import { OrbitControls } from '../vendor/OrbitControls.js';
import { EffectComposer } from '../vendor/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from '../vendor/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from '../vendor/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from '../vendor/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from '../vendor/jsm/postprocessing/ShaderPass.js';
import { W, H } from './model.js';

const CELL = 8;

function disposeGroup(g) {
  g.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
  g.clear();
}
const LED_GAIN = 1.0; // intensidad de los LEDs (1.0 = color exacto)

// Elipsoide del visor
const VC = new THREE.Vector3(0, 0.02, 0.2);
const VR = new THREE.Vector3(1.0, 0.72, 1.1);
// Zona de cada pantalla sobre el visor (ángulos de la esfera)
const SCREEN_PHI = 0.98; // ancho de cada panel
const SCREEN_THETA = 0.7; // alto de los paneles

export class HeadView {
  constructor(container) {
    this.container = container;
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0c0c12);
    this.camera = new THREE.PerspectiveCamera(36, 1, 0.1, 100);
    this.camera.position.set(2.7, 0.9, 6.0);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 0.15, -0.1);
    this.controls.enableDamping = true;
    this.controls.autoRotate = true;
    this.controls.autoRotateSpeed = 1.1;
    this.controls.minDistance = 2.4;
    this.controls.maxDistance = 11;

    // luces: tenue y contrastada, con contraluz verde como en el diseño
    this.scene.add(new THREE.HemisphereLight(0xcfd6ff, 0x15121c, 0.7));
    const key = new THREE.DirectionalLight(0xffffff, 1.5);
    key.position.set(3, 4, 5);
    this.scene.add(key);
    this.rimLight = new THREE.DirectionalLight(0x9cff3a, 1.1);
    this.rimLight.position.set(-3, 2.5, -4);
    this.scene.add(this.rimLight);
    const fill = new THREE.DirectionalLight(0xb9a8ff, 0.5);
    fill.position.set(4, -1, -2);
    this.scene.add(fill);
    // luz del color de la cara, abajo para que ilumine el pelaje sin reflejarse en el visor
    this.faceLight = new THREE.PointLight(0x9cff3a, 3, 3, 1.6);
    this.faceLight.position.set(0, -1.0, 1.3);
    this.scene.add(this.faceLight);

    this.colors = { fur: new THREE.Color(0x1d1b26), accent: new THREE.Color(0x9cff3a), detail: new THREE.Color(0xe6dcf5) };
    this.furMat = new THREE.MeshStandardMaterial({ color: this.colors.fur, roughness: 0.75, metalness: 0.05 });
    this.hairMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.05 });
    this.accentMat = new THREE.MeshStandardMaterial({ color: this.colors.accent, roughness: 0.5, emissive: this.colors.accent, emissiveIntensity: 0.06 });
    this.detailMat = new THREE.MeshStandardMaterial({ color: this.colors.detail, roughness: 0.55 });
    this.darkMat = new THREE.MeshStandardMaterial({ color: 0x0e0d13, roughness: 0.4, metalness: 0.3 });
    this.visorMat = new THREE.MeshPhysicalMaterial({ color: 0x020203, roughness: 0.3, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.22 });
    this.yellowMat = new THREE.MeshStandardMaterial({ color: 0xffd23a, emissive: 0xffb000, emissiveIntensity: 0.05, roughness: 0.5 });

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

    // Brillo selectivo: una pasada renderiza solo los LEDs (lo demás en negro) y
    // se aplica bloom; después se suma sobre la imagen normal.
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

    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();
  }

  // ---------- geometría ----------
  buildHead() {
    const g = this.head;
    const skull = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), this.furMat);
    skull.scale.set(1.05, 1.0, 1.1);
    skull.position.set(0, 0.18, -0.32);
    g.add(skull);

    // visor redondeado
    const visor = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 48), this.visorMat);
    visor.scale.copy(VR);
    visor.position.copy(VC);
    g.add(visor);
    // marco del visor
    const rim = new THREE.Mesh(new THREE.TorusGeometry(1, 0.035, 10, 80), this.darkMat);
    rim.scale.set(VR.x * 1.0, VR.y * 1.0, 1);
    rim.position.set(0, VC.y, VC.z - 0.12);
    g.add(rim);

    // pantallas curvas sobre el visor (izquierda = panel 0, derecha = panel 1)
    for (const p of [0, 1]) {
      const phiStart = p === 0 ? Math.PI / 2 - SCREEN_PHI : Math.PI / 2;
      const geo = new THREE.SphereGeometry(1, 48, 24, phiStart, SCREEN_PHI, Math.PI / 2 - SCREEN_THETA / 2 + 0.04, SCREEN_THETA);
      const mat = new THREE.MeshPhysicalMaterial({
        color: 0x000000, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.22,
        emissive: 0xffffff, emissiveMap: this.screens[p].tex, emissiveIntensity: LED_GAIN,
      });
      const mesh = new THREE.Mesh(geo, mat);
      // material usado solo en la pasada de brillo: los LEDs sin reflejos
      mesh.userData.bloomMat = new THREE.MeshBasicMaterial({ map: this.screens[p].tex });
      this.screenMeshes = [...(this.screenMeshes || []), mesh];
      mesh.scale.copy(VR).multiplyScalar(1.006);
      mesh.position.copy(VC);
      g.add(mesh);
    }

    // cuello y collar con detalle verde
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.78, 0.75, 32), this.furMat);
    neck.position.set(0, -1.05, -0.3);
    g.add(neck);
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.7, 0.09, 14, 56), this.darkMat);
    collar.rotation.x = Math.PI / 2;
    collar.position.set(0, -0.92, -0.3);
    g.add(collar);
    const stripe = new THREE.Mesh(new THREE.TorusGeometry(0.715, 0.022, 8, 56), this.accentMat);
    stripe.rotation.x = Math.PI / 2;
    stripe.position.set(0, -0.92, -0.3);
    g.add(stripe);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.025, 10, 24), this.accentMat);
    ring.position.set(0, -1.04, 0.42);
    g.add(ring);
  }

  earGeometry(scale = 1, depth = 0.1) {
    const s = new THREE.Shape();
    s.moveTo(-0.34 * scale, 0);
    s.quadraticCurveTo(-0.42 * scale, 0.75 * scale, 0.02 * scale, 1.5 * scale);
    s.quadraticCurveTo(0.3 * scale, 0.75 * scale, 0.34 * scale, 0);
    s.quadraticCurveTo(0, -0.12 * scale, -0.34 * scale, 0);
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
        const inner = new THREE.Mesh(this.earGeometry(0.62, 0.04), this.accentMat);
        inner.position.set(0, 0.16, 0.08);
        ear.add(inner);
        // mechones claros dentro de la oreja
        for (let k = 0; k < 3; k++) {
          const tuft = this.taperedTube([
            new THREE.Vector3((k - 1) * 0.1, 0.05, 0.12),
            new THREE.Vector3((k - 1) * 0.16, 0.35, 0.2),
            new THREE.Vector3((k - 1) * 0.22, 0.6, 0.18),
          ], 0.05, this.colors.detail, this.colors.detail);
          ear.add(tuft);
        }
      } else {
        const panel = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.9, 0.12), this.darkMat);
        panel.geometry.translate(0, 0.45, 0);
        const plate = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.7, 0.13), this.accentMat);
        plate.geometry.translate(0, 0.42, 0.01);
        ear.add(panel, plate);
      }
      const holder = new THREE.Group();
      holder.add(ear);
      holder.position.set(s * 0.58, 0.95, -0.38);
      holder.rotation.set(-0.28, s * -0.35, s * -0.32);
      this.ears.add(holder);
    }
    this.placeFlower();
  }

  // Tubo cónico a lo largo de una curva, con degradado de color hacia la punta
  taperedTube(points, r0, baseColor, tipColor, segments = 28, radial = 10) {
    const curve = new THREE.CatmullRomCurve3(points);
    const frames = curve.computeFrenetFrames(segments, false);
    const pos = [], col = [], idx = [];
    const c = new THREE.Color();
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const p = curve.getPointAt(t);
      const r = r0 * Math.pow(1 - t, 0.85) + 0.003;
      const N = frames.normals[i], B = frames.binormals[i];
      const k = THREE.MathUtils.smoothstep(t, 0.62, 0.97);
      c.copy(baseColor).lerp(tipColor, k);
      for (let j = 0; j < radial; j++) {
        const a = (j / radial) * Math.PI * 2;
        const ca = Math.cos(a) * r, sa = Math.sin(a) * r * 0.75; // mechón un poco aplanado
        pos.push(p.x + ca * N.x + sa * B.x, p.y + ca * N.y + sa * B.y, p.z + ca * N.z + sa * B.z);
        col.push(c.r, c.g, c.b);
      }
    }
    for (let i = 0; i < segments; i++)
      for (let j = 0; j < radial; j++) {
        const a = i * radial + j, b = i * radial + ((j + 1) % radial), cc = a + radial, d = b + radial;
        idx.push(a, cc, b, b, cc, d);
      }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return new THREE.Mesh(geo, this.hairMat);
  }

  buildHair() {
    disposeGroup(this.hair);
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    const { fur, accent, detail } = this.colors;
    const locks = [];
    for (const s of [-1, 1]) {
      // mechones que enmarcan el visor y caen junto a las mejillas
      locks.push([[V(s * 0.8, 0.62, 0.0), V(s * 1.08, 0.15, 0.12), V(s * 1.08, -0.5, 0.2), V(s * 0.92, -1.15, 0.14)], 0.17, detail]);
      locks.push([[V(s * 0.9, 0.5, -0.2), V(s * 1.22, 0.0, -0.22), V(s * 1.2, -0.75, -0.25), V(s * 1.02, -1.4, -0.2)], 0.19, accent]);
      // laterales y traseros
      locks.push([[V(s * 0.85, 0.55, -0.55), V(s * 1.2, 0.05, -0.75), V(s * 1.15, -0.8, -0.8), V(s * 0.95, -1.5, -0.7)], 0.2, fur]);
      locks.push([[V(s * 0.5, 0.75, -0.95), V(s * 0.72, 0.15, -1.38), V(s * 0.66, -0.7, -1.42), V(s * 0.5, -1.55, -1.25)], 0.21, detail]);
      locks.push([[V(s * 0.15, 0.85, -1.05), V(s * 0.22, 0.2, -1.5), V(s * 0.2, -0.75, -1.5), V(s * 0.12, -1.6, -1.3)], 0.2, accent]);
      // flequillo sobre el visor
      locks.push([[V(s * 0.15, 1.12, -0.15), V(s * 0.35, 1.0, 0.35), V(s * 0.58, 0.72, 0.7), V(s * 0.7, 0.5, 0.82)], 0.15, fur]);
      locks.push([[V(s * 0.45, 1.05, -0.2), V(s * 0.72, 0.85, 0.2), V(s * 0.9, 0.55, 0.5)], 0.14, detail]);
      // puntas hacia arriba en la coronilla
      locks.push([[V(s * 0.25, 1.1, -0.5), V(s * 0.35, 1.45, -0.75), V(s * 0.32, 1.55, -1.15)], 0.13, detail]);
      // mejillas esponjosas
      locks.push([[V(s * 0.75, -0.45, 0.05), V(s * 1.05, -0.5, 0.1), V(s * 1.38, -0.62, 0.05)], 0.16, accent]);
      locks.push([[V(s * 0.7, -0.6, -0.1), V(s * 1.0, -0.78, -0.05), V(s * 1.28, -0.98, -0.12)], 0.14, detail]);
    }
    locks.push([[V(0, 1.15, -0.3), V(0, 0.95, 0.3), V(0.05, 0.62, 0.72), V(0.08, 0.5, 0.8)], 0.15, accent]);
    for (const [pts, r, tip] of locks) this.hair.add(this.taperedTube(pts, r * 1.35, fur, tip));
  }

  buildFlower() {
    this.flower.clear();
    const petalGeo = new THREE.SphereGeometry(0.1, 16, 10);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const petal = new THREE.Mesh(petalGeo, this.detailMat);
      petal.scale.set(1.55, 0.55, 0.22);
      petal.position.set(Math.cos(a) * 0.13, Math.sin(a) * 0.13, 0);
      petal.rotation.z = a;
      this.flower.add(petal);
    }
    const center = new THREE.Mesh(new THREE.SphereGeometry(0.055, 16, 12), this.yellowMat);
    center.position.z = 0.03;
    this.flower.add(center);
    for (const a of [-0.9, 2.6]) {
      const leaf = new THREE.Mesh(petalGeo, this.accentMat);
      leaf.scale.set(2.0, 0.6, 0.18);
      leaf.position.set(Math.cos(a) * 0.24, Math.sin(a) * 0.24, -0.03);
      leaf.rotation.z = a;
      this.flower.add(leaf);
    }
    this.placeFlower();
  }

  placeFlower() {
    if (!this.flower) return;
    this.flower.position.set(-0.72, 1.18, 0.02);
    this.flower.rotation.set(-0.2, -0.5, 0.3);
    this.flower.scale.setScalar(1.35);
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
  setColors(fur, accent, detail) {
    this.colors.fur.set(fur);
    this.colors.accent.set(accent);
    if (detail) this.colors.detail.set(detail);
    this.furMat.color.copy(this.colors.fur);
    this.accentMat.color.copy(this.colors.accent);
    this.accentMat.emissive.copy(this.colors.accent);
    this.detailMat.color.copy(this.colors.detail);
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
