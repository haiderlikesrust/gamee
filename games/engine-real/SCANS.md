# Notes from the lead engineer (23 Dec 2026)

## Photo scans: being converted now, do not wait for them

39 scanned materials and 6 HDR skies (CC0, ambientcg.com) are in `assets-source/scans/<name>/`, listed in `assets-source/scans/sources.json`. Two other agents turn them into game files at this moment (started 02:15 on 23 Dec).

- They write `public/game-assets/real/surface-scan/*`, `public/game-assets/real/light-scan/*`, `games/engine-real/scan-tiles.ts`, `games/engine-real/scan-skies.ts`, `scripts/make-scans.ts`, `scripts/make-skies.ts`. Nobody else edits these.
- When `games/engine-real/SCANS-RESULT.md` exists, it holds the exact lines to change in `surface.ts` and `sky.ts`. If you join the parts and the note is there, put them in. If it is not there yet, join and tune with the pictures that are there now. The lead engineer puts the scans in later.
- Keep the tile format (two .webp files per name) and the table layout in `surface.ts` and `sky.ts`, so the scans fit.
- No other downloads are allowed.

## Keep the PC usable

The owner works on this PC. Run one browser and one build at a time, close them when done, and do not change the processor limit or priority of any process.

## Flaws seen in the pictures of 00:45, please fix while joining

- Rubble heaps look like folded, stretched stone. They need separate chunks and a texture without stretching.
- Some soldiers do not hold their rifle: it hangs at their feet. Check hands and rifle in every pose.
- Sprint: the front knee comes up too high and the body stays upright. Lean forward, shorter steps.
- First-person arm: a hard-edged grey patch on the sleeve, and the glove looks like clay.
- The sight picture of the machine gun covers too much of the screen.
- Leaves of the trees look painted. More, smaller leaves with light shining through.
- Weapon markings must be invented. "C-7" is the name of a real rifle, so replace it.

## The engine moved (23 Dec, 01:35)

`games/engine-next` is now the live engine: `games/engine` holds the same files and `games/ENGINE.md` is the new document (`ENGINE-next.md` is gone). Seven files changed shortly before: boot, fx, hud.css, hud, mobs, physics, vehicles-air. If you made a patched copy of one of them before 01:35, redo your patch on the newest file, or these fixes get lost. Keep importing from `engine-next` for now.
