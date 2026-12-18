import { HALF_TIME_ROUNDS, TEAM_CSS } from './config';
import {
  BUY_ITEMS,
  formatMoney,
  getBuyItemStatus,
  type BuyItemId,
  type Loadout,
} from './economy';
import { clamp, damp } from './math';
import { describeRoundReason, type MatchSummaryData } from './match';
import type {
  BombStatus,
  GameMode,
  RoundPhase,
  RoundWinReason,
  Team,
  WeaponId,
} from './types';

export interface HudRoundState {
  number: number;
  phase: RoundPhase | null;
  timeRemaining: number;
  buyRemaining: number;
  endRemaining: number;
  winner: Team | null;
  reason: RoundWinReason | null;
  sidesSwapped: boolean;
}

export interface HudBombState {
  status: BombStatus;
  timer: number;
  carriedByPlayer: boolean;
  plantProgress: number;
  defuseProgress: number;
  canPlant: boolean;
  canDefuse: boolean;
  actionLabel: string;
  actionHint: string;
}

export interface HudState {
  mode: GameMode;
  playerTeam: Team;
  ctScore: number;
  tScore: number;
  alive: boolean;
  respawnRemaining: number;
  spectatingName: string | null;
  health: number;
  armor: number;
  helmet: boolean;
  activeWeapon: WeaponId;
  primaryWeapon: WeaponId | null;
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
  money: number;
  round: HudRoundState;
  bomb: HudBombState;
  buyMenuOpen: boolean;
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

export type MatchSummary = MatchSummaryData;

interface BuyButtonEntry {
  button: HTMLButtonElement;
  price: HTMLSpanElement;
}

function byId<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing required UI element #${id}`);
  return element as T;
}

function formatClock(seconds: number): string {
  const total = Math.max(0, Math.ceil(seconds));
  const minutes = Math.floor(total / 60);
  const remaining = total % 60;
  return `${minutes}:${remaining.toString().padStart(2, '0')}`;
}

export class HUD {
  private readonly hud = byId('hud');
  private readonly overlay = byId('overlay');
  private readonly overlayEyebrow = byId('overlay-eyebrow');
  private readonly overlayNote = byId('overlay-note');
  private readonly deployButton = byId<HTMLButtonElement>('deploy-button');
  private readonly modeSelect = byId('mode-select');
  private readonly modeButtons: HTMLButtonElement[];
  private readonly matchOverlay = byId('match-overlay');
  private readonly resultEyebrow = byId('result-eyebrow');
  private readonly resultTitle = byId('result-title');
  private readonly resultCt = byId('result-ct');
  private readonly resultT = byId('result-t');
  private readonly resultReason = byId('result-reason');
  private readonly resultStats = byId('result-stats');
  private readonly errorBanner = byId('error-banner');
  private readonly buyMenu = byId('buy-menu');
  private readonly buyItems = byId('buy-items');
  private readonly buyMoneyValue = byId('buy-money-value');
  private readonly buyTimer = byId('buy-timer');
  private readonly buyRound = byId('buy-round');
  private readonly buyButtons = new Map<BuyItemId, BuyButtonEntry>();

  private readonly teamScoreCt = byId('team-score-ct');
  private readonly teamScoreT = byId('team-score-t');
  private readonly scoreCt = byId('score-ct');
  private readonly scoreT = byId('score-t');
  private readonly modeTitle = byId('mode-title');
  private readonly modeGoal = byId('mode-goal');
  private readonly roundClockRow = byId('round-clock-row');
  private readonly roundTimer = byId('round-timer');
  private readonly roundPhaseLabel = byId('round-phase-label');
  private readonly bombHud = byId('bomb-hud');
  private readonly bombLabel = byId('bomb-label');
  private readonly bombTimer = byId('bomb-timer');
  private readonly killFeed = byId('kill-feed');
  private readonly crosshair = byId('crosshair');
  private readonly hitmarker = byId('hitmarker');
  private readonly damageIndicators = byId('damage-indicators');
  private readonly damageVignette = byId('damage-vignette');
  private readonly actionPanel = byId('action-panel');
  private readonly actionLabel = byId('action-label');
  private readonly actionFill = byId('action-fill');
  private readonly actionHint = byId('action-hint');
  private readonly phaseBanner = byId('phase-banner');
  private readonly phaseBannerTitle = byId('phase-banner-title');
  private readonly phaseBannerSub = byId('phase-banner-sub');
  private readonly roundOverlay = byId('round-overlay');
  private readonly roundResultKicker = byId('round-result-kicker');
  private readonly roundResultTitle = byId('round-result-title');
  private readonly roundResultReason = byId('round-result-reason');
  private readonly roundResultNext = byId('round-result-next');
  private readonly healthValue = byId('health-value');
  private readonly healthFill = byId('health-fill');
  private readonly stanceLabel = byId('stance-label');
  private readonly armorValue = byId('armor-value');
  private readonly helmetTag = byId('helmet-tag');
  private readonly cashLine = byId('cash-line');
  private readonly moneyValue = byId('money-value');
  private readonly slotPrimary = byId('slot-primary');
  private readonly slotPrimaryName = byId('slot-primary-name');
  private readonly slotPistol = byId('slot-pistol');
  private readonly weaponName = byId('weapon-name');
  private readonly weaponMode = byId('weapon-mode');
  private readonly ammoCurrent = byId('ammo-current');
  private readonly reloadTrack = byId('reload-track');
  private readonly reloadFill = byId('reload-fill');
  private readonly reloadHint = byId('reload-hint');
  private readonly respawnOverlay = byId('respawn-overlay');
  private readonly respawnCount = byId('respawn-count');
  private readonly spectateBanner = byId('spectate-banner');
  private readonly spectateName = byId('spectate-name');
  private readonly muteIndicator = byId('mute-indicator');
  private readonly pauseButton = byId<HTMLButtonElement>('pause-button');

  private vignette = 0;
  private lastCtScore = -1;
  private lastTScore = -1;
  private errorTimer = 0;
  private phaseBannerTimer = 0;
  private lastBuySignature = '';
  private selectedMode: GameMode = 'bomb';
  private currentMode: GameMode = 'bomb';
  private touchMode = false;
  private readonly defaultNote =
    'Click to lock the mouse · B opens the armory · E plants/defuses · Esc releases it';

  onDeploy?: () => void;
  onRematch?: () => void;
  onChangeMode?: () => void;
  onPause?: () => void;
  onModeSelect?: (mode: GameMode) => void;
  onBuyItem?: (itemId: BuyItemId) => void;
  onCloseBuyMenu?: () => void;

  constructor() {
    this.deployButton.addEventListener('click', () => this.onDeploy?.());
    byId('rematch-button').addEventListener('click', () => this.onRematch?.());
    byId('change-mode-button').addEventListener('click', () => this.onChangeMode?.());
    this.pauseButton.addEventListener('click', () => this.onPause?.());
    byId('buy-close').addEventListener('click', () => this.onCloseBuyMenu?.());

    this.modeButtons = Array.from(
      this.modeSelect.querySelectorAll<HTMLButtonElement>('.mode-option'),
    );
    for (const button of this.modeButtons) {
      button.addEventListener('click', () => {
        if (button.disabled) return;
        const mode: GameMode = button.dataset.mode === 'deathmatch' ? 'deathmatch' : 'bomb';
        this.setSelectedMode(mode);
        this.onModeSelect?.(mode);
      });
    }

    for (const item of BUY_ITEMS) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'buy-item';
      button.disabled = true;

      const key = document.createElement('span');
      key.className = 'buy-key';
      key.textContent = String(item.hotkey);

      const body = document.createElement('span');
      body.className = 'buy-body';
      const name = document.createElement('span');
      name.className = 'buy-name';
      name.textContent = item.name;
      const description = document.createElement('span');
      description.className = 'buy-desc';
      description.textContent = item.description;
      body.append(name, description);

      const price = document.createElement('span');
      price.className = 'buy-price';
      price.textContent = `$${item.price}`;

      button.append(key, body, price);
      button.addEventListener('click', () => {
        if (!button.disabled) this.onBuyItem?.(item.id);
      });
      this.buyItems.append(button);
      this.buyButtons.set(item.id, { button, price });
    }

    this.setMode('bomb');
    this.setSelectedMode('bomb');
  }

  getSelectedMode(): GameMode {
    return this.selectedMode;
  }

  setSelectedMode(mode: GameMode): void {
    this.selectedMode = mode;
    for (const button of this.modeButtons) {
      const selected = button.dataset.mode === mode;
      button.classList.toggle('active', selected);
      button.setAttribute('aria-checked', String(selected));
    }
  }

  setMode(mode: GameMode): void {
    this.currentMode = mode;
    const bombMode = mode === 'bomb';
    document.documentElement.classList.toggle('bomb-mode', bombMode);
    this.roundClockRow.classList.toggle('hidden', !bombMode);
    this.bombHud.classList.toggle('hidden', !bombMode);
    this.cashLine.classList.toggle('hidden', !bombMode);
    this.modeTitle.textContent = bombMode ? 'DOCK // BOMB DEFUSAL' : 'DOCK // DEATHMATCH';
    this.modeGoal.textContent = bombMode ? 'FIRST TO 8 · SWAP AT 5' : 'FIRST TO 20 ELIMINATIONS';

    if (!bombMode) {
      this.roundOverlay.classList.add('hidden');
      this.actionPanel.classList.add('hidden');
      this.phaseBanner.classList.add('hidden');
      this.spectateBanner.classList.add('hidden');
      this.bombTimer.textContent = '';
      this.helmetTag.classList.add('hidden');
    }
  }

  setTouchMode(enabled: boolean): void {
    this.touchMode = enabled;
  }

  private setModeSelectEnabled(enabled: boolean): void {
    for (const button of this.modeButtons) button.disabled = !enabled;
    this.modeSelect.setAttribute('aria-disabled', String(!enabled));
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
    this.teamScoreCt.classList.toggle('you', state.playerTeam === 'CT');
    this.teamScoreT.classList.toggle('you', state.playerTeam === 'T');

    const health = Math.max(0, Math.round(state.health));
    this.healthValue.textContent = String(health);
    this.healthFill.style.width = `${clamp(health, 0, 100)}%`;
    this.healthFill.classList.toggle('low', health <= 35);
    this.healthFill.classList.toggle('critical', health <= 18);
    this.armorValue.textContent = String(Math.round(state.armor));
    this.helmetTag.classList.toggle('hidden', state.mode !== 'bomb' || !state.helmet);
    this.moneyValue.textContent = formatMoney(state.money);

    let stance = 'STANDING';
    if (!state.alive) stance = 'DOWN';
    else if (state.crouching) stance = 'CROUCHED';
    else if (state.walking) stance = 'WALKING';
    else if (state.speedRatio > 0.68) stance = 'RUNNING';
    this.stanceLabel.textContent = stance;

    const hasPrimary = state.primaryWeapon !== null;
    this.slotPrimary.classList.toggle('empty', !hasPrimary);
    this.slotPrimary.classList.toggle('active', state.activeWeapon !== 'pistol');
    this.slotPrimaryName.textContent =
      state.primaryWeapon === 'rifle' ? 'R7' : state.primaryWeapon === 'smg' ? 'VX9' : '—';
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

    if (state.mode === 'bomb') {
      this.updateBombMode(state);
    } else {
      this.respawnOverlay.classList.toggle('hidden', !(!state.alive && state.respawnRemaining > 0));
      if (!state.alive && state.respawnRemaining > 0) {
        this.respawnCount.textContent = Math.max(0, state.respawnRemaining).toFixed(1);
      }
      this.spectateBanner.classList.add('hidden');
    }

    if (state.buyMenuOpen) this.updateBuyMenu(state);

    if (this.phaseBannerTimer > 0) {
      this.phaseBannerTimer -= dt;
      if (this.phaseBannerTimer <= 0) this.phaseBanner.classList.add('hidden');
    }

    this.vignette = damp(this.vignette, 0, 4.2, dt);
    this.damageVignette.style.opacity = this.vignette.toFixed(3);
    this.muteIndicator.classList.toggle('hidden', !state.muted);
  }

  private updateBombMode(state: HudState): void {
    const round = state.round;
    const bomb = state.bomb;
    let clockText = formatClock(round.timeRemaining);
    let phaseText = `ROUND ${round.number}`;
    let timerClass = 'round-timer';

    if (round.phase === 'buy') {
      clockText = formatClock(round.buyRemaining);
      phaseText = `ROUND ${round.number} · BUY PHASE`;
    } else if (round.phase === 'live') {
      if (bomb.status === 'planted') {
        clockText = formatClock(bomb.timer);
        phaseText = 'BOMB PLANTED';
        timerClass += ' bomb-timer';
        if (bomb.timer <= 10) timerClass += ' urgent';
      } else {
        clockText = formatClock(round.timeRemaining);
        phaseText = `ROUND ${round.number} · LIVE`;
      }
    } else if (round.phase === 'roundEnd') {
      clockText = formatClock(round.endRemaining);
      phaseText = `ROUND ${round.number} · RESULT`;
    }

    this.roundTimer.textContent = clockText;
    this.roundTimer.className = timerClass;
    this.roundPhaseLabel.textContent = phaseText;
    this.modeGoal.textContent = `YOU: ${state.playerTeam} · FIRST TO 8`;

    this.bombHud.classList.remove('hidden');
    this.bombHud.classList.toggle('carried', bomb.status === 'carried');
    this.bombHud.classList.toggle('planted', bomb.status === 'planted');
    this.bombHud.classList.toggle('urgent', bomb.status === 'planted' && bomb.timer <= 10);

    let bombText = 'BOMB IDLE';
    let bombClock = '';
    if (bomb.status === 'carried') {
      bombText = bomb.carriedByPlayer ? 'BOMB CARRIED · PLANT AT SITE A' : 'BOMB CARRIED · T';
    } else if (bomb.status === 'planted') {
      bombText = 'BOMB PLANTED · SITE A';
      bombClock = formatClock(bomb.timer);
    } else if (bomb.status === 'exploded') {
      bombText = 'BOMB EXPLODED';
    } else if (bomb.status === 'defused') {
      bombText = 'BOMB DEFUSED';
    }
    this.bombLabel.textContent = bombText;
    this.bombTimer.textContent = bombClock;

    const plantActive = bomb.plantProgress > 0;
    const defuseActive = bomb.defuseProgress > 0;
    const showAction =
      round.phase === 'live' &&
      (plantActive || defuseActive || bomb.canPlant || bomb.canDefuse);
    this.actionPanel.classList.toggle('hidden', !showAction);
    if (showAction) {
      let label = bomb.actionLabel;
      let progress = 0;
      if (plantActive) {
        label = 'PLANTING BOMB';
        progress = bomb.plantProgress;
      } else if (defuseActive) {
        label = 'DEFUSING BOMB';
        progress = bomb.defuseProgress;
      } else if (bomb.canPlant) {
        label = 'PLANT BOMB';
      } else if (bomb.canDefuse) {
        label = 'DEFUSE BOMB';
      }
      this.actionLabel.textContent = label;
      this.actionFill.style.width = `${clamp(progress, 0, 1) * 100}%`;
      this.actionHint.textContent = bomb.actionHint;
    }

    const showRound = round.phase === 'roundEnd' && round.winner !== null;
    this.roundOverlay.classList.toggle('hidden', !showRound);
    if (showRound && round.winner) {
      this.roundResultKicker.textContent = `ROUND ${round.number} COMPLETE`;
      this.roundResultTitle.textContent = `${round.winner} WINS`;
      this.roundResultTitle.className = `round-result-title ${round.winner === 'CT' ? 'ct' : 't'}`;
      this.roundResultReason.textContent = describeRoundReason(round.reason);
      this.roundResultNext.textContent =
        round.sidesSwapped && round.number === HALF_TIME_ROUNDS
        ? `SIDE SWAP · YOU ARE NOW ${state.playerTeam} · NEXT ROUND IN ${Math.max(0, round.endRemaining).toFixed(1)}s`
        : `NEXT ROUND IN ${Math.max(0, round.endRemaining).toFixed(1)}s`;
    }

    this.respawnOverlay.classList.add('hidden');
    const showSpectate = !state.alive && state.spectatingName !== null && round.phase === 'live';
    this.spectateBanner.classList.toggle('hidden', !showSpectate);
    if (showSpectate && state.spectatingName) {
      this.spectateName.textContent = state.spectatingName;
    }
  }

  private updateBuyMenu(state: HudState): void {
    this.buyMoneyValue.textContent = formatMoney(state.money);
    this.buyTimer.textContent = formatClock(state.round.buyRemaining);
    this.buyRound.textContent = `ROUND ${state.round.number}`;

    const loadout: Loadout = {
      primary:
        state.primaryWeapon === 'rifle' || state.primaryWeapon === 'smg'
          ? state.primaryWeapon
          : null,
      armor: state.armor,
      helmet: state.helmet,
    };
    const signature = `${state.money}|${loadout.primary}|${loadout.armor}|${loadout.helmet}|${state.activeWeapon}`;
    if (signature === this.lastBuySignature) return;
    this.lastBuySignature = signature;

    const economySnapshot = { money: state.money, lossStreak: 0, loadout };
    for (const item of BUY_ITEMS) {
      const entry = this.buyButtons.get(item.id);
      if (!entry) continue;
      const status = getBuyItemStatus(economySnapshot, item, state.activeWeapon);
      entry.button.disabled = !status.purchasable;
      entry.button.classList.toggle('owned', status.owned);
      entry.button.classList.toggle('unaffordable', !status.affordable);
      entry.button.classList.toggle(
        'selected',
        Boolean(item.weaponId && item.weaponId === state.activeWeapon),
      );
      entry.price.textContent = status.priceLabel;
    }
  }

  showBuyMenu(open: boolean): void {
    this.buyMenu.classList.toggle('hidden', !open);
    this.buyMenu.setAttribute('aria-hidden', open ? 'false' : 'true');
    if (open) this.lastBuySignature = '';
  }

  showPhaseBanner(title: string, subtitle: string): void {
    if (this.currentMode !== 'bomb') return;
    this.phaseBannerTitle.textContent = title;
    this.phaseBannerSub.textContent = subtitle;
    this.phaseBanner.classList.remove('hidden');
    this.phaseBannerTimer = 2.1;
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
      : '<span class="live-dot"></span> TACTICAL SHOOTER // M2';
    this.deployButton.textContent = paused ? 'RESUME OPERATION' : 'DEPLOY TO DOCK';
    this.setModeSelectEnabled(!paused);
    this.overlayNote.textContent =
      note ??
      (this.touchMode
        ? 'Left stick to move · Swipe right to aim · USE plants/defuses · BUY opens armory'
        : this.defaultNote);
  }

  hideOverlay(): void {
    this.overlay.classList.add('hidden');
  }

  showMatchEnd(summary: MatchSummary): void {
    const won = summary.playerWon;
    this.resultEyebrow.textContent =
      summary.mode === 'bomb'
        ? 'MATCH COMPLETE // FIRST TO 8'
        : 'MATCH COMPLETE // FIRST TO 20';
    this.resultTitle.textContent = won ? 'VICTORY' : 'DEFEAT';
    this.resultTitle.className = `result-title ${summary.winner === 'CT' ? 'ct' : 't'}`;
    this.resultCt.textContent = String(summary.ctScore);
    this.resultT.textContent = String(summary.tScore);

    if (summary.mode === 'bomb') {
      const finalRound = summary.roundReason ? `${describeRoundReason(summary.roundReason)}. ` : '';
      this.resultReason.textContent = `${finalRound}${
        won ? `You win as ${summary.playerTeam}.` : `${summary.winner} takes the match.`
      }`;
    } else {
      this.resultReason.textContent =
        summary.winner === 'CT'
          ? 'CT holds Dock and clears the raiders.'
          : 'T breaks through and takes Dock.';
    }

    this.resultStats.textContent = `YOU — ${summary.playerKills} ELIMS / ${summary.playerDeaths} DEATHS / ${summary.playerHeadshots} HEADSHOTS`;
    this.matchOverlay.classList.remove('hidden');
    this.roundOverlay.classList.add('hidden');
    this.phaseBanner.classList.add('hidden');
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
    this.showBuyMenu(false);
    this.killFeed.replaceChildren();
    this.damageIndicators.replaceChildren();
    this.respawnOverlay.classList.add('hidden');
    this.spectateBanner.classList.add('hidden');
    this.actionPanel.classList.add('hidden');
    this.phaseBanner.classList.add('hidden');
    this.roundOverlay.classList.add('hidden');
    this.hitmarker.classList.remove('show', 'headshot', 'kill');
    this.vignette = 0;
    this.damageVignette.style.opacity = '0';
    this.lastCtScore = -1;
    this.lastTScore = -1;
    this.phaseBannerTimer = 0;
    this.lastBuySignature = '';
  }
}
