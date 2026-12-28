// Shows hero parts without the game and compares them with the drawings.
//   node look.mjs part.ts [more.ts file.bin] [--out dir] [--views side,front,rear,top,zebra,studio,concept,chase] [--only name,name] [--hide name] [--bake 32] [--lines]
//        --zoom name[,name]   instead of the usual views: that part (left half) fills the picture, from front, side, rear and top, in clay, studio light and stripes
//        --at x,y,z,size      the same for a place on the car, for example --at 0.9,0.6,-1.9,0.5
//   node look.mjs --lines [--out dir]        only lines.ts over the four drawings and over the 3D template, no browser
//        side, front, rear and top are compared with the 3D template too (scan.ts): *-template (grey template, model in colour), *-toutline, *-off (distance in colour). --template 0 switches that off
// Every part file: `export default` = Part[] or a function that returns Part[] (also async). Open it in the queue: node .../turn.mjs 'node scripts/hero/look.mjs ...'
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'

const here = import.meta.dirname.replaceAll('\\', '/'), root = path.resolve(here, '../..').replaceAll('\\', '/')
const req = createRequire(root + '/package.json'), esbuild = req('esbuild'), sharp = req('sharp'); sharp.concurrency(2)
const a = process.argv.slice(2), val = (n, d) => { const i = a.indexOf('--' + n); return i < 0 ? d : a.splice(i, 2)[1] }, flag = (n) => { const i = a.indexOf('--' + n); return i >= 0 && !!a.splice(i, 1) }
const pics = val('drawings', process.env.HERO_DRAWINGS ?? path.resolve(root, '../race-work/cars')).replaceAll('\\', '/')
const out = path.resolve(val('out', path.resolve(root, '../race-work/look'))).replaceAll('\\', '/'), only = val('only', ''), hide = val('hide', ''), rays = +val('bake', '24'), withLines = flag('lines'), withTemplate = val('template', '1') !== '0', zoom = val('zoom', ''), spot = val('at', '')
const views = val('views', zoom || spot ? 'none' : 'side,front,rear,top,zebra,studio,concept,chase').split(','), files = a; mkdirSync(out, { recursive: true })

const T0 = Date.now(), W = 1536, H = 1024

// scale of the drawings: pixels from metres. `sx`, `sy` = pixels per metre, `ox`, `oy` = place of x or z = 0 and of the ground
const DRAW = { side: { pic: 'ortho-1', ox: 841.5, sx: 308, oy: 710, sy: 324 }, front: { pic: 'ortho-2', ox: 385.5, sx: 339, oy: 748, sy: 336, clip: [0, 768] }, rear: { pic: 'ortho-2', ox: 1151, sx: 339, oy: 748, sy: 345, clip: [768, 1536] }, top: { pic: 'ortho-3', ox: 841.5, sx: 308, oy: 511.5, sy: 316 } }
const toPx = { side: ([x, y, z]) => [841.5 - 308 * z, 710 - 324 * y], front: ([x, y]) => [385.5 + 339 * x, 748 - 336 * y], rear: ([x, y]) => [1151 - 339 * x, 748 - 345 * y], top: ([x, y, z]) => [841.5 - 308 * z, 511.5 + 316 * x] }
const load = async (file) => { // a .ts file, bundled so that it may import what it likes
  const tmp = `${out}/.load-${process.pid}-${Math.random().toString(36).slice(2)}.mjs`
  await esbuild.build({ entryPoints: [file], bundle: true, format: 'esm', platform: 'node', outfile: tmp, logLevel: 'error', external: ['sharp', 'esbuild'], nodePaths: [root + '/node_modules'], define: { 'import.meta.dirname': JSON.stringify(path.dirname(path.resolve(file)).replaceAll('\\', '/')) } })
  try { return await import(pathToFileURL(tmp).href) } finally { rmSync(tmp, { force: true }) }
}
const lib = await load(here + '/kit.ts'), linesFile = root + '/assets-source/hero/wild/lines.ts', truth = existsSync(linesFile) ? await load(linesFile) : undefined

// the 3D template: lies outside the repository, everything works without it
let scan; if (withTemplate && (withLines || views.some((v) => DRAW[v]))) try { scan = await load(here + '/scan.ts'); scan.fitted() } catch (e) { scan = undefined; console.log('without the 3D template:', e.message) }
const nearOf = { side: ([x]) => x, front: ([, , z]) => z, rear: ([, , z]) => -z, top: ([, y]) => y }
const templatePic = (v, k = 1, dx = 0, dy = 0, w = W, h = H) => scan.raster((x, y, z) => { const p = [x, y, z], q = toPx[v](p); return [(q[0] - dx) * k, (q[1] - dy) * k, nearOf[v](p)] }, w * k, h * k)

const drawings = {} // RGB of each drawing; the top one is pulled so that its axles sit where the side view has them
async function drawing(view) {
  if (drawings[view]) return drawings[view]
  const { data, info } = await sharp(`${pics}/${DRAW[view].pic}.png`).removeAlpha().raw().toBuffer({ resolveWithObject: true }); let d = data
  if (view === 'top' && truth?.TOP_TO_SIDE) { const t = truth.TOP_TO_SIDE; d = Buffer.alloc(data.length); for (let x = 0; x < info.width; x++) { let i = 1; while (i < t.length - 1 && x > t[i][1]) i++; const f = t[i - 1][0] + (x - t[i - 1][1]) / (t[i][1] - t[i - 1][1]) * (t[i][0] - t[i - 1][0]), s = Math.max(0, Math.min(info.width - 1.001, f)), k = Math.floor(s), h = s - k; for (let y = 0; y < info.height; y++) for (let c = 0; c < 3; c++) d[(y * info.width + x) * 3 + c] = data[(y * info.width + k) * 3 + c] * (1 - h) + data[(y * info.width + k + 1) * 3 + c] * h } }
  return drawings[view] = d
}
const raw = { raw: { width: W, height: H, channels: 3 } }

// ---------------------------------------------------------------- lines over the drawings
function lineSvg(view, k = 1, dx = 0, dy = 0, see) { // `see`: only the parts of a line for which it says yes, instead of the list HIDDEN
  const col = ['#ff2d2d', '#ffd400', '#00e5ff', '#ff5cf4', '#7dff4d', '#ff9500', '#b9a0ff', '#ffffff'], P = toPx[view]; let s = '', i = 0
  const add = (name, raw, close) => { const c = col[i++ % col.length], pts = see ? [...raw, ...(close ? [raw[0]] : [])].flatMap((p, j, l) => j ? Array.from({ length: 6 }, (_, e) => p.map((v, x) => l[j - 1][x] + (v - l[j - 1][x]) * (e + 1) / 6)) : [p]) : raw; for (const side of view === 'side' ? [1] : [1, -1]) { const q = pts.map((p) => P([p[0] * side, p[1], p[2]])).map(([x, y]) => [(x - dx) * k, (y - dy) * k]); let on = false; const d = see ? pts.map((p, j) => { const ok = see([p[0] * side, p[1], p[2]]), t = ok ? (on ? 'L' : 'M') + q[j].map((v) => v.toFixed(1)).join(' ') : ''; on = ok; return t }).join('') : `M${q.map((p) => p.map((v) => v.toFixed(1)).join(' ')).join('L')}${close ? 'Z' : ''}`; if (!d) continue; s += `<path d="${d}" fill="none" stroke="${c}" stroke-width="${k > 1 ? 1.6 : 1}"/>`; if (side > 0) { const j = see ? pts.findIndex((p, j) => j >= pts.length >> 1 && see(p)) : q.length >> 1, m = q[j < 0 ? pts.findIndex(see) : j]; if (k > 1) s += `<text x="${m[0] + 4}" y="${m[1] - 3}" font-size="11" font-family="Arial" fill="${c}" stroke="#000" stroke-width="2.5" paint-order="stroke">${name}</text>` } } }
  for (const [n, l] of Object.entries(truth.lines)) if ((see && (n !== 'planOutline' || view === 'top')) || !truth.HIDDEN?.[view]?.includes(n)) add(n, l, ['intake', 'lampPocketFront', 'quarter', 'quarterGlass'].includes(n))
  if (view === 'side') for (const w of ['front', 'rear']) { add(w + 'Arch', truth.archLine(w)); const q = truth.WHEEL[w]; add(w + 'Tyre', Array.from({ length: 49 }, (_, j) => [1, q.y + q.radius * Math.sin(j / 24 * Math.PI), q.z + q.radius * Math.cos(j / 24 * Math.PI)])) }
  if (view === 'front' || view === 'rear') add('arch', truth.archLine(view))
  if (view !== 'rear') truth.HEAD_STROKES.forEach((l) => add('', l)); if (view !== 'front') truth.TAIL_STROKES.forEach((l) => add('', l))
  if (view === 'rear') { const e = truth.EXHAUST; add('pipe', Array.from({ length: 33 }, (_, j) => [e.x + e.radius * Math.cos(j / 16 * Math.PI), e.y + e.radius * Math.sin(j / 16 * Math.PI), e.back])) }
  if (view === 'rear' || view === 'front') for (const f of view === 'rear' ? truth.DIFFUSER.fins : []) add('', [[f, 0.42, -2], [f, truth.DIFFUSER.bottom, -2]])
  const g = truth.WING; add('plate', g.plate, true); add('strut', g.strut, true); add('wing', view === 'side' ? [[0, g.middle.lead[1], g.middle.lead[0]], [0, g.middle.trail[1], g.middle.trail[0]]] : [[0, g.middle.lead[1], g.middle.lead[0]], [g.half, g.tip.lead[1], g.tip.lead[0]], [g.half, g.tip.trail[1], g.tip.trail[0]], [0, g.middle.trail[1], g.middle.trail[0]]])
  const m = truth.MIRROR.body; add('mirror', [m.tip, m.top, m.topBack, m.out, m.low, m.lowFront], true); add('stalk', truth.MIRROR.stalk)
  if (view === 'top') truth.LOUVRE.z.forEach((z) => add('', [[0, 1, z], [0.35, 0.95, z + 0.35 * truth.LOUVRE.sweep]]))
  return s
}
if (withLines) {
  const crops = { side: [[20, 330, 520, 390], [500, 330, 520, 390], [990, 330, 530, 390]], front: [[380, 345, 365, 415]], rear: [[800, 345, 360, 415]], top: [[20, 500, 760, 345], [760, 500, 760, 345]] }
  for (const v of Object.keys(crops)) for (const [i, [x, y, w, h]] of crops[v].entries()) {
    const k = w < 400 ? 4 : w < 600 ? 3 : 2
    const base = await sharp(await drawing(v), raw).extract({ left: x, top: y, width: w, height: h }).resize(w * k, h * k, { kernel: 'cubic' }).toBuffer({ resolveWithObject: true })
    await sharp(base.data, { raw: base.info }).composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w * k}" height="${h * k}">${lineSvg(v, k, x, y)}</svg>`) }]).jpeg({ quality: 88 }).toFile(`${out}/lines-${v}${i + 1}.jpg`)
    if (scan) {
      const t = templatePic(v, k, x, y, w, h), see = (p) => { const q = toPx[v](p), a = Math.floor((q[0] - x) * k), b = Math.floor((q[1] - y) * k); return a >= 0 && b >= 0 && a < w * k && b < h * k && t.near[b * w * k + a] < nearOf[v](p) + 0.02 }
      const rgb = Buffer.alloc(w * k * h * k * 3); for (let j = 0; j < t.grey.length; j++) rgb.fill(t.grey[j] ? t.grey[j] * 0.7 : 205, j * 3, j * 3 + 3)
      await sharp(rgb, { raw: { width: w * k, height: h * k, channels: 3 } }).composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w * k}" height="${h * k}">${lineSvg(v, k, x, y, see)}</svg>`) }]).jpeg({ quality: 88 }).toFile(`${out}/tlines-${v}${i + 1}.jpg`)
    }
  }
  console.log(`lines over the drawings: ${out}/lines-*.jpg${scan ? ', over the 3D template: tlines-*.jpg' : ''}`)
}
if (!files.length) process.exit(0)

// ---------------------------------------------------------------- parts
let parts = []
for (const f of files) { if (f.endsWith('.bin')) parts.push(...lib.unpack(readFileSync(f))); else { const m = await load(f); let p = m.default ?? m.parts; if (typeof p === 'function') p = await p(); parts.push(...p) } }
if (only) parts = parts.filter((p) => only.split(',').some((n) => p.name.includes(n))); if (hide) parts = parts.filter((p) => !hide.split(',').some((n) => p.name.includes(n)))
if (!parts.length) { console.error('no parts'); process.exit(1) }
let total = 0
for (const p of parts) { const r = lib.check(p); total += r.triangles; const bad = [r.flipped && `${r.flipped} flipped`, r.notManifold && `${r.notManifold} not manifold`, r.slivers && `${r.slivers} slivers`, r.badNumbers && `${r.badNumbers} BAD NUMBERS`].filter(Boolean); console.log(`${p.name.padEnd(22)} ${p.material.padEnd(10)} ${String(r.triangles).padStart(7)} triangles  open ${r.openLength.toFixed(2)} m  ${bad.join(', ')}`) }
console.log(`${parts.length} parts, ${total} triangles, ready after ${Date.now() - T0} ms`)
const dark = parts.filter((p) => !p.shade); if (dark.length && rays) { const t = Date.now(); lib.bake(dark, { rays, others: parts.filter((p) => p.shade) }); console.log(`quick darkness with ${rays} rays: ${Date.now() - t} ms`) }

// distance to the template, for every point: more than 0 = the model stands out of it
const offs = [], INNER = /interior|seat|dash|steering|cabin|engine|wheel|tyre|rim|disc|caliper/
if (scan) { const t = Date.now(); for (const p of parts) { const o = scan.offsets(p.positions); offs.push(o); if (INNER.test(p.name)) continue; const s = Float32Array.from(o, Math.abs).sort(), w = o.reduce((b, v, i) => Math.abs(v) > Math.abs(o[b]) ? i : b, 0), mm = (v) => (v * 1000).toFixed(1); let sum = 0; for (const v of o) sum += v; if (s.length) console.log(`${p.name.padEnd(22)} to the template: middle ${mm(s[s.length >> 1])} mm, 95 % ${mm(s[Math.floor(s.length * 0.95)])} mm, worst ${s[s.length - 1] >= 0.05 ? '50 mm or more' : mm(o[w]) + ' mm'} at ${Array.from(p.positions.slice(w * 3, w * 3 + 3), (v) => v.toFixed(2))}, on average ${mm(sum / s.length)} mm (+ = outside)`) } console.log(`distances: ${Date.now() - t} ms`) }

// ---------------------------------------------------------------- the page
const page = `
import * as THREE from 'three'
import { EXRLoader } from 'three/examples/jsm/loaders/EXRLoader.js'
import { unpack } from ${JSON.stringify(here + '/kit.ts')}
const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); r.setPixelRatio(1); r.setSize(${W}, ${H}); document.body.append(r.domElement); r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap
const parts = unpack(await (await fetch('/parts.bin')).arrayBuffer()), pm = new THREE.PMREMGenerator(r)
const room = new THREE.Scene(); room.background = new THREE.Color(0.16, 0.165, 0.17); const lampBox = (x, y, z, w, h, d, k) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ color: new THREE.Color(k, k, k) })); m.position.set(x, y, z); room.add(m) }
lampBox(0, 5, 0, 2.6, 0.1, 9, 9); lampBox(6, 2.4, 0, 0.1, 1.1, 8, 5); lampBox(-6, 2.4, 0, 0.1, 1.1, 8, 5); lampBox(0, 2.4, -9, 5, 1.4, 0.1, 4); lampBox(0, 2.4, 9, 5, 1.4, 0.1, 4); lampBox(0, -1.2, 0, 30, 0.1, 30, 0.10)
const studio = pm.fromScene(room, 0.01, 0.1, 60).texture
const exr = await new EXRLoader().setDataType(THREE.HalfFloatType).loadAsync('/sky.exr'); exr.mapping = THREE.EquirectangularReflectionMapping; const dusk = pm.fromEquirectangular(exr).texture
// weave of the carbon: 2x2 twill, 1 repeat = 12 mm
const weave = (() => { const n = 128, c = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d'), im = g.createImageData(n, n); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const q = n / 4, i = Math.floor(x / q), j = Math.floor(y / q), warp = ((i - j) % 4 + 4) % 4 < 2, t = warp ? (x % q) / q : (y % q) / q, v = 128 + 90 * (t - 0.5) * 2, k = (y * n + x) * 4; im.data[k] = warp ? v : 128; im.data[k + 1] = warp ? 128 : v; im.data[k + 2] = 235; im.data[k + 3] = 255 } g.putImageData(im, 0, 0); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(83, 83); t.anisotropy = 16; return t })()
const P = (o) => new THREE.MeshPhysicalMaterial({ side: THREE.DoubleSide, ...o }), hex = (h) => new THREE.Color(h)
const M = {
  paint: P({ color: new THREE.Color(0.006, 0.075, 0.028), metalness: 0.75, roughness: 0.34, clearcoat: 1, clearcoatRoughness: 0.03 }), accent: P({ color: new THREE.Color(0.02, 0.42, 0.05), metalness: 0.5, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.03 }),
  carbon: P({ color: new THREE.Color(0.03, 0.03, 0.032), metalness: 0.35, roughness: 0.42, clearcoat: 0.7, clearcoatRoughness: 0.14 }), glass: P({ color: new THREE.Color(0.008, 0.01, 0.012), roughness: 0.02, transparent: true, opacity: 0.72, clearcoat: 1, clearcoatRoughness: 0, depthWrite: false }),
  dark: P({ color: new THREE.Color(0.008, 0.008, 0.009), roughness: 0.75 }), rubber: P({ color: new THREE.Color(0.018, 0.018, 0.019), roughness: 0.82 }), bronze: P({ color: new THREE.Color(0.42, 0.235, 0.115), metalness: 0.95, roughness: 0.32 }), steel: P({ color: new THREE.Color(0.55, 0.55, 0.56), metalness: 1, roughness: 0.3 }),
  disc: P({ color: new THREE.Color(0.10, 0.10, 0.105), metalness: 0.6, roughness: 0.45 }), caliper: P({ color: new THREE.Color(0.05, 0.05, 0.055), metalness: 0.5, roughness: 0.4 }), leather: P({ color: new THREE.Color(0.03, 0.028, 0.027), roughness: 0.65 }), mesh: P({ color: new THREE.Color(0.02, 0.02, 0.02), metalness: 0.4, roughness: 0.6 }),
  'lamp-head': P({ color: hex('#fff'), emissive: new THREE.Color(9, 9.4, 10), roughness: 0.2 }), 'lamp-tail': P({ color: new THREE.Color(0.3, 0.01, 0.01), emissive: new THREE.Color(9, 0.25, 0.15), roughness: 0.2 }), exhaust: P({ color: new THREE.Color(0.4, 0.33, 0.26), metalness: 1, roughness: 0.28 }) }
const shaded = (m) => { m.onBeforeCompile = (s) => { s.vertexShader = 'attribute float shade; varying float vShade;\\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\\nvShade = shade;'); s.fragmentShader = 'varying float vShade;\\n' + s.fragmentShader.replace('#include <aomap_fragment>', 'float sh = vShade; reflectedLight.indirectDiffuse *= sh; float so = clamp(sh * 1.5 - 0.1, 0.0, 1.0); reflectedLight.indirectSpecular *= so;\\n#ifdef USE_CLEARCOAT\\nclearcoatSpecularIndirect *= so;\\n#endif') }; return m }
Object.values(M).forEach(shaded); const carbonUv = shaded(M.carbon.clone()); carbonUv.normalMap = weave; carbonUv.normalScale.set(0.5, 0.5)
// inside out faces show in magenta
const clay = shaded(new THREE.MeshStandardMaterial({ color: 0x8c8c8c, roughness: 0.55, side: THREE.DoubleSide })), base = clay.onBeforeCompile; clay.onBeforeCompile = (s) => { base(s); s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', 'if (!gl_FrontFacing) outgoingLight = vec3(0.9, 0.0, 0.6);\\n#include <opaque_fragment>') }
const zebra = new THREE.ShaderMaterial({ side: THREE.DoubleSide, vertexShader: 'varying vec3 n, p; void main() { n = normal; p = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: 'varying vec3 n, p; void main() { vec3 v = isOrthographic ? -vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]) : normalize(p - cameraPosition); vec3 q = reflect(v, normalize(n)); float t = atan(length(q.xz), q.y) * 7.0; float w = fwidth(t) * 0.8; float s = abs(fract(t) - 0.5); gl_FragColor = vec4(vec3(mix(0.03, 0.95, smoothstep(0.25 - w, 0.25 + w, s))), 1.0); }' })
const whole = parts.some((p) => { let a = 9, b = -9; for (let i = 2; i < p.positions.length; i += 3) { a = Math.min(a, p.positions[i]); b = Math.max(b, p.positions[i]) } return b - a > 2.6 })
// distance to the template: green = within 2 mm, red = 10 mm and more outside, blue = 10 mm and more inside, grey = nothing within 5 cm
const off = new THREE.ShaderMaterial({ side: THREE.DoubleSide, vertexShader: 'attribute float off; varying float d; varying vec3 n; void main() { d = off; n = normal; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: 'varying float d; varying vec3 n; void main() { float a = smoothstep(0.002, 0.010, abs(d)); vec3 c = mix(vec3(0.25, 0.8, 0.3), d > 0.0 ? vec3(0.95, 0.12, 0.05) : vec3(0.08, 0.25, 1.0), a); if (abs(d) > 0.0499) c = vec3(0.55); gl_FragColor = vec4(c * (0.55 + 0.45 * abs(normalize(n).y * 0.6 + normalize(n).x * 0.3 + normalize(n).z * 0.3)), 1.0); }' })
const offs = ${!!scan} ? new Float32Array(await (await fetch('/offs.bin')).arrayBuffer()) : null; let offAt = 0
const scene = new THREE.Scene(), car = new THREE.Group(); scene.add(car)
for (const p of parts) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p.positions, 3)); g.setAttribute('normal', new THREE.BufferAttribute(p.normals, 3)); g.setAttribute('shade', new THREE.BufferAttribute(p.shade ?? new Float32Array(p.positions.length / 3).fill(1), 1)); if (p.uvs) g.setAttribute('uv', new THREE.BufferAttribute(p.uvs, 2)); g.setAttribute('off', new THREE.BufferAttribute(offs ? offs.slice(offAt, offAt += p.positions.length / 3) : new Float32Array(p.positions.length / 3), 1)); g.setIndex(new THREE.BufferAttribute(p.index, 1)); const m = new THREE.Mesh(g, clay); m.userData.m = p.material === 'carbon' && p.uvs ? carbonUv : M[p.material] ?? M.dark; m.castShadow = p.material !== 'glass'; m.receiveShadow = true; m.renderOrder = p.material === 'glass' ? 2 : 0; car.add(m) }
const noise = (() => { const n = 512, c = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d'), im = g.createImageData(n, n); let s = 7; for (let i = 0; i < n * n; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; const v = 120 + (s >> 16) % 110; im.data.set([v, v, v, 255], i * 4) } g.putImageData(im, 0, 0); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(40, 40); t.anisotropy = 16; return t })()
const floor = new THREE.Mesh(new THREE.CircleGeometry(40, 48).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x55565a, map: noise, roughness: 0.9 })); floor.receiveShadow = true; scene.add(floor)
const under = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 5.3).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, vertexShader: 'varying vec2 u; void main() { u = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: 'varying vec2 u; void main() { vec2 q = smoothstep(vec2(1.0), vec2(0.72, 0.86), abs(u)); gl_FragColor = vec4(0.0, 0.0, 0.0, 0.86 * q.x * q.y); }' })); under.position.y = 0.003; scene.add(under)
const sun = new THREE.DirectionalLight(0xffc080, 3.2); sun.position.set(6, 3.6, -5); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -3.5, right: 3.5, top: 3, bottom: -3, near: 1, far: 18 }); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.01; scene.add(sun)
const key = new THREE.DirectionalLight(0xffffff, 1.6); scene.add(key)
window.shot = (v) => {
  const o = v.ortho; let cam
  if (o) { const l = (0 - o.ox) / o.sx, q = (${W} - o.ox) / o.sx, t = o.oy / o.sy, b = (o.oy - ${H}) / o.sy; cam = new THREE.OrthographicCamera(l, q, t, b, 0.1, 40); const d = { side: [10, 0, 0], front: [0, 0, 10], rear: [0, 0, -10], top: [0, 10, 0] }[v.view]; cam.position.set(...d); if (v.view === 'top') cam.up.set(-1, 0, 0); cam.lookAt(0, 0, 0); cam.updateMatrixWorld(); if (v.view === 'rear') { /* x runs to the left */ } }
  else { cam = new THREE.PerspectiveCamera(v.fov, ${W} / (v.h ?? ${H}), 0.1, 200); cam.position.set(...v.from); cam.lookAt(...v.at); if (v.roll) cam.rotateZ(v.roll) }
  const night = v.env === 'dusk', real = v.mode === 'real'; r.setSize(${W}, v.h ?? ${H}); scene.environment = night ? dusk : studio; scene.environmentIntensity = night ? (v.power ?? 1) : 0.9; scene.environmentRotation.set(0, v.spin ?? 0, 0); scene.backgroundRotation.set(0, v.spin ?? 0, 0); scene.background = night && !o ? exr : v.clear ? null : new THREE.Color(0xc9cacc); scene.backgroundIntensity = Math.sqrt(v.power ?? 1)
  sun.visible = night; key.visible = !night; key.position.set(3, 8, v.view === 'rear' ? -5 : 5); floor.visible = !o; under.visible = !o && whole; r.toneMapping = real ? THREE.ACESFilmicToneMapping : THREE.LinearToneMapping; r.toneMappingExposure = real ? (v.exposure ?? 1) : 0.8
  for (const m of car.children) m.material = v.mode === 'clay' ? clay : v.mode === 'zebra' ? zebra : v.mode === 'off' ? off : m.userData.m
  r.setClearColor(0, 0); r.render(scene, cam); return r.domElement.toDataURL('image/png')
}
window.ready = true
`
const js = (await esbuild.build({ stdin: { contents: page, resolveDir: root, loader: 'ts' }, bundle: true, format: 'esm', target: 'es2022', write: false, logLevel: 'error', nodePaths: [root + '/node_modules'] })).outputFiles[0].text, bin = lib.pack(parts)
const srv = createServer((q, s) => { const u = q.url.split('?')[0]; if (u === '/') return s.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><body style="margin:0"><script type=module src=/p.js></script>'); if (u === '/p.js') return s.writeHead(200, { 'content-type': 'text/javascript' }).end(js); if (u === '/parts.bin') return s.writeHead(200).end(bin); if (u === '/offs.bin') return s.writeHead(200).end(Buffer.concat(offs.map((o) => Buffer.from(o.buffer)))); if (u === '/sky.exr') return s.writeHead(200).end(readFileSync(root + '/assets-source/scans/sky-dusk/EveningSkyHDRI046B_2K_HDR.exr')); s.writeHead(404).end() })
await new Promise((r) => srv.listen(0, '127.0.0.1', r))
const { chromium } = req('playwright-core'), br = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--mute-audio', '--ignore-gpu-blocklist'] })
const kill = setTimeout(async () => { console.log('TIMEOUT'); await br.close(); process.exit(1) }, 100000)

// ---------------------------------------------------------------- outlines
const maskOfDrawing = async (v) => { // the car is darker or more colourful than the backdrop
  const d = await drawing(v), m = new Uint8Array(W * H), c = DRAW[v].clip ?? [0, W], low = v === 'top' ? H : DRAW[v].oy - 0.075 * DRAW[v].sy
  for (let y = 0; y < low; y++) for (let x = c[0]; x < c[1]; x++) { const i = (y * W + x) * 3, hi = Math.max(d[i], d[i + 1], d[i + 2]), lo = Math.min(d[i], d[i + 1], d[i + 2]); if (d[i + 1] < 150 || hi - lo > 28) m[y * W + x] = 1 }
  return closed(m, low)
}
function closed(m, low) { // fills highlights inside the car, keeps real openings such as the one under the wing
  const seen = new Uint8Array(W * H), o = new Uint8Array(m)
  for (let s = 0; s < W * Math.floor(low); s++) { if (m[s] || seen[s]) continue; const q = [s]; seen[s] = 1; let edge = false; for (let h = 0; h < q.length; h++) { const i = q[h], x = i % W; if (!x || x === W - 1 || i < W) edge = true; for (const j of [x && i - 1, x < W - 1 && i + 1, i - W, i + W]) if (j > 0 && j < W * low && !m[j] && !seen[j]) { seen[j] = 1; q.push(j) } } if (!edge && q.length < 900) for (const i of q) o[i] = 1 }
  // specks of the shadow outside go
  const s2 = new Uint8Array(W * H); for (let s = 0; s < W * H; s++) { if (!o[s] || s2[s]) continue; const q = [s]; s2[s] = 1; for (let h = 0; h < q.length; h++) { const i = q[h]; for (const j of [i - 1, i + 1, i - W, i + W]) if (j >= 0 && j < W * H && o[j] && !s2[j]) { s2[j] = 1; q.push(j) } } if (q.length < 400) for (const i of q) o[i] = 0 }
  return o
}
const rim = (m, low) => { const l = []; for (let y = 1; y < Math.floor(low) - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; if (m[i] && (!m[i - 1] || !m[i + 1] || !m[i - W] || !m[i + W])) l.push([x, y]) } return l }
const far = (from, to, sx, sy) => { // distance in mm of every rim point of one outline to the other, with a grid
  const G = 16, g = new Map(); for (const p of to) { const k = (p[0] >> 4) + ',' + (p[1] >> 4); (g.get(k) ?? g.set(k, []).get(k)).push(p) }
  return from.map(([x, y]) => { let b = Infinity; const cx = x >> 4, cy = y >> 4; for (let r = 0; r < 60 && (b === Infinity || (r - 1) * G < b * Math.max(sx, sy) / 1000); r++) for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) { if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue; for (const [u, v] of g.get((cx + i) + ',' + (cy + j)) ?? []) b = Math.min(b, Math.hypot((u - x) / sx, (v - y) / sy) * 1000) } return b })
}
const save = (name, buf, w = W, h = H) => sharp(buf, { raw: { width: w, height: h, channels: 3 } }).png({ compressionLevel: 6 }).toFile(`${out}/${name}.png`)
const grab = async (pg, v) => Buffer.from((await pg.evaluate((o) => window.shot(o), v)).split(',')[1], 'base64')

const made = []
try {
  const pg = await (await br.newContext({ viewport: { width: W, height: H } })).newPage(); await pg.addInitScript("Element.prototype.requestPointerLock = () => Promise.reject(new Error('off'))")
  pg.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('404')) console.log('page:', m.text().slice(0, 900)) }); pg.on('pageerror', (e) => console.log('page:', e.stack.slice(0, 900)))
  await pg.goto(`http://127.0.0.1:${srv.address().port}/`); await pg.waitForFunction('window.ready', null, { timeout: 40000 }); console.log(`page ready after ${Date.now() - T0} ms`)
  for (const v of ['side', 'front', 'rear', 'top'].filter((x) => views.includes(x))) {
    const o = DRAW[v], shot = await grab(pg, { view: v, ortho: o, mode: 'clay', clear: true }), rgba = await sharp(shot).raw().toBuffer(), d = await drawing(v), low = v === 'top' ? H : o.oy - 0.075 * o.sy
    const mine = new Uint8Array(W * H); for (let i = 0; i < W * Math.floor(low); i++) if (rgba[i * 4 + 3] > 127) mine[i] = 1
    const theirs = await maskOfDrawing(v), A = rim(mine, low), B = rim(theirs, low), da = far(A, B, o.sx, o.sy), db = far(B, A, o.sx, o.sy)
    const say = (l, r) => { if (!l.length) return 'nothing'; const s = [...l].sort((x, y) => x - y), w = l.indexOf(s[s.length - 1]); return `mean ${(l.reduce((x, y) => x + y, 0) / l.length).toFixed(1)} mm, 95 % ${s[Math.floor(s.length * 0.95)].toFixed(0)} mm, worst ${s[s.length - 1].toFixed(0)} mm at pixel ${r[w]}` }
    console.log(`${v.padEnd(5)} outline of the model to the drawing: ${say(da, A)}\n      outline of the drawing to the model: ${say(db, B)}`)
    const over = Buffer.alloc(W * H * 3), diff = Buffer.alloc(W * H * 3), clayPic = Buffer.alloc(W * H * 3), [c0, c1] = o.clip ?? [0, W]
    for (let i = 0; i < W * H; i++) { const al = rgba[i * 4 + 3] / 255, x = i % W, inn = x >= c0 && x < c1; for (let c = 0; c < 3; c++) { over[i * 3 + c] = d[i * 3 + c] * (1 - al * 0.5) + rgba[i * 4 + c] * 0.5 * al; clayPic[i * 3 + c] = rgba[i * 4 + c] * al + 205 * (1 - al); diff[i * 3 + c] = !inn ? 255 : mine[i] && theirs[i] ? 225 : mine[i] ? [120, 160, 255][c] : theirs[i] ? [255, 150, 130][c] : 255 } }
    for (const [x, y] of B) if (x >= c0 && x < c1) diff.set([200, 0, 0], (y * W + x) * 3); for (const [x, y] of A) diff.set([0, 40, 220], (y * W + x) * 3)
    // left or top: only the part of the picture with the car
    const box = v === 'side' ? [10, 300, 1516, 440] : v === 'top' ? [10, 160, 1516, 700] : v === 'front' ? [20, 330, 735, 440] : [785, 330, 735, 440]
    for (const [n, b] of [['clay', clayPic], ['overlay', over], ['outline', diff]]) { await sharp(b, raw).extract({ left: box[0], top: box[1], width: box[2], height: box[3] }).resize(box[2] < 800 ? box[2] * 2 : box[2]).png().toFile(`${out}/${v}-${n}.png`); made.push(`${v}-${n}`) }
    if (scan) { // the same against the 3D template. Its floor block does not count: everything below 80 mm is cut off
      const t = templatePic(v), low3 = v === 'top' ? H : o.oy - 0.08 * o.sy, tm = new Uint8Array(W * H), me = new Uint8Array(W * H); for (let i = 0; i < W * Math.floor(low3); i++) { if (t.grey[i]) tm[i] = 1; me[i] = mine[i] }
      const A2 = rim(me, low3), B2 = rim(tm, low3), sx = o.sx, sy = o.sy; console.log(`${v.padEnd(5)} outline of the model to the template: ${say(far(A2, B2, sx, sy), A2)}\n      outline of the template to the model: ${say(far(B2, A2, sx, sy), B2)}`)
      const mix = Buffer.alloc(W * H * 3), dif = Buffer.alloc(W * H * 3)
      for (let i = 0; i < W * H; i++) { const al = rgba[i * 4 + 3] / 255, g = t.grey[i] || 235; for (let c = 0; c < 3; c++) { mix[i * 3 + c] = g * (1 - al * 0.55) + rgba[i * 4 + c] * [1.0, 0.75, 0.35][c] * 0.55 * al; dif[i * 3 + c] = me[i] && tm[i] ? 225 : me[i] ? [120, 160, 255][c] : tm[i] ? [255, 150, 130][c] : 255 } }
      for (const [x, y] of B2) dif.set([200, 0, 0], (y * W + x) * 3); for (const [x, y] of A2) dif.set([0, 40, 220], (y * W + x) * 3)
      const od = await sharp(await grab(pg, { view: v, ortho: o, mode: 'off', clear: true })).flatten({ background: '#e8e8e8' }).removeAlpha().raw().toBuffer()
      for (const [n, b] of [['template', mix], ['toutline', dif], ['off', od]]) { await sharp(b, raw).extract({ left: box[0], top: box[1], width: box[2], height: box[3] }).resize(box[2] < 800 ? box[2] * 2 : box[2]).png().toFile(`${out}/${v}-${n}.png`); made.push(`${v}-${n}`) }
    }
  }
  const CAM = { rear: { from: [2.6, 1.5, -5.2], at: [0, 0.55, -0.4], fov: 32 }, front: { from: [2.9, 1.3, 5.4], at: [0, 0.45, 0.3], fov: 32 }, chase: { from: [0, 1.35, -2.4 - 4.6 + 2.4], at: [0, 0.75, 6], fov: 52 }, low: { from: [-2.2, 0.7, -4.6], at: [0, 0.55, -0.6], fov: 34 } }
  // cameras of concept-1, fitted to 14 and 17 points of lines.ts (20 pixels off on average: the concept is no exact drawing)
  const CONCEPT = { front: { from: [7.309, 1.434, 7.916], at: [-0.485, 0.441, 0], fov: 8.914, roll: -0.009 }, rear: { from: [7.01, 1.078, -8.217], at: [-0.178, 0.454, 0], fov: 8.109 } }
  const one = async (name, v) => { writeFileSync(`${out}/${name}.png`, await sharp(await grab(pg, v)).flatten({ background: '#c9cacc' }).png().toBuffer()); made.push(name) }
  if (zoom || spot) {
    let c, size
    if (spot) { const q = spot.split(',').map(Number); c = q.slice(0, 3); size = q[3] ?? 0.6 }
    else { const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (const p of parts) if (zoom.split(',').some((n) => p.name.includes(n))) for (let i = 0; i < p.positions.length; i += 3) if (p.positions[i] >= 0) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p.positions[i + k]); hi[k] = Math.max(hi[k], p.positions[i + k]) } c = lo.map((v, k) => (v + hi[k]) / 2); size = Math.max(0.2, Math.hypot(...lo.map((v, k) => hi[k] - v))) }
    const d = size * 0.5 / Math.tan(11 * Math.PI / 180)
    for (const [n, w] of [['front', [0.75, 0.3, 0.75]], ['side', [1, 0.12, 0]], ['rear', [0.7, 0.3, -0.75]], ['top', [0.45, 1, -0.25]]]) { const l = Math.hypot(...w), v = { from: c.map((q, k) => q + w[k] / l * d), at: c, fov: 22 }; await one('close-' + n + '-clay', { ...v, mode: 'clay' }); await one('close-' + n + '-real', { ...v, mode: 'real' }); await one('close-' + n + '-zebra', { ...v, mode: 'zebra' }) }
  }
  if (views.includes('zebra')) { await one('zebra-rear', { ...CAM.rear, mode: 'zebra' }); await one('zebra-front', { ...CAM.front, mode: 'zebra' }); await one('zebra-side', { view: 'side', ortho: DRAW.side, mode: 'zebra' }) }
  if (views.includes('clay')) { await one('clay-rear', { ...CAM.rear, mode: 'clay' }); await one('clay-front', { ...CAM.front, mode: 'clay' }) }
  if (views.includes('studio')) { await one('studio-rear', { ...CAM.rear, mode: 'real' }); await one('studio-front', { ...CAM.front, mode: 'real' }) }
  if (views.includes('concept')) for (const k of Object.keys(CONCEPT)) {
    await one(`concept-${k}`, { ...CONCEPT[k], mode: 'real', env: 'dusk', h: 512, power: 2.2, spin: k === 'front' ? 2.4 : 0.6 })
    const pic = await sharp(`${pics}/concept-1.png`).extract({ left: 0, top: k === 'front' ? 0 : 512, width: W, height: 512 }).removeAlpha().png().toBuffer()
    await sharp({ create: { width: W, height: 1024, channels: 3, background: '#000' } }).composite([{ input: pic, left: 0, top: 0 }, { input: `${out}/concept-${k}.png`, left: 0, top: 512 }]).png().toFile(`${out}/concept-${k}-beside.png`)
  }
  if (views.includes('chase')) { await one('chase-dusk', { ...CAM.chase, mode: 'real', env: 'dusk', power: 2, spin: 0.6 }); await one('chase-dusk-2', { ...CAM.chase, from: [1.1, 1.35, -4.5], at: [-0.6, 0.75, 6], mode: 'real', env: 'dusk', power: 2, spin: 3.4 }); await one('chase-studio', { ...CAM.chase, mode: 'real' }) }
} finally { clearTimeout(kill); await br.close(); srv.closeAllConnections(); srv.close() }
// everything on one sheet
if (made.length > 1) { const cols = zoom || spot ? 3 : made.length > 12 ? 4 : 3, cw = 760, ch = 430, tiles = await Promise.all(made.map(async (n, i) => ({ input: await sharp(`${out}/${n}.png`).resize(cw - 6, ch - 6, { fit: 'contain', background: '#222' }).toBuffer(), left: (i % cols) * cw, top: Math.floor(i / cols) * ch }))); await sharp({ create: { width: cols * cw, height: Math.ceil(made.length / cols) * ch, channels: 3, background: '#222' } }).composite(tiles).jpeg({ quality: 86 }).toFile(`${out}/sheet.jpg`) }
console.log(`${made.length} pictures and sheet.jpg in ${out}, ${Date.now() - T0} ms`)
