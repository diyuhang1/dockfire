import { BOMB_DEFUSE_RANGE, BOMB_TIMER, DEFUSE_TIME, PLANT_TIME } from './config';
import { clamp, flatDistance } from './math';
import type { BombStatus, Vec3 } from './types';

export interface BombSite {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface PlantUpdate {
  planted: boolean;
  progress: number;
}

export interface DefuseUpdate {
  defused: boolean;
  progress: number;
}

export interface PlantedTick {
  exploded: boolean;
  beep: boolean;
  beats: number;
}

export function isInBombSite(position: Vec3, site: BombSite): boolean {
  return (
    position.x >= site.minX &&
    position.x <= site.maxX &&
    position.z >= site.minZ &&
    position.z <= site.maxZ
  );
}

export function isNearPlantedBomb(
  position: Vec3,
  plantedPosition: Vec3 | null,
  range = BOMB_DEFUSE_RANGE,
): boolean {
  if (!plantedPosition) return false;
  return flatDistance(position, plantedPosition) <= range;
}

export function getBombSiteCenter(site: BombSite): Vec3 {
  return {
    x: (site.minX + site.maxX) / 2,
    y: 0,
    z: (site.minZ + site.maxZ) / 2,
  };
}

export function bombBeepInterval(timer: number): number {
  if (timer > 20) return 1.0;
  if (timer > 10) return 0.55;
  if (timer > 5) return 0.3;
  return 0.16;
}

export class BombController {
  status: BombStatus = 'idle';
  carrierId: string | null = null;
  plantedPosition: Vec3 | null = null;
  timer = 0;
  plantProgress = 0;
  defuseProgress = 0;
  planterId: string | null = null;
  defuserId: string | null = null;
  private beepTimer = 0;

  get urgency(): number {
    return 1 - clamp(this.timer / BOMB_TIMER, 0, 1);
  }

  resetForRound(carrierId: string | null): void {
    this.status = carrierId ? 'carried' : 'idle';
    this.carrierId = carrierId;
    this.plantedPosition = null;
    this.timer = 0;
    this.plantProgress = 0;
    this.defuseProgress = 0;
    this.planterId = null;
    this.defuserId = null;
    this.beepTimer = 0;
  }

  transferCarrier(carrierId: string | null): void {
    if (this.status !== 'carried') return;
    this.carrierId = carrierId;
    if (!carrierId) this.status = 'idle';
    this.plantProgress = 0;
    this.planterId = null;
  }

  cancelPlant(): void {
    this.plantProgress = 0;
    this.planterId = null;
  }

  updatePlant(
    actorId: string | null,
    dt: number,
    site: BombSite,
    position: Vec3 | null,
  ): PlantUpdate {
    if (this.status !== 'carried') {
      return { planted: false, progress: 0 };
    }

    const valid =
      actorId !== null &&
      actorId === this.carrierId &&
      position !== null &&
      isInBombSite(position, site);

    if (!valid) {
      this.cancelPlant();
      return { planted: false, progress: 0 };
    }

    if (this.planterId !== actorId) {
      this.planterId = actorId;
      this.plantProgress = 0;
    }

    this.plantProgress = clamp(this.plantProgress + dt / PLANT_TIME, 0, 1);
    if (this.plantProgress < 1) {
      return { planted: false, progress: this.plantProgress };
    }

    this.status = 'planted';
    this.plantedPosition = { x: position.x, y: 0.12, z: position.z };
    this.timer = BOMB_TIMER;
    this.carrierId = null;
    this.plantProgress = 0;
    this.planterId = null;
    this.defuseProgress = 0;
    this.defuserId = null;
    this.beepTimer = 0.35;
    return { planted: true, progress: 1 };
  }

  updateDefuse(actorId: string | null, dt: number): DefuseUpdate {
    if (this.status !== 'planted') {
      return { defused: false, progress: 0 };
    }

    if (!actorId) {
      this.defuserId = null;
      this.defuseProgress = 0;
      return { defused: false, progress: 0 };
    }

    if (this.defuserId !== actorId) {
      this.defuserId = actorId;
      this.defuseProgress = 0;
    }

    this.defuseProgress = clamp(this.defuseProgress + dt / DEFUSE_TIME, 0, 1);
    if (this.defuseProgress < 1) {
      return { defused: false, progress: this.defuseProgress };
    }

    this.status = 'defused';
    this.defuseProgress = 1;
    this.defuserId = null;
    return { defused: true, progress: 1 };
  }

  tickPlanted(dt: number): PlantedTick {
    if (this.status !== 'planted') {
      return { exploded: false, beep: false, beats: 0 };
    }

    this.timer = Math.max(0, this.timer - dt);
    if (this.timer <= 0) {
      this.status = 'exploded';
      this.defuseProgress = 0;
      this.defuserId = null;
      return { exploded: true, beep: false, beats: 0 };
    }

    this.beepTimer -= dt;
    let beats = 0;
    while (this.beepTimer <= 0 && beats < 4) {
      this.beepTimer += bombBeepInterval(this.timer);
      beats += 1;
    }

    return { exploded: false, beep: beats > 0, beats };
  }
}
