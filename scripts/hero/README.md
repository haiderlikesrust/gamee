# Hero car workshop

- `kit.ts` builds the shapes (no imports, runs with tsx; `unpack` also works in the page). `look.mjs` shows them and measures them against the drawings. `scan.ts` reads the 3D template. `assets-source/hero/wild/lines.ts` holds the lines all parts meet at, traced from the template: import them, never retype a number, so that neighbours fit. Every line has one sentence there that says what it is; the coordinates are in `traced.ts`, which nobody needs to read.
- +z forward, y up, +x = left side of the car, metres, ground y = 0. Model x >= 0, then `mirror(cage)` (middle welded) or `both(mesh)` (two separate things).
- First line of a part file: `// @ts-nocheck` (the project forbids unchecked array access). Default export: `Part[]` or a function that returns it. Names = your part's prefix, for example `rear diffuser fin`.

## Example: a door with a gap and a window (runs as it is, 0.5 s, 35,000 triangles for both sides)

```ts
// @ts-nocheck
import { add, along, between, both, crease, joinMeshes, mix, part, resample, rows, split, subdivide, thicken, trim, type V } from '../../../scripts/hero/kit'
import { lines as L } from './lines'

export default () => {
  // 1. The cage: one row per line, sill to roof, all between the same two places along the car. Points run rearwards, rows upwards.
  const cut = (l: V[]) => resample(between(l, 'z', 0.80, -0.24), 8), half = (a: V[], b: V[], out: number) => a.map((p, i): V => add(mix(p, b[i], 0.5), [out, 0, 0]))
  const sill = cut(L.sillCrease), blade = cut(L.doorBlade), edge = cut(L.sideCrease), low = cut(L.windowSill), top = cut(L.windowTop)
  let cage = rows([sill, blade, half(blade, edge, -0.012), edge, half(edge, low, 0.012), low, half(low, top, 0.012), top, top.map((p): V => add(p, [-0.06, 0.035, 0]))])
  cage = crease(crease(crease(cage, edge, 2.5), blade, 3), low, 3) // 2 to 3 = pressed steel, HARD = knife
  // 2. One smooth surface over everything. All panels keep its normals, so highlights run over the gaps.
  const master = subdivide(cage, 3)
  // 3. The window: inside the line is glass (2 mm smaller, 4 mm thick), outside is body.
  const window = { from: 'side', at: [...between(L.windowSill, 'z', 0.70, -0.17).map((p) => add(p, [0, 0.02, 0])), ...between(L.windowTop, 'z', -0.15, 0.62)] } as const
  const body = trim(master, window, 'outside'), glass = trim(master, window, 'inside', 0.002)
  // 4. Shut lines cut the body: 3.5 mm gap, 2 mm round, 12 mm fold. A line may run past the edge of the surface.
  const bottom = between(L.sillCrease, 'z', 0.68, -0.13).map((p) => add(p, [0, 0.03, 0]))
  const door = { from: 'side', at: [[0.5, 1.2, 0.72], [0.8, 0.75, 0.745], [0.97, 0.63, 0.725], ...bottom, [0.84, 0.36, -0.15], [0.8, 0.75, -0.19], [0.4, 1.2, -0.2]] } as const
  const { panels, seals } = split(body, [door], { names: { door: [0.9, 0.4, 0.3] } })
  const { door: skin, ...rest } = panels
  return [
    part('door', 'paint', both(skin)), part('door around', 'paint', both(joinMeshes(...Object.values(rest)))),
    part('door seal', 'rubber', both(seals)), part('side glass', 'glass', both(thicken(glass, 0.004, { round: 0.001 }))),
  ]
}
```

## Example: tracing the template (rows of a door, runs as it is, 2 s)

The template rules for shape and depth, the drawings for how sharp an edge is. Never use its triangles: put rows of points on it and span an own surface.

```ts
// @ts-nocheck
import { between, both, crease, mix, part, resample, rows, subdivide, type V } from '../../../scripts/hero/kit'
import { calm, compare, drop, settle } from '../../../scripts/hero/scan'
import { lines as L } from './lines'

export default () => {
  // 1. Creases are lines of lines.ts. Every row gets 9 points, from the front gap of the door to the rear one.
  const cut = (l: V[], from: number, to: number) => resample(between(l, 'z', from, to), 9)
  const foot = cut(L.doorFoot, 0.90, -0.03), edge = cut(L.sideCrease, 0.66, -0.29), sill = cut(L.windowSill, 0.74, -0.23)
  // 2. Between two creases: 40 points of a mixed line, dropped from the left onto the template (only x changes), waves taken out, then 9 of them.
  const row = (a: V[], b: V[], k: number) => { const l = a.map((p, i) => mix(p, b[i], k)); return resample(calm(resample(l, 40).map((q) => drop(q, 'left', 2) ?? q), 0.09), 9) }
  const all = [foot, row(foot, edge, 0.06), row(foot, edge, 0.35), row(foot, edge, 0.68), row(foot, edge, 0.94), edge, row(edge, sill, 0.12), row(edge, sill, 0.55), sill]
  // 3. The points lie on the template, the smooth surface would lie inside of them: settle() moves the cage until the surface passes through them.
  const skin = subdivide(settle(crease(rows(all), edge, 2)), 3)
  // 4. Always print it. Middle under 1.5 mm and 95 % under 4 mm is good for a body panel; the worst places tell where a row is missing.
  const c = compare(skin); console.log(`door: middle ${c.middle.toFixed(1)} mm, 95 % ${c.most.toFixed(1)} mm, worst ${c.worst.slice(0, 3).map((w) => `${w.mm.toFixed(1)} at ${w.at.map((v) => v.toFixed(2))}`).join(' | ')}`)
  return [part('door traced', 'paint', both(skin))]
}
```

It prints `door: middle 0.4 mm, 95 % 2.9 mm, worst 4.8 at 0.90,0.76,-0.28 | ...`. What helps:

- Rows that follow the creases come from `lines.ts`; do not search for a crease yourself. Put a row 5 to 10 % beside a sharp crease on both sides, otherwise the surface bulges there.
- `drop(q, 'left' | 'top' | 'front' | 'rear' | 'under', before)` moves a point straight onto the template from that side, `snap(line, reach)` to the nearest surface, `trace(line, n)` does even points, pull and calm in one go. `before` = start only so many metres away, to pass a wing or a mirror.
- `section('z', 0.4)` cuts the template, `offsets(positions)` gives the signed distance of every point, `compare(mesh)` the summary. Both car halves are averaged everywhere.
- The template has soft edges of 5 to 10 mm radius, melted small parts and waves of 1 to 2 mm. So lie on it with the panels and stay sharper than it at the creases: 3 to 5 mm beside a crease is right, not wrong. Glass, seats, lamps, louvre slats and grilles come from the drawings.
- The template is outside the repository (`data/keep/racing/template3d/green.glb`). A part may import `scan.ts` while it is being built (as here, on this computer only); the finished car goes into the game as packed meshes, never with `scan.ts`.
- `scan.ts` stretches it a little (`LENGTHS`, `HEIGHTS`) so that the wheels are round and it fits the side drawing. Always read it through `scan.ts`.

## Look at it (4 to 10 s)

```bash
node C:/Users/Gamer/AppData/Local/Temp/claude/s/339255959561/scratchpad/turn.mjs 'node scripts/hero/look.mjs path/part.ts [neighbour.ts all.bin] --out C:/.../race-work/<your part>/look'
  --zoom door            that part fills the picture: clay, studio, stripes from four sides
  --at 0.9,0.6,-1.9,0.5  the same for a place x,y,z and a size in metres
  --views side,rear,chase  some of: side front rear top zebra clay studio concept chase (default: all but clay)
  --only a,b  --hide a,b  parts by name      --bake 0  no quick darkness
  --template 0           without the 3D template
node scripts/hero/look.mjs --lines --out dir     lines.ts over the drawings (lines-*.jpg) and over the template (tlines-*.jpg), no browser
```

Files: `sheet.jpg` (everything), `side-clay|overlay|outline.png` (also front, rear, top), `concept-*-beside.png`, `chase-*.png`. **Magenta in clay = face seen from inside** (flip the cage or the mesh). Outline picture: red = only in the drawing, blue = only in the model. Stripes must run on without kinks except at creases.

Against the 3D template, for side, front, rear and top: `side-template.png` (template grey, model orange over it), `side-toutline.png` (red = only in the template, blue = only in the model), `side-off.png` (**distance: green within 2 mm, red 10 mm outside, blue 10 mm inside, grey nothing near**). Every part gets a printed line with its distance to the template. These have no perspective, so they are exact: trust them before the drawings. For a single part only the printed distance and the `off` pictures say something; outline numbers count once the whole car is loaded.

Limits of the comparison with the drawings: the drawings have perspective, the renders have none. Expect about 100 mm at the wing in the front view, 30 to 60 mm at the far ends elsewhere; the side view is the one to trust. Everything below 75 mm height is ignored (shadow in the drawings). The top drawing is pulled lengthwise with `TOP_TO_SIDE`. The concept cameras are fitted, 20 pixels off on average.

## What the kit has

- **Curves** `curve(points, n)` smooth, `resample(line, n)`, `along(line, 0..1)`, `whereIs(line, 'z', v)`, `between(line, 'z', from, to)` (a line that ends earlier gives its end point).
- **Cages** `rows(rows)`, `skin(lines, n)`: outside = points to the right, rows upwards; else `{ flip: true }`. `sketch()` named points with `p, row, face, join, crease`. `joinCages, mirror, extrude, inset, pick, moveCage, flipCage`. `crease(cage, line or (a, b) => boolean, s)`: 1 soft bend, 2 to 3 pressed steel, HARD knife with split normals. Bevel = crease of 2 to 4, or two rows close together.
- **Surface** `subdivide(cage, level)`: 3 is right for body panels (faces of 8 to 15 cm in the cage), limit positions and limit normals. Keep cages coarse and even; every extra row is a possible dent.
- **Cutting** `trim(mesh, line, 'inside' | 'outside', gap)`, `split(mesh, lines, { names })` gives `panels` and `seals`, already folded. A line has `from` ('side' | 'top' | 'front' | 'rear' | 'under' | vector) and cuts only surface that looks that way within `reach` (12 cm) of its points: give points near the surface. Lines may cross and end on each other or run past the border. Do not run a line within 1 cm of a border.
- **Thickness** `fold(mesh, { round, depth, where })` rounds and turns in open edges, `thicken(mesh, t)` closes it to a solid sheet. Openings made by `trim` are not folded unless you do it.
- **Solids** `plate(outline, t, { r, holes, at, u, v })`, `rounded(outline, r)`, `loft(section, path)`, `tube`, `lathe(profile [radius, axis], { axis, at, sides })` (profile runs from the low to the high end of the axis on the outside), `box(size, r, at)`, `shifted, turned, moved, flipped, mirrored, both, joinMeshes`.
- **End** `uvBox(mesh)` metres as uv, needed for carbon weave; `part(name, material, ...meshes)`; `reduce(mesh, share or count)`; `check` ; `bake(parts)` 128 rays, whole car at once, about 15,000 vertices a second; `pack(parts)` / `unpack(file)`.
- **Aims** near model of the whole car at most 80,000 to 100,000 triangles, body skin about half of that. `check` and look.mjs print flipped faces, slivers and open length; a handful of flipped micro faces inside a folded corner is harmless.
