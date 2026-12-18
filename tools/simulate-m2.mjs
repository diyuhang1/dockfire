import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { createServer } from 'vite';

const ALL_ALIVE = { CT: 3, T: 3 };
const SITE_POS = { x: 14.5, y: 0, z: -13.5 };
const PLANTED_POS = { x: 14.5, y: 0.12, z: -13.5 };
let site = { minX: 8, maxX: 21, minZ: -19, maxZ: -8 };
const NO_INTERACTION = { planter: null, defuserId: null };
const PLANT_INTERACTION = {
  planter: { id: 't-carrier', position: SITE_POS },
  defuserId: null,
};

function advance(match, seconds, alive = ALL_ALIVE, interaction = NO_INTERACTION, step = 0.1) {
  let remaining = seconds;
  const summary = {
    wentLive: false,
    bombPlanted: false,
    bombExploded: false,
    bombDefused: false,
    beeps: 0,
    roundEnded: false,
    roundWinner: null,
    roundReason: null,
    sidesSwapped: false,
    startedNextRound: false,
    matchEnded: false,
    matchWinner: null,
  };

  while (remaining > 1e-9) {
    const dt = Math.min(step, remaining);
    const events = match.tick(dt, alive, site, interaction);
    summary.wentLive ||= events.wentLive;
    summary.bombPlanted ||= events.bombPlanted;
    summary.bombExploded ||= events.bombExploded;
    summary.bombDefused ||= events.bombDefused;
    summary.sidesSwapped ||= events.sidesSwapped;
    summary.startedNextRound ||= events.startedNextRound;
    summary.matchEnded ||= events.matchEnded;
    if (events.bombBeep) summary.beeps += 1;
    if (events.roundEnded) {
      summary.roundEnded = true;
      summary.roundWinner = events.roundWinner;
      summary.roundReason = events.roundReason;
    }
    if (events.matchEnded) summary.matchWinner = events.matchWinner;
    remaining -= dt;
    if (events.roundEnded || events.startedNextRound) break;
  }
  return summary;
}

const vite = await createServer({
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'error',
});

try {
  const config = await vite.ssrLoadModule('/src/game/config.ts');
  const { WEAPONS } = await vite.ssrLoadModule('/src/game/weapons.ts');
  const { BombController, bombBeepInterval, isInBombSite, isNearPlantedBomb } =
    await vite.ssrLoadModule('/src/game/bomb.ts');
  const {
    BUY_ITEMS,
    addKillReward,
    addMoney,
    applyRoundEconomy,
    buyItem,
    createInitialEconomy,
    getBuyItemStatus,
    settleLoadout,
  } = await vite.ssrLoadModule('/src/game/economy.ts');
  const { BombMatch, createBombMatchSummary, createDeathmatchSummary } =
    await vite.ssrLoadModule('/src/game/match.ts');
  const { Player } = await vite.ssrLoadModule('/src/game/player.ts');
  const { Bot } = await vite.ssrLoadModule('/src/game/bot.ts');
  const { NavGrid } = await vite.ssrLoadModule('/src/game/nav.ts');
  const { SITE_A, createArenaColliders } = await vite.ssrLoadModule('/src/game/arena.ts');

  site = { ...SITE_A };
  const colliders = createArenaColliders();
  const nav = new NavGrid(colliders);

  const makeBotContext = (actors, bomb) => ({
    colliders,
    nav,
    actors,
    patrolPoints: [],
    siteA: site,
    bomb,
    fireShot() {},
    playFootstep() {},
  });

  const botOptions = (id, team) => ({
    id,
    name: id.toUpperCase(),
    team,
    accuracy: 1,
    reactionTime: 0.3,
    speedScale: 1,
  });

  // M2 constants and weapon tuning.
  assert.equal(config.MATCH_ROUNDS_TO_WIN, 8);
  assert.equal(config.HALF_TIME_ROUNDS, 5);
  assert.equal(config.BUY_PHASE_TIME, 15);
  assert.equal(config.ROUND_TIME, 115);
  assert.equal(config.ROUND_END_TIME, 5);
  assert.equal(config.BOMB_TIMER, 40);
  assert.equal(config.PLANT_TIME, 3);
  assert.equal(config.DEFUSE_TIME, 4);
  assert.equal(config.START_MONEY, 800);
  assert.equal(config.MAX_MONEY, 16000);
  assert.ok(WEAPONS.smg.moveSpreadRad < WEAPONS.rifle.moveSpreadRad);
  assert.ok(WEAPONS.smg.fireRate > WEAPONS.rifle.fireRate);
  assert.ok(WEAPONS.smg.damage < WEAPONS.rifle.damage);
  console.log('✓ M2 constants and SMG tuning');

  // Player loadout, SMG slot, and primary/secondary switching.
  const camera = new THREE.PerspectiveCamera(76, 1, 0.1, 100);
  const player = new Player(camera);
  const noopEvents = {
    onShoot() {},
    onDryFire() {},
    onReloadStart() {},
    onReloadEnd() {},
    onSwitch() {},
    onFootstep() {},
    onJump() {},
    onLand() {},
  };
  const idleInput = {
    lookEnabled: false,
    mouseDown: false,
    consumeLook: () => ({ dx: 0, dy: 0 }),
    consumeFirePressed: () => false,
    isDown: () => false,
    getMoveAxis: () => ({ x: 0, y: 0 }),
  };
  player.setSpawn({ x: 0, z: 26.2, yaw: 0 }, { primary: null, armor: 0, helmet: false });
  assert.equal(player.activeWeapon, 'pistol');
  assert.equal(player.primaryWeapon, null);
  player.setLoadout({ primary: 'smg', armor: 100, helmet: true }, 'smg');
  assert.equal(player.activeWeapon, 'smg');
  assert.equal(player.ammo, WEAPONS.smg.magSize);
  assert.equal(player.armor, 100);
  assert.equal(player.helmet, true);
  player.handleAction('weapon-pistol', noopEvents);
  assert.equal(player.activeWeapon, 'pistol');
  player.update(0.3, idleInput, [], noopEvents);
  player.handleAction('weapon-rifle', noopEvents);
  assert.equal(player.activeWeapon, 'smg');
  console.log('✓ Player loadouts, pistol default, SMG switch');

  // BombController plant, beep, defuse, and explosion rules.
  assert.equal(bombBeepInterval(40), 1.0);
  assert.equal(bombBeepInterval(15), 0.55);
  assert.equal(bombBeepInterval(7), 0.3);
  assert.equal(bombBeepInterval(3), 0.16);
  assert.equal(isInBombSite(SITE_POS, site), true);
  assert.equal(isInBombSite({ x: 0, y: 0, z: 0 }, site), false);

  const bomb = new BombController();
  bomb.resetForRound('t1');
  assert.equal(bomb.status, 'carried');
  assert.equal(bomb.updatePlant('t1', 1.0, site, { x: 0, y: 0, z: 0 }).progress, 0);
  for (let step = 0; step < 2; step += 1) {
    assert.equal(bomb.updatePlant('t1', 1.0, site, SITE_POS).planted, false);
  }
  assert.equal(bomb.updatePlant('t1', 1.0, site, SITE_POS).planted, true);
  assert.equal(bomb.status, 'planted');
  assert.equal(bomb.timer, config.BOMB_TIMER);
  assert.equal(isNearPlantedBomb({ x: 15, y: 0, z: -13.5 }, bomb.plantedPosition), true);

  let beepCount = 0;
  for (let step = 0; step < 55; step += 1) {
    if (bomb.tickPlanted(0.1).beep) beepCount += 1;
  }
  assert.ok(beepCount >= 4, 'planted bomb should beep repeatedly');

  assert.ok(bomb.updateDefuse('ct1', 1.0).progress > 0.2);
  assert.equal(bomb.updateDefuse(null, 0.1).progress, 0);
  for (let step = 0; step < 3; step += 1) {
    assert.equal(bomb.updateDefuse('ct1', 1.0).defused, false);
  }
  assert.equal(bomb.updateDefuse('ct1', 1.0).defused, true);
  assert.equal(bomb.status, 'defused');

  const explodingBomb = new BombController();
  explodingBomb.resetForRound('t1');
  for (let step = 0; step < 3; step += 1) {
    explodingBomb.updatePlant('t1', 1.0, site, SITE_POS);
  }
  assert.equal(explodingBomb.tickPlanted(39.5).exploded, false);
  assert.equal(explodingBomb.tickPlanted(0.6).exploded, true);
  assert.equal(explodingBomb.status, 'exploded');
  console.log('✓ Bomb plant, beep acceleration, defuse, explosion');

  // Round flow and win conditions through BombMatch.
  const flow = new BombMatch();
  flow.resetMatch();
  assert.equal(flow.phase, 'buy');
  assert.equal(flow.roundNumber, 1);
  assert.equal(flow.timeRemaining, config.BUY_PHASE_TIME);
  assert.equal(flow.playerTeam, 'CT');
  flow.assignBombCarrier('t-carrier');
  const wentLive = flow.tick(config.BUY_PHASE_TIME, ALL_ALIVE, site, NO_INTERACTION);
  assert.equal(wentLive.wentLive, true);
  assert.equal(flow.phase, 'live');
  assert.equal(flow.timeRemaining, config.ROUND_TIME);
  const expired = flow.tick(config.ROUND_TIME, ALL_ALIVE, site, NO_INTERACTION);
  assert.equal(expired.roundEnded, true);
  assert.equal(expired.roundWinner, 'CT');
  assert.equal(expired.roundReason, 'time-expired');
  assert.equal(flow.scores.CT, 1);
  assert.equal(flow.phase, 'roundEnd');
  assert.equal(flow.roundEndRemaining, config.ROUND_END_TIME);
  const nextRound = flow.tick(config.ROUND_END_TIME, ALL_ALIVE, site, NO_INTERACTION);
  assert.equal(nextRound.startedNextRound, true);
  assert.equal(flow.phase, 'buy');
  assert.equal(flow.roundNumber, 2);
  assert.equal(flow.timeRemaining, config.BUY_PHASE_TIME);
  console.log('✓ Buy phase, live clock, time-expiry, intermission, next round');

  const defuseMatch = new BombMatch();
  defuseMatch.resetMatch();
  defuseMatch.assignBombCarrier('t-carrier');
  defuseMatch.tick(config.BUY_PHASE_TIME, ALL_ALIVE, site, NO_INTERACTION);
  const planted = advance(defuseMatch, 3.2, ALL_ALIVE, PLANT_INTERACTION, 0.1);
  assert.equal(planted.bombPlanted, true);
  assert.equal(defuseMatch.bomb.status, 'planted');
  const defused = advance(
    defuseMatch,
    4.2,
    ALL_ALIVE,
    { planter: null, defuserId: 'ct-1' },
    0.1,
  );
  assert.equal(defused.bombDefused, true);
  assert.equal(defused.roundWinner, 'CT');
  assert.equal(defused.roundReason, 'bomb-defused');

  const explosionMatch = new BombMatch();
  explosionMatch.resetMatch();
  explosionMatch.assignBombCarrier('t-carrier');
  explosionMatch.tick(config.BUY_PHASE_TIME, ALL_ALIVE, site, NO_INTERACTION);
  advance(explosionMatch, 3.2, ALL_ALIVE, PLANT_INTERACTION, 0.1);
  const exploded = advance(explosionMatch, 41, ALL_ALIVE, NO_INTERACTION, 0.25);
  assert.equal(exploded.bombExploded, true);
  assert.equal(exploded.roundWinner, 'T');
  assert.equal(exploded.roundReason, 'bomb-exploded');
  assert.equal(explosionMatch.scores.T, 1);

  const eliminationMatch = new BombMatch();
  eliminationMatch.resetMatch();
  eliminationMatch.assignBombCarrier('t-carrier');
  eliminationMatch.tick(config.BUY_PHASE_TIME, ALL_ALIVE, site, NO_INTERACTION);
  const ctElim = advance(eliminationMatch, 0.2, { CT: 3, T: 0 }, NO_INTERACTION, 0.1);
  assert.equal(ctElim.roundEnded, true);
  assert.equal(ctElim.roundReason, 'elimination');
  assert.equal(ctElim.roundWinner, 'CT');

  const postPlantElim = new BombMatch();
  postPlantElim.resetMatch();
  postPlantElim.assignBombCarrier('t-carrier');
  postPlantElim.tick(config.BUY_PHASE_TIME, ALL_ALIVE, site, NO_INTERACTION);
  advance(postPlantElim, 3.2, ALL_ALIVE, PLANT_INTERACTION, 0.1);
  const tDeadAfterPlant = advance(postPlantElim, 1, { CT: 2, T: 0 }, NO_INTERACTION, 0.1);
  assert.equal(tDeadAfterPlant.roundEnded, false, 'planted bomb continues after T elimination');
  const ctDeadAfterPlant = advance(postPlantElim, 1, { CT: 0, T: 1 }, NO_INTERACTION, 0.1);
  assert.equal(ctDeadAfterPlant.roundEnded, true);
  assert.equal(ctDeadAfterPlant.roundWinner, 'T');
  assert.equal(ctDeadAfterPlant.roundReason, 'elimination');
  console.log('✓ Defuse, explosion, elimination, and post-plant elimination precedence');

  // Economy: money cap, kill reward, loss streak, purchases, survival.
  let economy = createInitialEconomy();
  assert.equal(economy.money, 800);
  assert.equal(economy.loadout.primary, null);
  const prices = Object.fromEntries(BUY_ITEMS.map((item) => [item.id, item.price]));
  assert.equal(prices.pistol, 0);
  assert.equal(prices.rifle, 2700);
  assert.equal(prices.smg, 1500);
  assert.equal(prices.armor, 650);
  assert.equal(prices.armor_helmet, 1000);

  const rifleItem = BUY_ITEMS.find((item) => item.id === 'rifle');
  assert.equal(getBuyItemStatus(economy, rifleItem, 'pistol').purchasable, false);
  let purchase = buyItem(economy, 'rifle', 'pistol');
  assert.equal(purchase.ok, false);
  assert.equal(purchase.reason, 'insufficient');
  purchase = buyItem(economy, 'armor', 'pistol');
  assert.equal(purchase.ok, true);
  assert.equal(economy.money, 150);
  assert.equal(economy.loadout.armor, 100);
  purchase = buyItem(economy, 'armor', 'pistol');
  assert.equal(purchase.ok, false);
  assert.equal(purchase.reason, 'owned');
  addKillReward(economy);
  assert.equal(economy.money, 450);
  addMoney(economy, 30000);
  assert.equal(economy.money, config.MAX_MONEY);

  economy = createInitialEconomy();
  applyRoundEconomy(economy, false);
  assert.equal(economy.money, 2700);
  applyRoundEconomy(economy, false);
  assert.equal(economy.money, 5100);
  applyRoundEconomy(economy, false);
  assert.equal(economy.money, 8000);
  applyRoundEconomy(economy, true);
  assert.equal(economy.money, 11000);
  assert.equal(economy.lossStreak, 0);
  applyRoundEconomy(economy, false);
  assert.equal(economy.money, 12900);

  economy = createInitialEconomy();
  addMoney(economy, 9200);
  purchase = buyItem(economy, 'smg', 'pistol');
  assert.equal(purchase.ok, true);
  assert.equal(economy.money, 8500);
  assert.equal(economy.loadout.primary, 'smg');
  purchase = buyItem(economy, 'armor_helmet', 'smg');
  assert.equal(purchase.ok, true);
  assert.equal(economy.money, 7500);
  assert.equal(economy.loadout.helmet, true);
  settleLoadout(economy, { primary: 'smg', armor: 62.5, helmet: true });
  assert.deepEqual(economy.loadout, { primary: 'smg', armor: 62.5, helmet: true });
  settleLoadout(economy, null);
  assert.deepEqual(economy.loadout, { primary: null, armor: 0, helmet: false });
  console.log('✓ Money cap, kill rewards, loss streak, buy items, survival reset');

  // Real bot objective behavior with the actual NavGrid and arena colliders.
  const tCarrier = new Bot(botOptions('t-carrier', 'T'), { ...SITE_POS, yaw: 0 });
  const tCarrierCtx = makeBotContext(
    [tCarrier],
    { status: 'carried', carrierId: 't-carrier', plantedPosition: null, timer: 0 },
  );
  tCarrier.update(0.1, tCarrierCtx);
  assert.equal(tCarrier.wantsPlant, true, 'T carrier should plant when standing in Site A');

  const tRunner = new Bot(botOptions('t-runner', 'T'), { x: 0, z: -26.2, yaw: Math.PI });
  const tRunnerCtx = makeBotContext(
    [tRunner],
    { status: 'carried', carrierId: 't-runner', plantedPosition: null, timer: 0 },
  );
  let tReachedSite = false;
  for (let step = 0; step < 500; step += 1) {
    tRunner.update(0.05, tRunnerCtx);
    if (tRunner.wantsPlant) {
      tReachedSite = true;
      break;
    }
  }
  assert.equal(tReachedSite, true, 'T carrier should navigate to Site A and plant');
  assert.equal(isInBombSite(tRunner.position, site), true);

  const ctDefuser = new Bot(botOptions('ct-defuser', 'CT'), { ...SITE_POS, yaw: 0 });
  const ctDefuserCtx = makeBotContext(
    [ctDefuser],
    { status: 'planted', carrierId: null, plantedPosition: PLANTED_POS, timer: 30 },
  );
  ctDefuser.update(0.1, ctDefuserCtx);
  assert.equal(ctDefuser.wantsDefuse, true, 'CT bot should defuse at a clear planted bomb');

  const ctBlocked = new Bot(botOptions('ct-blocked', 'CT'), { ...SITE_POS, yaw: 0 });
  const blocker = new Bot(botOptions('t-blocker', 'T'), { x: 14.5, z: -16, yaw: 0 });
  const ctBlockedCtx = makeBotContext(
    [ctBlocked, blocker],
    { status: 'planted', carrierId: null, plantedPosition: PLANTED_POS, timer: 30 },
  );
  for (let step = 0; step < 6; step += 1) ctBlocked.update(0.1, ctBlockedCtx);
  assert.equal(ctBlocked.wantsDefuse, false, 'nearby enemy should prevent bot defuse');

  const ctRunner = new Bot(botOptions('ct-runner', 'CT'), { x: 0, z: 20, yaw: 0 });
  const ctRunnerCtx = makeBotContext(
    [ctRunner],
    { status: 'planted', carrierId: null, plantedPosition: PLANTED_POS, timer: 30 },
  );
  let ctReachedBomb = false;
  for (let step = 0; step < 500; step += 1) {
    ctRunner.update(0.05, ctRunnerCtx);
    if (ctRunner.wantsDefuse) {
      ctReachedBomb = true;
      break;
    }
  }
  assert.equal(ctReachedBomb, true, 'CT bot should navigate to the planted bomb and defuse');

  tRunner.setTeam('CT');
  assert.equal(tRunner.team, 'CT');

  const patrolBot = new Bot(botOptions('patrol-bot', 'CT'), { x: 0, z: 20, yaw: 0 });
  const patrolCtx = makeBotContext([patrolBot], null);
  patrolCtx.siteA = null;
  patrolCtx.patrolPoints = [{ x: 0, y: 0, z: 5 }];
  for (let step = 0; step < 120; step += 1) patrolBot.update(0.05, patrolCtx);
  assert.ok(
    Math.hypot(patrolBot.position.x, patrolBot.position.z - 20) > 1,
    'deathmatch patrol should still move without a bomb objective',
  );
  console.log('✓ Bot plant, CT defuse, enemy denial, navigation, team swap');

  // Full match to the result screen summary.
  const match = new BombMatch();
  match.resetMatch();
  const matchEconomy = createInitialEconomy();
  const roundPlans = [
    'ct-defuse',
    'ct-time',
    'ct-elim',
    'ct-defuse',
    'ct-defuse',
    't-explode',
    't-elim',
    't-explode',
    't-explode',
    't-elim',
    't-explode',
    't-explode',
    't-elim',
  ];

  let roundsSimulated = 0;
  for (const plan of roundPlans) {
    if (match.matchWinner) break;
    const roundTeam = match.playerTeam;
    match.assignBombCarrier('t-carrier');
    const live = match.tick(config.BUY_PHASE_TIME, ALL_ALIVE, site, NO_INTERACTION);
    assert.equal(live.wentLive, true);

    let result;
    if (plan === 'ct-defuse') {
      advance(match, 3.2, ALL_ALIVE, PLANT_INTERACTION, 0.1);
      result = advance(match, 4.2, ALL_ALIVE, { planter: null, defuserId: 'ct-1' }, 0.1);
    } else if (plan === 'ct-time') {
      result = advance(match, config.ROUND_TIME, ALL_ALIVE, NO_INTERACTION, 1);
    } else if (plan === 'ct-elim') {
      result = advance(match, 1, { CT: 3, T: 0 }, NO_INTERACTION, 0.1);
    } else if (plan === 't-explode') {
      advance(match, 3.2, ALL_ALIVE, PLANT_INTERACTION, 0.1);
      result = advance(match, 41, ALL_ALIVE, NO_INTERACTION, 0.25);
    } else {
      result = advance(match, 1, { CT: 0, T: 3 }, NO_INTERACTION, 0.1);
    }
    assert.equal(result.roundEnded, true);
    roundsSimulated += 1;

    const playerWon = result.roundWinner === roundTeam;
    applyRoundEconomy(matchEconomy, playerWon);
    if (match.matchWinner) break;
    const next = match.tick(config.ROUND_END_TIME + 0.1, ALL_ALIVE, site, NO_INTERACTION);
    assert.equal(next.startedNextRound, true);
    if (match.roundNumber === 6) {
      assert.equal(match.sidesSwapped, true);
      assert.equal(match.playerTeam, 'T');
    }
  }

  assert.equal(roundsSimulated, 13);
  assert.equal(match.matchWinner, 'T');
  assert.deepEqual(match.scores, { CT: 5, T: 8 });
  assert.equal(match.roundsPlayed, 13);
  assert.equal(match.sidesSwapped, true);
  assert.equal(match.playerTeam, 'T');
  assert.ok(matchEconomy.money >= config.START_MONEY && matchEconomy.money <= config.MAX_MONEY);

  const summary = createBombMatchSummary(match, { kills: 14, deaths: 6, headshots: 5 });
  assert.equal(summary.mode, 'bomb');
  assert.equal(summary.winner, 'T');
  assert.equal(summary.playerTeam, 'T');
  assert.equal(summary.playerWon, true);
  assert.equal(summary.ctScore, 5);
  assert.equal(summary.tScore, 8);
  assert.equal(summary.roundsPlayed, 13);
  assert.equal(summary.roundReason, 'elimination');

  const deathmatchSummary = createDeathmatchSummary(
    'T',
    { CT: 19, T: 20 },
    { kills: 8, deaths: 5, headshots: 2 },
  );
  assert.equal(deathmatchSummary.mode, 'deathmatch');
  assert.equal(deathmatchSummary.playerWon, false);
  console.log('✓ Full 13-round bomb match, half-time swap, match result summary');

  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const domFiles = ['hud.ts', 'touch-controls.ts'];
  const referencedIds = new Set();
  for (const file of domFiles) {
    const source = fs.readFileSync(new URL(`../src/game/${file}`, import.meta.url), 'utf8');
    for (const match of source.matchAll(/byId(?:<[^>]+>)?\('([^']+)'\)/g)) {
      referencedIds.add(match[1]);
    }
  }
  const missingIds = [...referencedIds].filter((id) => !html.includes(`id="${id}"`));
  assert.deepEqual(missingIds, [], `missing HUD DOM ids: ${missingIds.join(', ')}`);
  console.log(`✓ HUD DOM contract (${referencedIds.size} referenced ids)`);

  console.log('\nAll M2 headless simulations passed.');
} finally {
  await vite.close();
}
