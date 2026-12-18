import {
  BUY_PHASE_TIME,
  HALF_TIME_ROUNDS,
  MATCH_ROUNDS_TO_WIN,
  ROUND_END_TIME,
  ROUND_TIME,
} from './config';
import { BombController, type BombSite } from './bomb';
import type {
  GameMode,
  RoundPhase,
  RoundWinReason,
  Team,
  Vec3,
} from './types';

export interface AliveCounts {
  CT: number;
  T: number;
}

export interface BombInteractionInput {
  planter: { id: string; position: Vec3 } | null;
  defuserId: string | null;
}

export interface MatchTickEvents {
  wentLive: boolean;
  bombPlanted: boolean;
  bombExploded: boolean;
  bombDefused: boolean;
  bombBeep: boolean;
  beats: number;
  beepUrgency: number;
  roundEnded: boolean;
  roundWinner: Team | null;
  roundReason: RoundWinReason | null;
  sidesSwapped: boolean;
  startedNextRound: boolean;
  matchEnded: boolean;
  matchWinner: Team | null;
}

export interface PlayerMatchStats {
  kills: number;
  deaths: number;
  headshots: number;
}

export interface MatchSummaryData {
  mode: GameMode;
  winner: Team;
  playerTeam: Team;
  playerWon: boolean;
  ctScore: number;
  tScore: number;
  playerKills: number;
  playerDeaths: number;
  playerHeadshots: number;
  roundReason: RoundWinReason | null;
  roundsPlayed: number;
}

function emptyEvents(): MatchTickEvents {
  return {
    wentLive: false,
    bombPlanted: false,
    bombExploded: false,
    bombDefused: false,
    bombBeep: false,
    beats: 0,
    beepUrgency: 0,
    roundEnded: false,
    roundWinner: null,
    roundReason: null,
    sidesSwapped: false,
    startedNextRound: false,
    matchEnded: false,
    matchWinner: null,
  };
}

export function describeRoundReason(reason: RoundWinReason | null): string {
  if (reason === 'bomb-exploded') return 'Bomb exploded';
  if (reason === 'bomb-defused') return 'Bomb defused';
  if (reason === 'time-expired') return 'Time expired without a plant';
  if (reason === 'elimination') return 'Enemy team eliminated';
  return 'Round complete';
}

export class BombMatch {
  readonly bomb = new BombController();
  readonly scores: Record<Team, number> = { CT: 0, T: 0 };
  phase: RoundPhase = 'buy';
  roundNumber = 1;
  timeRemaining = BUY_PHASE_TIME;
  roundEndRemaining = 0;
  sidesSwapped = false;
  roundWinner: Team | null = null;
  roundReason: RoundWinReason | null = null;
  matchWinner: Team | null = null;

  get playerTeam(): Team {
    return this.sidesSwapped ? 'T' : 'CT';
  }

  get roundsPlayed(): number {
    return this.scores.CT + this.scores.T;
  }

  get isMatchOver(): boolean {
    return this.matchWinner !== null;
  }

  resetMatch(): void {
    this.scores.CT = 0;
    this.scores.T = 0;
    this.phase = 'buy';
    this.roundNumber = 1;
    this.timeRemaining = BUY_PHASE_TIME;
    this.roundEndRemaining = 0;
    this.sidesSwapped = false;
    this.roundWinner = null;
    this.roundReason = null;
    this.matchWinner = null;
    this.bomb.resetForRound(null);
  }

  assignBombCarrier(carrierId: string | null): void {
    this.bomb.resetForRound(carrierId);
  }

  private beginNextRound(): void {
    this.roundNumber = this.roundsPlayed + 1;
    this.phase = 'buy';
    this.timeRemaining = BUY_PHASE_TIME;
    this.roundEndRemaining = 0;
    this.roundWinner = null;
    this.roundReason = null;
    this.bomb.resetForRound(null);
  }

  private resolveRound(winner: Team, reason: RoundWinReason, events: MatchTickEvents): void {
    if (this.phase !== 'live' || this.roundWinner) return;

    this.roundWinner = winner;
    this.roundReason = reason;
    this.scores[winner] += 1;
    this.phase = 'roundEnd';
    this.roundEndRemaining = ROUND_END_TIME;
    events.roundEnded = true;
    events.roundWinner = winner;
    events.roundReason = reason;

    if (this.scores[winner] >= MATCH_ROUNDS_TO_WIN) {
      this.matchWinner = winner;
      events.matchEnded = true;
      events.matchWinner = winner;
      return;
    }

    if (!this.sidesSwapped && this.roundsPlayed >= HALF_TIME_ROUNDS) {
      this.sidesSwapped = true;
      events.sidesSwapped = true;
    }
  }

  tick(
    dt: number,
    alive: AliveCounts,
    site: BombSite,
    interaction: BombInteractionInput,
  ): MatchTickEvents {
    const events = emptyEvents();
    if (this.matchWinner) return events;

    if (this.phase === 'buy') {
      this.timeRemaining = Math.max(0, this.timeRemaining - dt);
      if (this.timeRemaining <= 0) {
        this.timeRemaining = ROUND_TIME;
        this.phase = 'live';
        events.wentLive = true;
      }
      return events;
    }

    if (this.phase === 'roundEnd') {
      this.roundEndRemaining = Math.max(0, this.roundEndRemaining - dt);
      if (this.roundEndRemaining <= 0) {
        this.beginNextRound();
        events.startedNextRound = true;
      }
      return events;
    }

    if (this.bomb.status === 'carried') {
      const planter = interaction.planter;
      if (planter && this.bomb.carrierId === planter.id) {
        const plant = this.bomb.updatePlant(planter.id, dt, site, planter.position);
        events.bombPlanted = plant.planted;
      } else {
        this.bomb.cancelPlant();
      }

      if (!events.bombPlanted) {
        if (alive.T <= 0) {
          this.resolveRound('CT', 'elimination', events);
          return events;
        }
        if (alive.CT <= 0) {
          this.resolveRound('T', 'elimination', events);
          return events;
        }
        this.timeRemaining = Math.max(0, this.timeRemaining - dt);
        if (this.timeRemaining <= 0) {
          this.resolveRound('CT', 'time-expired', events);
          return events;
        }
      }
    } else if (this.bomb.status === 'idle') {
      if (alive.T <= 0) {
        this.resolveRound('CT', 'elimination', events);
        return events;
      }
      if (alive.CT <= 0) {
        this.resolveRound('T', 'elimination', events);
        return events;
      }
      this.timeRemaining = Math.max(0, this.timeRemaining - dt);
      if (this.timeRemaining <= 0) {
        this.resolveRound('CT', 'time-expired', events);
        return events;
      }
    }

    if (this.bomb.status === 'planted') {
      const defuse = this.bomb.updateDefuse(interaction.defuserId, dt);
      events.bombDefused = defuse.defused;
      if (!defuse.defused) {
        const plantedTick = this.bomb.tickPlanted(dt);
        events.bombExploded = plantedTick.exploded;
        events.bombBeep = plantedTick.beep;
        events.beats = plantedTick.beats;
        events.beepUrgency = this.bomb.urgency;
      }

      if (events.bombDefused) {
        this.resolveRound('CT', 'bomb-defused', events);
        return events;
      }
      if (events.bombExploded) {
        this.resolveRound('T', 'bomb-exploded', events);
        return events;
      }
      if (alive.CT <= 0) {
        this.resolveRound('T', 'elimination', events);
      }
      return events;
    }

    if (!events.bombPlanted) {
      if (alive.T <= 0) this.resolveRound('CT', 'elimination', events);
      else if (alive.CT <= 0) this.resolveRound('T', 'elimination', events);
    }
    return events;
  }
}

export function createBombMatchSummary(
  match: BombMatch,
  stats: PlayerMatchStats,
): MatchSummaryData {
  if (!match.matchWinner) {
    throw new Error('Cannot summarize a bomb match before it has a winner');
  }
  return {
    mode: 'bomb',
    winner: match.matchWinner,
    playerTeam: match.playerTeam,
    playerWon: match.matchWinner === match.playerTeam,
    ctScore: match.scores.CT,
    tScore: match.scores.T,
    playerKills: stats.kills,
    playerDeaths: stats.deaths,
    playerHeadshots: stats.headshots,
    roundReason: match.roundReason,
    roundsPlayed: match.roundsPlayed,
  };
}

export function createDeathmatchSummary(
  winner: Team,
  scores: Record<Team, number>,
  stats: PlayerMatchStats,
): MatchSummaryData {
  return {
    mode: 'deathmatch',
    winner,
    playerTeam: 'CT',
    playerWon: winner === 'CT',
    ctScore: scores.CT,
    tScore: scores.T,
    playerKills: stats.kills,
    playerDeaths: stats.deaths,
    playerHeadshots: stats.headshots,
    roundReason: null,
    roundsPlayed: 0,
  };
}
