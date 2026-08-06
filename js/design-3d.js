/**
 * Three.js cabinet visualizer — library textures, persistent open doors,
 * realistic left/right bi-directional hinges.
 */

import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

/** Remember door state across remounts during interior edits */
let preferredDoorsOpen = false;

/** @type {object | null} */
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
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function loadImageTexture(url) {
  return new Promise((resolve) => {
    if (!url) {
      resolve(null);
      return;
    }
    const loader = new THREE.TextureLoader();
    loader.load(
      url,
      (tex) => {
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(1.5, 1.5);
        tex.colorSpace = THREE.SRGBColorSpace;
        resolve(tex);
      },
      undefined,
      () => resolve(null)
    );
  });
}

function colorFromHexString(hex, fallback = 0xc4a574) {
  if (!hex) return fallback;
  const s = String(hex).replace("#", "");
  const n = parseInt(s.length === 3 ? s.split("").map((c) => c + c).join("") : s, 16);
  return Number.isFinite(n) ? n : fallback;
}

function disposeRuntime() {
  if (!runtime) return;
  // Persist door preference before teardown
  preferredDoorsOpen = !!runtime.doorsOpen;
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
 * Decide hinge side for door index in a wardrobe.
 * Left half → hinge left, open to the left; right half → hinge right, open to the right.
 */
export function doorHingeSide(index, doorCount) {
  if (doorCount <= 1) return "left";
  // For odd counts, middle door hinges left (opens left)
  return index < doorCount / 2 ? "left" : "right";
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {object} spec
 * @param {object[]} components
 * @param {{ keepDoorsOpen?: boolean }} [opts]
 */
export async function mountCabinet3d(canvas, spec, components = [], opts = {}) {
  disposeRuntime();
  if (!canvas) return null;

  const keepOpen = opts.keepDoorsOpen != null ? !!opts.keepDoorsOpen : preferredDoorsOpen;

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

  scene.add(new THREE.HemisphereLight(0xfff0dd, 0x223344, 0.85));
  const key = new THREE.DirectionalLight(0xffffff, 0.95);
  key.position.set(600, 900, 500);
  key.castShadow = true;
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xaabbff, 0.35);
  fill.position.set(-500, 400, -300);
  scene.add(fill);

  const finishId = spec.finishId || "oak";
  const hex = WOOD[finishId] || WOOD.oak;

  // Library-driven textures (main sheet, back sheet, handle)
  const [mainTex, backTex, handleTex] = await Promise.all([
    loadImageTexture(spec.mainSheetImage),
    loadImageTexture(spec.backSheetImage),
    loadImageTexture(spec.handleImage),
  ]);

  const mainMap = mainTex || makeWoodTexture(hex);
  const mainColor = spec.mainSheetColor ? colorFromHexString(spec.mainSheetColor, hex) : hex;
  const mat = new THREE.MeshStandardMaterial({
    map: mainMap,
    color: mainTex ? 0xffffff : mainColor,
    roughness: 0.55,
    metalness: 0.05,
  });

  const backColor = spec.backSheetColor ? colorFromHexString(spec.backSheetColor, 0x2a323b) : 0x2a323b;
  const darkMat = new THREE.MeshStandardMaterial({
    map: backTex || null,
    color: backTex ? 0xffffff : backColor,
    roughness: 0.8,
  });

  const handleColor = spec.handleColor ? colorFromHexString(spec.handleColor, 0xc4783a) : 0xc4783a;
  const metalMat = new THREE.MeshStandardMaterial({
    map: handleTex || null,
    color: handleTex ? 0xffffff : handleColor,
    metalness: handleTex ? 0.35 : 0.7,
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

  // Carcass — main sheet texture
  box(t, H, D, mat, -W / 2 + t / 2, H / 2, 0);
  box(t, H, D, mat, W / 2 - t / 2, H / 2, 0);
  box(W - 2 * t, t, D, mat, 0, H - t / 2, 0);
  box(W - 2 * t, t, D, mat, 0, t / 2, 0);
  // Back — back sheet material
  box(W - 2 * t, H - 2 * t, 8, darkMat, 0, H / 2, -D / 2 + 4);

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
      box(40, 6, 6, metalMat, 0, y, D / 2 - 5);
    }
    if (c.type === "partition") {
      const x = -W / 2 + (Number(c.xFromLeft) || W / 2);
      const th = Number(c.thickness) || 18;
      const ph = Number(c.height) || H - 36;
      box(th, ph, D - 24, mat, x, t + ph / 2, 0);
    }
  }

  // Multi-door wardrobe — bi-directional hinges
  const doorCount = Math.max(1, Number(spec.doors) || 2);
  const doorW = (W - 4) / doorCount;
  const openAngle = Math.PI * 0.72; // ~130° realistic outward swing

  for (let i = 0; i < doorCount; i++) {
    const side = doorHingeSide(i, doorCount);
    const group = new THREE.Group();
    const door = new THREE.Mesh(new THREE.BoxGeometry(doorW - 4, H - 8, 18), mat.clone());
    door.castShadow = true;

    if (side === "left") {
      // Hinge on LEFT edge of this door bay — opens toward the LEFT (outward)
      const hingeX = -W / 2 + i * doorW + 2;
      group.position.set(hingeX, H / 2, D / 2 + 2);
      door.position.set(doorW / 2 - 2, 0, 0);
      // From above: +Y swings free edge outward toward camera
      group.userData = { closedRot: 0, openRot: openAngle, side: "left" };

      for (const hy of [-H * 0.3, H * 0.3]) {
        const hinge = new THREE.Mesh(new THREE.CylinderGeometry(3, 3, 14, 10), metalMat);
        hinge.rotation.z = Math.PI / 2;
        hinge.position.set(0, hy, 0);
        group.add(hinge);
      }
      addHandle(group, spec.handleType || "profile", doorW * 0.78, metalMat, "left");
    } else {
      // Hinge on RIGHT edge of this door bay — opens toward the RIGHT
      const hingeX = -W / 2 + (i + 1) * doorW - 2;
      group.position.set(hingeX, H / 2, D / 2 + 2);
      door.position.set(-(doorW / 2 - 2), 0, 0);
      group.userData = { closedRot: 0, openRot: -openAngle, side: "right" };

      for (const hy of [-H * 0.3, H * 0.3]) {
        const hinge = new THREE.Mesh(new THREE.CylinderGeometry(3, 3, 14, 10), metalMat);
        hinge.rotation.z = Math.PI / 2;
        hinge.position.set(0, hy, 0);
        group.add(hinge);
      }
      addHandle(group, spec.handleType || "profile", -doorW * 0.78, metalMat, "right");
    }

    group.add(door);
    // Start at preferred open state immediately (no flash closed)
    group.rotation.y = keepOpen ? group.userData.openRot : 0;
    cabinet.add(group);
    doors.push(group);
  }

  scene.add(cabinet);
  const grid = new THREE.GridHelper(3000, 30, 0x3d4854, 0x2a323b);
  scene.add(grid);

  let doorsOpen = keepOpen;
  preferredDoorsOpen = doorsOpen;

  function animate() {
    runtime.raf = requestAnimationFrame(animate);
    for (const d of doors) {
      const target = doorsOpen ? d.userData.openRot : d.userData.closedRot;
      d.rotation.y += (target - d.rotation.y) * 0.14;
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
      preferredDoorsOpen = doorsOpen;
      return doorsOpen;
    },
    setDoorsOpen(open) {
      doorsOpen = !!open;
      preferredDoorsOpen = doorsOpen;
      if (runtime) runtime.doorsOpen = doorsOpen;
    },
    isDoorsOpen() {
      return !!runtime?.doorsOpen || preferredDoorsOpen;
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

function addHandle(group, handleType, x, metalMat) {
  if (handleType === "knob") {
    const knob = new THREE.Mesh(new THREE.SphereGeometry(8, 12, 12), metalMat);
    knob.position.set(x, 0, 14);
    group.add(knob);
  } else if (handleType === "bar") {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(6, 70, 8), metalMat);
    bar.position.set(x, 0, 14);
    group.add(bar);
  } else if (handleType === "recessed") {
    const rec = new THREE.Mesh(new THREE.BoxGeometry(28, 10, 6), metalMat);
    rec.position.set(x, 0, 12);
    group.add(rec);
  } else if (handleType === "push") {
    // no visible handle
  } else {
    const profile = new THREE.Mesh(new THREE.BoxGeometry(8, 90, 10), metalMat);
    profile.position.set(x, 0, 14);
    group.add(profile);
  }
}

export function getPreferredDoorsOpen() {
  return preferredDoorsOpen;
}

export function setPreferredDoorsOpen(open) {
  preferredDoorsOpen = !!open;
}

export function disposeCabinet3d() {
  disposeRuntime();
}
