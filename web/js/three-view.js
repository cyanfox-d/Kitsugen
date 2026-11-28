// Kitsugen - vista 3D simple de una cabeza Protogen/Kitsune con las pantallas animadas.
import * as THREE from 'three';
import { OrbitControls } from '../vendor/OrbitControls.js';
import { W, H } from './model.js';

const CELL = 8;

export class HeadView {
  constructor(container) {
    this.container = container;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
    this.camera.position.set(2.6, 1.0, 4.4);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 0.15, 0.2);
    this.controls.enableDamping = true;
    this.controls.autoRotate = true;
    this.controls.autoRotateSpeed = 1.2;
    this.controls.minDistance = 2.2;
    this.controls.maxDistance = 10;

    this.scene.add(new THREE.HemisphereLight(0xdde6ff, 0x221a14, 1.4));
    const key = new THREE.DirectionalLight(0xffffff, 1.6);
    key.position.set(3, 5, 4);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x88aaff, 0.8);
    rim.position.set(-4, 2, -3);
    this.scene.add(rim);
    this.faceLight = new THREE.PointLight(0x00ddff, 3, 4, 1.5);
    this.faceLight.position.set(0, 0.05, 1.7);
    this.scene.add(this.faceLight);

    this.furMat = new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.95 });
    this.accentMat = new THREE.MeshStandardMaterial({ color: 0xff8a2a, roughness: 0.85 });
    this.innerMat = new THREE.MeshStandardMaterial({ color: 0x2b2b33, roughness: 0.9 });
    this.visorMat = new THREE.MeshPhysicalMaterial({ color: 0x040406, roughness: 0.12, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.05 });

    this.head = new THREE.Group();
    this.scene.add(this.head);
    this.buildHead();

    // pantallas
    this.unlit = this.makeUnlitGrid();
    this.screens = [0, 1].map(() => {
      const canvas = document.createElement('canvas');
      canvas.width = W * CELL; canvas.height = H * CELL;
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      return { canvas, ctx: canvas.getContext('2d'), tex };
    });
    this.buildScreens();

    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();
  }

  buildHead() {
    const g = this.head;
    const skull = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), this.furMat);
    skull.scale.set(1.02, 0.98, 1.05);
    skull.position.set(0, 0.12, -0.15);
    g.add(skull);

    // mejillas esponjosas
    for (const s of [-1, 1]) {
      const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.42, 24, 16), this.furMat);
      cheek.position.set(s * 0.8, -0.5, -0.3);
      cheek.scale.set(1, 0.85, 1.25);
      g.add(cheek);
      const tuft = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.55, 12), this.furMat);
      tuft.position.set(s * 1.12, -0.5, -0.05);
      tuft.rotation.z = s * -1.9;
      g.add(tuft);
    }
    // cuello / collar
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.8, 0.7, 32), this.furMat);
    neck.position.set(0, -1.05, -0.2);
    g.add(neck);
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.72, 0.08, 12, 48), this.innerMat);
    collar.rotation.x = Math.PI / 2;
    collar.position.set(0, -0.95, -0.2);
    g.add(collar);

    // visor (hocico en forma de V, vista superior)
    const th = THREE.MathUtils.degToRad(47), pw = 1.4, zF = 1.32;
    this.visorGeom = { th, pw, zF, ph: pw / 2 };
    const shape = new THREE.Shape();
    const ex = (pw + 0.12) * Math.cos(th), ez = zF + 0.06 - (pw + 0.12) * Math.sin(th);
    shape.moveTo(0, zF + 0.06);
    shape.lineTo(ex, ez);
    shape.quadraticCurveTo(ex + 0.05, -0.35, 0.55, -0.45);
    shape.lineTo(-0.55, -0.45);
    shape.quadraticCurveTo(-ex - 0.05, -0.35, -ex, ez);
    shape.closePath();
    const depth = pw / 2 + 0.16;
    const vg = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.05, bevelSegments: 4, curveSegments: 16 });
    vg.rotateX(Math.PI / 2);
    vg.translate(0, depth / 2 + 0.05, 0);
    const visor = new THREE.Mesh(vg, this.visorMat);
    g.add(visor);

    // orejas
    this.ears = new THREE.Group();
    g.add(this.ears);
    this.buildEars(true);
  }

  buildEars(kitsune) {
    this.ears.clear();
    for (const s of [-1, 1]) {
      const ear = new THREE.Group();
      if (kitsune) {
        const outer = new THREE.Mesh(new THREE.ConeGeometry(0.42, 1.15, 4, 1), this.accentMat);
        outer.scale.set(1, 1, 0.45);
        outer.rotation.y = Math.PI / 4;
        const inner = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.85, 4, 1), this.furMat);
        inner.scale.set(1, 1, 0.3);
        inner.rotation.y = Math.PI / 4;
        inner.position.set(0, -0.1, 0.12);
        const tip = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.3, 4, 1), this.innerMat);
        tip.scale.set(1, 1, 0.5);
        tip.rotation.y = Math.PI / 4;
        tip.position.y = 0.43;
        ear.add(outer, inner, tip);
      } else {
        // orejas clásicas de protogen: paneles angulares
        const panel = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.9, 0.12), this.innerMat);
        panel.geometry.translate(0, 0.45, 0);
        const plate = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.7, 0.13), this.accentMat);
        plate.geometry.translate(0, 0.42, 0.01);
        ear.add(panel, plate);
        ear.position.y = -0.4;
      }
      const holder = new THREE.Group();
      holder.add(ear);
      holder.position.set(s * 0.6, 1.0, -0.25);
      holder.rotation.set(-0.15, 0, s * -0.38);
      this.ears.add(holder);
    }
  }

  buildScreens() {
    const { th, pw, ph, zF } = this.visorGeom;
    const y = 0.05;
    for (const p of [0, 1]) {
      const s = p === 0 ? -1 : 1; // panel 0 a la izquierda (vista de frente)
      const mat = new THREE.MeshBasicMaterial({ map: this.screens[p].tex, toneMapped: false });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(pw, ph), mat);
      mesh.rotation.y = s * th; // la normal apunta hacia afuera y adelante
      const off = 0.11; // justo delante de la superficie del visor
      mesh.position.set(s * (pw / 2) * Math.cos(th) + s * off * Math.sin(th), y, zF - (pw / 2) * Math.sin(th) + off * Math.cos(th));
      this.head.add(mesh);
      this.screens[p].mesh = mesh;
    }
  }

  makeUnlitGrid() {
    const c = document.createElement('canvas');
    c.width = W * CELL; c.height = H * CELL;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#030304';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.fillStyle = '#121218';
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      ctx.beginPath(); ctx.arc(x * CELL + CELL / 2, y * CELL + CELL / 2, CELL * 0.3, 0, Math.PI * 2); ctx.fill();
    }
    return c;
  }

  setColors(fur, accent) {
    this.furMat.color.set(fur);
    this.accentMat.color.set(accent);
  }

  // pixels: salida de FaceEngine (RGB, ancho W*chain)
  updateScreens(pixels, chain, faceColor) {
    if (!pixels) return;
    for (let p = 0; p < 2; p++) {
      const { ctx, tex } = this.screens[p];
      ctx.globalCompositeOperation = 'source-over';
      ctx.drawImage(this.unlit, 0, 0);
      if (p < chain) {
        ctx.globalCompositeOperation = 'lighter';
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
          const o = (y * W * chain + p * W + x) * 3;
          const r = pixels[o], g = pixels[o + 1], b = pixels[o + 2];
          if (!(r | g | b)) continue;
          ctx.fillStyle = `rgba(${r},${g},${b},0.18)`;
          ctx.fillRect(x * CELL - CELL * 0.5, y * CELL - CELL * 0.5, CELL * 2, CELL * 2);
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
    this.camera.aspect = r.width / r.height;
    this.camera.updateProjectionMatrix();
  }

  render() {
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }
}
