import type { PerspectiveCamera } from 'three';
import {
  AIR_ACCEL,
  CROUCH_EYE_HEIGHT,
  CROUCH_HEIGHT,
  CROUCH_SPEED,
  GRAVITY,
  GROUND_ACCEL,
  GROUND_FRICTION,
  JUMP_SPEED,
  MAX_HEALTH,
  MAX_PITCH,
  MOUSE_SENSITIVITY,
  PLAYER_HALF_WIDTH,
  RUN_SPEED,
  STAND_EYE_HEIGHT,
  STAND_HEIGHT,
  WALK_SPEED,
} from './config';
import { canStandAt, moveAABB, type MoveResult } from './collision';
import type { Loadout } from './economy';
import type { Input, InputAction } from './input';
import { clamp, damp, lerp, TAU } from './math';
import type { Actor, Collider, Team, Vec3, WeaponId } from './types';
import {
  WEAPONS,
  WEAPON_ORDER,
  computeSpreadRad,
  createWeaponRuntime,
  type WeaponDefinition,
  type WeaponRuntime,
} from './weapons';

export interface PlayerEvents {
  onShoot: (weapon: WeaponDefinition, spreadRad: number) => void;
  onDryFire: () => void;
  onReloadStart: (weapon: WeaponDefinition) => void;
  onReloadEnd: (weapon: WeaponDefinition) => void;
  onSwitch: (weapon: WeaponDefinition) => void;
  onFootstep: (speedRatio: number, crouched: boolean, walking: boolean) => void;
  onJump: () => void;
  onLand: (speed: number) => void;
}

export interface SpawnLocation {
  x: number;
  z: number;
  yaw: number;
}

function moveToward(current: number, target: number, maxDelta: number): number {
  if (Math.abs(target - current) <= maxDelta) return target;
  return current + Math.sign(target - current) * maxDelta;
}

function wrapAngle(angle: number): number {
  let wrapped = angle % TAU;
  if (wrapped > Math.PI) wrapped -= TAU;
  if (wrapped < -Math.PI) wrapped += TAU;
  return wrapped;
}

export class Player implements Actor {
  readonly id = 'player';
  readonly name = 'YOU';
  readonly isPlayer = true;
  readonly maxHealth = MAX_HEALTH;

  team: Team = 'CT';
  alive = true;
  health = MAX_HEALTH;
  armor = 0;
  helmet = false;
  primaryWeapon: WeaponId | null = null;
  frozen = false;

  readonly position: Vec3 = { x: 0, y: 0, z: 26.2 };
  readonly velocity: Vec3 = { x: 0, y: 0, z: 0 };
  yaw = 0;
  pitch = 0;

  grounded = true;
  crouchT = 0;
  crouching = false;
  walking = false;
  activeWeapon: WeaponId = 'pistol';
  readonly weaponState: Record<WeaponId, WeaponRuntime> = {
    rifle: createWeaponRuntime(WEAPONS.rifle),
    smg: createWeaponRuntime(WEAPONS.smg),
    pistol: createWeaponRuntime(WEAPONS.pistol),
  };

  respawnTimer = 0;
  lookDeltaX = 0;
  lookDeltaY = 0;
  shotKick = 0;
  landingKick = 0;

  private cooldown = 0;
  private reloading = false;
  private reloadElapsed = 0;
  private switchTimer = 0;
  private sprayIndex = 0;
  private timeSinceShot = 10;
  private recoilPitch = 0;
  private recoilYaw = 0;
  private bloom = 0;
  private deathT = 0;
  private cameraShake = 0;
  private jumpHeld = false;
  private dryFired = false;
  private stepDistance = 0;
  private bobTime = 0;
  private bobAmp = 0;
  private strafeInput = 0;
  private currentSpeedRatio = 0;
  private readonly moveResult: MoveResult = { grounded: false, hitX: false, hitZ: false, hitCeiling: false };

  constructor(private readonly camera: PerspectiveCamera) {
    this.camera.rotation.order = 'YXZ';
  }

  getHeight(): number {
    return lerp(STAND_HEIGHT, CROUCH_HEIGHT, this.crouchT);
  }

  getHalfWidth(): number {
    return PLAYER_HALF_WIDTH;
  }

  getActiveWeapon(): WeaponDefinition {
    return WEAPONS[this.activeWeapon];
  }

  get ammo(): number {
    return this.weaponState[this.activeWeapon].ammo;
  }

  get reloadProgress(): number {
    if (!this.reloading) return -1;
    return clamp(this.reloadElapsed / this.getActiveWeapon().reloadTime, 0, 1);
  }

  get switchProgress(): number {
    if (this.switchTimer <= 0) return 0;
    return clamp(this.switchTimer / this.getActiveWeapon().switchTime, 0, 1);
  }

  get speedRatio(): number {
    return this.currentSpeedRatio;
  }

  getSpreadRad(): number {
    return computeSpreadRad(
      this.getActiveWeapon(),
      this.currentSpeedRatio,
      this.grounded,
      this.crouchT,
    );
  }

  getDisplaySpreadRad(): number {
    return this.getSpreadRad() + this.bloom * 0.0022;
  }

  setTeam(team: Team): void {
    this.team = team;
  }

  setFrozen(frozen: boolean): void {
    this.frozen = frozen;
  }

  getLoadout(): Loadout {
    return {
      primary: this.primaryWeapon === 'rifle' || this.primaryWeapon === 'smg' ? this.primaryWeapon : null,
      armor: clamp(this.armor, 0, MAX_HEALTH),
      helmet: this.helmet,
    };
  }

  setLoadout(loadout: Loadout, equipWeaponId?: WeaponId): void {
    const previousPrimary = this.primaryWeapon;
    this.primaryWeapon = loadout.primary;
    this.armor = clamp(loadout.armor, 0, MAX_HEALTH);
    this.helmet = loadout.helmet;

    if (loadout.primary && loadout.primary !== previousPrimary) {
      this.weaponState[loadout.primary].ammo = WEAPONS[loadout.primary].magSize;
    }

    if (equipWeaponId) {
      this.activeWeapon = equipWeaponId;
    } else if (this.activeWeapon !== 'pistol' && this.activeWeapon !== this.primaryWeapon) {
      this.activeWeapon = this.primaryWeapon ?? 'pistol';
    }

    if (this.activeWeapon !== 'pistol' && this.activeWeapon !== this.primaryWeapon) {
      this.activeWeapon = 'pistol';
    }

    this.cooldown = 0;
    this.switchTimer = 0;
    this.reloading = false;
    this.reloadElapsed = 0;
    this.sprayIndex = 0;
  }

  setSpawn(
    spawn: SpawnLocation,
    loadout: Loadout = { primary: 'rifle', armor: 0, helmet: false },
  ): void {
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
    this.armor = clamp(loadout.armor, 0, MAX_HEALTH);
    this.helmet = loadout.helmet;
    this.primaryWeapon = loadout.primary;
    this.grounded = true;
    this.crouchT = 0;
    this.crouching = false;
    this.walking = false;
    this.activeWeapon = loadout.primary ?? 'pistol';
    for (const weaponId of WEAPON_ORDER) {
      this.weaponState[weaponId].ammo = WEAPONS[weaponId].magSize;
    }
    this.cooldown = 0;
    this.reloading = false;
    this.reloadElapsed = 0;
    this.switchTimer = 0;
    this.sprayIndex = 0;
    this.timeSinceShot = 10;
    this.recoilPitch = 0;
    this.recoilYaw = 0;
    this.bloom = 0;
    this.deathT = 0;
    this.cameraShake = 0;
    this.jumpHeld = false;
    this.dryFired = false;
    this.stepDistance = 0;
    this.bobTime = 0;
    this.bobAmp = 0;
    this.strafeInput = 0;
    this.currentSpeedRatio = 0;
    this.lookDeltaX = 0;
    this.lookDeltaY = 0;
    this.shotKick = 0;
    this.landingKick = 0;
    this.respawnTimer = 0;
    this.syncCamera();
  }

  kill(): void {
    this.alive = false;
    this.velocity.x = 0;
    this.velocity.z = 0;
    this.reloading = false;
    this.reloadElapsed = 0;
    this.deathT = 0;
    this.jumpHeld = false;
    this.dryFired = false;
    this.lookDeltaX = 0;
    this.lookDeltaY = 0;
  }

  addShake(strength: number): void {
    this.cameraShake = clamp(this.cameraShake + strength, 0, 1.5);
  }

  handleAction(action: InputAction, events: PlayerEvents): void {
    if (!this.alive) return;
    if (action === 'reload') this.startReload(events);
    else if (action === 'weapon-rifle') {
      if (this.primaryWeapon) this.switchWeapon(this.primaryWeapon, events);
    }
    else if (action === 'weapon-pistol') this.switchWeapon('pistol', events);
    else if (action === 'weapon-swap') {
      if (!this.primaryWeapon) return;
      this.switchWeapon(this.activeWeapon === this.primaryWeapon ? 'pistol' : this.primaryWeapon, events);
    }
  }

  private startReload(events: PlayerEvents): void {
    const weapon = this.getActiveWeapon();
    if (this.reloading || this.switchTimer > 0 || this.ammo >= weapon.magSize) return;
    this.reloading = true;
    this.reloadElapsed = 0;
    this.sprayIndex = 0;
    events.onReloadStart(weapon);
  }

  private switchWeapon(weaponId: WeaponId, events: PlayerEvents): void {
    if (this.activeWeapon === weaponId || this.switchTimer > 0) return;
    this.reloading = false;
    this.reloadElapsed = 0;
    this.activeWeapon = weaponId;
    const weapon = this.getActiveWeapon();
    this.switchTimer = weapon.switchTime;
    this.cooldown = 0;
    this.sprayIndex = 0;
    events.onSwitch(weapon);
  }

  update(dt: number, input: Input, colliders: Collider[], events: PlayerEvents): void {
    const look = input.consumeLook();
    const firePressed = input.consumeFirePressed();

    if (!this.alive) {
      this.lookDeltaX = 0;
      this.lookDeltaY = 0;
      this.deathT = damp(this.deathT, 1, 7, dt);
      this.cameraShake = damp(this.cameraShake, 0, 10, dt);
      this.syncDeathCamera();
      return;
    }

    if (input.lookEnabled) {
      this.yaw = wrapAngle(this.yaw - look.dx * MOUSE_SENSITIVITY);
      this.pitch = clamp(this.pitch - look.dy * MOUSE_SENSITIVITY, -MAX_PITCH, MAX_PITCH);
      this.lookDeltaX = look.dx;
      this.lookDeltaY = look.dy;
    } else {
      this.lookDeltaX = 0;
      this.lookDeltaY = 0;
    }

    if (this.frozen) {
      this.velocity.x = 0;
      this.velocity.y = 0;
      this.velocity.z = 0;
      this.currentSpeedRatio = 0;
      this.crouching = this.crouchT > 0.55;
      this.syncCamera();
      return;
    }

    const wantsCrouch =
      input.isDown('KeyC') || input.isDown('ControlLeft') || input.isDown('ControlRight');
    if (wantsCrouch) {
      this.crouchT = damp(this.crouchT, 1, 14, dt);
    } else if (canStandAt(this.position, PLAYER_HALF_WIDTH, STAND_HEIGHT, colliders)) {
      this.crouchT = damp(this.crouchT, 0, 12, dt);
    } else {
      this.crouchT = damp(this.crouchT, 1, 18, dt);
    }
    if (this.crouchT < 0.008) this.crouchT = 0;
    if (this.crouchT > 0.992) this.crouchT = 1;
    this.crouching = this.crouchT > 0.55;

    const touchMove = input.getMoveAxis();
    const forwardInput = clamp(
      (input.isDown('KeyW') || input.isDown('ArrowUp') ? 1 : 0) -
        (input.isDown('KeyS') || input.isDown('ArrowDown') ? 1 : 0) +
        touchMove.y,
      -1,
      1,
    );
    const rightInput = clamp(
      (input.isDown('KeyD') || input.isDown('ArrowRight') ? 1 : 0) -
        (input.isDown('KeyA') || input.isDown('ArrowLeft') ? 1 : 0) +
        touchMove.x,
      -1,
      1,
    );
    this.strafeInput = rightInput;
    const walkKey = input.isDown('ShiftLeft') || input.isDown('ShiftRight');
    this.walking = walkKey && (forwardInput !== 0 || rightInput !== 0) && !this.crouching;

    let maxSpeed = lerp(RUN_SPEED, CROUCH_SPEED, this.crouchT);
    if (walkKey) maxSpeed = Math.min(maxSpeed, WALK_SPEED);

    const sinYaw = Math.sin(this.yaw);
    const cosYaw = Math.cos(this.yaw);
    let wishX = -sinYaw * forwardInput + cosYaw * rightInput;
    let wishZ = -cosYaw * forwardInput - sinYaw * rightInput;
    const wishLength = Math.hypot(wishX, wishZ);
    const moveScale = Math.min(1, wishLength);
    if (wishLength > 0) {
      wishX /= wishLength;
      wishZ /= wishLength;
    }
    const targetSpeed = maxSpeed * moveScale;

    const jumpDown = input.isDown('Space');
    const jumpPressed = jumpDown && !this.jumpHeld;
    this.jumpHeld = jumpDown;
    if (jumpPressed && this.grounded) {
      if (canStandAt(this.position, PLAYER_HALF_WIDTH, STAND_HEIGHT, colliders)) {
        this.grounded = false;
        this.velocity.y = JUMP_SPEED;
        events.onJump();
      }
    }

    const wasGroundedBeforeMove = this.grounded;
    if (this.grounded) {
      if (wishLength > 0) {
        const accel = GROUND_ACCEL * dt;
        this.velocity.x = moveToward(this.velocity.x, wishX * targetSpeed, accel);
        this.velocity.z = moveToward(this.velocity.z, wishZ * targetSpeed, accel);
      } else {
        const decel = GROUND_FRICTION * dt;
        this.velocity.x = moveToward(this.velocity.x, 0, decel);
        this.velocity.z = moveToward(this.velocity.z, 0, decel);
      }
      this.velocity.y = -2;
    } else {
      if (wishLength > 0) {
        const accel = AIR_ACCEL * dt;
        this.velocity.x = moveToward(this.velocity.x, wishX * targetSpeed, accel);
        this.velocity.z = moveToward(this.velocity.z, wishZ * targetSpeed, accel);
        const horizontal = Math.hypot(this.velocity.x, this.velocity.z);
        if (horizontal > RUN_SPEED) {
          this.velocity.x *= RUN_SPEED / horizontal;
          this.velocity.z *= RUN_SPEED / horizontal;
        }
      }
      this.velocity.y = Math.max(-34, this.velocity.y - GRAVITY * dt);
    }

    const fallSpeed = -this.velocity.y;
    const height = this.getHeight();
    moveAABB(
      this.position,
      PLAYER_HALF_WIDTH,
      height,
      {
        x: this.velocity.x * dt,
        y: this.velocity.y * dt,
        z: this.velocity.z * dt,
      },
      colliders,
      this.moveResult,
    );

    if (this.moveResult.hitX) this.velocity.x = 0;
    if (this.moveResult.hitZ) this.velocity.z = 0;
    if (this.moveResult.hitCeiling && this.velocity.y > 0) this.velocity.y = 0;

    if (this.moveResult.grounded) {
      this.velocity.y = 0;
      this.grounded = true;
      if (!wasGroundedBeforeMove && fallSpeed > 2.5) {
        this.landingKick = clamp(fallSpeed / 10, 0.25, 1);
        events.onLand(fallSpeed);
      }
    } else {
      this.grounded = false;
    }

    const horizontalSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    this.currentSpeedRatio = clamp(horizontalSpeed / RUN_SPEED, 0, 1.25);

    if (this.grounded && horizontalSpeed > 0.65) {
      this.stepDistance += horizontalSpeed * dt;
      const stride = this.crouching ? 3.05 : this.walking ? 2.65 : 2.15;
      if (this.stepDistance >= stride) {
        this.stepDistance -= stride;
        events.onFootstep(horizontalSpeed / RUN_SPEED, this.crouching, this.walking);
      }
    } else {
      this.stepDistance = 0;
    }

    if (this.grounded && horizontalSpeed > 0.1) {
      this.bobTime += dt * (3.2 + (horizontalSpeed / RUN_SPEED) * 7.2);
    }
    this.bobAmp = damp(
      this.bobAmp,
      this.grounded ? clamp(horizontalSpeed / RUN_SPEED, 0, 1) : 0,
      10,
      dt,
    );

    const wasCooldown = this.cooldown;
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.switchTimer = Math.max(0, this.switchTimer - dt);
    this.timeSinceShot += dt;
    this.shotKick = damp(this.shotKick, 0, 16, dt);
    this.landingKick = damp(this.landingKick, 0, 12, dt);
    this.bloom = damp(this.bloom, 0, 12, dt);
    this.cameraShake = damp(this.cameraShake, 0, 10, dt);

    if (this.timeSinceShot > 0.13) {
      this.recoilPitch = damp(this.recoilPitch, 0, 11, dt);
      this.recoilYaw = damp(this.recoilYaw, 0, 11, dt);
    }
    if (this.timeSinceShot > 0.42) this.sprayIndex = 0;

    const weapon = this.getActiveWeapon();
    if (this.reloading) {
      this.reloadElapsed += dt;
      if (this.reloadElapsed >= weapon.reloadTime) {
        this.reloading = false;
        this.reloadElapsed = 0;
        this.weaponState[this.activeWeapon].ammo = weapon.magSize;
        events.onReloadEnd(weapon);
      }
    }

    if (!input.mouseDown && !firePressed) this.dryFired = false;
    let pendingShot: { weapon: WeaponDefinition; spread: number } | null = null;
    const triggerWantsFire = weapon.mode === 'auto' ? input.mouseDown : firePressed;
    if (
      triggerWantsFire &&
      this.switchTimer <= 0 &&
      !this.reloading &&
      this.cooldown <= 1e-5
    ) {
      if (this.ammo <= 0) {
        if (!this.dryFired) {
          this.dryFired = true;
          events.onDryFire();
        }
      } else {
        this.weaponState[this.activeWeapon].ammo -= 1;
        const overshoot =
          wasCooldown > 1e-5 && this.cooldown <= 1e-5 ? Math.max(0, dt - wasCooldown) : 0;
        this.cooldown = Math.max(0, 1 / weapon.fireRate - overshoot);
        const spread = computeSpreadRad(
          weapon,
          this.currentSpeedRatio,
          this.grounded,
          this.crouchT,
        );
        pendingShot = { weapon, spread };
        this.sprayIndex += 1;
        this.timeSinceShot = 0;
      }
    }

    this.syncCamera();

    if (pendingShot) {
      events.onShoot(pendingShot.weapon, pendingShot.spread);
      const patternIndex = (this.sprayIndex - 1) % pendingShot.weapon.recoilPattern.length;
      const step = pendingShot.weapon.recoilPattern[patternIndex];
      this.recoilPitch = clamp(this.recoilPitch + step.pitch, -0.1, 0.38);
      this.recoilYaw = clamp(this.recoilYaw + step.yaw, -0.28, 0.28);
      this.shotKick = 1;
      this.bloom = 1;
    }
  }

  private syncCamera(): void {
    const eyeHeight = lerp(STAND_EYE_HEIGHT, CROUCH_EYE_HEIGHT, this.crouchT);
    const bob = Math.sin(this.bobTime * 2) * 0.022 * this.bobAmp;
    const shake = this.cameraShake;
    const shakeYaw = (Math.random() - 0.5) * 0.018 * shake;
    const shakePitch = (Math.random() - 0.5) * 0.016 * shake;
    const shakeRoll = (Math.random() - 0.5) * 0.024 * shake;
    const strafeRoll = -this.strafeInput * 0.008 * clamp(this.currentSpeedRatio, 0, 1);

    this.camera.position.set(this.position.x, this.position.y + eyeHeight + bob, this.position.z);
    this.camera.rotation.set(
      this.pitch + this.recoilPitch + shakePitch,
      this.yaw + this.recoilYaw + shakeYaw,
      strafeRoll + shakeRoll,
      'YXZ',
    );
  }

  private syncDeathCamera(): void {
    const eyeHeight = lerp(STAND_EYE_HEIGHT, 0.34, this.deathT);
    this.camera.position.set(this.position.x, this.position.y + eyeHeight, this.position.z);
    this.camera.rotation.set(
      this.pitch + this.recoilPitch - this.deathT * 0.42,
      this.yaw + this.recoilYaw,
      this.deathT * 0.62,
      'YXZ',
    );
  }
}
