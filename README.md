# ARÊTE

A first-person alpine **knife-edge ridge climb** in the browser — from 3,850 m to the 4,478 m summit.
Sunlit snow crest, sheer rock-and-snow drop-offs on both sides, a glacial basin far below and a ring of hazy peaks.

The live mountain behind the menu is already running. Choose **Start run** or press Enter for Ridge Rush. Choose **Free Climb**, press a movement key or touch the mountain to take over the original climb.

Serve the repository over HTTP. Run `python3 -m http.server 8630 --bind 127.0.0.1` and open [the climb](http://127.0.0.1:8630/). All game assets and Three.js are local. No build step is required.

## Ridge Rush · First Light

Race 60 m to the first belay. Each attempt starts at the same spot, 40 m along the ridge. Walking starts automatically. The clock runs through slips, falls and recovery. Esc or the pause button stops it, as does switching away from the window.

On a standard gamepad, press Start to race from the menu or retry from the results. Back returns to the menu from pause or results.

| Action | Keyboard / mouse | Touch | Standard gamepad |
|---|---|---|---|
| Accelerate, release for grip | `W` / `↑` / `Z` | PUSH | Left stick up / LT |
| Shift the next foothold | `A` `D` / `←` `→` / `Q` `D` | ◀ ▶ | Left stick |
| Plant, brace or catch a slide | `Space` / `E` / left click | AXE | A / RT |
| Look around | Right drag | Drag | Right stick |
| Retry | `R` | Restart button | Y |
| Pause / resume | `Esc` / `P` | Pause / Resume | Start |

Follow the fast track down the middle or steer into the slower powder by the teal flags. Shelter is on the right at the first fork and on the left at the second. The small arc shows where you stand on the ridge. The white tick moves from the orange centre toward the teal shelter as you steer.

Watch the moving wind marker. Tap the axe as it reaches orange for a speed boost, or hold it to stop and brace. On the blue ice before the split, ease off the accelerator or counter the drift with short taps to the left. If you slip, plant the axe within 1.9 seconds. A missed save returns you to the last 15 m anchor.

Finish in **58 seconds** for diamond, **1:10** for gold or **1:25** for silver. Every finish earns at least bronze. A run without a slip earns **Clean climb**. The halfway split and both 30 m sections are compared with your best complete run. Records stay in this browser, or in memory for the session if local storage is unavailable.

## Free Climb

The showcase starts 40 m along the 620 m route. Take control and press `R` before the first belay to start at the base. Hold the axe while looking straight ahead to follow the placement. Drag or move the locked mouse to look around while staying anchored. Press `H` for an unobstructed view, including during the demo. Use `Esc` to pause and return to the menu. With mouse lock, the first press may release the pointer.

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

Counter a crosswind by leaning into it or planting the axe. Lean too far or step off the crest and you start sliding — plant the axe within ~2 s to self-arrest, or you fall back to the last belay (every ~100 m of ridge).

## Rendering and simulation

- Three.js r169 renders the opaque terrain and climber before the distant sky. The sun casts soft shadows in a 16 m box that follows the player. The sky environment lights metal and shaded surfaces.
- The crest streams six detailed 10 m sections around the player. Foot supports, the axe spike and the visible trench sample a common height field. A 120 Hz simulation drives balance, steps, gusts, recovery and impact events.
- The granite ribs and glacier are geometry. The distant cirque combines the original panorama with a new generated landscape. Route distance runs from 0 to 620 m. The altimeter maps a 246 m rise in the scene to 3,850–4,478 m.
- The hand holds a 65 cm axe at the head. The planted spike stays in world space as the shoulders turn. Boots have front points, rails and bindings. Ice spray, sampled Web Audio and gamepad vibration share the impact event.
- Footfalls use the snow track under the landing boot. Four local WAV files contain the boot, axe, skid, breathing and wind sounds. They were generated with Sound and edited for the game. Audio activates on interaction. See the [audio audit](docs/audit-audio.md) for the mix and test conditions.
- Quality adjusts automatically. Append `?q=high`, `?q=med` or `?q=low` to lock a tier.

## Validation

See the [visual review and test conditions](docs/revue-rendu.md). Run `node qa/contacts.mjs` with Node 22.15+ to compare terrain contacts and mesh seams. Browser checks use Chrome and Playwright installed separately and available to Node. With the server on port 8630, run

```sh
node qa/inputs.cjs
node qa/rush.cjs
node qa/rush-ui.cjs
node qa/audio.cjs
node qa/traverse.cjs
node qa/views.cjs local http://127.0.0.1:8630/ ridge,plant,shade,traverse,back,summit
node qa/views.cjs local http://127.0.0.1:8630/ bench
node qa/motion.cjs
```

`qa/rush.cjs` checks the fixed-step simulation with repeatable keyboard inputs, including four route combinations, retries, falls and best times after reload. `qa/rush-ui.cjs` exercises the rendered menus and course on desktop and emulated touch screens with an accelerated frame clock. The last command needs FFmpeg with libx264 and produces a silent, fixed-step motion sample. Local test captures go in `output/playwright/`.

## License
MIT — see LICENSE. Three.js is © three.js authors, MIT.
