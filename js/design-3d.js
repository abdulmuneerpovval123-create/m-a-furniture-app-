/**
 * Three.js cabinet visualizer — textures, hardware, door open/close, orbit controls.
 */

import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

/** @type {{
 *  renderer: THREE.WebGLRenderer,
 *  scene: THREE.Scene,
 *  camera: THREE.PerspectiveCamera,
 *  controls: OrbitControls,
 *  cabinet: THREE.Group,
 *  doors: THREE.Mesh[],
 *  doorsOpen: boolean,
 *  raf: number,
 *  canvas: HTMLCanvasElement
 * } | null} */
let runtime = null;

const WOOD = {
  walnut: 0x8b5a2b,
  oak: 0xc4a574,
  white: 0xe8e4dc,
  grey: 0x9aa0a6,
  teak: 0xb0793a,
};

function makeWoodTexture(baseHex) {
  const size = 256;
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const ctx = c.getContext("2d");
  ctx.fillStyle = `#${baseHex.toString(16).padStart(6, "0")}`;
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 40; i++) {
    const y = Math.random() * size;
    ctx.strokeStyle = `rgba(0,0,0,${0.04 + Math.random() * 0.08})`;
    ctx.lineWidth = 1 + Math.random() * 2;
    ctx.beginPath();
    ctx.moveTo(0, y);
    for (let x = 0; x < size; x += 8) {
      ctx.lineTo(x, y + Math.sin(x / 18 + i) * 3);
    }
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  return tex;
}

function disposeRuntime() {
  if (!runtime) return;
  cancelAnimationFrame(runtime.raf);
  runtime.controls.dispose();
  runtime.renderer.dispose();
  runtime.scene.traverse((obj) => {
    if (obj.geometry) obj.geometry.dispose();
    if (obj.material) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      mats.forEach((m) => {
        if (m.map) m.map.dispose();
        m.dispose();
      });
    }
  });
  runtime = null;
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {object} spec
 * @param {object[]} components
 */
export function mountCabinet3d(canvas, spec, components = []) {
  disposeRuntime();
  if (!canvas) return null;

  const width = canvas.clientWidth || 640;
  const height = canvas.clientHeight || 420;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(width, height, false);
  renderer.setClearColor(0x1a1f24, 1);
  renderer.shadowMap.enabled = true;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, width / height, 1, 5000);
  camera.position.set(900, 700, 1100);

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.target.set(0, Number(spec.height) / 2, 0);
  controls.minDistance = 400;
  controls.maxDistance = 2800;

  const hemi = new THREE.HemisphereLight(0xfff0dd, 0x223344, 0.85);
  scene.add(hemi);
  const key = new THREE.DirectionalLight(0xffffff, 0.95);
  key.position.set(600, 900, 500);
  key.castShadow = true;
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xaabbff, 0.35);
  fill.position.set(-500, 400, -300);
  scene.add(fill);

  const finishId = spec.finishId || "oak";
  const hex = WOOD[finishId] || WOOD.oak;
  const map = makeWoodTexture(hex);
  const mat = new THREE.MeshStandardMaterial({
    map,
    roughness: 0.55,
    metalness: 0.05,
  });
  const darkMat = new THREE.MeshStandardMaterial({
    color: 0x2a323b,
    roughness: 0.8,
  });
  const metalMat = new THREE.MeshStandardMaterial({
    color: 0xc4783a,
    metalness: 0.7,
    roughness: 0.35,
  });

  const W = Number(spec.width) || 900;
  const H = Number(spec.height) || 720;
  const D = Number(spec.depth) || 450;
  const t = 18;

  const cabinet = new THREE.Group();
  const doors = [];

  function box(w, h, d, material, x, y, z) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    cabinet.add(mesh);
    return mesh;
  }

  // Carcass
  box(t, H, D, mat, -W / 2 + t / 2, H / 2, 0); // left
  box(t, H, D, mat, W / 2 - t / 2, H / 2, 0); // right
  box(W - 2 * t, t, D, mat, 0, H - t / 2, 0); // top
  box(W - 2 * t, t, D, mat, 0, t / 2, 0); // bottom
  box(W - 2 * t, H - 2 * t, 8, darkMat, 0, H / 2, -D / 2 + 4); // back

  // Interior components
  for (const c of components) {
    if (c.type === "shelf") {
      const y = Number(c.yFromBottom) || H / 2;
      const th = Number(c.thickness) || 18;
      box(W - 2 * t - 4, th, D - 30, mat, 0, y, 10);
    }
    if (c.type === "drawer") {
      const y = (Number(c.yFromBottom) || 0) + (Number(c.height) || 150) / 2;
      const dw = Number(c.width) || W - 40;
      const dh = Number(c.height) || 150;
      const dd = Number(c.depth) || D - 40;
      box(dw, dh, Math.min(dd, D - 40), mat, 0, y, D / 2 - dd / 2 - 10);
      // handle
      box(40, 6, 6, metalMat, 0, y, D / 2 - 5);
    }
    if (c.type === "partition") {
      const x = -W / 2 + (Number(c.xFromLeft) || W / 2);
      const th = Number(c.thickness) || 18;
      const ph = Number(c.height) || H - 36;
      box(th, ph, D - 24, mat, x, t + ph / 2, 0);
    }
  }

  // Doors with hinges + handles
  const doorCount = Math.max(1, Number(spec.doors) || 2);
  const doorW = (W - 4) / doorCount;
  for (let i = 0; i < doorCount; i++) {
    const group = new THREE.Group();
    const door = new THREE.Mesh(new THREE.BoxGeometry(doorW - 4, H - 8, 18), mat);
    door.castShadow = true;
    door.position.set(doorW / 2 - 2, 0, 0);
    group.add(door);

    // hinge cylinders
    for (const hy of [-H * 0.3, H * 0.3]) {
      const hinge = new THREE.Mesh(new THREE.CylinderGeometry(3, 3, 14, 10), metalMat);
      hinge.rotation.z = Math.PI / 2;
      hinge.position.set(2, hy, 0);
      group.add(hinge);
    }

    // handle
    const handleType = spec.handleType || "profile";
    if (handleType === "knob") {
      const knob = new THREE.Mesh(new THREE.SphereGeometry(8, 12, 12), metalMat);
      knob.position.set(doorW * 0.75, 0, 14);
      group.add(knob);
    } else if (handleType === "bar") {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(6, 70, 8), metalMat);
      bar.position.set(doorW * 0.8, 0, 14);
      group.add(bar);
    } else {
      const profile = new THREE.Mesh(new THREE.BoxGeometry(8, 90, 10), metalMat);
      profile.position.set(doorW * 0.82, 0, 14);
      group.add(profile);
    }

    const hingeX = -W / 2 + i * doorW + 2;
    group.position.set(hingeX, H / 2, D / 2 + 2);
    group.userData = { closedRot: 0, openRot: i < doorCount / 2 ? -Math.PI * 0.55 : Math.PI * 0.55 };
    cabinet.add(group);
    doors.push(group);
  }

  scene.add(cabinet);

  // Floor grid for scale
  const grid = new THREE.GridHelper(3000, 30, 0x3d4854, 0x2a323b);
  grid.position.y = 0;
  scene.add(grid);

  let doorsOpen = false;

  function animate() {
    runtime.raf = requestAnimationFrame(animate);
    for (const d of doors) {
      const target = doorsOpen ? d.userData.openRot : d.userData.closedRot;
      d.rotation.y += (target - d.rotation.y) * 0.12;
    }
    controls.update();
    renderer.render(scene, camera);
  }

  runtime = { renderer, scene, camera, controls, cabinet, doors, doorsOpen, raf: 0, canvas };
  animate();

  return {
    toggleDoors() {
      if (!runtime) return false;
      runtime.doorsOpen = !runtime.doorsOpen;
      doorsOpen = runtime.doorsOpen;
      return doorsOpen;
    },
    setDoorsOpen(open) {
      doorsOpen = !!open;
      if (runtime) runtime.doorsOpen = doorsOpen;
    },
    snapshot() {
      if (!runtime) return "";
      runtime.renderer.render(runtime.scene, runtime.camera);
      try {
        return runtime.canvas.toDataURL("image/png");
      } catch {
        return "";
      }
    },
    resize() {
      if (!runtime) return;
      const w = runtime.canvas.clientWidth || 640;
      const h = runtime.canvas.clientHeight || 420;
      runtime.camera.aspect = w / h;
      runtime.camera.updateProjectionMatrix();
      runtime.renderer.setSize(w, h, false);
    },
    dispose: disposeRuntime,
  };
}

export function disposeCabinet3d() {
  disposeRuntime();
}
