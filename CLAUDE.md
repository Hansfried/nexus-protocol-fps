# NEXUS PROTOCOL — Claude Code Guide

## Project Overview
A browser-based sci-fi first-person shooter prototype built with Three.js. No build step or
engine installation required — open `index.html` in any modern browser to play.

## Stack
- **Three.js r134** (loaded from CDN — no npm needed)
- Vanilla JavaScript (ES5-compatible class syntax, no modules)
- Plain HTML + CSS for the HUD

> Scripts use global class declarations (no `import`/`export`) so the game runs directly from
> `file://` without a local server.

## File Structure
```
fps-game/
├── index.html          Entry point — HUD overlay markup + script tags
├── style.css           Sci-fi dark UI, HUD, screen overlays
└── src/
    ├── main.js         Scene setup, input state, game loop, win/lose logic
    ├── player.js       PlayerController — mouse look, WASD, sprint, jump, AABB collision
    ├── weapon.js       Weapon — auto-rifle, raycast hits, reload, muzzle flash, recoil
    ├── enemy.js        Enemy — PATROL→CHASE→ATTACK→DEAD AI, line-of-sight check
    ├── ui.js           UIManager — DOM HUD updates (health, ammo, objective, screens)
    └── level.js        Level — geometry, collidables[], meshes[], spawn/patrol data
```

## Architecture Notes

### Player
- `PlayerController.body` (Object3D) handles **yaw** (left/right). Camera is a child that handles **pitch** (up/down).
- Movement direction is built in local space, rotated by yaw, then applied to world X/Z.
- AABB collision is a circle-in-XZ test against `level.collidables`; X and Z are resolved independently for wall-sliding.

### Weapon
- On each shot: `camera.getWorldPosition` + `getWorldDirection` build a `THREE.Raycaster`.
- Enemy hitboxes are tested **first**; wall geometry (`level.meshes`) is tested if no enemy hit.
- `hitboxMeshes` on each Enemy instance is what the raycaster checks.

### Enemy AI
- State machine: `PATROL` → `CHASE` → `ATTACK` → `DEAD`.
- Detection requires **distance < 14 units AND line-of-sight** (raycasted against `level.meshes`).
- Being shot while patrolling immediately triggers `CHASE`.
- Death plays a 0.65s fall-over animation, then removes the group from the scene.

### Input
Centralised in `main.js` as a plain `input` object. All subsystems receive this object and read it each frame. `mouseX`/`mouseY` accumulate between frames and are zeroed by `PlayerController`.

### Game State
`main.js` runs a `STATE` machine: `MENU → PLAYING → GAMEOVER | VICTORY`. The game only updates when in `PLAYING` state **and** the pointer is locked (natural pause when pressing Escape).

## How to Run
```
# Just open in browser:
open fps-game/index.html

# Or start a local server (avoids any future CORS issues):
cd fps-game && python3 -m http.server 8080
# then navigate to http://localhost:8080
```

## Controls
| Key | Action |
|---|---|
| `WASD` / Arrow keys | Move |
| `Shift` | Sprint |
| `Space` | Jump |
| `LMB` (hold) | Fire |
| `R` | Reload |
| `Esc` | Release mouse (pause) |

## How to Extend

### Add a second weapon
1. Add a stats config object (damage, fireRate, magSize, etc.) to `weapon.js`.
2. Instantiate on key press `1` / `2`.
3. Swap `this.gunGroup` mesh and stats.

### Add a new enemy type
Subclass `Enemy` in a new file and override `CHASE_SPEED`, `ATTACK_DAMAGE`, `_buildMesh()`, etc.
Register in `main.js` the same way as the existing enemy array.

### Add a new level
Create a `Level2` class (same interface as `Level`: `collidables`, `meshes`, `getSpawnData()`).
Swap in `main.js` when a new mission starts.

### Add sound
Use the Web Audio API. Good hook points:
- `weapon._fire()` → gunshot
- `enemy.takeDamage()` → hit grunt
- `enemy._die()` → death sound
- `player.takeDamage()` → pain sound

## Objective
Eliminate all 6 enemy drones. Victory screen appears when `enemies.filter(e => e.alive).length === 0`.
