import type { Team } from './types';

export const ARENA_SIZE = 60;
export const HALF_ARENA = ARENA_SIZE / 2;
export const MATCH_KILLS = 20;

export const PLAYER_RESPAWN_TIME = 2.0;
export const BOT_RESPAWN_TIME = 2.4;

export const RUN_SPEED = 5.5;
export const WALK_SPEED = 2.45;
export const CROUCH_SPEED = 2.85;
export const GROUND_ACCEL = 54;
export const GROUND_FRICTION = 48;
export const AIR_ACCEL = 9;
export const GRAVITY = 22;
export const JUMP_SPEED = 6.8;

export const STAND_HEIGHT = 1.8;
export const CROUCH_HEIGHT = 1.08;
export const STAND_EYE_HEIGHT = 1.64;
export const CROUCH_EYE_HEIGHT = 0.96;
export const PLAYER_HALF_WIDTH = 0.34;

export const BOT_HEIGHT = 1.82;
export const BOT_HALF_WIDTH = 0.32;
export const BOT_DAMAGE_SCALE = 0.68;
export const MAX_HEALTH = 100;
export const MAX_SHOT_DISTANCE = 90;

export const MOUSE_SENSITIVITY = 0.00215;
export const MAX_PITCH = 1.42;

export const TEAM_COLORS: Record<Team, number> = {
  CT: 0x3b9eff,
  T: 0xff8b3d,
};

export const TEAM_DARK_COLORS: Record<Team, number> = {
  CT: 0x173a61,
  T: 0x6b3215,
};

export const TEAM_CSS: Record<Team, string> = {
  CT: '#3b9eff',
  T: '#ff8b3d',
};
