import { HALF_ARENA } from './config';
import { makeBox, overlaps, segmentBlocked } from './collision';
import type { Collider, Vec3 } from './types';

const CELL_SIZE = 2;
const GRID_MARGIN = 2;
const NODE_CLEARANCE = 0.42;
const PATH_CLEARANCE = 0.32;
const PATH_HEIGHT = 0.9;

class MinHeap {
  private nodes: number[] = [];
  private scores: number[] = [];

  get size(): number {
    return this.nodes.length;
  }

  push(node: number, score: number): void {
    this.nodes.push(node);
    this.scores.push(score);
    let index = this.nodes.length - 1;
    while (index > 0) {
      const parent = (index - 1) >> 1;
      if (this.scores[parent] <= this.scores[index]) break;
      this.swap(parent, index);
      index = parent;
    }
  }

  pop(): number {
    const top = this.nodes[0];
    const lastNode = this.nodes.pop()!;
    const lastScore = this.scores.pop()!;
    if (this.nodes.length > 0) {
      this.nodes[0] = lastNode;
      this.scores[0] = lastScore;
      let index = 0;
      while (true) {
        const left = index * 2 + 1;
        const right = left + 1;
        let smallest = index;
        if (left < this.nodes.length && this.scores[left] < this.scores[smallest]) smallest = left;
        if (right < this.nodes.length && this.scores[right] < this.scores[smallest]) smallest = right;
        if (smallest === index) break;
        this.swap(index, smallest);
        index = smallest;
      }
    }
    return top;
  }

  private swap(a: number, b: number): void {
    const node = this.nodes[a];
    this.nodes[a] = this.nodes[b];
    this.nodes[b] = node;
    const score = this.scores[a];
    this.scores[a] = this.scores[b];
    this.scores[b] = score;
  }
}

export class NavGrid {
  private readonly nodes: Vec3[] = [];
  private readonly adjacency: number[][] = [];
  private readonly validNodeIndices: number[] = [];
  private readonly cols: number;
  private readonly rows: number;
  private readonly origin: number;

  constructor(private readonly colliders: Collider[]) {
    const usable = HALF_ARENA - GRID_MARGIN;
    this.origin = -usable;
    this.cols = Math.floor((usable * 2) / CELL_SIZE) + 1;
    this.rows = this.cols;

    for (let row = 0; row < this.rows; row += 1) {
      for (let col = 0; col < this.cols; col += 1) {
        const x = this.origin + col * CELL_SIZE;
        const z = this.origin + row * CELL_SIZE;
        this.nodes.push({ x, y: 0, z });
        this.adjacency.push([]);
        if (this.isWalkable(x, z)) {
          this.validNodeIndices.push(this.nodes.length - 1);
        }
      }
    }

    this.buildAdjacency();
  }

  get nodeCount(): number {
    return this.nodes.length;
  }

  get walkableNodeCount(): number {
    return this.validNodeIndices.length;
  }

  private isWalkable(x: number, z: number): boolean {
    const box = makeBox(
      x - NODE_CLEARANCE,
      0.18,
      z - NODE_CLEARANCE,
      x + NODE_CLEARANCE,
      1.72,
      z + NODE_CLEARANCE,
    );
    for (let i = 0; i < this.colliders.length; i += 1) {
      const collider = this.colliders[i];
      if (collider.kind === 'floor') continue;
      if (overlaps(box, collider.box)) return false;
    }
    return true;
  }

  private buildAdjacency(): void {
    const validSet = new Set(this.validNodeIndices);
    const dirs = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
      [1, 1],
      [1, -1],
      [-1, 1],
      [-1, -1],
    ] as const;

    for (const index of this.validNodeIndices) {
      const row = Math.floor(index / this.cols);
      const col = index % this.cols;
      for (const [dc, dr] of dirs) {
        const nc = col + dc;
        const nr = row + dr;
        if (nc < 0 || nr < 0 || nc >= this.cols || nr >= this.rows) continue;
        const neighbor = nr * this.cols + nc;
        if (!validSet.has(neighbor)) continue;
        if (dc !== 0 && dr !== 0) {
          const cardA = row * this.cols + nc;
          const cardB = nr * this.cols + col;
          if (!validSet.has(cardA) || !validSet.has(cardB)) continue;
        }
        const from = this.nodes[index];
        const to = this.nodes[neighbor];
        if (
          segmentBlocked(
            { x: from.x, y: PATH_HEIGHT, z: from.z },
            { x: to.x, y: PATH_HEIGHT, z: to.z },
            this.colliders,
            PATH_CLEARANCE,
          )
        ) {
          continue;
        }
        this.adjacency[index].push(neighbor);
      }
    }
  }

  private nearestNode(point: Vec3): number {
    const nearest: Array<{ index: number; distSq: number }> = [];
    for (let i = 0; i < this.validNodeIndices.length; i += 1) {
      const index = this.validNodeIndices[i];
      const node = this.nodes[index];
      const dx = node.x - point.x;
      const dz = node.z - point.z;
      const distSq = dx * dx + dz * dz;
      if (nearest.length < 12 || distSq < nearest[nearest.length - 1].distSq) {
        let insertAt = nearest.length;
        while (insertAt > 0 && nearest[insertAt - 1].distSq > distSq) insertAt -= 1;
        nearest.splice(insertAt, 0, { index, distSq });
        if (nearest.length > 12) nearest.pop();
      }
    }

    if (nearest.length === 0) return -1;
    const start = { x: point.x, y: PATH_HEIGHT, z: point.z };
    for (const candidate of nearest) {
      const node = this.nodes[candidate.index];
      if (
        !segmentBlocked(
          start,
          { x: node.x, y: PATH_HEIGHT, z: node.z },
          this.colliders,
          PATH_CLEARANCE - 0.08,
        )
      ) {
        return candidate.index;
      }
    }
    return nearest[0].index;
  }

  private heuristic(a: number, b: number): number {
    const na = this.nodes[a];
    const nb = this.nodes[b];
    return Math.hypot(na.x - nb.x, na.z - nb.z);
  }

  private reconstruct(cameFrom: Int32Array, current: number): number[] {
    const path = [current];
    let cursor = current;
    while (cameFrom[cursor] !== -1) {
      cursor = cameFrom[cursor];
      path.push(cursor);
    }
    path.reverse();
    return path;
  }

  findPath(from: Vec3, to: Vec3): Vec3[] {
    const start = this.nearestNode(from);
    const goal = this.nearestNode(to);
    if (start < 0 || goal < 0) return [];
    if (start === goal) return this.appendExactGoal([this.nodes[start]], to);

    const gScore = new Float32Array(this.nodes.length);
    gScore.fill(Infinity);
    const cameFrom = new Int32Array(this.nodes.length);
    cameFrom.fill(-1);
    const closed = new Uint8Array(this.nodes.length);
    const open = new MinHeap();
    const openScores = new Float32Array(this.nodes.length);
    openScores.fill(Infinity);

    gScore[start] = 0;
    openScores[start] = this.heuristic(start, goal);
    open.push(start, openScores[start]);

    let found = false;
    while (open.size > 0) {
      const current = open.pop();
      if (closed[current]) continue;
      if (current === goal) {
        found = true;
        break;
      }
      closed[current] = 1;

      const neighbors = this.adjacency[current];
      for (let i = 0; i < neighbors.length; i += 1) {
        const neighbor = neighbors[i];
        if (closed[neighbor]) continue;
        const currentPoint = this.nodes[current];
        const neighborPoint = this.nodes[neighbor];
        const step = Math.hypot(neighborPoint.x - currentPoint.x, neighborPoint.z - currentPoint.z);
        const tentative = gScore[current] + step;
        if (tentative < gScore[neighbor]) {
          cameFrom[neighbor] = current;
          gScore[neighbor] = tentative;
          const f = tentative + this.heuristic(neighbor, goal);
          if (f < openScores[neighbor]) {
            openScores[neighbor] = f;
            open.push(neighbor, f);
          }
        }
      }
    }

    if (!found) {
      if (
        !segmentBlocked(
          { x: from.x, y: PATH_HEIGHT, z: from.z },
          { x: to.x, y: PATH_HEIGHT, z: to.z },
          this.colliders,
          PATH_CLEARANCE,
        )
      ) {
        return [{ x: to.x, y: 0, z: to.z }];
      }
      return [];
    }

    const indices = this.reconstruct(cameFrom, goal);
    const raw = indices.map((index) => ({ x: this.nodes[index].x, y: 0, z: this.nodes[index].z }));
    const smoothed = this.smoothPath(from, raw);
    return this.appendExactGoal(smoothed, to);
  }

  private smoothPath(from: Vec3, raw: Vec3[]): Vec3[] {
    if (raw.length <= 1) return raw;
    const result: Vec3[] = [];
    let anchor = { x: from.x, y: PATH_HEIGHT, z: from.z };
    let index = 0;

    while (index < raw.length) {
      let furthest = index;
      for (let j = raw.length - 1; j > index; j -= 1) {
        const target = { x: raw[j].x, y: PATH_HEIGHT, z: raw[j].z };
        if (!segmentBlocked(anchor, target, this.colliders, PATH_CLEARANCE)) {
          furthest = j;
          break;
        }
      }
      const next = raw[furthest];
      result.push(next);
      anchor = { x: next.x, y: PATH_HEIGHT, z: next.z };
      index = furthest + 1;
    }
    return result;
  }

  private appendExactGoal(path: Vec3[], goal: Vec3): Vec3[] {
    if (path.length === 0) return path;
    const last = path[path.length - 1];
    const distance = Math.hypot(last.x - goal.x, last.z - goal.z);
    if (distance < 0.35) return path;

    const goalBox = makeBox(
      goal.x - PATH_CLEARANCE,
      0.18,
      goal.z - PATH_CLEARANCE,
      goal.x + PATH_CLEARANCE,
      1.72,
      goal.z + PATH_CLEARANCE,
    );
    for (const collider of this.colliders) {
      if (collider.kind === 'floor') continue;
      if (overlaps(goalBox, collider.box)) return path;
    }

    if (
      !segmentBlocked(
        { x: last.x, y: PATH_HEIGHT, z: last.z },
        { x: goal.x, y: PATH_HEIGHT, z: goal.z },
        this.colliders,
        PATH_CLEARANCE,
      )
    ) {
      return [...path, { x: goal.x, y: 0, z: goal.z }];
    }
    return path;
  }

  randomNode(): Vec3 {
    const index = this.validNodeIndices[Math.floor(Math.random() * this.validNodeIndices.length)];
    const node = this.nodes[index];
    return { x: node.x, y: 0, z: node.z };
  }
}
