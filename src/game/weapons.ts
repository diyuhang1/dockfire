import type { Vec3, WeaponId } from './types';
import { clamp } from './math';

export type FireMode = 'auto' | 'semi';

export interface RecoilStep {
  pitch: number;
  yaw: number;
}

export interface WeaponDefinition {
  id: WeaponId;
  name: string;
  shortName: string;
  slot: 1 | 2;
  mode: FireMode;
  damage: number;
  headMultiplier: number;
  fireRate: number;
  magSize: number;
  reloadTime: number;
  switchTime: number;
  falloffStart: number;
  falloffEnd: number;
  minFalloff: number;
  baseSpreadRad: number;
  moveSpreadRad: number;
  airSpreadRad: number;
  crouchSpreadScale: number;
  recoilPattern: RecoilStep[];
  botSpreadRad: number;
  botBurstMin: number;
  botBurstMax: number;
  botAimInaccuracy: number;
}

export interface WeaponRuntime {
  ammo: number;
}

const RIFLE_RECOIL: RecoilStep[] = [
  { pitch: 0.0055, yaw: 0.0 },
  { pitch: 0.009, yaw: 0.001 },
  { pitch: 0.0105, yaw: -0.001 },
  { pitch: 0.011, yaw: -0.0045 },
  { pitch: 0.0105, yaw: -0.007 },
  { pitch: 0.01, yaw: -0.008 },
  { pitch: 0.0095, yaw: -0.007 },
  { pitch: 0.009, yaw: -0.0045 },
  { pitch: 0.0085, yaw: 0.002 },
  { pitch: 0.008, yaw: 0.0065 },
  { pitch: 0.0075, yaw: 0.01 },
  { pitch: 0.007, yaw: 0.011 },
  { pitch: 0.0068, yaw: 0.009 },
  { pitch: 0.0065, yaw: 0.005 },
  { pitch: 0.0062, yaw: -0.002 },
  { pitch: 0.006, yaw: -0.008 },
  { pitch: 0.0058, yaw: -0.0115 },
  { pitch: 0.0056, yaw: -0.012 },
  { pitch: 0.0054, yaw: -0.009 },
  { pitch: 0.0052, yaw: -0.0045 },
  { pitch: 0.005, yaw: 0.003 },
  { pitch: 0.0048, yaw: 0.009 },
  { pitch: 0.0046, yaw: 0.012 },
  { pitch: 0.0044, yaw: 0.011 },
  { pitch: 0.0042, yaw: 0.0075 },
  { pitch: 0.004, yaw: 0.001 },
  { pitch: 0.0038, yaw: -0.006 },
  { pitch: 0.0036, yaw: -0.01 },
  { pitch: 0.0035, yaw: -0.011 },
  { pitch: 0.0035, yaw: -0.008 },
];

const PISTOL_RECOIL: RecoilStep[] = [
  { pitch: 0.007, yaw: 0.0 },
  { pitch: 0.009, yaw: 0.002 },
  { pitch: 0.01, yaw: -0.003 },
  { pitch: 0.01, yaw: 0.004 },
  { pitch: 0.009, yaw: -0.004 },
  { pitch: 0.008, yaw: 0.005 },
  { pitch: 0.007, yaw: -0.004 },
  { pitch: 0.006, yaw: 0.003 },
  { pitch: 0.006, yaw: -0.002 },
  { pitch: 0.005, yaw: 0.002 },
  { pitch: 0.005, yaw: -0.001 },
  { pitch: 0.004, yaw: 0.0 },
];

const SMG_RECOIL: RecoilStep[] = [
  { pitch: 0.0042, yaw: 0.0 },
  { pitch: 0.0052, yaw: 0.0015 },
  { pitch: 0.0058, yaw: 0.003 },
  { pitch: 0.0062, yaw: 0.002 },
  { pitch: 0.006, yaw: -0.002 },
  { pitch: 0.0056, yaw: -0.005 },
  { pitch: 0.0052, yaw: -0.007 },
  { pitch: 0.0048, yaw: -0.006 },
  { pitch: 0.0045, yaw: -0.003 },
  { pitch: 0.0042, yaw: 0.001 },
  { pitch: 0.004, yaw: 0.0045 },
  { pitch: 0.0038, yaw: 0.0065 },
  { pitch: 0.0036, yaw: 0.006 },
  { pitch: 0.0034, yaw: 0.003 },
  { pitch: 0.0032, yaw: -0.001 },
  { pitch: 0.003, yaw: -0.004 },
];

export const WEAPONS: Record<WeaponId, WeaponDefinition> = {
  rifle: {
    id: 'rifle',
    name: 'R7 CARBINE',
    shortName: 'R7',
    slot: 1,
    mode: 'auto',
    damage: 36,
    headMultiplier: 3.2,
    fireRate: 10,
    magSize: 30,
    reloadTime: 2.35,
    switchTime: 0.34,
    falloffStart: 24,
    falloffEnd: 48,
    minFalloff: 0.88,
    baseSpreadRad: 0.0045,
    moveSpreadRad: 0.045,
    airSpreadRad: 0.115,
    crouchSpreadScale: 0.72,
    recoilPattern: RIFLE_RECOIL,
    botSpreadRad: 0.022,
    botBurstMin: 3,
    botBurstMax: 5,
    botAimInaccuracy: 0.028,
  },
  smg: {
    id: 'smg',
    name: 'VX9 SMG',
    shortName: 'VX9',
    slot: 1,
    mode: 'auto',
    damage: 24,
    headMultiplier: 2.9,
    fireRate: 13.3,
    magSize: 32,
    reloadTime: 1.85,
    switchTime: 0.26,
    falloffStart: 12,
    falloffEnd: 28,
    minFalloff: 0.55,
    baseSpreadRad: 0.0055,
    moveSpreadRad: 0.022,
    airSpreadRad: 0.075,
    crouchSpreadScale: 0.75,
    recoilPattern: SMG_RECOIL,
    botSpreadRad: 0.026,
    botBurstMin: 4,
    botBurstMax: 7,
    botAimInaccuracy: 0.032,
  },
  pistol: {
    id: 'pistol',
    name: 'P9 SIDEARM',
    shortName: 'P9',
    slot: 2,
    mode: 'semi',
    damage: 34,
    headMultiplier: 2.75,
    fireRate: 5.2,
    magSize: 12,
    reloadTime: 1.55,
    switchTime: 0.24,
    falloffStart: 14,
    falloffEnd: 34,
    minFalloff: 0.58,
    baseSpreadRad: 0.004,
    moveSpreadRad: 0.032,
    airSpreadRad: 0.08,
    crouchSpreadScale: 0.8,
    recoilPattern: PISTOL_RECOIL,
    botSpreadRad: 0.028,
    botBurstMin: 1,
    botBurstMax: 2,
    botAimInaccuracy: 0.034,
  },
};

export const WEAPON_ORDER: WeaponId[] = ['rifle', 'smg', 'pistol'];

export function createWeaponRuntime(weapon: WeaponDefinition): WeaponRuntime {
  return { ammo: weapon.magSize };
}

export function computeSpreadRad(
  weapon: WeaponDefinition,
  speedRatio: number,
  grounded: boolean,
  crouchAmount: number,
): number {
  const ratio = clamp(speedRatio, 0, 1.25);
  let spread = weapon.baseSpreadRad + weapon.moveSpreadRad * ratio * ratio;
  spread *= 1 - (1 - weapon.crouchSpreadScale) * clamp(crouchAmount, 0, 1);
  if (!grounded) {
    spread = Math.max(spread, weapon.airSpreadRad);
  }
  return spread;
}

export function getFalloffMultiplier(weapon: WeaponDefinition, distance: number): number {
  if (distance <= weapon.falloffStart) return 1;
  if (distance >= weapon.falloffEnd) return weapon.minFalloff;
  const t = (distance - weapon.falloffStart) / (weapon.falloffEnd - weapon.falloffStart);
  return 1 + (weapon.minFalloff - 1) * t;
}

export function applySpreadToDirection(direction: Vec3, spreadRad: number): Vec3 {
  if (spreadRad <= 0) return direction;

  const worldUp: Vec3 = { x: 0, y: 1, z: 0 };
  let rightX = direction.y * worldUp.z - direction.z * worldUp.y;
  let rightY = direction.z * worldUp.x - direction.x * worldUp.z;
  let rightZ = direction.x * worldUp.y - direction.y * worldUp.x;
  let rightLen = Math.hypot(rightX, rightY, rightZ);
  if (rightLen < 1e-5) {
    rightX = 1;
    rightY = 0;
    rightZ = 0;
    rightLen = 1;
  }
  rightX /= rightLen;
  rightY /= rightLen;
  rightZ /= rightLen;

  const upX = rightY * direction.z - rightZ * direction.y;
  const upY = rightZ * direction.x - rightX * direction.z;
  const upZ = rightX * direction.y - rightY * direction.x;

  const angle = Math.random() * Math.PI * 2;
  const radius = Math.sqrt(Math.random()) * Math.tan(spreadRad);
  const offsetX = (rightX * Math.cos(angle) + upX * Math.sin(angle)) * radius;
  const offsetY = (rightY * Math.cos(angle) + upY * Math.sin(angle)) * radius;
  const offsetZ = (rightZ * Math.cos(angle) + upZ * Math.sin(angle)) * radius;

  const x = direction.x + offsetX;
  const y = direction.y + offsetY;
  const z = direction.z + offsetZ;
  const length = Math.hypot(x, y, z) || 1;
  return { x: x / length, y: y / length, z: z / length };
}
