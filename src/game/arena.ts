import * as THREE from 'three';
import { ARENA_SIZE, HALF_ARENA, TEAM_CSS, TEAM_COLORS } from './config';
import { makeBox } from './collision';
import type { Collider, Team, Vec3 } from './types';

type MaterialKey =
  | 'outer'
  | 'wall'
  | 'cover'
  | 'crate'
  | 'crateAlt'
  | 'containerBlue'
  | 'containerOrange'
  | 'containerSlate';

type BoxKind = 'outer' | 'wall' | 'cover' | 'crate' | 'container';

interface BoxDefinition {
  name: string;
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  material: MaterialKey;
  kind: BoxKind;
  edges?: boolean;
}

export interface SpawnPoint {
  x: number;
  z: number;
  yaw: number;
}

export interface ArenaData {
  colliders: Collider[];
  spawns: Record<Team, SpawnPoint[]>;
  patrolPoints: Vec3[];
  siteA: { minX: number; maxX: number; minZ: number; maxZ: number };
}

export const SITE_A = { minX: 8, maxX: 21, minZ: -19, maxZ: -8 };

const BOXES: BoxDefinition[] = [
  // Perimeter
  { name: 'wall-north', x: 0, z: -29.5, w: 60, d: 1, h: 4.5, material: 'outer', kind: 'outer' },
  { name: 'wall-south', x: 0, z: 29.5, w: 60, d: 1, h: 4.5, material: 'outer', kind: 'outer' },
  { name: 'wall-west', x: -29.5, z: 0, w: 1, d: 60, h: 4.5, material: 'outer', kind: 'outer' },
  { name: 'wall-east', x: 29.5, z: 0, w: 1, d: 60, h: 4.5, material: 'outer', kind: 'outer' },

  // CT spawn barrier and training wall
  { name: 'ct-barrier-left', x: -10.5, z: 21, w: 11, d: 1, h: 2.2, material: 'wall', kind: 'wall' },
  { name: 'ct-barrier-right', x: 10.5, z: 21, w: 11, d: 1, h: 2.2, material: 'wall', kind: 'wall' },

  // Main lane
  { name: 'main-trailer', x: -2, z: -6, w: 3, d: 7, h: 2.8, material: 'containerSlate', kind: 'container', edges: true },
  { name: 't-cover-low', x: 0, z: -17, w: 3.5, d: 0.8, h: 1.4, material: 'cover', kind: 'cover' },
  { name: 'main-crate-a', x: 2.5, z: 1.5, w: 2.4, d: 2.4, h: 2.0, material: 'crate', kind: 'crate', edges: true },
  { name: 'main-crate-b', x: -5, z: 4, w: 2, d: 2, h: 1.25, material: 'crateAlt', kind: 'crate', edges: true },
  { name: 'main-wall-low', x: 0, z: 9.5, w: 4, d: 0.9, h: 1.4, material: 'cover', kind: 'cover' },
  { name: 'main-crate-west', x: -7.5, z: 11.5, w: 2.2, d: 2.2, h: 1.8, material: 'crate', kind: 'crate', edges: true },
  { name: 'main-crate-east', x: 3, z: 15, w: 2.5, d: 2.5, h: 1.6, material: 'crateAlt', kind: 'crate', edges: true },
  { name: 'ct-crate', x: 6.5, z: 17.5, w: 2.2, d: 2.2, h: 1.8, material: 'crate', kind: 'crate', edges: true },

  // T spawn cover
  { name: 't-crate-west', x: -8.5, z: -20.5, w: 3, d: 2, h: 1.6, material: 'crateAlt', kind: 'crate', edges: true },
  { name: 't-crate-east', x: 8.5, z: -20.5, w: 3, d: 2, h: 1.6, material: 'crate', kind: 'crate', edges: true },

  // Bombsite A
  { name: 'site-west-wall', x: 8, z: -17.5, w: 1, d: 7, h: 3.4, material: 'wall', kind: 'wall' },
  { name: 'site-crate-low', x: 11, z: -15, w: 2, d: 2, h: 1.4, material: 'crate', kind: 'crate', edges: true },
  { name: 'site-crate-tall', x: 16.8, z: -16.8, w: 2.2, d: 2.2, h: 2.2, material: 'crateAlt', kind: 'crate', edges: true },
  { name: 'site-wall-low', x: 14, z: -9.5, w: 5, d: 0.8, h: 1.35, material: 'cover', kind: 'cover' },
  { name: 'site-container-east', x: 23.5, z: -14, w: 5, d: 10, h: 3.2, material: 'containerBlue', kind: 'container', edges: true },

  // East flank lane
  { name: 'flank-container', x: 17.5, z: 3, w: 5, d: 10, h: 3.2, material: 'containerOrange', kind: 'container', edges: true },
  { name: 'flank-divider', x: 8.5, z: 8.5, w: 1, d: 7, h: 3.2, material: 'wall', kind: 'wall' },
  { name: 'flank-crate', x: 12.5, z: 3.5, w: 2.2, d: 2.2, h: 2.0, material: 'crateAlt', kind: 'crate', edges: true },
  { name: 'flank-wall-low', x: 24.5, z: -2.5, w: 3, d: 1, h: 1.4, material: 'cover', kind: 'cover' },
  { name: 'flank-crate-east', x: 24, z: 8.5, w: 2.2, d: 2.2, h: 1.7, material: 'crate', kind: 'crate', edges: true },

  // West lane
  { name: 'west-wall-north', x: -13.5, z: -13.5, w: 1, d: 12, h: 3.6, material: 'wall', kind: 'wall' },
  { name: 'west-wall-south', x: -13.5, z: 4.5, w: 1, d: 12, h: 3.6, material: 'wall', kind: 'wall' },
  { name: 'west-container', x: -22.5, z: 6, w: 5, d: 10, h: 3.2, material: 'containerSlate', kind: 'container', edges: true },
  { name: 'west-crate-north', x: -23.5, z: -13.5, w: 2.2, d: 2.2, h: 1.5, material: 'crate', kind: 'crate', edges: true },
  { name: 'west-crate-mid', x: -18.5, z: -5.5, w: 2, d: 2, h: 1.6, material: 'crate', kind: 'crate', edges: true },
  { name: 'west-wall-low', x: -17, z: 13, w: 3, d: 0.8, h: 1.3, material: 'cover', kind: 'cover' },
  { name: 'west-crate-south', x: -22, z: 18, w: 2.5, d: 2.5, h: 1.8, material: 'crateAlt', kind: 'crate', edges: true },
  { name: 'west-crate-ct', x: -25.5, z: 22, w: 2.2, d: 2.2, h: 1.5, material: 'crateAlt', kind: 'crate', edges: true },
];

function createCanvasTexture(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, width: number, height: number) => void,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas context unavailable');
  draw(ctx, width, height);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}

function seededNoise(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function makeConcreteTexture(base: string, seam: string, accent?: string): THREE.CanvasTexture {
  return createCanvasTexture(256, 256, (ctx, w, h) => {
    const noise = seededNoise(base.length * 9173 + 17);
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);

    for (let i = 0; i < 900; i += 1) {
      const x = noise() * w;
      const y = noise() * h;
      const alpha = 0.02 + noise() * 0.055;
      ctx.fillStyle = noise() > 0.5 ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha * 1.6})`;
      ctx.fillRect(x, y, 1 + noise() * 2.4, 1 + noise() * 2.4);
    }

    const gradient = ctx.createLinearGradient(0, 0, 0, h);
    gradient.addColorStop(0, 'rgba(255,255,255,0.06)');
    gradient.addColorStop(0.65, 'rgba(255,255,255,0)');
    gradient.addColorStop(1, 'rgba(0,0,0,0.15)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = seam;
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, w - 4, h - 4);
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(w / 2, 0);
    ctx.lineTo(w / 2, h);
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, 4, 0, Math.PI * 2);
    ctx.fillStyle = seam;
    ctx.fill();

    if (accent) {
      ctx.fillStyle = accent;
      ctx.globalAlpha = 0.28;
      ctx.fillRect(0, h - 22, w, 22);
      ctx.globalAlpha = 1;
    }
  });
}

function makeCrateTexture(base: string, frame: string, isAlt = false): THREE.CanvasTexture {
  return createCanvasTexture(256, 256, (ctx, w, h) => {
    const noise = seededNoise(isAlt ? 4411 : 8819);
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);

    for (let i = 0; i < 14; i += 1) {
      const y = noise() * h;
      ctx.fillStyle = `rgba(0,0,0,${0.04 + noise() * 0.06})`;
      ctx.fillRect(0, y, w, 2 + noise() * 5);
    }
    for (let i = 0; i < 400; i += 1) {
      ctx.fillStyle = noise() > 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.05)';
      ctx.fillRect(noise() * w, noise() * h, 1 + noise() * 5, 1 + noise() * 2);
    }

    ctx.strokeStyle = frame;
    ctx.lineWidth = 16;
    ctx.strokeRect(10, 10, w - 20, h - 20);
    ctx.lineWidth = 11;
    ctx.beginPath();
    ctx.moveTo(20, 20);
    ctx.lineTo(w - 20, h - 20);
    ctx.moveTo(w - 20, 20);
    ctx.lineTo(20, h - 20);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 3;
    ctx.strokeRect(25, 25, w - 50, h - 50);
  });
}

function makeContainerTexture(base: string, shade: string, rail: string): THREE.CanvasTexture {
  return createCanvasTexture(256, 256, (ctx, w, h) => {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);
    const ribs = 14;
    const ribWidth = w / ribs;
    for (let i = 0; i < ribs; i += 1) {
      const x = i * ribWidth;
      const gradient = ctx.createLinearGradient(x, 0, x + ribWidth, 0);
      gradient.addColorStop(0, shade);
      gradient.addColorStop(0.32, base);
      gradient.addColorStop(0.68, base);
      gradient.addColorStop(1, shade);
      ctx.fillStyle = gradient;
      ctx.fillRect(x, 14, ribWidth, h - 28);
    }
    ctx.fillStyle = rail;
    ctx.fillRect(0, 0, w, 16);
    ctx.fillRect(0, h - 16, w, 16);
    ctx.fillRect(0, 0, 10, h);
    ctx.fillRect(w - 10, 0, 10, h);

    const noise = seededNoise(base.length * 239 + 3);
    for (let i = 0; i < 180; i += 1) {
      ctx.fillStyle = noise() > 0.45 ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.025)';
      ctx.fillRect(noise() * w, 16 + noise() * (h - 32), 2 + noise() * 5, 3 + noise() * 12);
    }

    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(0, h - 38, w, 22);
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.font = '700 15px monospace';
    ctx.fillText('DF // DOCK 04', 20, h - 22);
  });
}

function makeFloorTexture(): THREE.CanvasTexture {
  const texture = createCanvasTexture(512, 512, (ctx, w, h) => {
    const noise = seededNoise(20261);
    ctx.fillStyle = '#26333c';
    ctx.fillRect(0, 0, w, h);

    for (let i = 0; i < 2400; i += 1) {
      const alpha = 0.018 + noise() * 0.05;
      ctx.fillStyle = noise() > 0.52 ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha * 1.8})`;
      ctx.fillRect(noise() * w, noise() * h, 1 + noise() * 3, 1 + noise() * 3);
    }

    ctx.strokeStyle = 'rgba(7,12,16,0.58)';
    ctx.lineWidth = 5;
    ctx.strokeRect(1, 1, w - 2, h - 2);
    ctx.beginPath();
    ctx.moveTo(w / 2, 0);
    ctx.lineTo(w / 2, h);
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(170,194,208,0.07)';
    ctx.lineWidth = 2;
    ctx.strokeRect(6, 6, w - 12, h - 12);
    ctx.beginPath();
    ctx.moveTo(w / 2 + 3, 0);
    ctx.lineTo(w / 2 + 3, h);
    ctx.moveTo(0, h / 2 + 3);
    ctx.lineTo(w, h / 2 + 3);
    ctx.stroke();

    ctx.fillStyle = 'rgba(210,224,232,0.18)';
    for (const x of [12, w / 2 + 12]) {
      for (const y of [12, h / 2 + 12]) {
        ctx.beginPath();
        ctx.arc(x, y, 2.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  });
  texture.repeat.set(15, 15);
  return texture;
}

function makeSiteDecalTexture(): THREE.CanvasTexture {
  const texture = createCanvasTexture(640, 512, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(20, 24, 27, 0.32)';
    ctx.fillRect(24, 24, w - 48, h - 48);

    ctx.strokeStyle = 'rgba(255, 191, 71, 0.86)';
    ctx.lineWidth = 12;
    ctx.strokeRect(26, 26, w - 52, h - 52);
    ctx.strokeStyle = 'rgba(255, 191, 71, 0.3)';
    ctx.lineWidth = 4;
    ctx.strokeRect(52, 52, w - 104, h - 104);

    ctx.fillStyle = 'rgba(255, 191, 71, 0.92)';
    ctx.font = '900 294px Impact, "Arial Black", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('A', w / 2, h / 2 - 14);

    ctx.font = '700 34px "Arial Narrow", Arial, sans-serif';
    ctx.fillStyle = 'rgba(255, 241, 204, 0.9)';
    ctx.fillText('B O M B S I T E   A', w / 2, h - 82);

    ctx.fillStyle = 'rgba(255, 191, 71, 0.65)';
    for (const [x, y] of [
      [26, 26],
      [w - 26, 26],
      [26, h - 26],
      [w - 26, h - 26],
    ]) {
      ctx.fillRect(x - 15, y - 15, 30, 30);
    }
  });
  return texture;
}

function makeSpawnDecalTexture(label: string, color: string): THREE.CanvasTexture {
  return createCanvasTexture(768, 384, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(10, 15, 20, 0.28)';
    ctx.fillRect(16, 16, w - 32, h - 32);
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.86;
    ctx.lineWidth = 8;
    ctx.strokeRect(20, 20, w - 40, h - 40);
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = 3;
    ctx.strokeRect(42, 42, w - 84, h - 84);
    ctx.globalAlpha = 1;

    ctx.fillStyle = color;
    ctx.font = '900 90px Impact, "Arial Black", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, w / 2, h / 2 - 8);
    ctx.font = '700 26px monospace';
    ctx.fillStyle = 'rgba(235, 244, 249, 0.78)';
    ctx.fillText('D O C K   //   R E S P A W N', w / 2, h - 84);

    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.72;
    ctx.lineWidth = 9;
    for (let i = 0; i < 3; i += 1) {
      const x = w / 2 - 44 + i * 44;
      ctx.beginPath();
      ctx.moveTo(x - 18, 82);
      ctx.lineTo(x + 8, 102);
      ctx.lineTo(x - 18, 122);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  });
}

function makeLaneDecalTexture(label: string, color: string): THREE.CanvasTexture {
  return createCanvasTexture(640, 256, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.globalAlpha = 0.56;
    ctx.fillStyle = color;
    ctx.font = '900 110px Impact, "Arial Black", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, w / 2, h / 2 - 10);
    ctx.globalAlpha = 0.38;
    ctx.fillRect(w * 0.18, h - 46, w * 0.64, 6);
    ctx.globalAlpha = 0.34;
    ctx.lineWidth = 8;
    ctx.strokeStyle = color;
    const arrowY = 38;
    ctx.beginPath();
    ctx.moveTo(w / 2 - 32, arrowY + 14);
    ctx.lineTo(w / 2, arrowY - 12);
    ctx.lineTo(w / 2 + 32, arrowY + 14);
    ctx.stroke();
    ctx.globalAlpha = 1;
  });
}

function makeGroundPlane(
  texture: THREE.Texture,
  width: number,
  depth: number,
  x: number,
  z: number,
  yaw: number,
  y = 0.016,
  opacity = 1,
): THREE.Mesh {
  const geometry = new THREE.PlaneGeometry(width, depth);
  geometry.rotateX(-Math.PI / 2);
  geometry.rotateY(yaw);
  const material = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    opacity,
    depthWrite: false,
    toneMapped: false,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.renderOrder = 2;
  return mesh;
}

function addDockCrane(root: THREE.Group, x: number, z: number, rotation: number, scale: number): void {
  const group = new THREE.Group();
  const steel = new THREE.MeshStandardMaterial({ color: 0x182732, roughness: 0.85, metalness: 0.25 });
  const accent = new THREE.MeshStandardMaterial({
    color: 0x5a2c1e,
    roughness: 0.7,
    metalness: 0.2,
    emissive: 0x2a0c06,
    emissiveIntensity: 0.25,
  });

  const columnA = new THREE.Mesh(new THREE.BoxGeometry(0.7, 12, 0.7), steel);
  columnA.position.set(-2.5, 6, 0);
  const columnB = new THREE.Mesh(new THREE.BoxGeometry(0.7, 12, 0.7), steel);
  columnB.position.set(2.5, 6, 0);
  const cross = new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.55, 0.55), steel);
  cross.position.set(0, 7.2, 0);
  const boom = new THREE.Mesh(new THREE.BoxGeometry(15, 0.7, 0.8), accent);
  boom.position.set(3.5, 11.7, 0);
  const cab = new THREE.Mesh(new THREE.BoxGeometry(2, 1.8, 2.2), steel);
  cab.position.set(-2, 10.4, 0);
  const counterweight = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.2, 1.4), steel);
  counterweight.position.set(-5.2, 11.4, 0);
  const brace = new THREE.Mesh(new THREE.BoxGeometry(0.45, 5.8, 0.45), steel);
  brace.position.set(-0.4, 9.4, 0);
  brace.rotation.z = -0.62;
  const cable = new THREE.Mesh(new THREE.BoxGeometry(0.09, 5.4, 0.09), steel);
  cable.position.set(8.7, 8.9, 0);
  const beacon = new THREE.Mesh(
    new THREE.BoxGeometry(0.28, 0.28, 0.28),
    new THREE.MeshBasicMaterial({ color: 0xff5b3a, toneMapped: false }),
  );
  beacon.position.set(10.8, 12.15, 0);

  group.add(columnA, columnB, cross, boom, cab, counterweight, brace, cable, beacon);
  group.position.set(x, 0, z);
  group.rotation.y = rotation;
  group.scale.setScalar(scale);
  root.add(group);
}

function buildMaterials(): Record<MaterialKey | 'floor', THREE.Material | THREE.Material[]> {
  const concreteOuter = new THREE.MeshStandardMaterial({
    map: makeConcreteTexture('#4e5b64', '#364149'),
    roughness: 0.93,
    metalness: 0.02,
  });
  const concreteWall = new THREE.MeshStandardMaterial({
    map: makeConcreteTexture('#77838a', '#59656c'),
    roughness: 0.9,
    metalness: 0.02,
  });
  const coverSide = new THREE.MeshStandardMaterial({
    map: makeConcreteTexture('#62717a', '#48565f'),
    roughness: 0.88,
    metalness: 0.04,
  });
  const hazardTexture = createCanvasTexture(256, 64, (ctx, w, h) => {
    ctx.fillStyle = '#b98c2f';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#252c30';
    for (let x = -h; x < w + h; x += 56) {
      ctx.beginPath();
      ctx.moveTo(x, h);
      ctx.lineTo(x + 24, h);
      ctx.lineTo(x + 24 + h, 0);
      ctx.lineTo(x + h, 0);
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalAlpha = 0.25;
    ctx.fillStyle = '#111';
    for (let i = 0; i < 80; i += 1) {
      ctx.fillRect((i * 37) % w, (i * 19) % h, 4, 2);
    }
  });
  hazardTexture.repeat.set(3, 1);
  const coverTop = new THREE.MeshStandardMaterial({
    map: hazardTexture,
    roughness: 0.82,
    metalness: 0.05,
  });

  const crate = new THREE.MeshStandardMaterial({
    map: makeCrateTexture('#826640', '#5c4529'),
    roughness: 0.88,
    metalness: 0.01,
  });
  const crateAlt = new THREE.MeshStandardMaterial({
    map: makeCrateTexture('#626d4d', '#434c33', true),
    roughness: 0.88,
    metalness: 0.02,
  });
  const containerBlue = new THREE.MeshStandardMaterial({
    map: makeContainerTexture('#3e6b7e', '#294c5a', '#1d343e'),
    roughness: 0.64,
    metalness: 0.24,
  });
  const containerOrange = new THREE.MeshStandardMaterial({
    map: makeContainerTexture('#a65d34', '#784020', '#4e2813'),
    roughness: 0.66,
    metalness: 0.22,
  });
  const containerSlate = new THREE.MeshStandardMaterial({
    map: makeContainerTexture('#52606a', '#37434b', '#283138'),
    roughness: 0.68,
    metalness: 0.24,
  });

  const floorTexture = makeFloorTexture();
  const floor = new THREE.MeshStandardMaterial({
    map: floorTexture,
    roughness: 0.9,
    metalness: 0.04,
  });

  return {
    outer: concreteOuter,
    wall: concreteWall,
    cover: [coverSide, coverSide, coverTop, coverSide, coverSide, coverSide],
    crate,
    crateAlt,
    containerBlue,
    containerOrange,
    containerSlate,
    floor,
  };
}

export function createArenaColliders(): Collider[] {
  const colliders: Collider[] = [
    {
      box: makeBox(-HALF_ARENA, -1, -HALF_ARENA, HALF_ARENA, 0, HALF_ARENA),
      kind: 'floor',
      name: 'floor',
    },
  ];

  for (const def of BOXES) {
    colliders.push({
      box: makeBox(
        def.x - def.w / 2,
        0,
        def.z - def.d / 2,
        def.x + def.w / 2,
        def.h,
        def.z + def.d / 2,
      ),
      kind: def.kind === 'crate' || def.kind === 'container' ? 'prop' : 'world',
      name: def.name,
    });
  }

  return colliders;
}

export function buildArena(scene: THREE.Scene): ArenaData {
  const root = new THREE.Group();
  root.name = 'dock-arena';
  scene.add(root);

  scene.fog = new THREE.Fog(0x172530, 46, 104);

  const hemisphere = new THREE.HemisphereLight(0xc7e2ff, 0x2d2b27, 1.2);
  scene.add(hemisphere);

  const sun = new THREE.DirectionalLight(0xffe0b8, 2.55);
  sun.position.set(22, 38, 16);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -44;
  sun.shadow.camera.right = 44;
  sun.shadow.camera.top = 44;
  sun.shadow.camera.bottom = -44;
  sun.shadow.camera.near = 4;
  sun.shadow.camera.far = 96;
  sun.shadow.bias = -0.00035;
  sun.shadow.normalBias = 0.035;
  scene.add(sun);

  const rim = new THREE.DirectionalLight(0x6da2ff, 0.6);
  rim.position.set(-22, 15, -24);
  scene.add(rim);

  const materials = buildMaterials();
  const colliders = createArenaColliders();

  // Dark dock water beyond the arena walls.
  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(240, 240),
    new THREE.MeshStandardMaterial({ color: 0x0c1b25, roughness: 0.36, metalness: 0.25 }),
  );
  water.rotation.x = -Math.PI / 2;
  water.position.y = -0.35;
  water.receiveShadow = false;
  root.add(water);

  // Arena floor.
  const floorGeometry = new THREE.PlaneGeometry(ARENA_SIZE, ARENA_SIZE);
  floorGeometry.rotateX(-Math.PI / 2);
  const floorMesh = new THREE.Mesh(floorGeometry, materials.floor);
  floorMesh.receiveShadow = true;
  floorMesh.position.y = 0;
  root.add(floorMesh);

  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const edgeGeometry = new THREE.EdgesGeometry(unitBox);
  const edgeMaterial = new THREE.LineBasicMaterial({
    color: 0x0b1217,
    transparent: true,
    opacity: 0.38,
    depthWrite: false,
  });

  for (const def of BOXES) {
    const material = materials[def.material];
    const mesh = new THREE.Mesh(unitBox, material);
    mesh.name = def.name;
    mesh.position.set(def.x, def.h / 2, def.z);
    mesh.scale.set(def.w, def.h, def.d);
    mesh.castShadow = def.kind !== 'outer';
    mesh.receiveShadow = true;
    root.add(mesh);

    if (def.edges) {
      const edges = new THREE.LineSegments(edgeGeometry, edgeMaterial);
      edges.position.copy(mesh.position);
      edges.scale.copy(mesh.scale);
      edges.renderOrder = 1;
      root.add(edges);
    }

  }

  // Ground markings keep the greybox readable without external assets.
  const ctDecal = makeSpawnDecalTexture('CT SPAWN', TEAM_CSS.CT);
  const tDecal = makeSpawnDecalTexture('T SPAWN', TEAM_CSS.T);
  const siteDecal = makeSiteDecalTexture();
  root.add(makeGroundPlane(ctDecal, 10, 5, 0, 26.2, 0, 0.018));
  root.add(makeGroundPlane(tDecal, 10, 5, 0, -26.2, Math.PI, 0.018));
  root.add(makeGroundPlane(siteDecal, 13, 10.4, 14.5, -13.5, 0, 0.02));
  root.add(makeGroundPlane(makeLaneDecalTexture('MAIN', '#e8f0f4'), 4.6, 1.8, -0.5, 12.6, 0, 0.018, 0.82));
  root.add(makeGroundPlane(makeLaneDecalTexture('FLANK', '#ffb25c'), 4.6, 1.8, 24.5, 1.2, 0, 0.018, 0.82));
  root.add(makeGroundPlane(makeLaneDecalTexture('WEST', '#a9c2d0'), 4.4, 1.7, -22.5, 15.2, 0, 0.018, 0.74));

  // Team-colored spawn halo strips.
  for (const [team, color] of [
    ['CT', TEAM_COLORS.CT],
    ['T', TEAM_COLORS.T],
  ] as Array<[Team, number]>) {
    const z = team === 'CT' ? 24.2 : -24.2;
    const strip = new THREE.Mesh(
      new THREE.BoxGeometry(5.6, 0.03, 0.16),
      new THREE.MeshBasicMaterial({ color, toneMapped: false }),
    );
    strip.position.set(0, 0.02, z);
    root.add(strip);
  }

  // Distant silhouettes above the perimeter wall.
  addDockCrane(root, -20, -43, 0.32, 1.05);
  addDockCrane(root, 17, -48, -0.24, 1.18);
  const skyline = new THREE.MeshStandardMaterial({ color: 0x172630, roughness: 0.95 });
  for (const [x, z, w, h, d] of [
    [-41, 8, 10, 9, 24],
    [-42, -24, 12, 12, 15],
    [41, -12, 11, 8, 20],
    [42, 20, 14, 10, 14],
  ]) {
    const block = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), skyline);
    block.position.set(x, h / 2 - 0.4, z);
    root.add(block);
  }

  const spawns: Record<Team, SpawnPoint[]> = {
    CT: [
      { x: 0, z: 26.2, yaw: 0 },
      { x: -3.2, z: 25.4, yaw: 0 },
      { x: 3.2, z: 25.4, yaw: 0 },
    ],
    T: [
      { x: 0, z: -26.2, yaw: Math.PI },
      { x: -3.2, z: -25.4, yaw: Math.PI },
      { x: 3.2, z: -25.4, yaw: Math.PI },
    ],
  };

  const patrolPoints: Vec3[] = [
    { x: 0, y: 0, z: 14 },
    { x: -2, y: 0, z: 2 },
    { x: 2, y: 0, z: -11 },
    { x: 14, y: 0, z: -13 },
    { x: 19, y: 0, z: -13 },
    { x: 25, y: 0, z: -7 },
    { x: 27, y: 0, z: 14 },
    { x: 11, y: 0, z: 0 },
    { x: -17, y: 0, z: -12 },
    { x: -21.5, y: 0, z: -4 },
    { x: -17, y: 0, z: 17 },
    { x: -26, y: 0, z: -22 },
  ];

  return {
    colliders,
    spawns,
    patrolPoints,
    siteA: { ...SITE_A },
  };
}
