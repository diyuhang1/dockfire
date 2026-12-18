# Dockfire — M2 Greybox

Dockfire is a lightweight, browser-based 3D tactical shooter built with TypeScript, Vite, and Three.js. M2 adds a complete 3v3 bomb-defusal round loop, a Site A bomb objective, a simplified buy economy, side swapping, and a lightweight SMG while preserving the M1 deathmatch sandbox and mobile/touch controls.

Everything is self-contained: procedural textures and low-poly geometry, synthesized WebAudio sound effects, a custom AABB collision/raycast layer, and navigation-grid bots. There are no external art, audio, physics, or networking dependencies.

## Run It

Requires Node.js `^20.19.0` or `>=22.12.0` (tested on Node 24).

```bash
npm install
npm run dev       # http://localhost:5173
npm run build     # type-check + production bundle in dist/
npm run preview   # http://localhost:4173
npm run simulate  # headless M2 match/economy/bomb/bot checks
```

On desktop, click **Deploy to Dock** and allow pointer lock. On a touch device, rotate to landscape, tap **Deploy to Dock**, and use the on-screen controls.

## Controls

| Desktop input | Action |
| --- | --- |
| `W A S D` | Move |
| Mouse | Look |
| Left mouse | Fire |
| `Space` | Jump |
| Hold `C` or `Ctrl` | Crouch |
| Hold `Shift` | Walk (slower, quieter, more accurate) |
| `R` | Reload |
| `1` / `2` | Primary weapon / P9 pistol |
| Hold `E` | Plant the bomb at Site A or defuse a planted bomb |
| `B` | Open the buy menu during buy phase |
| `1`–`5` | Buy hotkeys while the armory is open |
| `M` | Toggle audio |
| `Esc` | Release pointer lock / pause, or close the armory |

### Touch controls

Touch devices (coarse pointer / no hover) use an on-screen control layer instead of pointer lock. Play in landscape.

| Touch input | Action |
| --- | --- |
| Left virtual stick | Move |
| Drag on the right half of the screen | Look |
| Hold `FIRE` | Fire (automatic weapons fire continuously) |
| `RELOAD` | Reload weapon |
| `SWAP` | Switch between primary weapon and P9 |
| `JUMP` / `CROUCH` | Jump / toggle crouch |
| Hold `USE` | Plant or defuse when the action is available |
| `BUY` | Open the armory during buy phase |
| Pause button | Pause / resume (also pauses on blur, tab hide, or portrait orientation) |

The `USE` button dims outside the bombsite/defuse range. The `BUY` button appears during buy phase.

## Game Modes

The start screen offers two modes; **Bomb 3v3** is selected by default.

### Bomb 3v3

- **Teams:** you plus two bot allies (`SABLE`, `TORQUE`) against three bots (`VIPER`, `BRICK`, `MAKO`). You start as CT; the two ally bots stay with you and the three enemy bots oppose you. After 5 rounds the teams swap sides, so you play T in the second half.
- **Match length:** first to **8 rounds** wins. A full match is at most 15 rounds.
- **Round flow:** `15s` buy phase → `1:55` live round → `~5s` round-result intermission → next round.
- **Win conditions:** eliminate the opposing team, detonate the bomb (T), defuse the bomb (CT), or let the round clock expire without a plant (CT). A planted bomb keeps running after the round clock would have expired; T elimination does not cancel a planted bomb, while eliminating every CT after a plant wins immediately.
- **Buy phase:** actors are held at spawn while the buy clock runs. The armory can be opened with `B` or the touch `BUY` button and closes automatically when the round goes live.
- **Death:** there is no respawn inside a bomb round. Eliminated players wait out the round; the player spectates a living teammate when one is available.

#### Bomb rules

- **Site A:** the marked bombsite in the north-east of the Dock arena.
- **Carrier:** every T round starts with one T carrying the bomb. If you are T, you carry it. If you are CT, an enemy bot carries it. If the carrier dies before planting, the bomb transfers to a living T teammate.
- **Plant:** hold `E` / touch `USE` while standing inside Site A for **3 seconds**. A progress bar tracks the plant.
- **Planted state:** the bomb starts a **40-second** timer, emits an accelerating beep, and shows a pulsing world marker plus HUD timer.
- **Defuse:** CT holds `E` / touch `USE` within **2.35 m** of the planted bomb for **4 seconds**. Releasing the button or moving out of range resets progress.
- **Explosion:** at `0:00` the bomb explodes, the T team wins, and a synthesized blast plus screen shake plays.
- **Bots:** T bots move to Site A, with the carrier planting when the site is clear; non-carriers escort and defend. CT bots move to a planted bomb and defuse when no enemy is visible, recently alerted, or within 5.5 m.

### Deathmatch sandbox

The M1 practice mode remains available: you and two CT bots against three T bots, first team to **20 eliminations**, with `2.0s` player / `2.4s` bot respawns. You spawn with the R7 and P9, and no economy or bomb objective is active.

## Economy and Armory

The simplified economy applies to the player in Bomb 3v3:

- **Starting money:** `$800`; **maximum:** `$16,000`.
- **Round win:** `+$3,000`.
- **Loss streak:** `$1,900` / `$2,400` / `$2,900` for consecutive losses (the third tier repeats). A win resets the streak.
- **Kill reward:** `+$300` for each elimination credited to the player.
- **Gear persistence:** if you survive the round, your primary weapon and remaining armor/helmet carry into the next round. If you die, you lose the purchased gear and return to the default P9 with no armor. Health and ammo reset every round; positions reset to spawn.
- **Buy phase only:** purchases are accepted only before the round goes live. The armory does not pause the buy clock; the menu closes automatically at `0:00`.
- **No halftime reset:** money, loss streak, and surviving gear carry across the side swap.

### Armory items

| Hotkey | Item | Price | Notes |
| --- | --- | --- | --- |
| `1` | P9 Sidearm | Free | Default sidearm; always owned |
| `2` | R7 Carbine | `$2,700` | Automatic rifle, high damage, 3.2× headshot |
| `3` | VX9 SMG | `$1,500` | Fast fire, cheaper, much better moving accuracy |
| `4` | Armor | `$650` | Absorbs 50% of incoming damage |
| `5` | Armor + Helmet | `$1,000` | Armor plus helmet; helmet blocks the headshot multiplier |

The armory is clickable, supports number keys `1`–`5`, and is touch-friendly. It shows current money/loadout state, disables items you cannot afford or already own, and lets you switch back to the free P9.

### Weapons and protection

- **P9 Sidearm:** semi-auto, 34 body damage, 2.75× headshot, 12-round magazine, 1.55s reload.
- **R7 Carbine:** auto, 600 RPM, 36 body damage, 3.2× headshot, 30-round magazine, 2.35s reload, fixed 30-step recoil pattern.
- **VX9 SMG:** auto, ~800 RPM, 24 body damage, 2.9× headshot, 32-round magazine, 1.85s reload, 16-step recoil pattern, low movement spread, stronger damage falloff at range.
- **Armor:** halves incoming damage while armor remains.
- **Helmet:** prevents the headshot multiplier, so a single R7 headshot no longer kills.

## What Is In M2

- **Competitive bomb loop** — buy phase, live timer, round-end intermission, first-to-8 scoring, halftime side swap, player-side perspective switching, round-announcement banners, and a match-result screen with rematch/change-mode actions.
- **Bomb gameplay** — Site A plant/defuse progress, carrier assignment and death transfer, 40s planted timer, faster beeps near detonation, planted world marker, explosion effect, and HUD status for carried/planted/defused/exploded states.
- **Economy and armory** — money cap, win/loss rewards, loss streak, kill rewards, survivor gear retention, death gear reset, and clickable/keyboard/touch buy menu.
- **SMG** — third weapon with viewmodel model, synthesized shot sound, faster automatic cadence, lower price, and reduced moving spread.
- **Objective-aware bots** — T carriers navigate to Site A and plant; T escorts follow; CT defenders hold Site A; CT bots navigate to a planted bomb and defuse when the area is not contested. Enemy proximity, damage alerts, and line-of-sight fights interrupt planting/defusing.
- **HUD and overlays** — round/score timer, round number, buy countdown, money, armor/helmet indicator, primary weapon slot (R7/VX9/—), bomb status, plant/defuse progress, round-result overlay, spectate banner, phase banner, and updated match results.
- **Mobile** — new touch `USE` (hold plant/defuse) and `BUY` buttons plus compact HUD/buy layouts, while keeping the existing stick, look zone, fire, jump, crouch, reload, swap, and pause controls intact.
- **Audio/effects** — SMG shots, bomb planted cue, accelerating bomb beeps, defuse success, explosion, round-start/result stings, buy/deny clicks, planted bomb pulse light, and explosion burst.
- **M1 preserved** — movement, recoil/spread, hitscan, head/body hitboxes, R7/P9, 3v3 deathmatch, bots, audio, kill feed, respawns, pointer lock, and touch controls remain available.

## Architecture

```text
src/
  main.ts                 Bootstraps the WebGL game and fallback error UI
  style.css               HUD, armory, overlays, crosshair, kill feed, responsive/touch layout
  game/
    game.ts               Game loop, mode/round orchestration, combat, economy settlement, HUD wiring
    config.ts             Shared movement, arena, round, bomb, economy, and team-color tuning
    types.ts              Shared vector, actor, team, mode, bomb, weapon, and round types
    math.ts               Clamp, damping, angular interpolation, distance helpers
    collision.ts          AABB overlap/movement resolution, slab ray-AABB, actor hitboxes
    arena.ts              Dock layout, procedural textures/materials, spawns, Site A, cranes
    nav.ts                2m navigation grid, 8-way adjacency, A* with path smoothing
    weapons.ts            P9/R7/VX9 definitions, recoil, spread, falloff, spread sampling
    economy.ts            Money, loss streak, purchases, loadout persistence, buy-item catalog
    bomb.ts               Pure bomb controller: carrier, plant/defuse progress, timer, beeps
    match.ts              Pure BombMatch state machine: phases, scores, halftime swap, summaries
    player.ts             FPS movement, crouch/jump, look, recoil, ammo, loadouts, switching
    bot.ts                Bot model, perception, combat, patrol/chase, plant/defuse objectives
    viewmodel.ts          Overlay-scene P9/R7/VX9 models and animation
    effects.ts            Pooled tracers, impacts, death bursts, bomb explosion
    audio.ts              Synthesized WebAudio sound engine and bomb/round cues
    input.ts              Keyboard, mouse, touch input state, pointer lock, action edges
    touch-controls.ts     Virtual stick, look zone, action buttons, USE and BUY buttons
    hud.ts                DOM HUD, armory rendering, round/result overlays, spectate banner
tools/
  simulate-m2.mjs         Headless round/economy/bomb/bot/full-match simulation suite
```

## Design Decisions

- **Pure gameplay state modules.** `bomb.ts`, `economy.ts`, and `match.ts` have no DOM/WebGL dependencies, so the browser game and the headless simulation exercise the same round, plant/defuse, and economy rules.
- **Buy phase freezes actors, not the clock.** Keeping everyone at spawn makes "buy phase only" unambiguous and prevents pre-round site rushes, while the buy countdown continues if the armory is open. The menu releases pointer lock on desktop and re-requests it when closed.
- **Side swap keeps squads readable.** `SABLE` and `TORQUE` remain your two allies and change to T in the second half; `VIPER`, `BRICK`, and `MAKO` become the CT opposition. Bot materials update in place.
- **Bot objectives layer onto the M1 state machine.** Visible enemies and combat alerts take priority; when clear, T carriers path to Site A and plant, while CT bots path to the bomb and defuse. Bot navigation still uses the generated nav grid and existing A* smoothing.
- **Carrier transfer instead of drop pickup.** To keep the bomb loop readable in a 3v3 greybox, a dead carrier's bomb transfers directly to a living T teammate instead of spawning a separate pickup entity.
- **Player-only economy.** The armory and gear persistence apply to the human player; bots remain standardized R7 agents so rounds stay predictable and the buy menu stays focused.
- **No new runtime dependencies.** The single runtime dependency remains `three`; the SMG, bomb marker, explosion, sounds, and armory UI are procedural.

## Validation

- `npm run build` — TypeScript type-check and Vite production build complete cleanly.
- `npm run simulate` — headless checks cover M2 constants, SMG tuning, player loadouts/switch, bomb plant/beep/defuse/explosion, buy/live/result/intermission flow, time expiry, elimination rules, post-plant precedence, economy/cap/loss streak/purchases/gear reset, real-nav bot plant and defuse behavior, enemy denial, deathmatch patrol, a full 13-round match through the halftime swap to result summary, and the HUD DOM contract.
- Dev and preview servers were smoke-tested over HTTP (`200` for the page and built asset).
- Production bundle remains a single Three.js-backed chunk (~666 KB minified, ~170 KB gzip).

## Known M2 Limitations

- **No HE grenade yet.** The optional `$300` grenade was deferred to keep the M2 loop focused; it remains a candidate for M3.
- **Bots do not buy or manage money.** They use the R7 every round and do not carry a personal economy.
- **No dropped-bomb pickup entity.** Carrier death transfers the bomb directly to a living teammate.
- **No defuse kit.** Defuse is always 4 seconds.
- **No sniper/ADS.** The weapon set is currently P9, R7, and VX9.
- **Spectating is automatic.** The dead player follows the first living bot teammate in first-person rather than receiving a free camera or cycle controls.
- **Buy menu does not pause the buy countdown.** It closes automatically when the round goes live.
- **Simple armor/helmet model.** Armor is a 50% damage split, and helmet upgrade pricing is the full listed item price rather than a prorated upgrade.
- **Bots do not collide with each other or the player**, use the 2D nav grid, and have no crouch/peek behavior.
- **No networking or persistence.** This remains a local single-player game against bots.
- **Audio occlusion is not modeled.** World sound panning/attenuation is distance-based.
