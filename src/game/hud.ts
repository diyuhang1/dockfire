import { TEAM_CSS } from './config';
import type { Team, WeaponId } from './types';
import { clamp, damp } from './math';

export interface HudState {
  ctScore: number;
  tScore: number;
  alive: boolean;
  respawnRemaining: number;
  health: number;
  armor: number;
  activeWeapon: WeaponId;
  weaponName: string;
  weaponMode: string;
  ammo: number;
  reloadProgress: number;
  reloading: boolean;
  switchProgress: number;
  spreadRad: number;
  fovDeg: number;
  crouching: boolean;
  walking: boolean;
  speedRatio: number;
  muted: boolean;
}

export interface KillFeedEntry {
  killerName: string;
  killerTeam: Team;
  victimName: string;
  victimTeam: Team;
  weapon: string;
  headshot: boolean;
  playerInvolved: boolean;
}

export interface MatchSummary {
  winner: Team;
  ctScore: number;
  tScore: number;
  playerKills: number;
  playerDeaths: number;
  playerHeadshots: number;
}

function byId<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing required UI element #${id}`);
  return element as T;
}

export class HUD {
  private readonly hud = byId('hud');
  private readonly overlay = byId('overlay');
  private readonly overlayEyebrow = byId('overlay-eyebrow');
  private readonly overlayNote = byId('overlay-note');
  private readonly deployButton = byId<HTMLButtonElement>('deploy-button');
  private readonly matchOverlay = byId('match-overlay');
  private readonly resultEyebrow = byId('result-eyebrow');
  private readonly resultTitle = byId('result-title');
  private readonly resultCt = byId('result-ct');
  private readonly resultT = byId('result-t');
  private readonly resultReason = byId('result-reason');
  private readonly resultStats = byId('result-stats');
  private readonly errorBanner = byId('error-banner');

  private readonly scoreCt = byId('score-ct');
  private readonly scoreT = byId('score-t');
  private readonly killFeed = byId('kill-feed');
  private readonly crosshair = byId('crosshair');
  private readonly hitmarker = byId('hitmarker');
  private readonly damageIndicators = byId('damage-indicators');
  private readonly damageVignette = byId('damage-vignette');
  private readonly healthValue = byId('health-value');
  private readonly healthFill = byId('health-fill');
  private readonly stanceLabel = byId('stance-label');
  private readonly armorValue = byId('armor-value');
  private readonly slotRifle = byId('slot-rifle');
  private readonly slotPistol = byId('slot-pistol');
  private readonly weaponName = byId('weapon-name');
  private readonly weaponMode = byId('weapon-mode');
  private readonly ammoCurrent = byId('ammo-current');
  private readonly reloadTrack = byId('reload-track');
  private readonly reloadFill = byId('reload-fill');
  private readonly reloadHint = byId('reload-hint');
  private readonly respawnOverlay = byId('respawn-overlay');
  private readonly respawnCount = byId('respawn-count');
  private readonly muteIndicator = byId('mute-indicator');
  private readonly pauseButton = byId<HTMLButtonElement>('pause-button');

  private vignette = 0;
  private lastCtScore = -1;
  private lastTScore = -1;
  private errorTimer = 0;
  private readonly defaultNote = 'Click to lock the mouse · Esc releases it · Desktop keyboard + mouse';
  private touchMode = false;

  onDeploy?: () => void;
  onRematch?: () => void;
  onPause?: () => void;

  constructor() {
    this.deployButton.addEventListener('click', () => this.onDeploy?.());
    byId('rematch-button').addEventListener('click', () => this.onRematch?.());
    this.pauseButton.addEventListener('click', () => this.onPause?.());
  }

  setTouchMode(enabled: boolean): void {
    this.touchMode = enabled;
  }

  update(dt: number, state: HudState): void {
    if (state.ctScore !== this.lastCtScore) {
      this.lastCtScore = state.ctScore;
      this.scoreCt.textContent = String(state.ctScore);
    }
    if (state.tScore !== this.lastTScore) {
      this.lastTScore = state.tScore;
      this.scoreT.textContent = String(state.tScore);
    }

    const health = Math.max(0, Math.round(state.health));
    this.healthValue.textContent = String(health);
    this.healthFill.style.width = `${clamp(health, 0, 100)}%`;
    this.healthFill.classList.toggle('low', health <= 35);
    this.healthFill.classList.toggle('critical', health <= 18);
    this.armorValue.textContent = String(Math.round(state.armor));

    let stance = 'STANDING';
    if (!state.alive) stance = 'DOWN';
    else if (state.crouching) stance = 'CROUCHED';
    else if (state.walking) stance = 'WALKING';
    else if (state.speedRatio > 0.68) stance = 'RUNNING';
    this.stanceLabel.textContent = stance;

    this.slotRifle.classList.toggle('active', state.activeWeapon === 'rifle');
    this.slotPistol.classList.toggle('active', state.activeWeapon === 'pistol');
    this.weaponName.textContent = state.weaponName;
    this.weaponMode.textContent = state.weaponMode;
    this.ammoCurrent.textContent = String(state.ammo);
    this.ammoCurrent.classList.toggle('low', state.ammo <= 5);
    this.ammoCurrent.classList.toggle('empty', state.ammo <= 0);

    if (state.reloading) {
      this.reloadTrack.classList.add('visible');
      this.reloadFill.style.width = `${clamp(state.reloadProgress, 0, 1) * 100}%`;
      this.reloadHint.className = 'reload-hint';
    } else {
      this.reloadTrack.classList.remove('visible');
      this.reloadFill.style.width = '0%';
      if (state.switchProgress > 0.02) {
        this.reloadHint.textContent = 'SWITCHING';
        this.reloadHint.className = 'reload-hint visible';
      } else if (state.ammo <= 0) {
        this.reloadHint.textContent = this.touchMode ? 'TAP RELOAD' : 'R — RELOAD';
        this.reloadHint.className = 'reload-hint visible pulse';
      } else {
        this.reloadHint.className = 'reload-hint';
      }
    }

    const pxPerRad = (window.innerHeight * 0.5) / Math.tan((state.fovDeg * Math.PI) / 360);
    const gap = clamp(4 + Math.tan(state.spreadRad) * pxPerRad * 0.92, 4, 48);
    this.crosshair.style.setProperty('--gap', `${gap.toFixed(1)}px`);
    this.crosshair.classList.toggle('is-dead', !state.alive);
    this.crosshair.classList.toggle('reloading', state.reloading);

    if (!state.alive && state.respawnRemaining > 0) {
      this.respawnOverlay.classList.remove('hidden');
      this.respawnCount.textContent = Math.max(0, state.respawnRemaining).toFixed(1);
    } else {
      this.respawnOverlay.classList.add('hidden');
    }

    this.vignette = damp(this.vignette, 0, 4.2, dt);
    this.damageVignette.style.opacity = this.vignette.toFixed(3);
    this.muteIndicator.classList.toggle('hidden', !state.muted);
  }

  showHitmarker(headshot: boolean, kill: boolean): void {
    this.hitmarker.classList.remove('show', 'headshot', 'kill');
    void this.hitmarker.offsetWidth;
    if (headshot) this.hitmarker.classList.add('headshot');
    if (kill && !headshot) this.hitmarker.classList.add('kill');
    this.hitmarker.classList.add('show');
  }

  addKill(entry: KillFeedEntry): void {
    const item = document.createElement('div');
    item.className = `kill-item${entry.playerInvolved ? ' player' : ''}`;
    item.style.setProperty('--killer-color', TEAM_CSS[entry.killerTeam]);
    item.style.setProperty('--victim-color', TEAM_CSS[entry.victimTeam]);

    const killer = document.createElement('span');
    killer.className = 'kill-name killer';
    killer.textContent = entry.killerName;
    const weapon = document.createElement('span');
    weapon.className = 'kill-weapon';
    weapon.textContent = entry.weapon;
    const victim = document.createElement('span');
    victim.className = 'kill-name victim';
    victim.textContent = entry.victimName;

    item.append(killer, weapon);
    if (entry.headshot) {
      const badge = document.createElement('span');
      badge.className = 'kill-hs';
      badge.textContent = 'HS';
      item.append(badge);
    }
    item.append(victim);
    this.killFeed.prepend(item);

    while (this.killFeed.children.length > 5) {
      this.killFeed.lastElementChild?.remove();
    }

    window.setTimeout(() => {
      item.classList.add('leaving');
      window.setTimeout(() => item.remove(), 380);
    }, 5200);
  }

  showDamageDirection(angleDeg: number, strength = 1): void {
    if (strength > 0.05) this.vignette = Math.max(this.vignette, clamp(strength * 0.75, 0.2, 0.9));
    const indicator = document.createElement('div');
    indicator.className = 'damage-indicator';
    indicator.style.setProperty('--angle', `${angleDeg.toFixed(1)}deg`);
    indicator.style.setProperty('--strength', String(clamp(strength, 0.35, 1)));
    this.damageIndicators.append(indicator);

    let removed = false;
    const remove = (): void => {
      if (removed) return;
      removed = true;
      indicator.remove();
    };
    indicator.addEventListener('animationend', remove);
    window.setTimeout(remove, 1250);
  }

  showHud(visible: boolean): void {
    this.hud.classList.toggle('hidden', !visible);
    this.hud.setAttribute('aria-hidden', visible ? 'false' : 'true');
  }

  showOverlay(paused: boolean, note?: string): void {
    this.matchOverlay.classList.add('hidden');
    this.overlay.classList.remove('hidden');
    this.overlayEyebrow.innerHTML = paused
      ? '<span class="live-dot paused"></span> OPERATION PAUSED'
      : '<span class="live-dot"></span> TACTICAL SANDBOX // M1';
    this.deployButton.textContent = paused ? 'RESUME OPERATION' : 'DEPLOY TO DOCK';
    this.overlayNote.textContent =
      note ??
      (this.touchMode
        ? 'Left stick to move · Swipe right to aim · Pause anytime'
        : this.defaultNote);
  }

  hideOverlay(): void {
    this.overlay.classList.add('hidden');
  }

  showMatchEnd(summary: MatchSummary): void {
    const won = summary.winner === 'CT';
    this.resultEyebrow.textContent = 'MATCH COMPLETE // FIRST TO 20';
    this.resultTitle.textContent = won ? 'VICTORY' : 'DEFEAT';
    this.resultTitle.className = `result-title ${won ? 'ct' : 't'}`;
    this.resultCt.textContent = String(summary.ctScore);
    this.resultT.textContent = String(summary.tScore);
    this.resultReason.textContent = won
      ? 'CT holds Dock and clears the raiders.'
      : 'T breaks through and takes Dock.';
    this.resultStats.textContent = `YOU — ${summary.playerKills} ELIMS / ${summary.playerDeaths} DEATHS / ${summary.playerHeadshots} HEADSHOTS`;
    this.matchOverlay.classList.remove('hidden');
    this.showHud(false);
  }

  hideMatchEnd(): void {
    this.matchOverlay.classList.add('hidden');
  }

  showError(message: string): void {
    this.errorBanner.textContent = message;
    this.errorBanner.classList.remove('hidden');
    window.clearTimeout(this.errorTimer);
    this.errorTimer = window.setTimeout(() => this.errorBanner.classList.add('hidden'), 4200);
  }

  reset(): void {
    this.killFeed.replaceChildren();
    this.damageIndicators.replaceChildren();
    this.respawnOverlay.classList.add('hidden');
    this.hitmarker.classList.remove('show', 'headshot', 'kill');
    this.vignette = 0;
    this.damageVignette.style.opacity = '0';
    this.lastCtScore = -1;
    this.lastTScore = -1;
  }
}
