export type Team = 'CT' | 'T';
export type HitZone = 'head' | 'body';
export type WeaponId = 'rifle' | 'smg' | 'pistol';
export type GameMode = 'bomb' | 'deathmatch';
export type RoundPhase = 'buy' | 'live' | 'roundEnd';
export type BombStatus = 'idle' | 'carried' | 'planted' | 'exploded' | 'defused';
export type RoundWinReason =
  | 'elimination'
  | 'bomb-exploded'
  | 'bomb-defused'
  | 'time-expired';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface AABB {
  min: Vec3;
  max: Vec3;
}

export type ColliderKind = 'world' | 'floor' | 'prop';

export interface Collider {
  box: AABB;
  kind: ColliderKind;
  name: string;
}

export interface Actor {
  readonly id: string;
  readonly name: string;
  readonly team: Team;
  readonly isPlayer: boolean;
  alive: boolean;
  health: number;
  readonly maxHealth: number;
  armor: number;
  helmet: boolean;
  readonly position: Vec3;
  readonly velocity: Vec3;
  yaw: number;
  getHeight(): number;
  getHalfWidth(): number;
}

export interface RaycastResult {
  t: number;
  point: Vec3;
  normal: Vec3;
}

export interface WorldRaycastHit extends RaycastResult {
  collider: Collider;
}

export interface ActorRaycastHit extends RaycastResult {
  actor: Actor;
  zone: HitZone;
}

export interface MutableVec3 {
  x: number;
  y: number;
  z: number;
}
