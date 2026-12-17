import type {
  AABB,
  Actor,
  ActorRaycastHit,
  Collider,
  HitZone,
  Vec3,
  WorldRaycastHit,
} from './types';

const EPSILON = 0.001;

export interface MoveResult {
  grounded: boolean;
  hitX: boolean;
  hitZ: boolean;
  hitCeiling: boolean;
}

export interface RayHit {
  t: number;
  normal: Vec3;
}

export function makeBox(
  minX: number,
  minY: number,
  minZ: number,
  maxX: number,
  maxY: number,
  maxZ: number,
): AABB {
  return {
    min: { x: minX, y: minY, z: minZ },
    max: { x: maxX, y: maxY, z: maxZ },
  };
}

export function overlapAmount(a: AABB, b: AABB): number {
  const x = Math.min(a.max.x, b.max.x) - Math.max(a.min.x, b.min.x);
  if (x <= 0) return 0;
  const y = Math.min(a.max.y, b.max.y) - Math.max(a.min.y, b.min.y);
  if (y <= 0) return 0;
  const z = Math.min(a.max.z, b.max.z) - Math.max(a.min.z, b.min.z);
  if (z <= 0) return 0;
  return x * y * z;
}

export function overlaps(a: AABB, b: AABB): boolean {
  return (
    a.min.x < b.max.x - EPSILON &&
    a.max.x > b.min.x + EPSILON &&
    a.min.y < b.max.y - EPSILON &&
    a.max.y > b.min.y + EPSILON &&
    a.min.z < b.max.z - EPSILON &&
    a.max.z > b.min.z + EPSILON
  );
}

export function expandBox(box: AABB, clearance: number): AABB {
  return {
    min: { x: box.min.x - clearance, y: box.min.y, z: box.min.z - clearance },
    max: { x: box.max.x + clearance, y: box.max.y, z: box.max.z + clearance },
  };
}

export function actorAABB(position: Vec3, halfWidth: number, height: number): AABB {
  return {
    min: { x: position.x - halfWidth, y: position.y, z: position.z - halfWidth },
    max: { x: position.x + halfWidth, y: position.y + height, z: position.z + halfWidth },
  };
}

export function actorHitboxes(actor: Actor): { body: AABB; head: AABB } {
  const { x, y, z } = actor.position;
  const height = actor.getHeight();
  const halfWidth = actor.getHalfWidth();
  const headHalf = Math.min(0.21, halfWidth * 0.64);
  const headBottom = Math.max(0.25, height - 0.4);

  return {
    body: makeBox(
      x - halfWidth,
      y + 0.06,
      z - halfWidth,
      x + halfWidth,
      y + height - 0.36,
      z + halfWidth,
    ),
    head: makeBox(
      x - headHalf,
      y + headBottom,
      z - headHalf,
      x + headHalf,
      y + height + 0.02,
      z + headHalf,
    ),
  };
}

export function overlapsAny(box: AABB, colliders: Collider[]): boolean {
  for (let i = 0; i < colliders.length; i += 1) {
    if (overlaps(box, colliders[i].box)) return true;
  }
  return false;
}

export function canStandAt(
  position: Vec3,
  halfWidth: number,
  standingHeight: number,
  colliders: Collider[],
): boolean {
  const box = actorAABB(position, halfWidth - 0.005, standingHeight);
  for (let i = 0; i < colliders.length; i += 1) {
    const collider = colliders[i];
    if (collider.kind === 'floor') continue;
    if (overlaps(box, collider.box)) return false;
  }
  return true;
}

function resolveAxis(
  position: Vec3,
  halfWidth: number,
  height: number,
  axis: 'x' | 'y' | 'z',
  amount: number,
  colliders: Collider[],
): boolean {
  if (amount === 0) return false;

  position[axis] += amount;
  let hit = false;
  const box = actorAABB(position, halfWidth, height);

  for (let i = 0; i < colliders.length; i += 1) {
    const collider = colliders[i].box;
    if (!overlaps(box, collider)) continue;

    hit = true;
    if (axis === 'x') {
      if (amount > 0) {
        position.x = collider.min.x - halfWidth - EPSILON;
      } else {
        position.x = collider.max.x + halfWidth + EPSILON;
      }
      box.min.x = position.x - halfWidth;
      box.max.x = position.x + halfWidth;
    } else if (axis === 'y') {
      if (amount > 0) {
        position.y = collider.min.y - height - EPSILON;
      } else {
        position.y = collider.max.y + EPSILON;
      }
      box.min.y = position.y;
      box.max.y = position.y + height;
    } else {
      if (amount > 0) {
        position.z = collider.min.z - halfWidth - EPSILON;
      } else {
        position.z = collider.max.z + halfWidth + EPSILON;
      }
      box.min.z = position.z - halfWidth;
      box.max.z = position.z + halfWidth;
    }
  }

  return hit;
}

export function moveAABB(
  position: Vec3,
  halfWidth: number,
  height: number,
  delta: Vec3,
  colliders: Collider[],
  out: MoveResult,
): void {
  out.grounded = false;
  out.hitX = false;
  out.hitZ = false;
  out.hitCeiling = false;

  const longest = Math.max(Math.abs(delta.x), Math.abs(delta.y), Math.abs(delta.z));
  const steps = Math.max(1, Math.ceil(longest / 0.18));
  const stepX = delta.x / steps;
  const stepY = delta.y / steps;
  const stepZ = delta.z / steps;

  for (let step = 0; step < steps; step += 1) {
    if (resolveAxis(position, halfWidth, height, 'y', stepY, colliders)) {
      if (stepY > 0) out.hitCeiling = true;
      else out.grounded = true;
    }
    if (resolveAxis(position, halfWidth, height, 'x', stepX, colliders)) {
      out.hitX = true;
    }
    if (resolveAxis(position, halfWidth, height, 'z', stepZ, colliders)) {
      out.hitZ = true;
    }
  }
}

export function rayAABB(origin: Vec3, dir: Vec3, box: AABB, maxDist: number): RayHit | null {
  let tMin = 0;
  let tMax = maxDist;
  let hitAxis: 'x' | 'y' | 'z' = 'x';
  let hitSign = 0;

  const axes: Array<'x' | 'y' | 'z'> = ['x', 'y', 'z'];
  for (let i = 0; i < axes.length; i += 1) {
    const axis = axes[i];
    const o = origin[axis];
    const d = dir[axis];
    const min = box.min[axis];
    const max = box.max[axis];

    if (Math.abs(d) < 1e-8) {
      if (o < min || o > max) return null;
      continue;
    }

    const inv = 1 / d;
    let t1 = (min - o) * inv;
    let t2 = (max - o) * inv;
    let sign = -1;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
      sign = 1;
    }

    if (t1 > tMin) {
      tMin = t1;
      hitAxis = axis;
      hitSign = sign;
    }
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return null;
  }

  if (tMin > maxDist || tMax < 0) return null;

  if (hitSign === 0) {
    return {
      t: 0,
      normal: { x: -dir.x, y: -dir.y, z: -dir.z },
    };
  }

  const normal: Vec3 =
    hitAxis === 'x'
      ? { x: hitSign, y: 0, z: 0 }
      : hitAxis === 'y'
        ? { x: 0, y: hitSign, z: 0 }
        : { x: 0, y: 0, z: hitSign };

  return { t: tMin, normal };
}

export function raycastWorld(
  origin: Vec3,
  dir: Vec3,
  maxDist: number,
  colliders: Collider[],
): WorldRaycastHit | null {
  let nearest: WorldRaycastHit | null = null;

  for (let i = 0; i < colliders.length; i += 1) {
    const collider = colliders[i];
    const hit = rayAABB(origin, dir, collider.box, maxDist);
    if (!hit) continue;
    if (!nearest || hit.t < nearest.t) {
      nearest = {
        t: hit.t,
        normal: hit.normal,
        point: {
          x: origin.x + dir.x * hit.t,
          y: origin.y + dir.y * hit.t,
          z: origin.z + dir.z * hit.t,
        },
        collider,
      };
    }
  }

  return nearest;
}

export function raycastActor(
  origin: Vec3,
  dir: Vec3,
  maxDist: number,
  actor: Actor,
): ActorRaycastHit | null {
  if (!actor.alive) return null;

  const { body, head } = actorHitboxes(actor);
  const bodyHit = rayAABB(origin, dir, body, maxDist);
  const headHit = rayAABB(origin, dir, head, maxDist);

  let zone: HitZone | null = null;
  let hit: RayHit | null = null;

  if (bodyHit && headHit) {
    if (headHit.t <= bodyHit.t + 0.03) {
      zone = 'head';
      hit = headHit.t < bodyHit.t ? headHit : { t: headHit.t, normal: bodyHit.normal };
    } else {
      zone = 'body';
      hit = bodyHit;
    }
  } else if (headHit) {
    zone = 'head';
    hit = headHit;
  } else if (bodyHit) {
    zone = 'body';
    hit = bodyHit;
  }

  if (!zone || !hit) return null;

  return {
    t: hit.t,
    normal: hit.normal,
    point: {
      x: origin.x + dir.x * hit.t,
      y: origin.y + dir.y * hit.t,
      z: origin.z + dir.z * hit.t,
    },
    actor,
    zone,
  };
}

export function segmentBlocked(
  start: Vec3,
  end: Vec3,
  colliders: Collider[],
  clearance = 0,
): boolean {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const dz = end.z - start.z;
  const distance = Math.hypot(dx, dy, dz);
  if (distance < 1e-6) return false;

  const dir: Vec3 = { x: dx / distance, y: dy / distance, z: dz / distance };
  for (let i = 0; i < colliders.length; i += 1) {
    const collider = colliders[i];
    const box = clearance > 0 ? expandBox(collider.box, clearance) : collider.box;
    const hit = rayAABB(start, dir, box, distance);
    if (hit && hit.t < distance - 0.02) return true;
  }
  return false;
}

export function raycastActorList(
  origin: Vec3,
  dir: Vec3,
  maxDist: number,
  actors: Actor[],
  ignoreTeamOf: Actor,
): ActorRaycastHit | null {
  let nearest: ActorRaycastHit | null = null;
  for (let i = 0; i < actors.length; i += 1) {
    const actor = actors[i];
    if (actor === ignoreTeamOf || actor.team === ignoreTeamOf.team || !actor.alive) continue;
    const hit = raycastActor(origin, dir, maxDist, actor);
    if (hit && (!nearest || hit.t < nearest.t)) nearest = hit;
  }
  return nearest;
}

