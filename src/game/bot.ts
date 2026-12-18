import * as THREE from 'three';
import { getBombSiteCenter, isInBombSite, type BombSite } from './bomb';
import {
  BOMB_DEFUSE_RANGE,
  BOT_HALF_WIDTH,
  BOT_HEIGHT,
  MAX_HEALTH,
  RUN_SPEED,
  TEAM_COLORS,
  TEAM_DARK_COLORS,
} from './config';
import { moveAABB, segmentBlocked, type MoveResult } from './collision';
import { angleDelta, clamp, damp, dampAngle, flatDistance, randomInt, randomRange, TAU } from './math';
import type { NavGrid } from './nav';
import type { Actor, BombStatus, Collider, Team, Vec3, WeaponId } from './types';
import { WEAPONS } from './weapons';

export interface BotBombInfo {
  status: BombStatus;
  carrierId: string | null;
  plantedPosition: Vec3 | null;
  timer: number;
}

export interface BotContext {
  colliders: Collider[];
  nav: NavGrid;
  actors: Actor[];
  patrolPoints: Vec3[];
  siteA: BombSite | null;
  bomb: BotBombInfo | null;
  fireShot: (
    shooter: Bot,
    origin: Vec3,
    aimDir: Vec3,
    spreadRad: number,
    weaponId: WeaponId,
  ) => void;
  playFootstep: (position: Vec3, volume: number) => void;
}

export interface BotOptions {
  id: string;
  name: string;
  team: Team;
  accuracy: number;
  reactionTime: number;
  speedScale: number;
}

export interface BotSpawn {
  x: number;
  z: number;
  yaw: number;
}

type BotState = 'patrol' | 'chase' | 'engage' | 'dead';

export class Bot implements Actor {
  readonly id: string;
  readonly name: string;
  readonly isPlayer = false;
  readonly maxHealth = MAX_HEALTH;

  team: Team;
  alive = true;
  health = MAX_HEALTH;
  armor = 0;
  helmet = false;
  wantsPlant = false;
  wantsDefuse = false;
  readonly position: Vec3 = { x: 0, y: 0, z: 0 };
  readonly velocity: Vec3 = { x: 0, y: 0, z: 0 };
  yaw = 0;
  pitch = 0;
  respawnTimer = 0;

  private readonly accuracy: number;
  private readonly reactionTime: number;
  private readonly speedScale: number;
  private readonly weaponId: WeaponId = 'rifle';

  private readonly group = new THREE.Group();
  private readonly legLeft = new THREE.Group();
  private readonly legRight = new THREE.Group();
  private readonly gun = new THREE.Group();
  private readonly muzzleFlash: THREE.Mesh;
  private bombPack: THREE.Mesh | null = null;
  private teamPrimaryMaterial: THREE.MeshStandardMaterial | null = null;
  private teamDarkMaterial: THREE.MeshStandardMaterial | null = null;
  private teamGlowMaterial: THREE.MeshStandardMaterial | null = null;

  private state: BotState = 'patrol';
  private targetId: string | null = null;
  private visibleTarget = false;
  private lastKnown: Vec3 | null = null;
  private alertTimer = 0;
  private reactionTimer = 0;
  private perceptionTimer = 0;
  private aimOffsetX = 0;
  private aimOffsetY = 0;
  private aimOffsetZ = 0;
  private aimOffsetTimer = 0;

  private path: Vec3[] = [];
  private pathIndex = 0;
  private destination: Vec3 | null = null;
  private repathTimer = 0;
  private patrolWait = 0;
  private stuckTimer = 0;

  private ammo = WEAPONS.rifle.magSize;
  private reloadTimer = 0;
  private burstRemaining = 0;
  private burstPause = 0;
  private shotTimer = 0;
  private strafeDir = 1;
  private strafeTimer = 0;
  private muzzleFlashTimer = 0;
  private walkCycle = 0;
  private stepDistance = 0;
  private clock = 0;
  private readonly scanPhase: number;

  private readonly moveResult: MoveResult = { grounded: false, hitX: false, hitZ: false, hitCeiling: false };
  private readonly tmpEye: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly tmpMuzzle: Vec3 = { x: 0, y: 0, z: 0 };

  constructor(options: BotOptions, spawn: BotSpawn) {
    this.id = options.id;
    this.name = options.name;
    this.team = options.team;
    this.accuracy = options.accuracy;
    this.reactionTime = options.reactionTime;
    this.speedScale = options.speedScale;
    this.scanPhase = Math.random() * TAU;

    const flashMaterial = new THREE.MeshBasicMaterial({
      color: 0xffcf70,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.muzzleFlash = new THREE.Mesh(new THREE.OctahedronGeometry(0.085, 0), flashMaterial);
    this.muzzleFlash.visible = false;

    this.buildModel();
    this.respawn(spawn);
  }

  getHeight(): number {
    return BOT_HEIGHT;
  }

  getHalfWidth(): number {
    return BOT_HALF_WIDTH;
  }

  addToScene(scene: THREE.Scene): void {
    scene.add(this.group);
  }

  private makePart(
    parent: THREE.Object3D,
    width: number,
    height: number,
    depth: number,
    x: number,
    y: number,
    z: number,
    material: THREE.Material,
    castShadow = true,
  ): THREE.Mesh {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
    mesh.position.set(x, y, z);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = false;
    parent.add(mesh);
    return mesh;
  }

  private buildModel(): void {
    const primary = new THREE.MeshStandardMaterial({
      color: TEAM_COLORS[this.team],
      roughness: 0.64,
      metalness: 0.08,
    });
    const dark = new THREE.MeshStandardMaterial({
      color: TEAM_DARK_COLORS[this.team],
      roughness: 0.78,
      metalness: 0.12,
    });
    const vest = new THREE.MeshStandardMaterial({ color: 0x1e272d, roughness: 0.88, metalness: 0.06 });
    const skin = new THREE.MeshStandardMaterial({ color: 0xc39a76, roughness: 0.9, metalness: 0 });
    const gunmetal = new THREE.MeshStandardMaterial({ color: 0x1d2429, roughness: 0.4, metalness: 0.62 });
    const gunmetalMid = new THREE.MeshStandardMaterial({ color: 0x3a454c, roughness: 0.5, metalness: 0.5 });
    const glow = new THREE.MeshStandardMaterial({
      color: TEAM_COLORS[this.team],
      emissive: TEAM_COLORS[this.team],
      emissiveIntensity: 0.38,
      roughness: 0.48,
      metalness: 0.08,
    });
    this.teamPrimaryMaterial = primary;
    this.teamDarkMaterial = dark;
    this.teamGlowMaterial = glow;

    // Legs with pivots at the hips so the low-poly walk reads clearly.
    this.legLeft.position.set(-0.17, 0.8, 0);
    this.legRight.position.set(0.17, 0.8, 0);
    this.makePart(this.legLeft, 0.17, 0.74, 0.22, 0, -0.39, 0, vest);
    this.makePart(this.legLeft, 0.19, 0.16, 0.3, 0, -0.72, -0.04, dark);
    this.makePart(this.legLeft, 0.185, 0.1, 0.225, 0, -0.2, 0, primary);
    this.makePart(this.legRight, 0.17, 0.74, 0.22, 0, -0.39, 0, vest);
    this.makePart(this.legRight, 0.19, 0.16, 0.3, 0, -0.72, -0.04, dark);
    this.makePart(this.legRight, 0.185, 0.1, 0.225, 0, -0.2, 0, primary);
    this.group.add(this.legLeft, this.legRight);

    this.makePart(this.group, 0.54, 0.58, 0.3, 0, 1.1, 0, primary);
    this.makePart(this.group, 0.42, 0.36, 0.335, 0, 1.1, 0, vest);
    this.makePart(this.group, 0.2, 0.055, 0.345, 0, 1.23, 0, glow);
    this.makePart(this.group, 0.16, 0.18, 0.27, -0.35, 1.31, 0, dark);
    this.makePart(this.group, 0.16, 0.18, 0.27, 0.35, 1.31, 0, dark);

    const armLeft = this.makePart(this.group, 0.13, 0.46, 0.16, -0.365, 1.04, -0.06, dark);
    armLeft.rotation.x = -0.44;
    const armRight = this.makePart(this.group, 0.13, 0.46, 0.16, 0.365, 1.04, -0.06, dark);
    armRight.rotation.x = -0.52;

    this.makePart(this.group, 0.15, 0.1, 0.15, 0, 1.44, 0, vest);
    this.makePart(this.group, 0.3, 0.3, 0.3, 0, 1.6, 0, skin);
    this.makePart(this.group, 0.345, 0.135, 0.345, 0, 1.75, 0, dark);
    this.makePart(this.group, 0.36, 0.05, 0.36, 0, 1.705, 0, glow);

    this.gun.position.set(0.24, 1.2, -0.14);
    this.makePart(this.gun, 0.08, 0.11, 0.48, 0, 0, -0.12, gunmetal);
    this.makePart(this.gun, 0.04, 0.04, 0.34, 0, 0.025, -0.5, gunmetal);
    this.makePart(this.gun, 0.075, 0.12, 0.22, 0, -0.008, 0.18, gunmetalMid);
    this.makePart(this.gun, 0.055, 0.17, 0.09, 0, -0.115, -0.03, gunmetal);
    this.makePart(this.gun, 0.026, 0.05, 0.07, 0, 0.065, -0.22, gunmetalMid);
    this.muzzleFlash.position.set(0, 0.025, -0.71);
    this.gun.add(this.muzzleFlash);
    this.group.add(this.gun);

    const bombMaterial = new THREE.MeshStandardMaterial({
      color: 0xffb347,
      emissive: 0x6b3600,
      emissiveIntensity: 0.55,
      roughness: 0.55,
      metalness: 0.18,
    });
    this.bombPack = this.makePart(this.group, 0.3, 0.28, 0.14, 0, 1.17, 0.24, bombMaterial);
    this.bombPack.visible = false;

    this.group.name = `bot-${this.id}`;
  }

  setTeam(team: Team): void {
    if (this.team === team) return;
    this.team = team;
    this.teamPrimaryMaterial?.color.setHex(TEAM_COLORS[team]);
    this.teamDarkMaterial?.color.setHex(TEAM_DARK_COLORS[team]);
    if (this.teamGlowMaterial) {
      this.teamGlowMaterial.color.setHex(TEAM_COLORS[team]);
      this.teamGlowMaterial.emissive.setHex(TEAM_COLORS[team]);
    }
  }

  setBombCarrier(active: boolean): void {
    if (this.bombPack) this.bombPack.visible = active;
  }

  respawn(spawn: BotSpawn): void {
    this.position.x = spawn.x;
    this.position.y = 0;
    this.position.z = spawn.z;
    this.velocity.x = 0;
    this.velocity.y = 0;
    this.velocity.z = 0;
    this.yaw = spawn.yaw;
    this.pitch = 0;
    this.alive = true;
    this.health = MAX_HEALTH;
    this.armor = 0;
    this.helmet = false;
    this.respawnTimer = 0;
    this.state = 'patrol';
    this.targetId = null;
    this.visibleTarget = false;
    this.lastKnown = null;
    this.alertTimer = 0;
    this.reactionTimer = 0;
    this.perceptionTimer = Math.random() * 0.08;
    this.aimOffsetTimer = 0;
    this.path = [];
    this.pathIndex = 0;
    this.destination = null;
    this.repathTimer = 0;
    this.patrolWait = randomRange(0.4, 1.4);
    this.stuckTimer = 0;
    this.ammo = WEAPONS.rifle.magSize;
    this.reloadTimer = 0;
    this.burstRemaining = 0;
    this.burstPause = 0;
    this.shotTimer = 0;
    this.strafeDir = Math.random() > 0.5 ? 1 : -1;
    this.strafeTimer = randomRange(0.8, 1.6);
    this.muzzleFlashTimer = 0;
    this.muzzleFlash.visible = false;
    this.walkCycle = 0;
    this.stepDistance = 0;
    this.clock = 0;
    this.wantsPlant = false;
    this.wantsDefuse = false;
    this.setBombCarrier(false);
    this.group.visible = true;
    this.group.position.set(this.position.x, 0, this.position.z);
    this.group.rotation.y = this.yaw;
    this.gun.rotation.x = 0;
    this.legLeft.rotation.x = 0;
    this.legRight.rotation.x = 0;
  }

  kill(): void {
    this.alive = false;
    this.state = 'dead';
    this.velocity.x = 0;
    this.velocity.y = 0;
    this.velocity.z = 0;
    this.targetId = null;
    this.visibleTarget = false;
    this.lastKnown = null;
    this.wantsPlant = false;
    this.wantsDefuse = false;
    this.setBombCarrier(false);
    this.path = [];
    this.destination = null;
    this.muzzleFlashTimer = 0;
    this.muzzleFlash.visible = false;
    this.group.visible = false;
  }

  onDamaged(attacker: Actor): void {
    if (!this.alive || attacker.team === this.team || !attacker.alive) return;
    this.lastKnown = { x: attacker.position.x, y: 0, z: attacker.position.z };
    this.alertTimer = Math.max(this.alertTimer, 4.2);
    if (this.targetId !== attacker.id) {
      this.targetId = attacker.id;
      this.visibleTarget = false;
      this.reactionTimer = Math.min(this.reactionTimer, 0.16);
      this.burstRemaining = 0;
      this.repathTimer = 0;
    }
    this.state = 'chase';
  }

  hearNoise(position: Vec3, sourceTeam: Team): void {
    if (!this.alive || sourceTeam === this.team) return;
    if (this.targetId && this.visibleTarget) return;
    this.lastKnown = {
      x: clamp(position.x + randomRange(-2.4, 2.4), -28, 28),
      y: 0,
      z: clamp(position.z + randomRange(-2.4, 2.4), -28, 28),
    };
    this.alertTimer = Math.max(this.alertTimer, 3.4);
    this.repathTimer = 0;
    if (this.state !== 'engage') this.state = 'chase';
  }

  private getEyePosition(out: Vec3): Vec3 {
    out.x = this.position.x;
    out.y = this.position.y + 1.58;
    out.z = this.position.z;
    return out;
  }

  private getMuzzlePosition(out: Vec3): Vec3 {
    const sinYaw = Math.sin(this.yaw);
    const cosYaw = Math.cos(this.yaw);
    const rightX = cosYaw;
    const rightZ = -sinYaw;
    const forwardX = -sinYaw;
    const forwardZ = -cosYaw;
    out.x = this.position.x + rightX * 0.24 + forwardX * 0.78;
    out.y = this.position.y + 1.2 + Math.sin(this.pitch) * 0.78;
    out.z = this.position.z + rightZ * 0.24 + forwardZ * 0.78;
    return out;
  }

  private updateAimOffsets(): void {
    this.aimOffsetX = randomRange(-0.17, 0.17);
    this.aimOffsetY = randomRange(-0.13, 0.18);
    this.aimOffsetZ = randomRange(-0.17, 0.17);
    this.aimOffsetTimer = randomRange(0.68, 1.2);
  }

  private perceive(ctx: BotContext): void {
    const eye = this.getEyePosition(this.tmpEye);
    const forwardX = -Math.sin(this.yaw);
    const forwardZ = -Math.cos(this.yaw);
    let best: Actor | null = null;
    let bestScore = Infinity;

    for (let i = 0; i < ctx.actors.length; i += 1) {
      const actor = ctx.actors[i];
      if (!actor.alive || actor === this || actor.team === this.team) continue;
      const dx = actor.position.x - this.position.x;
      const dz = actor.position.z - this.position.z;
      const distance = Math.hypot(dx, dz);
      if (distance > 42) continue;

      const isCurrent = actor.id === this.targetId;
      if (!isCurrent && this.alertTimer <= 0 && distance > 7) {
        const dot = distance > 0.01 ? (dx * forwardX + dz * forwardZ) / distance : 1;
        if (dot < 0.12) continue;
      }

      const chest: Vec3 = {
        x: actor.position.x,
        y: actor.position.y + actor.getHeight() * 0.64,
        z: actor.position.z,
      };
      let visible = !segmentBlocked(eye, chest, ctx.colliders, 0.02);
      if (!visible) {
        const head: Vec3 = {
          x: actor.position.x,
          y: actor.position.y + actor.getHeight() - 0.2,
          z: actor.position.z,
        };
        visible = !segmentBlocked(eye, head, ctx.colliders, 0.02);
      }
      if (!visible) continue;

      const score = distance - (isCurrent ? 8 : 0);
      if (score < bestScore) {
        bestScore = score;
        best = actor;
      }
    }

    if (!best) {
      this.visibleTarget = false;
      return;
    }

    const isNewTarget = best.id !== this.targetId;
    this.targetId = best.id;
    this.visibleTarget = true;
    this.lastKnown = { x: best.position.x, y: 0, z: best.position.z };
    this.alertTimer = 5;
    this.state = 'engage';

    if (isNewTarget) {
      this.reactionTimer = this.reactionTime * randomRange(0.85, 1.15);
      this.burstRemaining = 0;
      this.burstPause = randomRange(0.06, 0.22);
      this.path = [];
      this.destination = null;
      this.repathTimer = 0;
      this.updateAimOffsets();
    }
  }

  private setDestination(goal: Vec3, ctx: BotContext): void {
    const clamped: Vec3 = {
      x: clamp(goal.x, -28, 28),
      y: 0,
      z: clamp(goal.z, -28, 28),
    };
    this.destination = clamped;
    const found = ctx.nav.findPath(this.position, clamped);
    if (found.length > 0) {
      this.path = found;
    } else if (
      !segmentBlocked(
        { x: this.position.x, y: 0.9, z: this.position.z },
        { x: clamped.x, y: 0.9, z: clamped.z },
        ctx.colliders,
        0.28,
      )
    ) {
      this.path = [{ ...clamped }];
    } else {
      this.path = [];
    }
    this.pathIndex = 0;
  }

  private moveBot(
    dt: number,
    dirX: number,
    dirZ: number,
    speed: number,
    ctx: BotContext,
  ): boolean {
    const length = Math.hypot(dirX, dirZ);
    if (length < 1e-5) {
      this.velocity.x = 0;
      this.velocity.z = 0;
      return false;
    }
    const nx = dirX / length;
    const nz = dirZ / length;
    this.velocity.x = nx * speed;
    this.velocity.z = nz * speed;
    moveAABB(
      this.position,
      BOT_HALF_WIDTH,
      BOT_HEIGHT,
      { x: this.velocity.x * dt, y: 0, z: this.velocity.z * dt },
      ctx.colliders,
      this.moveResult,
    );
    const collided = this.moveResult.hitX || this.moveResult.hitZ;
    if (this.moveResult.hitX) this.velocity.x = 0;
    if (this.moveResult.hitZ) this.velocity.z = 0;
    this.position.y = 0;
    return collided;
  }

  private followPath(dt: number, speed: number, ctx: BotContext, faceMovement: boolean): boolean {
    if (!this.destination) return true;

    while (this.pathIndex < this.path.length) {
      const waypoint = this.path[this.pathIndex];
      if (flatDistance(this.position, waypoint) <= 0.62) {
        this.pathIndex += 1;
        continue;
      }
      break;
    }

    if (this.pathIndex >= this.path.length) {
      this.destination = null;
      this.path = [];
      this.pathIndex = 0;
      this.velocity.x = 0;
      this.velocity.z = 0;
      return true;
    }

    const waypoint = this.path[this.pathIndex];
    const dx = waypoint.x - this.position.x;
    const dz = waypoint.z - this.position.z;
    const collided = this.moveBot(dt, dx, dz, speed, ctx);
    if (collided) {
      this.stuckTimer += dt;
      if (this.stuckTimer > 0.42 && this.destination) {
        const goal = { ...this.destination };
        this.stuckTimer = 0;
        this.setDestination(goal, ctx);
      }
    } else {
      this.stuckTimer = Math.max(0, this.stuckTimer - dt * 0.6);
    }

    if (faceMovement && (Math.abs(dx) + Math.abs(dz) > 0.01)) {
      const desiredYaw = Math.atan2(-dx, -dz);
      this.yaw = dampAngle(this.yaw, desiredYaw, 6.5, dt);
    }
    return false;
  }

  private pickPatrolGoal(ctx: BotContext): Vec3 {
    if (ctx.bomb && ctx.siteA && ctx.bomb.status === 'carried' && this.team === 'CT') {
      return this.getSiteDefenseGoal(ctx.siteA);
    }

    let goal: Vec3 = ctx.nav.randomNode();
    for (let attempt = 0; attempt < 4; attempt += 1) {
      if (ctx.patrolPoints.length > 0 && Math.random() < 0.72) {
        const candidate = ctx.patrolPoints[randomInt(0, ctx.patrolPoints.length - 1)];
        goal = { x: candidate.x, y: 0, z: candidate.z };
      } else {
        goal = ctx.nav.randomNode();
      }
      if (flatDistance(goal, this.position) > 5.5) break;
    }
    return goal;
  }

  private updatePatrol(dt: number, ctx: BotContext): void {
    const defendingSite = Boolean(
      ctx.bomb && ctx.siteA && ctx.bomb.status === 'carried' && this.team === 'CT',
    );
    if (this.patrolWait > 0) {
      this.patrolWait -= dt;
      this.velocity.x = 0;
      this.velocity.z = 0;
      this.yaw += Math.sin(this.clock * 0.9 + this.scanPhase) * dt * 0.85;
      return;
    }

    if (!this.destination) {
      this.setDestination(this.pickPatrolGoal(ctx), ctx);
    }

    const arrived = this.followPath(dt, 3.0 * this.speedScale, ctx, true);
    if (arrived) {
      this.patrolWait = defendingSite ? randomRange(1.2, 2.6) : randomRange(0.55, 1.7);
      this.velocity.x = 0;
      this.velocity.z = 0;
    }
  }

  private updateChase(dt: number, ctx: BotContext): void {
    if (!this.lastKnown) return;
    if (flatDistance(this.position, this.lastKnown) < 1.7) {
      this.velocity.x = 0;
      this.velocity.z = 0;
      this.destination = null;
      this.path = [];
      this.alertTimer = Math.min(this.alertTimer, 0.65);
      this.yaw += Math.sin(this.clock * 1.5 + this.scanPhase) * dt * 1.2;
      return;
    }

    this.repathTimer -= dt;
    if (!this.destination || this.repathTimer <= 0) {
      this.setDestination(this.lastKnown, ctx);
      this.repathTimer = 0.85;
    }
    this.followPath(dt, 4.05 * this.speedScale, ctx, true);
  }

  private getSiteDefenseGoal(site: BombSite): Vec3 {
    const center = getBombSiteCenter(site);
    const offsets = [
      { x: -1.6, z: 1.6 },
      { x: 3.4, z: 1.6 },
      { x: 0, z: 0 },
      { x: -2.2, z: -3.0 },
    ];
    const seed = this.id.charCodeAt(this.id.length - 1) + this.id.length * 3;
    const offset = offsets[seed % offsets.length];
    return {
      x: clamp(center.x + offset.x, site.minX + 0.9, site.maxX - 0.9),
      y: 0,
      z: clamp(center.z + offset.z, site.minZ + 0.9, site.maxZ - 0.9),
    };
  }

  private getEscortGoal(site: BombSite): Vec3 {
    const center = getBombSiteCenter(site);
    const offset = this.id.endsWith('1') ? { x: -3.2, z: 2.8 } : { x: 4.4, z: 2.8 };
    return {
      x: clamp(center.x + offset.x, site.minX + 0.9, site.maxX - 0.9),
      y: 0,
      z: clamp(center.z + offset.z, site.minZ + 0.9, site.maxZ - 0.9),
    };
  }

  private hasNearbyEnemy(ctx: BotContext, radius: number): boolean {
    for (let i = 0; i < ctx.actors.length; i += 1) {
      const actor = ctx.actors[i];
      if (!actor.alive || actor === this || actor.team === this.team) continue;
      if (flatDistance(actor.position, this.position) <= radius) return true;
    }
    return false;
  }

  private nearestEnemy(ctx: BotContext, radius: number): Actor | null {
    let nearest: Actor | null = null;
    let nearestDistance = radius;
    for (let i = 0; i < ctx.actors.length; i += 1) {
      const actor = ctx.actors[i];
      if (!actor.alive || actor === this || actor.team === this.team) continue;
      const distance = flatDistance(actor.position, this.position);
      if (distance <= nearestDistance) {
        nearest = actor;
        nearestDistance = distance;
      }
    }
    return nearest;
  }

  private stopAndScan(dt: number): void {
    this.velocity.x = 0;
    this.velocity.z = 0;
    this.yaw += Math.sin(this.clock * 1.1 + this.scanPhase) * dt * 0.9;
    this.pitch = damp(this.pitch, 0, 6, dt);
  }

  private moveToObjective(dt: number, goal: Vec3, speed: number, ctx: BotContext): void {
    this.repathTimer = Math.max(0, this.repathTimer - dt);
    if (!this.destination || flatDistance(this.destination, goal) > 1.4 || this.repathTimer <= 0) {
      this.setDestination(goal, ctx);
      this.repathTimer = 0.85;
    }
    this.followPath(dt, speed, ctx, true);
  }

  private updateBombObjective(dt: number, ctx: BotContext): boolean {
    const bomb = ctx.bomb;
    const site = ctx.siteA;
    if (!bomb || !site) return false;
    if (bomb.status !== 'carried' && bomb.status !== 'planted') return false;

    if (bomb.status === 'planted') {
      const planted = bomb.plantedPosition;
      if (!planted) return false;

      if (this.team === 'CT') {
        if (this.alertTimer > 0) return false;
        this.state = 'patrol';
        const distance = flatDistance(this.position, planted);
        if (distance <= BOMB_DEFUSE_RANGE) {
          this.velocity.x = 0;
          this.velocity.z = 0;
          this.destination = null;
          this.path = [];
          const enemy = this.nearestEnemy(ctx, 9);
          if (!enemy || !this.hasNearbyEnemy(ctx, 5.5)) {
            this.wantsDefuse = true;
            const desiredYaw = Math.atan2(
              -(planted.x - this.position.x),
              -(planted.z - this.position.z),
            );
            this.yaw = dampAngle(this.yaw, desiredYaw, 8, dt);
          } else {
            const desiredYaw = Math.atan2(
              -(enemy.position.x - this.position.x),
              -(enemy.position.z - this.position.z),
            );
            this.yaw = dampAngle(this.yaw, desiredYaw, 8, dt);
          }
          this.pitch = damp(this.pitch, 0.03, 6, dt);
          return true;
        }
        this.moveToObjective(dt, planted, 4.35 * this.speedScale, ctx);
        return true;
      }

      if (this.alertTimer > 0) return false;
      this.state = 'patrol';
      if (flatDistance(this.position, planted) > 8.5) {
        this.moveToObjective(dt, this.getSiteDefenseGoal(site), 3.65 * this.speedScale, ctx);
      } else {
        this.stopAndScan(dt);
      }
      return true;
    }

    if (this.team !== 'T') return false;
    if (this.alertTimer > 0) return false;
    this.state = 'patrol';

    if (bomb.carrierId === this.id) {
      if (isInBombSite(this.position, site)) {
        this.velocity.x = 0;
        this.velocity.z = 0;
        this.destination = null;
        this.path = [];
        this.wantsPlant = true;
        return true;
      }
      this.moveToObjective(dt, getBombSiteCenter(site), 4.25 * this.speedScale, ctx);
      return true;
    }

    const center = getBombSiteCenter(site);
    if (flatDistance(this.position, center) > 10) {
      this.moveToObjective(dt, this.getEscortGoal(site), 3.6 * this.speedScale, ctx);
    } else {
      this.stopAndScan(dt);
    }
    return true;
  }

  private strafeAround(dt: number, ctx: BotContext, target: Actor, distance: number): void {
    this.strafeTimer -= dt;
    if (this.strafeTimer <= 0) {
      this.strafeDir *= -1;
      this.strafeTimer = randomRange(0.85, 1.75);
    }

    const toX = target.position.x - this.position.x;
    const toZ = target.position.z - this.position.z;
    const length = Math.hypot(toX, toZ) || 1;
    const nx = toX / length;
    const nz = toZ / length;
    let moveX = -nz * this.strafeDir;
    let moveZ = nx * this.strafeDir;

    if (distance > 19) {
      moveX += nx * 0.48;
      moveZ += nz * 0.48;
    } else if (distance < 7.5) {
      moveX -= nx * 0.58;
      moveZ -= nz * 0.58;
    }

    const collided = this.moveBot(dt, moveX, moveZ, 2.72 * this.speedScale, ctx);
    if (collided) {
      this.strafeDir *= -1;
      this.strafeTimer = randomRange(0.55, 1.05);
    }
  }

  private updateEngage(dt: number, target: Actor, ctx: BotContext): void {
    const weapon = WEAPONS[this.weaponId];
    const eye = this.getEyePosition(this.tmpEye);
    const aimX = target.position.x + this.aimOffsetX;
    const aimY = target.position.y + target.getHeight() * 0.64 + this.aimOffsetY;
    const aimZ = target.position.z + this.aimOffsetZ;
    const dx = aimX - eye.x;
    const dy = aimY - eye.y;
    const dz = aimZ - eye.z;
    const flat = Math.hypot(dx, dz);
    const desiredYaw = Math.atan2(-dx, -dz);
    const desiredPitch = Math.atan2(dy, flat);

    this.yaw = dampAngle(this.yaw, desiredYaw, 8.2, dt);
    this.pitch = damp(this.pitch, desiredPitch, 8.2, dt);

    const yawError = Math.abs(angleDelta(this.yaw, desiredYaw));
    const pitchError = Math.abs(this.pitch - desiredPitch);
    const aligned = yawError < 0.13 && pitchError < 0.12;

    if (
      this.reactionTimer <= 0 &&
      aligned &&
      this.reloadTimer <= 0 &&
      this.burstPause <= 0 &&
      this.shotTimer <= 0
    ) {
      if (this.burstRemaining <= 0) {
        this.burstRemaining = randomInt(weapon.botBurstMin, weapon.botBurstMax);
      }

      const muzzle = this.getMuzzlePosition(this.tmpMuzzle);
      const mdx = aimX - muzzle.x;
      const mdy = aimY - muzzle.y;
      const mdz = aimZ - muzzle.z;
      const mLength = Math.hypot(mdx, mdy, mdz) || 1;
      const speedRatio = clamp(Math.hypot(this.velocity.x, this.velocity.z) / RUN_SPEED, 0, 1);
      const targetDistance = flatDistance(this.position, target.position);
      const spread =
        weapon.botSpreadRad * this.accuracy +
        speedRatio * 0.011 +
        targetDistance * 0.00032;

      ctx.fireShot(
        this,
        muzzle,
        { x: mdx / mLength, y: mdy / mLength, z: mdz / mLength },
        spread,
        this.weaponId,
      );

      this.ammo -= 1;
      if (this.ammo <= 0) this.reloadTimer = weapon.reloadTime * 0.85;
      this.shotTimer = (1 / weapon.fireRate) * randomRange(1.18, 1.55);
      this.burstRemaining -= 1;
      if (this.burstRemaining <= 0) this.burstPause = randomRange(0.45, 0.95);

      this.muzzleFlashTimer = 0.055;
      this.muzzleFlash.rotation.z = Math.random() * TAU;
      this.muzzleFlash.scale.setScalar(randomRange(0.82, 1.25));
    }

    const distance = flatDistance(this.position, target.position);
    if (distance > 21) {
      this.repathTimer -= dt;
      if (!this.destination || this.repathTimer <= 0) {
        this.setDestination({ x: target.position.x, y: 0, z: target.position.z }, ctx);
        this.repathTimer = 0.82;
      }
      this.followPath(dt, 3.15 * this.speedScale, ctx, false);
    } else {
      this.destination = null;
      this.path = [];
      this.pathIndex = 0;
      this.strafeAround(dt, ctx, target, distance);
    }
  }

  update(dt: number, ctx: BotContext): void {
    if (!this.alive) return;
    this.clock += dt;
    this.wantsPlant = false;
    this.wantsDefuse = false;
    this.alertTimer = Math.max(0, this.alertTimer - dt);
    this.reactionTimer = Math.max(0, this.reactionTimer - dt);
    this.shotTimer = Math.max(0, this.shotTimer - dt);
    this.burstPause = Math.max(0, this.burstPause - dt);
    this.aimOffsetTimer -= dt;
    if (this.aimOffsetTimer <= 0) this.updateAimOffsets();

    if (this.reloadTimer > 0) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) {
        this.reloadTimer = 0;
        this.ammo = WEAPONS[this.weaponId].magSize;
      }
    }

    this.perceptionTimer -= dt;
    if (this.perceptionTimer <= 0) {
      this.perceptionTimer = randomRange(0.085, 0.125);
      this.perceive(ctx);
    }

    let target: Actor | null = null;
    if (this.targetId) {
      for (let i = 0; i < ctx.actors.length; i += 1) {
        const actor = ctx.actors[i];
        if (actor.id === this.targetId && actor.alive) {
          target = actor;
          break;
        }
      }
      if (!target) {
        this.targetId = null;
        this.visibleTarget = false;
        this.lastKnown = null;
        this.alertTimer = 0;
      }
    }

    if (this.visibleTarget && target) {
      this.state = 'engage';
      this.updateEngage(dt, target, ctx);
    } else {
      const objectiveHandled = this.updateBombObjective(dt, ctx);
      if (!objectiveHandled) {
        if (this.lastKnown && this.alertTimer > 0) {
          this.state = 'chase';
          this.updateChase(dt, ctx);
        } else {
          if (this.state !== 'patrol') {
            this.state = 'patrol';
            this.destination = null;
            this.path = [];
            this.patrolWait = randomRange(0.18, 0.7);
          }
          this.updatePatrol(dt, ctx);
        }
      }
    }

    const speed = Math.hypot(this.velocity.x, this.velocity.z);
    if (speed > 0.35) {
      this.walkCycle += speed * dt * 2.35;
      this.stepDistance += speed * dt;
      if (this.stepDistance >= 2.35) {
        this.stepDistance = 0;
        ctx.playFootstep(this.position, clamp(speed / RUN_SPEED, 0.35, 1));
      }
    } else {
      this.stepDistance = 0;
    }

    const legSwing = speed > 0.35 ? Math.sin(this.walkCycle) * 0.62 : 0;
    this.legLeft.rotation.x = damp(this.legLeft.rotation.x, legSwing, 14, dt);
    this.legRight.rotation.x = damp(this.legRight.rotation.x, -legSwing, 14, dt);

    this.muzzleFlashTimer = Math.max(0, this.muzzleFlashTimer - dt);
    this.muzzleFlash.visible = this.muzzleFlashTimer > 0;

    this.group.position.set(this.position.x, this.position.y, this.position.z);
    this.group.rotation.y = this.yaw;
    this.gun.rotation.x = this.pitch;
  }
}
