import * as THREE from 'three';
import { buildArena, type ArenaData, type SpawnPoint } from './arena';
import { AudioEngine } from './audio';
import { Bot, type BotContext, type BotOptions } from './bot';
import { raycastActorList, raycastWorld } from './collision';
import {
  BOT_DAMAGE_SCALE,
  BOT_RESPAWN_TIME,
  MATCH_KILLS,
  MAX_SHOT_DISTANCE,
  PLAYER_RESPAWN_TIME,
} from './config';
import { Effects } from './effects';
import { HUD, type HudState, type KillFeedEntry } from './hud';
import { Input, type InputAction } from './input';
import { clamp, flatDistance } from './math';
import { NavGrid } from './nav';
import { Player, type PlayerEvents } from './player';
import { TouchControls } from './touch-controls';
import type { Actor, Team, Vec3, WeaponId } from './types';
import { ViewModel } from './viewmodel';
import {
  WEAPONS,
  applySpreadToDirection,
  getFalloffMultiplier,
  type WeaponDefinition,
} from './weapons';

type GamePhase = 'menu' | 'playing' | 'ended';

const BOT_SPECS: BotOptions[] = [
  { id: 'ally-1', name: 'SABLE', team: 'CT', accuracy: 0.98, reactionTime: 0.36, speedScale: 0.97 },
  { id: 'ally-2', name: 'TORQUE', team: 'CT', accuracy: 1.08, reactionTime: 0.44, speedScale: 0.92 },
  { id: 'enemy-1', name: 'VIPER', team: 'T', accuracy: 0.88, reactionTime: 0.3, speedScale: 1.0 },
  { id: 'enemy-2', name: 'BRICK', team: 'T', accuracy: 1.1, reactionTime: 0.42, speedScale: 0.9 },
  { id: 'enemy-3', name: 'MAKO', team: 'T', accuracy: 0.82, reactionTime: 0.27, speedScale: 1.08 },
];

export class Game {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly viewModel = new ViewModel();
  private readonly arena: ArenaData;
  private readonly nav: NavGrid;
  private readonly effects: Effects;
  private readonly player: Player;
  private readonly bots: Bot[] = [];
  private readonly actors: Actor[] = [];
  private readonly input: Input;
  private readonly touchControls: TouchControls | null;
  private readonly audio = new AudioEngine();
  private readonly hud: HUD;
  private readonly botContext: BotContext;
  private readonly playerEvents: PlayerEvents;
  private readonly portraitQuery = window.matchMedia('(orientation: portrait)');

  private phase: GamePhase = 'menu';
  private paused = true;
  private hasStarted = false;
  private scores: Record<Team, number> = { CT: 0, T: 0 };
  private playerKills = 0;
  private playerDeaths = 0;
  private playerHeadshots = 0;
  private matchTime = 0;
  private lastFrameTime = 0;

  private readonly tmpForward = new THREE.Vector3();

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.autoClear = false;
    this.renderer.setClearColor(0x000000, 0);

    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(76, aspect, 0.05, 180);
    this.camera.rotation.order = 'YXZ';
    this.viewModel.setAspect(aspect);

    this.arena = buildArena(this.scene);
    this.nav = new NavGrid(this.arena.colliders);
    this.effects = new Effects(this.scene);
    this.hud = new HUD();
    this.input = new Input(canvas);
    this.touchControls = this.input.isTouchDevice ? new TouchControls(this.input) : null;
    document.documentElement.classList.toggle('touch-mode', this.input.isTouchDevice);
    this.hud.setTouchMode(this.input.isTouchDevice);
    this.player = new Player(this.camera);
    this.actors.push(this.player);

    for (const spec of BOT_SPECS) {
      const bot = new Bot(spec, { x: 0, z: 0, yaw: 0 });
      bot.addToScene(this.scene);
      this.bots.push(bot);
      this.actors.push(bot);
    }

    this.botContext = {
      colliders: this.arena.colliders,
      nav: this.nav,
      actors: this.actors,
      patrolPoints: this.arena.patrolPoints,
      fireShot: (shooter, origin, aimDir, spreadRad, weaponId) =>
        this.handleBotShoot(shooter, origin, aimDir, spreadRad, weaponId),
      playFootstep: (position, volume) => this.handleBotFootstep(position, volume),
    };

    this.playerEvents = {
      onShoot: (weapon, spreadRad) => this.handlePlayerShoot(weapon, spreadRad),
      onDryFire: () => this.audio.playDryFire(),
      onReloadStart: (weapon) => this.audio.playReload(weapon.reloadTime),
      onReloadEnd: () => this.audio.playUiClick(),
      onSwitch: () => this.audio.playUiClick(),
      onFootstep: (speedRatio, crouched, walking) =>
        this.audio.playFootstep(speedRatio, crouched, walking, 0),
      onJump: () => this.audio.playJump(),
      onLand: (speed) => this.audio.playLand(speed),
    };

    this.placeActorsInitial();

    this.hud.onDeploy = () => this.handleDeployClick();
    this.hud.onRematch = () => this.handleRematchClick();
    this.hud.onPause = () => this.handlePauseClick();
    this.input.onPointerLockChange = (locked) => this.handlePointerLockChange(locked);
    this.input.onPointerLockError = () => this.handlePointerLockError();
    this.input.onAction = (action) => this.handleAction(action);
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('blur', this.handleWindowBlur);
    window.visualViewport?.addEventListener('resize', this.handleResize);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    this.portraitQuery.addEventListener('change', this.handleOrientationChange);

    this.hud.showOverlay(false);
    this.hud.showHud(false);
    this.lastFrameTime = performance.now();
    requestAnimationFrame(this.loop);
  }

  private placeActorsInitial(): void {
    const ctSpawns = this.arena.spawns.CT;
    const tSpawns = this.arena.spawns.T;
    this.player.setSpawn(ctSpawns[0]);

    let allyIndex = 0;
    let enemyIndex = 0;
    for (const bot of this.bots) {
      if (bot.team === 'CT') {
        bot.respawn(ctSpawns[1 + allyIndex] ?? ctSpawns[0]);
        allyIndex += 1;
      } else {
        bot.respawn(tSpawns[enemyIndex] ?? tSpawns[0]);
        enemyIndex += 1;
      }
    }
  }

  private chooseSpawn(team: Team, avoid: Actor): SpawnPoint {
    const spawns = this.arena.spawns[team];
    let best = spawns[0];
    let bestScore = -Infinity;

    for (const spawn of spawns) {
      let nearest = 40;
      for (const actor of this.actors) {
        if (actor === avoid || !actor.alive) continue;
        const dx = actor.position.x - spawn.x;
        const dz = actor.position.z - spawn.z;
        nearest = Math.min(nearest, Math.hypot(dx, dz));
      }
      const score = nearest + Math.random() * 0.75;
      if (score > bestScore) {
        bestScore = score;
        best = spawn;
      }
    }
    return best;
  }

  private handleDeployClick(): void {
    this.audio.unlock();
    this.audio.playUiClick();
    if (this.phase === 'ended') return;
    if (this.input.isTouchDevice) {
      if (this.phase === 'menu') this.phase = 'playing';
      this.beginTouchPlay();
      return;
    }
    if (this.phase === 'menu') {
      this.phase = 'playing';
      this.paused = true;
    }
    this.input.requestPointerLock();
  }

  private handleRematchClick(): void {
    this.audio.unlock();
    this.audio.playUiClick();
    this.resetMatch();
    this.phase = 'playing';
    if (this.input.isTouchDevice) {
      this.beginTouchPlay();
      return;
    }
    this.paused = true;
    this.hud.hideMatchEnd();
    this.input.requestPointerLock();
  }

  private beginTouchPlay(): void {
    if (this.phase === 'ended') return;
    this.paused = false;
    this.hasStarted = true;
    this.hud.hideOverlay();
    this.hud.hideMatchEnd();
    this.hud.showHud(true);
    this.audio.unlock();
    this.lastFrameTime = performance.now();
    this.touchControls?.setActive(true);
  }

  private handlePauseClick(): void {
    if (!this.input.isTouchDevice || this.phase !== 'playing' || this.paused) return;
    this.pauseForInterruption();
  }

  private pauseForInterruption(): void {
    if (this.phase !== 'playing' || this.paused) return;
    this.paused = true;
    this.touchControls?.setActive(false);
    this.hud.showOverlay(this.hasStarted, 'Paused · Tap RESUME OPERATION to continue');
  }

  private resetMatch(): void {
    this.scores = { CT: 0, T: 0 };
    this.playerKills = 0;
    this.playerDeaths = 0;
    this.playerHeadshots = 0;
    this.matchTime = 0;
    this.effects.reset();
    this.hud.reset();
    this.placeActorsInitial();
  }

  private handlePointerLockChange(locked: boolean): void {
    if (locked) {
      if (this.phase === 'ended') {
        this.input.exitPointerLock();
        return;
      }
      this.paused = false;
      this.hasStarted = true;
      this.hud.hideOverlay();
      this.hud.hideMatchEnd();
      this.hud.showHud(true);
      this.audio.unlock();
      this.lastFrameTime = performance.now();
      return;
    }

    if (this.phase === 'playing') {
      this.paused = true;
      this.hud.showOverlay(this.hasStarted);
    }
  }

  private handlePointerLockError(): void {
    if (this.phase !== 'playing') return;
    this.paused = true;
    this.hud.showOverlay(
      this.hasStarted,
      'Pointer lock was blocked. Click again to capture the mouse.',
    );
  }

  private handleWindowBlur = (): void => {
    if (this.input.isTouchDevice) this.pauseForInterruption();
  };

  private handleVisibilityChange = (): void => {
    if (document.hidden && this.input.isTouchDevice) this.pauseForInterruption();
  };

  private handleOrientationChange = (): void => {
    if (this.input.isTouchDevice && this.portraitQuery.matches) this.pauseForInterruption();
  };

  private handleAction(action: InputAction): void {
    if (action === 'mute') {
      const muted = this.audio.toggleMute();
      if (!muted) this.audio.playUiClick();
      return;
    }

    if (this.phase !== 'playing' || this.paused || !this.player.alive) return;
    this.player.handleAction(action, this.playerEvents);
  }

  private handleResize = (): void => {
    const width = window.innerWidth;
    const height = Math.max(1, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.viewModel.setAspect(width / height);
  };

  private getPan(position: Vec3): number {
    const dx = position.x - this.player.position.x;
    const dz = position.z - this.player.position.z;
    const distance = Math.hypot(dx, dz) || 1;
    const rightX = Math.cos(this.player.yaw);
    const rightZ = -Math.sin(this.player.yaw);
    return clamp(((dx * rightX + dz * rightZ) / distance) * 0.82, -1, 1);
  }

  private damageAngleFrom(source: Vec3): number {
    const dx = source.x - this.player.position.x;
    const dz = source.z - this.player.position.z;
    const forwardX = -Math.sin(this.player.yaw);
    const forwardZ = -Math.cos(this.player.yaw);
    const rightX = Math.cos(this.player.yaw);
    const rightZ = -Math.sin(this.player.yaw);
    const forward = dx * forwardX + dz * forwardZ;
    const right = dx * rightX + dz * rightZ;
    return (Math.atan2(right, forward) * 180) / Math.PI;
  }

  private alertBotsToNoise(shooter: Actor, position: Vec3, radius: number): void {
    for (const bot of this.bots) {
      if (!bot.alive || bot.team === shooter.team) continue;
      if (flatDistance(bot.position, position) <= radius) {
        bot.hearNoise(position, shooter.team);
      }
    }
  }

  private handlePlayerShoot(weapon: WeaponDefinition, spreadRad: number): void {
    this.viewModel.triggerShot();
    this.audio.playShot(weapon.id, 0.93, 0);

    const origin: Vec3 = {
      x: this.camera.position.x,
      y: this.camera.position.y,
      z: this.camera.position.z,
    };
    const forward = this.camera.getWorldDirection(this.tmpForward);
    const rightX = Math.cos(this.player.yaw);
    const rightZ = -Math.sin(this.player.yaw);
    const tracerStart: Vec3 = {
      x: origin.x + forward.x * 0.62 + rightX * 0.16,
      y: origin.y + forward.y * 0.62 - 0.11,
      z: origin.z + forward.z * 0.62 + rightZ * 0.16,
    };

    this.resolveShot(
      this.player,
      origin,
      { x: forward.x, y: forward.y, z: forward.z },
      spreadRad,
      weapon,
      tracerStart,
    );
    this.alertBotsToNoise(this.player, origin, weapon.id === 'rifle' ? 28 : 18);
  }

  private handleBotShoot(
    bot: Bot,
    origin: Vec3,
    aimDir: Vec3,
    spreadRad: number,
    weaponId: WeaponId,
  ): void {
    const weapon = WEAPONS[weaponId];
    const dx = origin.x - this.player.position.x;
    const dy = origin.y - (this.player.position.y + 1.5);
    const dz = origin.z - this.player.position.z;
    const distance = Math.hypot(dx, dy, dz);
    this.audio.playWorldShot(weaponId, distance, this.getPan(origin));

    this.resolveShot(bot, origin, aimDir, spreadRad, weapon, origin);
    this.alertBotsToNoise(bot, origin, 22);
  }

  private handleBotFootstep(position: Vec3, volume: number): void {
    const distance = Math.hypot(
      position.x - this.player.position.x,
      position.z - this.player.position.z,
    );
    if (distance > 24) return;
    const attenuation = clamp(1 / (1 + distance * 0.13), 0.06, 0.9);
    this.audio.playFootstep(volume, false, false, this.getPan(position), attenuation);
  }

  private resolveShot(
    shooter: Actor,
    origin: Vec3,
    aimDir: Vec3,
    spreadRad: number,
    weapon: WeaponDefinition,
    tracerStart: Vec3,
  ): void {
    const dir = applySpreadToDirection(aimDir, spreadRad);
    const worldHit = raycastWorld(origin, dir, MAX_SHOT_DISTANCE, this.arena.colliders);
    const actorHit = raycastActorList(origin, dir, MAX_SHOT_DISTANCE, this.actors, shooter);

    if (actorHit && (!worldHit || actorHit.t < worldHit.t)) {
      this.effects.spawnTracer(tracerStart, actorHit.point);
      this.effects.spawnImpact(actorHit.point, { x: -dir.x, y: -dir.y, z: -dir.z }, true);
      const baseDamage =
        weapon.damage *
        getFalloffMultiplier(weapon, actorHit.t) *
        (shooter.isPlayer ? 1 : BOT_DAMAGE_SCALE);
      this.applyHit(shooter, actorHit.actor, baseDamage, actorHit.zone, weapon);
      return;
    }

    if (worldHit) {
      this.effects.spawnTracer(tracerStart, worldHit.point);
      this.effects.spawnImpact(worldHit.point, worldHit.normal, false);
      return;
    }

    const end: Vec3 = {
      x: origin.x + dir.x * MAX_SHOT_DISTANCE,
      y: origin.y + dir.y * MAX_SHOT_DISTANCE,
      z: origin.z + dir.z * MAX_SHOT_DISTANCE,
    };
    this.effects.spawnTracer(tracerStart, end);
  }

  private applyHit(
    attacker: Actor,
    target: Actor,
    baseDamage: number,
    zone: 'head' | 'body',
    weapon: WeaponDefinition,
  ): void {
    if (!target.alive || target === attacker || attacker.team === target.team) return;

    let damage = baseDamage;
    const headshot = zone === 'head' && !target.helmet;
    if (headshot) damage *= weapon.headMultiplier;

    if (target.armor > 0) {
      const absorbed = damage * 0.5;
      target.armor = Math.max(0, target.armor - absorbed);
      damage -= absorbed;
    }
    damage = Math.max(1, damage);
    target.health = Math.max(0, target.health - damage);

    if (target === this.player) {
      this.player.addShake(clamp(damage / 34, 0.35, 1.25));
      this.hud.showDamageDirection(
        this.damageAngleFrom(attacker.position),
        clamp(damage / 28, 0.5, 1),
      );
      this.audio.playHurt();
    } else if (target instanceof Bot) {
      target.onDamaged(attacker);
    }

    if (attacker === this.player) {
      this.hud.showHitmarker(headshot, target.health <= 0);
      this.audio.playHit(headshot, target.health <= 0);
    }

    if (target.health <= 0) {
      this.killActor(target, attacker, weapon, headshot);
    }
  }

  private killActor(
    victim: Actor,
    killer: Actor,
    weapon: WeaponDefinition,
    headshot: boolean,
  ): void {
    if (!victim.alive) return;

    if (victim instanceof Bot) {
      victim.kill();
      victim.respawnTimer = BOT_RESPAWN_TIME;
      this.effects.spawnDeathBurst(victim.position, victim.team);
    } else {
      this.player.kill();
      this.player.respawnTimer = PLAYER_RESPAWN_TIME;
    }

    if (killer.team !== victim.team) {
      this.scores[killer.team] += 1;
    }

    if (killer === this.player) {
      this.playerKills += 1;
      if (headshot) this.playerHeadshots += 1;
      this.audio.playKill();
    }
    if (victim === this.player) {
      this.playerDeaths += 1;
    }

    const entry: KillFeedEntry = {
      killerName: killer.name,
      killerTeam: killer.team,
      victimName: victim.name,
      victimTeam: victim.team,
      weapon: weapon.shortName,
      headshot,
      playerInvolved: killer === this.player || victim === this.player,
    };
    this.hud.addKill(entry);

    if (this.scores.CT >= MATCH_KILLS) this.endMatch('CT');
    else if (this.scores.T >= MATCH_KILLS) this.endMatch('T');
  }

  private endMatch(winner: Team): void {
    if (this.phase === 'ended') return;
    this.phase = 'ended';
    this.paused = true;
    this.touchControls?.setActive(false);
    this.input.exitPointerLock();
    this.hud.showMatchEnd({
      winner,
      ctScore: this.scores.CT,
      tScore: this.scores.T,
      playerKills: this.playerKills,
      playerDeaths: this.playerDeaths,
      playerHeadshots: this.playerHeadshots,
    });
  }

  private respawnPlayer(): void {
    this.player.setSpawn(this.chooseSpawn('CT', this.player));
    this.audio.playRespawn();
  }

  private respawnBot(bot: Bot): void {
    bot.respawn(this.chooseSpawn(bot.team, bot));
  }

  private updateRespawns(dt: number): void {
    if (this.phase !== 'playing') return;

    if (!this.player.alive) {
      this.player.respawnTimer -= dt;
      if (this.player.respawnTimer <= 0) this.respawnPlayer();
    }

    for (const bot of this.bots) {
      if (!bot.alive) {
        bot.respawnTimer -= dt;
        if (bot.respawnTimer <= 0) this.respawnBot(bot);
      }
    }
  }

  private updateSimulation(dt: number): void {
    this.matchTime += dt;

    this.player.update(dt, this.input, this.arena.colliders, this.playerEvents);
    for (const bot of this.bots) {
      if (bot.alive) bot.update(dt, this.botContext);
    }
    this.updateRespawns(dt);
    this.effects.update(dt);

    this.viewModel.update(dt, {
      weaponId: this.player.activeWeapon,
      alive: this.player.alive,
      reloadProgress: this.player.reloadProgress,
      switchProgress: this.player.switchProgress,
      speedRatio: this.player.speedRatio,
      grounded: this.player.grounded,
      crouchAmount: this.player.crouchT,
      lookDeltaX: this.player.lookDeltaX,
      lookDeltaY: this.player.lookDeltaY,
      landingKick: this.player.landingKick,
      time: this.matchTime,
    });

    const weapon = this.player.getActiveWeapon();
    const hudState: HudState = {
      ctScore: this.scores.CT,
      tScore: this.scores.T,
      alive: this.player.alive,
      respawnRemaining: this.player.alive ? 0 : Math.max(0, this.player.respawnTimer),
      health: this.player.health,
      armor: this.player.armor,
      activeWeapon: this.player.activeWeapon,
      weaponName: weapon.name,
      weaponMode: weapon.mode.toUpperCase(),
      ammo: this.player.ammo,
      reloadProgress: Math.max(0, this.player.reloadProgress),
      reloading: this.player.reloadProgress >= 0,
      switchProgress: Math.max(0, this.player.switchProgress),
      spreadRad: this.player.getDisplaySpreadRad(),
      fovDeg: this.camera.fov,
      crouching: this.player.crouching,
      walking: this.player.walking,
      speedRatio: this.player.speedRatio,
      muted: this.audio.isMuted,
    };
    this.hud.update(dt, hudState);
  }

  private render(): void {
    this.renderer.clear(true, true, true);
    this.renderer.render(this.scene, this.camera);
    if (this.phase === 'playing' && this.player.alive) {
      this.renderer.clearDepth();
      this.renderer.render(this.viewModel.scene, this.viewModel.camera);
    }
  }

  private readonly loop = (now: number): void => {
    requestAnimationFrame(this.loop);
    const elapsed = (now - this.lastFrameTime) / 1000;
    this.lastFrameTime = now;
    const dt = Math.min(0.05, Math.max(0.001, elapsed));

    if (this.phase === 'playing' && !this.paused) {
      this.updateSimulation(dt);
    }
    this.render();
  };
}
