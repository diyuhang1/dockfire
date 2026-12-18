import * as THREE from 'three';
import { clamp, damp } from './math';
import type { WeaponId } from './types';

export interface ViewModelState {
  weaponId: WeaponId;
  alive: boolean;
  reloadProgress: number;
  switchProgress: number;
  speedRatio: number;
  grounded: boolean;
  crouchAmount: number;
  lookDeltaX: number;
  lookDeltaY: number;
  landingKick: number;
  time: number;
}

interface BaseTransform {
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
}

const RIFLE_BASE: BaseTransform = { x: 0.245, y: -0.235, z: -0.48, rx: 0.012, ry: -0.055, rz: 0.015 };
const SMG_BASE: BaseTransform = { x: 0.25, y: -0.23, z: -0.46, rx: 0.012, ry: -0.05, rz: 0.015 };
const PISTOL_BASE: BaseTransform = { x: 0.25, y: -0.215, z: -0.47, rx: 0.01, ry: -0.045, rz: 0.012 };

export class ViewModel {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(58, 1, 0.01, 10);

  private readonly rifle = new THREE.Group();
  private readonly smg = new THREE.Group();
  private readonly pistol = new THREE.Group();
  private readonly rifleMag = new THREE.Group();
  private readonly smgMag = new THREE.Group();
  private readonly pistolMag = new THREE.Group();
  private rifleFlash = new THREE.Group();
  private smgFlash = new THREE.Group();
  private pistolFlash = new THREE.Group();
  private readonly rifleFlashLight = new THREE.PointLight(0xffb35c, 0, 2.4, 2);
  private readonly smgFlashLight = new THREE.PointLight(0xffc06d, 0, 2.3, 2);
  private readonly pistolFlashLight = new THREE.PointLight(0xffb35c, 0, 2.2, 2);

  private currentWeapon: WeaponId = 'rifle';
  private kick = 0;
  private flashTime = 0;
  private bobTime = 0;
  private bobAmp = 0;
  private swayX = 0;
  private swayY = 0;
  private swayYaw = 0;
  private swayPitch = 0;
  private flashRot = 0;
  private flashScale = 1;

  constructor() {
    const ambient = new THREE.AmbientLight(0xdde8f4, 0.9);
    const key = new THREE.DirectionalLight(0xffe5c4, 2.35);
    key.position.set(1.6, 2.2, 1.2);
    const rim = new THREE.DirectionalLight(0x76a8ff, 0.85);
    rim.position.set(-2.2, 0.2, 0.8);
    this.scene.add(ambient, key, rim);

    const gunmetal = new THREE.MeshStandardMaterial({ color: 0x2f3940, roughness: 0.44, metalness: 0.48 });
    const gunmetalLight = new THREE.MeshStandardMaterial({ color: 0x505d66, roughness: 0.48, metalness: 0.35 });
    const wood = new THREE.MeshStandardMaterial({ color: 0x9a6333, roughness: 0.74, metalness: 0.03 });
    const polymer = new THREE.MeshStandardMaterial({ color: 0x242c31, roughness: 0.84, metalness: 0.08 });
    const sight = new THREE.MeshStandardMaterial({ color: 0x182026, roughness: 0.55, metalness: 0.3 });

    this.buildRifle(gunmetal, gunmetalLight, wood, polymer, sight);
    this.buildSmg(gunmetal, gunmetalLight, polymer, sight);
    this.buildPistol(gunmetal, gunmetalLight, polymer, sight);

    this.rifle.position.set(RIFLE_BASE.x, RIFLE_BASE.y, RIFLE_BASE.z);
    this.rifle.rotation.set(RIFLE_BASE.rx, RIFLE_BASE.ry, RIFLE_BASE.rz);
    this.smg.position.set(SMG_BASE.x, SMG_BASE.y, SMG_BASE.z);
    this.smg.rotation.set(SMG_BASE.rx, SMG_BASE.ry, SMG_BASE.rz);
    this.pistol.position.set(PISTOL_BASE.x, PISTOL_BASE.y, PISTOL_BASE.z);
    this.pistol.rotation.set(PISTOL_BASE.rx, PISTOL_BASE.ry, PISTOL_BASE.rz);
    this.smg.visible = false;
    this.pistol.visible = false;

    this.scene.add(this.rifle, this.smg, this.pistol);
  }

  private addBox(
    parent: THREE.Object3D,
    width: number,
    height: number,
    depth: number,
    x: number,
    y: number,
    z: number,
    material: THREE.Material,
    rx = 0,
    ry = 0,
    rz = 0,
  ): THREE.Mesh {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, rz);
    parent.add(mesh);
    return mesh;
  }

  private addCylinder(
    parent: THREE.Object3D,
    radiusTop: number,
    radiusBottom: number,
    length: number,
    x: number,
    y: number,
    z: number,
    material: THREE.Material,
    radialSegments = 8,
  ): THREE.Mesh {
    const mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(radiusTop, radiusBottom, length, radialSegments),
      material,
    );
    mesh.rotation.x = Math.PI / 2;
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }

  private buildFlash(
    parent: THREE.Object3D,
    x: number,
    y: number,
    z: number,
    light: THREE.PointLight,
  ): THREE.Group {
    const group = new THREE.Group();
    group.position.set(x, y, z);
    const coreMaterial = new THREE.MeshBasicMaterial({
      color: 0xffd37a,
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.06, 0), coreMaterial);
    const streakMaterial = new THREE.MeshBasicMaterial({
      color: 0xffb34f,
      transparent: true,
      opacity: 0.82,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const streakA = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.07), streakMaterial);
    const streakB = new THREE.Mesh(new THREE.PlaneGeometry(0.07, 0.22), streakMaterial);
    light.position.set(0, 0, 0);
    group.add(core, streakA, streakB, light);
    group.visible = false;
    parent.add(group);
    return group;
  }

  private buildRifle(
    gunmetal: THREE.Material,
    gunmetalLight: THREE.Material,
    wood: THREE.Material,
    polymer: THREE.Material,
    sight: THREE.Material,
  ): void {
    const group = this.rifle;

    this.addBox(group, 0.11, 0.125, 0.39, 0, 0, 0.01, gunmetal);
    this.addBox(group, 0.09, 0.045, 0.33, 0, 0.08, -0.01, gunmetalLight);
    this.addCylinder(group, 0.015, 0.019, 0.42, 0, 0.012, -0.39, gunmetal);
    this.addCylinder(group, 0.022, 0.024, 0.095, 0, 0.012, -0.63, gunmetal);
    this.addBox(group, 0.028, 0.028, 0.15, 0, 0.06, -0.26, gunmetal);
    this.addBox(group, 0.088, 0.08, 0.25, 0, -0.006, -0.285, wood);
    this.addBox(group, 0.064, 0.045, 0.12, 0, -0.058, -0.27, wood);
    this.addBox(group, 0.072, 0.155, 0.085, 0, -0.11, 0.13, polymer, -0.26);
    this.addBox(group, 0.085, 0.105, 0.065, 0, -0.135, 0.035, gunmetal, 0, 0, 0);
    this.addBox(group, 0.022, 0.02, 0.12, 0, 0.074, 0.02, sight);
    this.addBox(group, 0.018, 0.058, 0.02, 0, 0.078, -0.5, sight);
    this.addBox(group, 0.045, 0.018, 0.045, 0, 0.074, 0.24, sight);

    this.addBox(group, 0.082, 0.11, 0.29, 0, -0.01, 0.37, wood);
    this.addBox(group, 0.09, 0.145, 0.036, 0, -0.015, 0.525, polymer);
    this.addBox(group, 0.072, 0.035, 0.075, 0, 0.068, 0.16, gunmetalLight);

    this.rifleMag.position.set(0, -0.072, -0.015);
    this.addBox(this.rifleMag, 0.068, 0.16, 0.09, 0, -0.06, 0, gunmetal, 0.16, 0, 0);
    this.addBox(this.rifleMag, 0.058, 0.13, 0.082, 0, -0.17, -0.025, gunmetal, 0.33, 0, 0);
    this.addBox(this.rifleMag, 0.062, 0.022, 0.09, 0, -0.235, -0.05, gunmetalLight, 0.34, 0, 0);
    group.add(this.rifleMag);

    this.rifleFlash = this.buildFlash(group, 0, 0.012, -0.69, this.rifleFlashLight);
  }

  private buildSmg(
    gunmetal: THREE.Material,
    gunmetalLight: THREE.Material,
    polymer: THREE.Material,
    sight: THREE.Material,
  ): void {
    const group = this.smg;

    this.addBox(group, 0.1, 0.12, 0.34, 0, 0, 0.02, gunmetal);
    this.addBox(group, 0.082, 0.045, 0.27, 0, 0.078, 0.01, gunmetalLight);
    this.addCylinder(group, 0.02, 0.022, 0.16, 0, 0.012, -0.26, gunmetal);
    this.addCylinder(group, 0.014, 0.014, 0.19, 0, 0.012, -0.435, gunmetal);
    this.addBox(group, 0.07, 0.085, 0.18, 0, -0.004, -0.26, polymer);
    this.addBox(group, 0.055, 0.155, 0.075, 0, -0.11, 0.12, polymer, -0.22);
    this.addBox(group, 0.065, 0.1, 0.065, 0, -0.125, -0.03, gunmetal);
    this.addBox(group, 0.04, 0.035, 0.18, 0, -0.07, -0.26, sight);
    this.addBox(group, 0.022, 0.04, 0.06, 0, 0.088, 0.08, sight);
    this.addBox(group, 0.045, 0.045, 0.12, 0, 0.065, -0.39, gunmetalLight);

    this.addBox(group, 0.026, 0.026, 0.25, -0.045, 0.01, 0.25, gunmetal);
    this.addBox(group, 0.026, 0.026, 0.25, 0.045, 0.01, 0.25, gunmetal);
    this.addBox(group, 0.12, 0.095, 0.026, 0, 0.0, 0.375, polymer);
    this.addBox(group, 0.075, 0.02, 0.05, 0, 0.068, 0.16, gunmetalLight);

    this.smgMag.position.set(0, -0.07, -0.055);
    this.addBox(this.smgMag, 0.055, 0.18, 0.078, 0, -0.075, 0, gunmetal, 0.08, 0, 0);
    this.addBox(this.smgMag, 0.05, 0.025, 0.084, 0, -0.17, 0.01, gunmetalLight, 0.08, 0, 0);
    group.add(this.smgMag);

    this.smgFlash = this.buildFlash(group, 0, 0.012, -0.55, this.smgFlashLight);
  }

  private buildPistol(
    gunmetal: THREE.Material,
    gunmetalLight: THREE.Material,
    polymer: THREE.Material,
    sight: THREE.Material,
  ): void {
    const group = this.pistol;

    this.addBox(group, 0.082, 0.074, 0.31, 0, 0.046, -0.07, gunmetal);
    this.addBox(group, 0.078, 0.064, 0.235, 0, -0.023, -0.015, gunmetalLight);
    this.addCylinder(group, 0.014, 0.014, 0.12, 0, 0.046, -0.245, gunmetal, 10);
    this.addBox(group, 0.068, 0.19, 0.105, 0, -0.115, 0.09, polymer, -0.21);
    this.addBox(group, 0.048, 0.035, 0.09, 0, -0.075, 0.01, polymer, -0.08);
    this.addBox(group, 0.016, 0.018, 0.028, 0, 0.094, 0.075, sight);
    this.addBox(group, 0.012, 0.022, 0.022, 0, 0.094, -0.195, sight);
    this.addBox(group, 0.092, 0.02, 0.05, 0, -0.012, 0.035, gunmetal);

    this.pistolMag.position.set(0, -0.06, 0.09);
    this.addBox(this.pistolMag, 0.055, 0.16, 0.075, 0, -0.06, 0, gunmetalLight, -0.21);
    group.add(this.pistolMag);

    this.pistolFlash = this.buildFlash(group, 0, 0.046, -0.325, this.pistolFlashLight);
  }

  setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  triggerShot(): void {
    this.kick = 1;
    this.flashTime = 0.055;
    this.flashRot = Math.random() * Math.PI * 2;
    this.flashScale = 0.82 + Math.random() * 0.42;
  }

  update(dt: number, state: ViewModelState): void {
    if (state.weaponId !== this.currentWeapon) {
      this.currentWeapon = state.weaponId;
      this.kick = 0;
      this.flashTime = 0;
    }

    this.kick = damp(this.kick, 0, 18, dt);
    this.flashTime = Math.max(0, this.flashTime - dt);
    const speed = clamp(state.speedRatio, 0, 1.2);

    if (state.grounded && speed > 0.03) {
      this.bobTime += dt * (4.5 + speed * 8.2);
    }
    this.bobAmp = damp(this.bobAmp, state.grounded ? speed : 0, 10, dt);

    const swayXTarget = clamp(-state.lookDeltaX * 0.00055, -0.014, 0.014);
    const swayYTarget = clamp(state.lookDeltaY * 0.00045, -0.012, 0.012);
    const swayYawTarget = clamp(state.lookDeltaX * 0.0008, -0.024, 0.024);
    const swayPitchTarget = clamp(state.lookDeltaY * 0.00055, -0.016, 0.016);
    this.swayX = damp(this.swayX, swayXTarget, 11, dt);
    this.swayY = damp(this.swayY, swayYTarget, 11, dt);
    this.swayYaw = damp(this.swayYaw, swayYawTarget, 11, dt);
    this.swayPitch = damp(this.swayPitch, swayPitchTarget, 11, dt);

    this.rifle.visible = state.alive && state.weaponId === 'rifle';
    this.smg.visible = state.alive && state.weaponId === 'smg';
    this.pistol.visible = state.alive && state.weaponId === 'pistol';

    const active =
      state.weaponId === 'rifle' ? this.rifle : state.weaponId === 'smg' ? this.smg : this.pistol;
    const base =
      state.weaponId === 'rifle' ? RIFLE_BASE : state.weaponId === 'smg' ? SMG_BASE : PISTOL_BASE;
    const flash =
      state.weaponId === 'rifle'
        ? this.rifleFlash
        : state.weaponId === 'smg'
          ? this.smgFlash
          : this.pistolFlash;
    const flashLight =
      state.weaponId === 'rifle'
        ? this.rifleFlashLight
        : state.weaponId === 'smg'
          ? this.smgFlashLight
          : this.pistolFlashLight;

    this.rifleFlash.visible = false;
    this.smgFlash.visible = false;
    this.pistolFlash.visible = false;
    this.rifleFlashLight.intensity = 0;
    this.smgFlashLight.intensity = 0;
    this.pistolFlashLight.intensity = 0;

    flash.visible = state.alive && this.flashTime > 0;
    flash.rotation.z = this.flashRot;
    flash.scale.setScalar(this.flashScale);
    flashLight.intensity = state.alive && this.flashTime > 0 ? 7 : 0;

    const bobWeight = 1 - state.crouchAmount * 0.38;
    const bobX = Math.sin(this.bobTime) * 0.011 * this.bobAmp * bobWeight;
    const bobY = Math.abs(Math.cos(this.bobTime)) * 0.0095 * this.bobAmp * bobWeight;
    const idle = Math.sin(state.time * 1.25) * 0.0022;

    const switchProgress = clamp(state.switchProgress, 0, 1);
    const switchY = -0.25 * switchProgress;
    const switchRotZ = -0.17 * switchProgress;
    const switchRotX = 0.1 * switchProgress;

    const reloadWave = state.reloadProgress >= 0 ? Math.sin(clamp(state.reloadProgress, 0, 1) * Math.PI) : 0;
    const reloadScale = state.weaponId === 'rifle' ? 1 : state.weaponId === 'smg' ? 0.86 : 0.72;
    const reloadY = -0.165 * reloadWave * reloadScale;
    const reloadX = -0.032 * reloadWave * reloadScale;
    const reloadRotZ = 0.43 * reloadWave * reloadScale;
    const reloadRotX = -0.24 * reloadWave * reloadScale;

    const recoilY = 0.01 * this.kick;
    const recoilZ = 0.075 * this.kick;
    const recoilRotX = 0.075 * this.kick;

    const landingY = -state.landingKick * 0.03;
    const landingRotX = -state.landingKick * 0.028;

    active.position.set(
      base.x + bobX + this.swayX + reloadX,
      base.y + bobY + idle + this.swayY + switchY + reloadY + recoilY + landingY,
      base.z + recoilZ,
    );
    active.rotation.set(
      base.rx + this.swayPitch + switchRotX + reloadRotX + recoilRotX + landingRotX,
      base.ry + this.swayYaw + this.swayX * 1.35,
      base.rz + switchRotZ + reloadRotZ + this.swayX * 0.9,
    );

    const magDrop = reloadWave * 0.22;
    this.rifleMag.position.set(0, -0.072 - magDrop, -0.015 - magDrop * 0.08);
    this.rifleMag.rotation.x = magDrop * 0.45;
    this.smgMag.position.set(0, -0.07 - magDrop * 0.85, -0.055 - magDrop * 0.04);
    this.smgMag.rotation.x = magDrop * 0.35;
    this.pistolMag.position.set(0, -0.06 - magDrop * 0.55, 0.09);
  }
}
