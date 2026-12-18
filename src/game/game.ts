import * as THREE from 'three';
import { buildArena, type ArenaData, type SpawnPoint } from './arena';
import { AudioEngine } from './audio';
import { bombBeepInterval, isInBombSite, isNearPlantedBomb } from './bomb';
import { Bot, type BotContext, type BotOptions } from './bot';
import { raycastActorList, raycastWorld } from './collision';
import {
  BOT_DAMAGE_SCALE,
  BOT_RESPAWN_TIME,
  MATCH_KILLS,
  MAX_SHOT_DISTANCE,
  PLAYER_RESPAWN_TIME,
} from './config';
import {
  BUY_ITEMS,
  addKillReward,
  applyRoundEconomy,
  buyItem,
  cloneLoadout,
  createInitialEconomy,
  settleLoadout,
  type BuyItemId,
  type EconomyState,
  type Loadout,
} from './economy';
import { Effects } from './effects';
import {
  HUD,
  type HudBombState,
  type HudRoundState,
  type HudState,
  type KillFeedEntry,
} from './hud';
import { Input, type InputAction } from './input';
import { clamp, flatDistance } from './math';
import { BombMatch, createBombMatchSummary, createDeathmatchSummary } from './match';
import { NavGrid } from './nav';
import { Player, type PlayerEvents } from './player';
import { TouchControls } from './touch-controls';
import type { Actor, GameMode, Team, Vec3, WeaponId } from './types';
import { ViewModel } from './viewmodel';
import {
  WEAPONS,
  applySpreadToDirection,
  getFalloffMultiplier,
  type WeaponDefinition,
} from './weapons';

type GamePhase = 'menu' | 'playing' | 'ended';

interface BombMarkerRig {
  group: THREE.Group;
  led: THREE.Mesh;
  ledMaterial: THREE.MeshBasicMaterial;
  light: THREE.PointLight;
}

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
  private readonly bombMatch = new BombMatch();
  private readonly bombMarker: THREE.Group;
  private readonly bombLed: THREE.Mesh;
  private readonly bombLedMaterial: THREE.MeshBasicMaterial;
  private readonly bombLight: THREE.PointLight;

  private phase: GamePhase = 'menu';
  private mode: GameMode = 'bomb';
  private paused = true;
  private hasStarted = false;
  private buyMenuOpen = false;
  private scores: Record<Team, number> = { CT: 0, T: 0 };
  private economy: EconomyState = createInitialEconomy();
  private playerKills = 0;
  private playerDeaths = 0;
  private playerHeadshots = 0;
  private matchTime = 0;
  private lastFrameTime = 0;
  private spectatingName: string | null = null;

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

    const bombRig = this.createBombMarker();
    this.bombMarker = bombRig.group;
    this.bombLed = bombRig.led;
    this.bombLedMaterial = bombRig.ledMaterial;
    this.bombLight = bombRig.light;
    this.scene.add(this.bombMarker);

    this.botContext = {
      colliders: this.arena.colliders,
      nav: this.nav,
      actors: this.actors,
      patrolPoints: this.arena.patrolPoints,
      siteA: this.arena.siteA,
      bomb: null,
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

    this.hud.onDeploy = () => this.handleDeployClick();
    this.hud.onRematch = () => this.handleRematchClick();
    this.hud.onChangeMode = () => this.handleChangeModeClick();
    this.hud.onPause = () => this.handlePauseClick();
    this.hud.onModeSelect = (mode) => this.handleModeSelect(mode);
    this.hud.onBuyItem = (itemId) => this.handleBuyItem(itemId);
    this.hud.onCloseBuyMenu = () => this.closeBuyMenu(true);
    this.input.onPointerLockChange = (locked) => this.handlePointerLockChange(locked);
    this.input.onPointerLockError = () => this.handlePointerLockError();
    this.input.onAction = (action) => this.handleAction(action);
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('blur', this.handleWindowBlur);
    window.visualViewport?.addEventListener('resize', this.handleResize);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    this.portraitQuery.addEventListener('change', this.handleOrientationChange);

    this.mode = this.hud.getSelectedMode();
    this.resetMatch();
    this.hud.showOverlay(false);
    this.hud.showHud(false);
    this.lastFrameTime = performance.now();
    requestAnimationFrame(this.loop);
  }

  private createBombMarker(): BombMarkerRig {
    const group = new THREE.Group();
    group.name = 'planted-bomb';

    const body = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.24, 0.32),
      new THREE.MeshStandardMaterial({ color: 0x2b3138, roughness: 0.6, metalness: 0.26 }),
    );
    body.position.y = 0.12;
    body.castShadow = true;

    const strap = new THREE.Mesh(
      new THREE.BoxGeometry(0.5, 0.055, 0.34),
      new THREE.MeshStandardMaterial({
        color: 0xffb347,
        emissive: 0x5f2f00,
        emissiveIntensity: 0.55,
        roughness: 0.5,
      }),
    );
    strap.position.y = 0.11;

    const ledMaterial = new THREE.MeshBasicMaterial({ color: 0xff4030, toneMapped: false });
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), ledMaterial);
    led.position.set(0.12, 0.27, 0.07);

    const light = new THREE.PointLight(0xff4a35, 0, 4.5, 2);
    light.position.set(0, 0.38, 0);

    group.add(body, strap, led, light);
    group.visible = false;
    return { group, led, ledMaterial, light };
  }

  private handleModeSelect(mode: GameMode): void {
    if (this.phase !== 'menu') return;
    this.mode = mode;
    this.resetMatch();
    this.hud.setSelectedMode(mode);
  }

  private handleDeployClick(): void {
    this.audio.unlock();
    this.audio.playUiClick();
    if (this.phase === 'ended') return;
    if (this.phase === 'menu') {
      this.mode = this.hud.getSelectedMode();
      this.resetMatch();
      this.phase = 'playing';
    }
    if (this.input.isTouchDevice) {
      this.beginTouchPlay();
      return;
    }
    this.paused = true;
    this.hud.hideMatchEnd();
    this.input.requestPointerLock();
  }

  private handleRematchClick(): void {
    this.audio.unlock();
    this.audio.playUiClick();
    this.resetMatch();
    this.phase = 'playing';
    this.hud.hideMatchEnd();
    this.hud.hideOverlay();
    if (this.input.isTouchDevice) {
      this.beginTouchPlay();
      return;
    }
    this.paused = true;
    this.input.requestPointerLock();
  }

  private handleChangeModeClick(): void {
    this.audio.unlock();
    this.audio.playUiClick();
    this.closeBuyMenu(false);
    this.phase = 'menu';
    this.paused = true;
    this.hasStarted = false;
    this.touchControls?.setActive(false);
    this.input.exitPointerLock();
    this.hud.hideMatchEnd();
    this.hud.showHud(false);
    this.hud.setSelectedMode(this.mode);
    this.hud.showOverlay(false);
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
    this.closeBuyMenu(false);
    this.paused = true;
    this.touchControls?.setActive(false);
    this.hud.showOverlay(true, 'Paused · Press RESUME OPERATION to continue');
  }

  private resetMatch(): void {
    this.closeBuyMenu(false);
    this.buyMenuOpen = false;
    this.scores = { CT: 0, T: 0 };
    this.playerKills = 0;
    this.playerDeaths = 0;
    this.playerHeadshots = 0;
    this.matchTime = 0;
    this.spectatingName = null;
    this.economy = createInitialEconomy();
    this.effects.reset();
    this.hud.reset();
    this.bombMatch.resetMatch();
    this.hud.setMode(this.mode);
    this.touchControls?.setMode(this.mode);
    this.spawnActorsForRound();
    if (this.mode === 'bomb') {
      this.hud.showPhaseBanner('ROUND 1', 'BUY PHASE · OPEN ARMORY WITH B');
    }
  }

  private spawnActorsForRound(): void {
    const playerTeam: Team = this.mode === 'bomb' ? this.bombMatch.playerTeam : 'CT';
    const allyTeam = playerTeam;
    const enemyTeam: Team = allyTeam === 'CT' ? 'T' : 'CT';

    this.player.setTeam(playerTeam);
    this.player.setFrozen(false);
    const playerLoadout: Loadout =
      this.mode === 'bomb'
        ? cloneLoadout(this.economy.loadout)
        : { primary: 'rifle', armor: 0, helmet: false };
    this.player.setSpawn(this.arena.spawns[playerTeam][0], playerLoadout);

    let allyIndex = 1;
    let enemyIndex = 0;
    for (const bot of this.bots) {
      const isAlly = bot.id.startsWith('ally-');
      const team = isAlly ? allyTeam : enemyTeam;
      bot.setTeam(team);
      bot.setBombCarrier(false);
      if (isAlly) {
        const spawn = this.arena.spawns[allyTeam][allyIndex] ?? this.arena.spawns[allyTeam][0];
        bot.respawn(spawn);
        allyIndex += 1;
      } else {
        const spawn = this.arena.spawns[enemyTeam][enemyIndex] ?? this.arena.spawns[enemyTeam][0];
        bot.respawn(spawn);
        enemyIndex += 1;
      }
    }

    this.botContext.siteA = this.mode === 'bomb' ? this.arena.siteA : null;
    this.botContext.bomb = null;
    this.spectatingName = null;
    if (this.mode === 'bomb') this.assignBombForRound();
    this.updateBombMarker();
  }

  private assignBombForRound(): void {
    let carrier: Actor | null = null;
    if (this.bombMatch.playerTeam === 'T' && this.player.alive) {
      carrier = this.player;
    } else {
      carrier = this.bots.find((bot) => bot.alive && bot.team === 'T') ?? null;
    }
    this.bombMatch.assignBombCarrier(carrier ? carrier.id : null);
    for (const bot of this.bots) {
      bot.setBombCarrier(carrier !== null && bot.id === carrier.id);
    }
    this.updateBombMarker();
  }

  private startNextBombRound(): void {
    this.effects.reset();
    this.spectatingName = null;
    this.spawnActorsForRound();
    this.hud.showPhaseBanner(
      `ROUND ${this.bombMatch.roundNumber}`,
      'BUY PHASE · OPEN ARMORY WITH B',
    );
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

    if (this.buyMenuOpen) return;
    if (this.phase === 'playing') {
      this.paused = true;
      this.hud.showOverlay(this.hasStarted);
    }
  }

  private handlePointerLockError(): void {
    if (this.phase !== 'playing' || this.buyMenuOpen) return;
    this.paused = true;
    this.hud.showOverlay(
      this.hasStarted,
      'Pointer lock was blocked. Click again to capture the mouse.',
    );
  }

  private handleWindowBlur = (): void => {
    if (this.input.isTouchDevice || this.buyMenuOpen) this.pauseForInterruption();
  };

  private handleVisibilityChange = (): void => {
    if (document.hidden && (this.input.isTouchDevice || this.buyMenuOpen)) {
      this.pauseForInterruption();
    }
  };

  private handleOrientationChange = (): void => {
    if (this.input.isTouchDevice && this.portraitQuery.matches) this.pauseForInterruption();
  };

  private canOpenBuyMenu(): boolean {
    return (
      this.mode === 'bomb' &&
      this.phase === 'playing' &&
      !this.paused &&
      this.bombMatch.phase === 'buy'
    );
  }

  private toggleBuyMenu(): void {
    if (this.buyMenuOpen) {
      this.closeBuyMenu(true);
      return;
    }
    if (!this.canOpenBuyMenu()) return;
    this.buyMenuOpen = true;
    this.input.resetTransient();
    if (!this.input.isTouchDevice) this.input.exitPointerLock();
    this.hud.showBuyMenu(true);
    this.audio.playUiClick();
  }

  private closeBuyMenu(restoreControl: boolean): void {
    if (!this.buyMenuOpen) return;
    this.buyMenuOpen = false;
    this.hud.showBuyMenu(false);
    this.input.resetTransient();
    if (restoreControl && this.phase === 'playing' && !this.paused) {
      if (this.input.isTouchDevice) {
        this.touchControls?.setActive(true);
      } else {
        this.input.requestPointerLock();
      }
    }
  }

  private handleBuyHotkey(hotkey: number): void {
    const item = BUY_ITEMS.find((candidate) => candidate.hotkey === hotkey);
    if (item) this.handleBuyItem(item.id);
  }

  private handleBuyItem(itemId: BuyItemId): void {
    if (!this.buyMenuOpen || !this.canOpenBuyMenu()) return;
    const result = buyItem(this.economy, itemId, this.player.activeWeapon);
    if (!result.ok) {
      this.audio.playDenied();
      return;
    }

    const loadout = cloneLoadout(this.economy.loadout);
    if (itemId === 'pistol') this.player.setLoadout(loadout, 'pistol');
    else if (itemId === 'rifle' || itemId === 'smg') this.player.setLoadout(loadout, itemId);
    else this.player.setLoadout(loadout);
    this.audio.playBuy();
  }

  private handleAction(action: InputAction): void {
    if (action === 'mute') {
      const muted = this.audio.toggleMute();
      if (!muted) this.audio.playUiClick();
      return;
    }

    if (this.phase !== 'playing') return;
    if (action === 'buy-menu') {
      this.toggleBuyMenu();
      return;
    }
    if (action === 'cancel') {
      if (this.buyMenuOpen) this.closeBuyMenu(true);
      return;
    }
    if (this.buyMenuOpen) {
      if (action === 'weapon-rifle') this.handleBuyHotkey(1);
      else if (action === 'weapon-pistol') this.handleBuyHotkey(2);
      else if (action === 'buy-3') this.handleBuyHotkey(3);
      else if (action === 'buy-4') this.handleBuyHotkey(4);
      else if (action === 'buy-5') this.handleBuyHotkey(5);
      return;
    }
    if (action === 'buy-3' || action === 'buy-4' || action === 'buy-5') return;
    if (this.paused || !this.player.alive) return;
    if (this.mode === 'bomb' && this.bombMatch.phase !== 'live') return;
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
    const noiseRadius = weapon.id === 'rifle' ? 28 : weapon.id === 'smg' ? 20 : 18;
    this.alertBotsToNoise(this.player, origin, noiseRadius);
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
      if (this.mode === 'deathmatch') victim.respawnTimer = BOT_RESPAWN_TIME;
      this.effects.spawnDeathBurst(victim.position, victim.team);
    } else {
      this.player.kill();
      if (this.mode === 'deathmatch') this.player.respawnTimer = PLAYER_RESPAWN_TIME;
    }

    if (this.mode === 'deathmatch' && killer.team !== victim.team) {
      this.scores[killer.team] += 1;
    }

    if (killer === this.player) {
      this.playerKills += 1;
      if (headshot) this.playerHeadshots += 1;
      if (this.mode === 'bomb') addKillReward(this.economy);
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

    if (this.mode === 'bomb') {
      this.transferBombOnDeath(victim);
      return;
    }

    if (this.scores.CT >= MATCH_KILLS) this.endMatch('CT');
    else if (this.scores.T >= MATCH_KILLS) this.endMatch('T');
  }

  private transferBombOnDeath(victim: Actor): void {
    if (this.mode !== 'bomb') return;
    const bomb = this.bombMatch.bomb;
    if (bomb.status !== 'carried' || bomb.carrierId !== victim.id) return;

    const replacement =
      this.actors.find((actor) => actor !== victim && actor.alive && actor.team === 'T') ?? null;
    bomb.transferCarrier(replacement ? replacement.id : null);
    for (const bot of this.bots) {
      bot.setBombCarrier(replacement !== null && bot.id === replacement.id);
    }
  }

  private settleEconomyForRound(playerWon: boolean, survived: boolean): void {
    if (this.mode !== 'bomb') return;
    applyRoundEconomy(this.economy, playerWon);
    settleLoadout(this.economy, survived ? this.player.getLoadout() : null);
  }

  private endMatch(winner: Team): void {
    if (this.phase === 'ended') return;
    this.closeBuyMenu(false);
    this.phase = 'ended';
    this.paused = true;
    this.touchControls?.setActive(false);
    this.input.exitPointerLock();
    const stats = {
      kills: this.playerKills,
      deaths: this.playerDeaths,
      headshots: this.playerHeadshots,
    };
    const summary =
      this.mode === 'bomb'
        ? createBombMatchSummary(this.bombMatch, stats)
        : createDeathmatchSummary(winner, this.scores, stats);
    this.hud.showMatchEnd(summary);
  }

  private respawnPlayer(): void {
    this.player.setSpawn(this.chooseSpawn('CT', this.player), {
      primary: 'rifle',
      armor: 0,
      helmet: false,
    });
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

  private findActor(id: string): Actor | null {
    if (id === this.player.id) return this.player;
    return this.bots.find((bot) => bot.id === id) ?? null;
  }

  private countAlive(team: Team): number {
    let count = 0;
    if (this.player.alive && this.player.team === team) count += 1;
    for (const bot of this.bots) {
      if (bot.alive && bot.team === team) count += 1;
    }
    return count;
  }

  private updateSpectateCamera(): void {
    const target = this.bots.find((bot) => bot.alive && bot.team === this.player.team) ?? null;
    if (!target) {
      this.spectatingName = null;
      return;
    }
    this.spectatingName = target.name;
    this.camera.position.set(target.position.x, target.position.y + 1.58, target.position.z);
    this.camera.rotation.set(target.pitch, target.yaw, 0, 'YXZ');
  }

  private updateDeathmatch(dt: number): void {
    this.botContext.siteA = null;
    this.botContext.bomb = null;
    this.player.setFrozen(false);
    this.spectatingName = null;
    this.player.update(dt, this.input, this.arena.colliders, this.playerEvents);
    for (const bot of this.bots) {
      if (bot.alive) bot.update(dt, this.botContext);
    }
    this.updateRespawns(dt);
  }

  private updateBombMatch(dt: number): void {
    const match = this.bombMatch;
    const live = match.phase === 'live';
    const bomb = match.bomb;
    const roundPlayerTeam = match.playerTeam;

    this.botContext.siteA = this.arena.siteA;
    this.botContext.bomb = {
      status: bomb.status,
      carrierId: bomb.carrierId,
      plantedPosition: bomb.plantedPosition,
      timer: bomb.timer,
    };

    this.player.setFrozen(!live);
    this.player.update(dt, this.input, this.arena.colliders, this.playerEvents);

    if (live) {
      for (const bot of this.bots) {
        if (bot.alive) bot.update(dt, this.botContext);
      }
      if (!this.player.alive) this.updateSpectateCamera();
      else this.spectatingName = null;
    } else {
      this.spectatingName = null;
    }

    let planter: { id: string; position: Vec3 } | null = null;
    let defuserId: string | null = null;

    if (live && bomb.status === 'carried' && bomb.carrierId) {
      const carrier = this.findActor(bomb.carrierId);
      if (carrier && carrier.alive && isInBombSite(carrier.position, this.arena.siteA)) {
        if (carrier === this.player) {
          if (this.input.isDown('KeyE')) {
            planter = { id: carrier.id, position: carrier.position };
          }
        } else if (carrier instanceof Bot && carrier.wantsPlant) {
          planter = { id: carrier.id, position: carrier.position };
        }
      }
    }

    if (live && bomb.status === 'planted' && bomb.plantedPosition) {
      const playerDefusing =
        this.player.team === 'CT' &&
        this.player.alive &&
        this.input.isDown('KeyE') &&
        isNearPlantedBomb(this.player.position, bomb.plantedPosition);
      if (playerDefusing) {
        defuserId = this.player.id;
      } else {
        let closest = Infinity;
        for (const bot of this.bots) {
          if (!bot.alive || bot.team !== 'CT' || !bot.wantsDefuse) continue;
          if (!isNearPlantedBomb(bot.position, bomb.plantedPosition)) continue;
          const distance = flatDistance(bot.position, bomb.plantedPosition);
          if (distance < closest) {
            closest = distance;
            defuserId = bot.id;
          }
        }
      }
    }

    const events = match.tick(
      dt,
      { CT: this.countAlive('CT'), T: this.countAlive('T') },
      this.arena.siteA,
      { planter, defuserId },
    );

    if (events.wentLive) {
      this.closeBuyMenu(true);
      this.audio.playRoundStart();
      this.hud.showPhaseBanner('ROUND LIVE', `ROUND ${match.roundNumber} · ELIMINATE OR PLANT`);
    }

    if (events.bombPlanted) {
      for (const bot of this.bots) bot.setBombCarrier(false);
      this.audio.playBombPlanted();
      this.hud.showPhaseBanner('BOMB PLANTED', 'SITE A · 40 SECONDS');
    }

    if (events.bombBeep) {
      const planted = bomb.plantedPosition ?? this.player.position;
      const distance = Math.hypot(
        planted.x - this.player.position.x,
        planted.z - this.player.position.z,
      );
      const gain = clamp(1 / (1 + distance * 0.035), 0.35, 1);
      this.audio.playBombBeep(events.beepUrgency, gain, this.getPan(planted));
    }

    if (events.bombDefused) {
      this.audio.playBombDefused();
    }

    if (events.bombExploded) {
      this.audio.playBombExplode();
      if (bomb.plantedPosition) {
        this.effects.spawnExplosion(bomb.plantedPosition);
      }
      this.player.addShake(1.5);
    }

    if (events.roundEnded && match.roundWinner) {
      const playerWon = match.roundWinner === roundPlayerTeam;
      this.settleEconomyForRound(playerWon, this.player.alive);
      this.audio.playRoundResult(playerWon);
    }

    if (match.matchWinner) {
      this.endMatch(match.matchWinner);
      return;
    }

    if (events.startedNextRound) {
      this.startNextBombRound();
    }
  }

  private updateBombMarker(): void {
    const bomb = this.bombMatch.bomb;
    const planted =
      this.phase !== 'ended' &&
      this.mode === 'bomb' &&
      bomb.status === 'planted' &&
      bomb.plantedPosition !== null;
    this.bombMarker.visible = planted;
    if (!planted || !bomb.plantedPosition) {
      this.bombLight.intensity = 0;
      return;
    }

    this.bombMarker.position.set(bomb.plantedPosition.x, 0, bomb.plantedPosition.z);
    const interval = bombBeepInterval(bomb.timer);
    const pulse = 0.5 + 0.5 * Math.sin(this.matchTime * ((Math.PI * 2) / interval));
    this.bombLed.scale.setScalar(0.85 + pulse * 0.55);
    this.bombLedMaterial.color.setHex(pulse > 0.45 ? 0xff4738 : 0x611811);
    this.bombLight.intensity = 0.3 + pulse * 1.5;
  }

  private updateViewModel(dt: number): void {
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
  }

  private updateHud(dt: number): void {
    const weapon = this.player.getActiveWeapon();
    const match = this.bombMatch;
    const bomb = match.bomb;
    const inSite = isInBombSite(this.player.position, this.arena.siteA);
    const canPlant =
      this.mode === 'bomb' &&
      match.phase === 'live' &&
      this.player.alive &&
      bomb.status === 'carried' &&
      bomb.carrierId === this.player.id &&
      inSite;
    const canDefuse =
      this.mode === 'bomb' &&
      match.phase === 'live' &&
      this.player.alive &&
      this.player.team === 'CT' &&
      bomb.status === 'planted' &&
      isNearPlantedBomb(this.player.position, bomb.plantedPosition);
    const actionLabel = canPlant ? 'PLANT BOMB' : canDefuse ? 'DEFUSE BOMB' : '';
    const keyHint = this.input.isTouchDevice ? 'HOLD USE' : 'HOLD E';
    const actionHint = canPlant
      ? `${keyHint} TO PLANT`
      : canDefuse
        ? `${keyHint} TO DEFUSE`
        : '';
    const scores = this.mode === 'bomb' ? match.scores : this.scores;

    const roundState: HudRoundState = {
      number: this.mode === 'bomb' ? match.roundNumber : 0,
      phase: this.mode === 'bomb' ? match.phase : null,
      timeRemaining: this.mode === 'bomb' ? match.timeRemaining : 0,
      buyRemaining: this.mode === 'bomb' && match.phase === 'buy' ? match.timeRemaining : 0,
      endRemaining: this.mode === 'bomb' ? match.roundEndRemaining : 0,
      winner: this.mode === 'bomb' ? match.roundWinner : null,
      reason: this.mode === 'bomb' ? match.roundReason : null,
      sidesSwapped: this.mode === 'bomb' ? match.sidesSwapped : false,
    };

    const bombState: HudBombState = {
      status: this.mode === 'bomb' ? bomb.status : 'idle',
      timer: this.mode === 'bomb' ? bomb.timer : 0,
      carriedByPlayer: this.mode === 'bomb' && bomb.carrierId === this.player.id,
      plantProgress: this.mode === 'bomb' ? bomb.plantProgress : 0,
      defuseProgress: this.mode === 'bomb' ? bomb.defuseProgress : 0,
      canPlant,
      canDefuse,
      actionLabel,
      actionHint,
    };

    const hudState: HudState = {
      mode: this.mode,
      playerTeam: this.mode === 'bomb' ? match.playerTeam : 'CT',
      ctScore: scores.CT,
      tScore: scores.T,
      alive: this.player.alive,
      respawnRemaining: this.player.alive ? 0 : Math.max(0, this.player.respawnTimer),
      spectatingName: this.spectatingName,
      health: this.player.health,
      armor: this.player.armor,
      helmet: this.player.helmet,
      activeWeapon: this.player.activeWeapon,
      primaryWeapon: this.player.primaryWeapon,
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
      money: this.economy.money,
      round: roundState,
      bomb: bombState,
      buyMenuOpen: this.buyMenuOpen,
    };
    this.hud.update(dt, hudState);
    this.touchControls?.setInteractState(
      canPlant ? 'PLANT' : canDefuse ? 'DEFUSE' : 'USE',
      canPlant || canDefuse,
    );
    this.touchControls?.setBuyAvailable(
      this.mode === 'bomb' && match.phase === 'buy' && this.phase === 'playing',
    );
  }

  private updateSimulation(dt: number): void {
    this.matchTime += dt;
    if (this.mode === 'deathmatch') {
      this.updateDeathmatch(dt);
    } else {
      this.updateBombMatch(dt);
    }
    this.effects.update(dt);
    this.updateBombMarker();
    this.updateViewModel(dt);
    this.updateHud(dt);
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
