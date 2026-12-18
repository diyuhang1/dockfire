import * as THREE from 'three';
import { TEAM_COLORS } from './config';
import { clamp, lerp } from './math';
import type { Team, Vec3 } from './types';

interface PooledTracer {
  mesh: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshBasicMaterial>;
  life: number;
  maxLife: number;
}

interface PooledImpact {
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  life: number;
  maxLife: number;
}

interface PooledBurst {
  mesh: THREE.Mesh<THREE.IcosahedronGeometry, THREE.MeshBasicMaterial>;
  life: number;
  maxLife: number;
}

const UP = new THREE.Vector3(0, 1, 0);
const PLANE_NORMAL = new THREE.Vector3(0, 0, 1);

function makeImpactTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas context unavailable');
  const gradient = ctx.createRadialGradient(32, 32, 2, 32, 32, 31);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.24, 'rgba(255,236,184,0.95)');
  gradient.addColorStop(0.55, 'rgba(255,159,78,0.5)');
  gradient.addColorStop(1, 'rgba(255,110,40,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 64);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export class Effects {
  private readonly tracers: PooledTracer[] = [];
  private readonly impacts: PooledImpact[] = [];
  private readonly bursts: PooledBurst[] = [];
  private tracerCursor = 0;
  private impactCursor = 0;
  private burstCursor = 0;
  private explosionLife = 0;
  private readonly explosionMaxLife = 1.1;
  private readonly explosionMesh: THREE.Mesh<THREE.IcosahedronGeometry, THREE.MeshBasicMaterial>;
  private readonly explosionLight = new THREE.PointLight(0xff8b3d, 0, 28, 2);

  private readonly tmpStart = new THREE.Vector3();
  private readonly tmpEnd = new THREE.Vector3();
  private readonly tmpDirection = new THREE.Vector3();
  private readonly tmpMidpoint = new THREE.Vector3();
  private readonly tmpNormal = new THREE.Vector3();
  private readonly tmpQuaternion = new THREE.Quaternion();

  constructor(scene: THREE.Scene) {
    const tracerGeometry = new THREE.CylinderGeometry(0.011, 0.011, 1, 5, 1, true);
    for (let i = 0; i < 28; i += 1) {
      const material = new THREE.MeshBasicMaterial({
        color: 0xffd58b,
        transparent: true,
        opacity: 0.8,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      });
      const mesh = new THREE.Mesh(tracerGeometry, material);
      mesh.visible = false;
      mesh.frustumCulled = false;
      scene.add(mesh);
      this.tracers.push({ mesh, life: 0, maxLife: 0.055 });
    }

    const impactTexture = makeImpactTexture();
    const impactGeometry = new THREE.PlaneGeometry(1, 1);
    for (let i = 0; i < 24; i += 1) {
      const material = new THREE.MeshBasicMaterial({
        map: impactTexture,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      });
      const mesh = new THREE.Mesh(impactGeometry, material);
      mesh.visible = false;
      scene.add(mesh);
      this.impacts.push({ mesh, life: 0, maxLife: 0.24 });
    }

    const burstGeometry = new THREE.IcosahedronGeometry(0.42, 1);
    for (let i = 0; i < 8; i += 1) {
      const material = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        wireframe: true,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        toneMapped: false,
      });
      const mesh = new THREE.Mesh(burstGeometry, material);
      mesh.visible = false;
      scene.add(mesh);
      this.bursts.push({ mesh, life: 0, maxLife: 0.3 });
    }

    this.explosionMesh = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.55, 1),
      new THREE.MeshBasicMaterial({
        color: 0xffb15a,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      }),
    );
    this.explosionMesh.visible = false;
    scene.add(this.explosionMesh, this.explosionLight);
  }

  spawnTracer(start: Vec3, end: Vec3): void {
    this.tmpStart.set(start.x, start.y, start.z);
    this.tmpEnd.set(end.x, end.y, end.z);
    this.tmpDirection.subVectors(this.tmpEnd, this.tmpStart);
    const length = this.tmpDirection.length();
    if (length < 0.25) return;
    this.tmpDirection.divideScalar(length);

    const tracer = this.tracers[this.tracerCursor];
    this.tracerCursor = (this.tracerCursor + 1) % this.tracers.length;
    tracer.life = tracer.maxLife;
    tracer.mesh.visible = true;
    tracer.mesh.material.opacity = 0.84;
    this.tmpMidpoint.addVectors(this.tmpStart, this.tmpEnd).multiplyScalar(0.5);
    tracer.mesh.position.copy(this.tmpMidpoint);
    tracer.mesh.scale.set(1, length, 1);
    this.tmpQuaternion.setFromUnitVectors(UP, this.tmpDirection);
    tracer.mesh.quaternion.copy(this.tmpQuaternion);
  }

  spawnImpact(point: Vec3, normal: Vec3, actorHit: boolean): void {
    const impact = this.impacts[this.impactCursor];
    this.impactCursor = (this.impactCursor + 1) % this.impacts.length;
    impact.life = impact.maxLife;
    impact.mesh.visible = true;
    impact.mesh.material.color.setHex(actorHit ? 0xff9a63 : 0xffe2aa);
    impact.mesh.material.opacity = 0.95;

    this.tmpNormal.set(normal.x, normal.y, normal.z);
    if (this.tmpNormal.lengthSq() < 1e-5) this.tmpNormal.set(0, 1, 0);
    this.tmpNormal.normalize();
    impact.mesh.position.set(
      point.x + this.tmpNormal.x * 0.014,
      point.y + this.tmpNormal.y * 0.014,
      point.z + this.tmpNormal.z * 0.014,
    );
    this.tmpQuaternion.setFromUnitVectors(PLANE_NORMAL, this.tmpNormal);
    impact.mesh.quaternion.copy(this.tmpQuaternion);
    impact.mesh.scale.setScalar(actorHit ? 0.34 : 0.25);
  }

  spawnDeathBurst(position: Vec3, team: Team): void {
    const burst = this.bursts[this.burstCursor];
    this.burstCursor = (this.burstCursor + 1) % this.bursts.length;
    burst.life = burst.maxLife;
    burst.mesh.visible = true;
    burst.mesh.material.color.setHex(TEAM_COLORS[team]);
    burst.mesh.material.opacity = 0.85;
    burst.mesh.position.set(position.x, position.y + 1.05, position.z);
    burst.mesh.scale.setScalar(0.45);
    burst.mesh.rotation.set(Math.random() * 0.5, Math.random() * Math.PI, Math.random() * 0.5);
  }

  spawnExplosion(position: Vec3): void {
    this.explosionLife = this.explosionMaxLife;
    this.explosionMesh.visible = true;
    this.explosionMesh.position.set(position.x, position.y + 0.8, position.z);
    this.explosionMesh.scale.setScalar(0.7);
    this.explosionMesh.material.opacity = 1;
    this.explosionLight.position.set(position.x, position.y + 1.2, position.z);
    this.explosionLight.intensity = 18;
  }

  reset(): void {
    for (const tracer of this.tracers) {
      tracer.life = 0;
      tracer.mesh.visible = false;
    }
    for (const impact of this.impacts) {
      impact.life = 0;
      impact.mesh.visible = false;
    }
    for (const burst of this.bursts) {
      burst.life = 0;
      burst.mesh.visible = false;
    }
    this.explosionLife = 0;
    this.explosionMesh.visible = false;
    this.explosionLight.intensity = 0;
  }

  update(dt: number): void {
    for (let i = 0; i < this.tracers.length; i += 1) {
      const tracer = this.tracers[i];
      if (tracer.life <= 0) continue;
      tracer.life -= dt;
      if (tracer.life <= 0) {
        tracer.mesh.visible = false;
        continue;
      }
      tracer.mesh.material.opacity = clamp(tracer.life / tracer.maxLife, 0, 1) * 0.84;
    }

    for (let i = 0; i < this.impacts.length; i += 1) {
      const impact = this.impacts[i];
      if (impact.life <= 0) continue;
      impact.life -= dt;
      if (impact.life <= 0) {
        impact.mesh.visible = false;
        continue;
      }
      const t = 1 - impact.life / impact.maxLife;
      impact.mesh.material.opacity = (1 - t) * 0.95;
      impact.mesh.scale.setScalar(lerp(0.22, 0.62, t));
    }

    for (let i = 0; i < this.bursts.length; i += 1) {
      const burst = this.bursts[i];
      if (burst.life <= 0) continue;
      burst.life -= dt;
      if (burst.life <= 0) {
        burst.mesh.visible = false;
        continue;
      }
      const t = 1 - burst.life / burst.maxLife;
      burst.mesh.material.opacity = (1 - t) * 0.85;
      burst.mesh.scale.setScalar(lerp(0.45, 2.7, Math.sqrt(t)));
      burst.mesh.rotation.y += dt * 1.6;
    }

    if (this.explosionLife > 0) {
      this.explosionLife -= dt;
      if (this.explosionLife <= 0) {
        this.explosionLife = 0;
        this.explosionMesh.visible = false;
        this.explosionLight.intensity = 0;
      } else {
        const t = 1 - this.explosionLife / this.explosionMaxLife;
        this.explosionMesh.material.opacity = (1 - t) * 0.92;
        this.explosionMesh.scale.setScalar(lerp(0.7, 9.5, Math.sqrt(t)));
        this.explosionLight.intensity = (1 - t) * 18;
      }
    }
  }
}
