# Dockfire — M1 Greybox

Dockfire is a lightweight, browser-based 3D tactical shooter inspired by the feel of classic 5v5 shooters, scaled down to a fast 3v3 format. This repository contains the first playable milestone: a single-player deathmatch sandbox on the procedural **Dock** arena.

Everything is self-contained: TypeScript + Vite + Three.js with procedural textures, low-poly geometry, synthesized WebAudio sound effects, and a custom AABB collision/raycast layer. There are no external art, audio, or physics dependencies.

## Run It

Requires Node.js `^20.19.0` or `>=22.12.0` (tested on Node 24).

```bash
npm install
npm run dev       # http://localhost:5173
npm run build     # type-check + production bundle in dist/
npm run preview   # http://localhost:4173
```

Open the dev or preview URL in a desktop browser, click **Deploy to Dock**, and allow pointer lock. On a touch device, open the URL in landscape, tap **Deploy to Dock**, and use the on-screen controls.

## Controls

| Input | Action |
| --- | --- |
| `W A S D` | Move |
| Mouse | Look |
| Left mouse | Fire |
| `Space` | Jump |
| Hold `C` or `Ctrl` | Crouch |
| Hold `Shift` | Walk (slower, quieter, more accurate) |
| `R` | Reload |
| `1` / `2` | Switch to rifle / pistol |
| `M` | Toggle audio |
| `Esc` | Release pointer lock / pause |

### Touch controls

Touch devices (coarse pointer / no hover) use an on-screen control layer instead of pointer lock. Rotate the device to landscape to play.

| Input | Action |
| --- | --- |
| Left virtual stick | Move |
| Drag on the right half of the screen | Look |
| Hold `FIRE` | Fire (automatic weapons fire continuously) |
| `RELOAD` | Reload |
| `SWAP` | Switch between rifle and pistol |
| `JUMP` | Jump |
| `CROUCH` | Toggle crouch |
| Pause button | Pause / resume (also pauses on blur, tab hide, or portrait orientation) |

## What Is In M1

- **First-person controller** — crisp ground acceleration, 5.5 m/s run speed, 2.45 m/s walk, 2.85 m/s crouch, jump with gravity, smooth crouch height/eye transition, head bob, and AABB collision against floor, walls, crates, and containers.
- **Two weapons**
  - **R7 Carbine** — automatic, 600 RPM, 36 body damage, 3.2x headshot (lethal at every range without a helmet), 30-round magazine, 2.35s reload, 30-step fixed recoil pattern, movement/air spread and distance falloff.
  - **P9 Sidearm** — semi-automatic, 312 RPM, 34 body damage, 2.75x headshot, 12-round magazine, 1.55s reload, 12-step fixed pattern, stronger movement/air inaccuracy.
  - Custom hitscan raycasts against world AABBs and separate head/body hitboxes, with friendly fire disabled. Armor/helmet hooks are implemented in the damage pipeline.
- **3v3 deathmatch loop** — you play CT with two bot allies against three T bots. First team to 20 eliminations wins. Player respawns in 2.0s; bots respawn in 2.4s.
- **Tactical bots** — navigation-grid A* pathfinding with path smoothing, patrol routes across Main/Flank/West/Site A, sight cones plus line-of-sight checks, gunshot hearing, damage alerts, target retention, strafing/range control, reaction delay, aim error, burst fire, and reloads.
- **Dock arena** — 60m x 60m greybox layout with a CT/T spawn, central Main route, east Flank route, west lane, cover clusters, and a marked bombsite A. Procedural concrete, crate, container, floor, and ground-decal textures keep the layout readable without external assets.
- **HUD and feedback** — dynamic crosshair driven by real spread, health/armor readout, weapon slots, ammo and reload bar, hitmarker (body/headshot/kill), kill feed, team score, damage direction arcs, damage vignette, respawn countdown, pause overlay, and match result screen.
- **Procedural WebAudio** — synthesized rifle/pistol shots, reload clicks, dry fire, hit confirmation, hurt, footsteps, jump/land, respawn, and UI sounds with distance attenuation and stereo panning for world events.
- **First-person viewmodel** — low-poly AK-like rifle and pistol rendered in a separate overlay scene with recoil kick, bob, look sway, reload/mag drop animation, weapon deploy animation, muzzle flash, and impact/tracer effects.

## Sandbox Tuning

- **Teams:** CT (blue `#3b9eff`) vs T (orange `#ff8b3d`). The player is `YOU` on CT with allies `SABLE` and `TORQUE`; enemies are `VIPER`, `BRICK`, and `MAKO`.
- **Movement:** run `5.5 m/s`, walk `2.45 m/s`, crouch `2.85 m/s`, jump velocity `6.8 m/s`, gravity `22 m/s²`.
- **Player hitbox:** `0.68m` wide, `1.8m` standing / `1.08m` crouched.
- **Bots:** 100 HP, unarmored, rifle damage scaled to 68% of the player's rifle; accuracy/reaction/speed vary per bot.
- **Ammo:** infinite reserve for the deathmatch sandbox; magazines still require reloading.

## Architecture

```text
src/
  main.ts                 Bootstraps the WebGL game and fallback error UI
  style.css               HUD, overlays, crosshair, kill feed, damage arcs, responsive layout
  game/
    game.ts               Game loop, pointer-lock flow, hitscan resolution, damage, scoring, respawns
    config.ts             Shared movement, arena, health, respawn, and team-color tuning
    types.ts              Shared vector, AABB, actor, collider, and raycast types
    math.ts               Clamp, damping, angular interpolation, distance helpers
    collision.ts          AABB overlap/movement resolution, slab ray-AABB, actor hitboxes
    arena.ts              Dock layout, procedural textures/materials, decals, lighting, cranes
    nav.ts                2m navigation grid, 8-way adjacency, A* with path smoothing
    weapons.ts            Weapon definitions, recoil patterns, spread, falloff, spread sampling
    player.ts             FPS movement, crouch/jump, look, recoil, ammo, reload, weapon switching
    bot.ts                Bot model, perception, patrol/chase/engage state machine, shooting
    viewmodel.ts          Overlay-scene first-person weapon models and animation
    effects.ts            Pooled tracers, impacts, and death bursts
    audio.ts              Synthesized WebAudio sound engine
    input.ts              Keyboard, mouse, touch input state, pointer lock, and action edges
    touch-controls.ts     Virtual stick, right-side look zone, and touch action buttons
    hud.ts                DOM HUD updates, kill feed, hitmarker, damage indicators, overlays
```

## Design Decisions

- **Custom collision, no physics engine.** Player and bots use the same sub-stepped, axis-separated AABB mover against a static collider list. Shots use a slab-method ray/AABB test against both world boxes and actor head/body boxes, choosing the nearest hit.
- **Fixed recoil + real spread.** Recoil steps apply to view angles and recover when firing stops; movement, jump, and crouch modify an independent spread cone used by both the shot and the dynamic crosshair.
- **Navigation grid over bespoke waypoints.** The 29x29 grid is generated at startup from the actual colliders (719 walkable nodes), so adding or moving cover automatically updates bot routes. Paths are A* searched and line-of-sight smoothed.
- **Readable greybox over asset detail.** Procedural CanvasTextures and low-poly shapes carry material/faction cues, while large floor decals mark spawns, Site A, Main, Flank, and West. CT/T colors are repeated on spawn markings, bot armor/helmets, kill feed names, and score panels.
- **Two-layer render.** The world renders normally; the first-person weapon renders into a separate scene after a depth clear so it never clips into walls. The canvas is transparent over a CSS sky gradient.
- **Audio requires no assets.** Every sound is built from oscillators, filtered noise, envelopes, and a compressor at runtime. World sounds are panned relative to the player's facing direction and attenuated by distance.

## Validation

- `npm run build` succeeds (TypeScript type-check + Vite production build).
- Vite dev server and production preview were smoke-tested over HTTP (`200` for the page, transformed entry module, and built JS asset).
- A headless Node simulation using the real collision, nav, weapon, player, and bot modules verified spawns, paths to Site A/Flank/West, wall/floor collision, hitbox zones, run/crouch/jump/spread behavior, exact 600 RPM cadence, pistol semi-auto behavior, reload/switch, bot patrol/combat, and a complete 20-kill 3v3 match.

## Known M1 Limitations

- **Deathmatch only.** Round flow, bomb planting/defusing, buy menu, economy, and side swapping are planned for M2.
- **Two of six weapons.** No SMG, sniper/ADS, or grenade yet. The P9 is the only sidearm.
- **Armor/helmet hook only.** Damage handling supports 50% armor reduction and helmet blocking, but actors currently spawn unarmored and there is no armor purchase or pickup.
- **Simple bot navigation.** Bots do not collide with each other or the player, have no crouch/peek behavior, and use a 2D nav grid rather than full 3D cover reasoning.
- **No networking or persistence.** This is a local single-player sandbox; multiplayer is M4.
- **Touch controls are minimal.** Touch uses the same gameplay systems through an on-screen stick, look zone, and buttons; there is no gamepad, gyro aiming, or rebindable layout yet.
- **Audio occlusion is not modeled.** Gunshot and footstep panning/attenuation are distance-based only.
- **Single bundle.** Three.js makes the minified JS chunk ~617 KB (~157 KB gzip); this is expected for a no-code-splitting single-page game.
