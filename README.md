# ARÊTE

A hyper-real, first-person alpine **knife-edge ridge climb** in the browser — from 3,850 m to the 4,478 m summit.
Sunlit snow crest, sheer rock-and-snow drop-offs on both sides, a glacial basin far below and a ring of hazy peaks.

It opens on a **live autopilot showcase** (the climber steps up the ridge, glancing at the crampons and out across the valley). Press a key, click or tap and you take over with a smooth camera handoff.

**Play:** open `index.html` through any static server (e.g. GitHub Pages). No build step, no external requests — Three.js is vendored.

## Controls

| Action | Keyboard / mouse | Touch | Gamepad |
|---|---|---|---|
| Step forward | `W` / `↑` / `Z` (AZERTY) | STEP (hold) | Left stick up / LT |
| Balance / counter-lean | `A` `D` / `←` `→` / `Q` `D` | ◀ ▶ | Left stick |
| Plant ice axe (anchor, self-arrest) | Left click / `Space` / `E` | AXE | A / RT |
| Look | Mouse (pointer lock on click, drag-look fallback) | Drag | Right stick |
| Zero-HUD mode | `H` | | |
| Autopilot demo on/off | `P` | | |
| Restart from last belay | `R` | | |
| Mute | `M` | | |

Crosswind gusts push your balance: counter-lean, or plant the axe to anchor. Lean too far or step off the crest and you start sliding — plant the axe within ~2 s to self-arrest, or you fall back to the last belay (every ~100 m of ridge).

## Features
- **Shading:** Three.js r169, WebGL 2, log depth, PCF soft shadows following the climber, sky-derived PMREM image lighting (blue shadows, metal reflections).
- **Snow & rock:** `onBeforeCompile` MeshStandard shaders: multi-octave analytic-derivative micro normals (wind ripples, grain), sun-glint ice-crystal sparkles, cool subsurface tint, slope-based snow/rock blending with snow-filled ledges, glacier streaks and moraines.
- **Air:** analytic height-fog aerial perspective with Rayleigh-style blue extinction; sky with sun disc, glare and wispy cirrus.
- **Post:** one folded pass (quarter-res two-level bloom, edge frost on gusts/slips, slip vignette, ACES filmic, sRGB, dither). Quality tiers + DPR cap, automatic step-down, SwiftShader detection, WebGL-lost card.
- **Body:** red Gore-Tex sleeve, insulated glove, green-shafted ice axe (pick, adze, spike) with plant/self-arrest animation; IK legs with orange mountaineering boots and 12-point crampons; carved footprints along the trail and stamped under your boots.
- **World:** one analytic height function shared by the dense ridge ribbon (cm-scale on the crest), the valley and a 64 km peak ring; marker wands and a summit cross.
- **Audio (100% synthesized Web Audio):** crampon crunch + crust crackle, wind bed and gust whistle, metallic axe thunk + snow spray, breathing tied to exertion and altitude, master compressor and a low-pass sweep on slips.
- **Feel:** fixed 120 Hz simulation, spring head-bob per footstep, wind shake, spindrift and wind streaks.

## Structure
```
index.html  style.css
src/   main.js world.js terrain.js shaders.js body.js effects.js post.js audio.js input.js hud.js noise.js
vendor/three.module.min.js   (Three.js r169, MIT)
```

## License
MIT — see LICENSE. Three.js is © three.js authors, MIT.
