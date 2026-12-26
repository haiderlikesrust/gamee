import { Sculpt, THREE } from '@ploot/engine'
import { JACKET } from './colors.js'
import { bake, photoMaterial } from './paint.js'

// The runner: a grown-up courier in a rain jacket, 1.8 m tall, one skinned mesh.
// The body stands in this pose, arms down, facing +Z. poses.js moves the joints.

/** Joint: parent and place in metres, for the left side. The right side is mirrored. */
const JOINTS = {
  hips: [null, [0, 0.95, 0]], spine: ['hips', [0, 1.06, -0.005]], chest: ['spine', [0, 1.24, -0.01]], neck: ['chest', [0, 1.48, -0.015]], head: ['neck', [0, 1.575, 0]],
  leg: ['hips', [0.095, 0.92, 0]], shin: ['leg', [0.1, 0.5, 0.005]], foot: ['shin', [0.102, 0.088, -0.02]], toe: ['foot', [0.106, 0.03, 0.1]],
  arm: ['chest', [0.19, 1.42, -0.015]], fore: ['arm', [0.222, 1.15, -0.02]], hand: ['fore', [0.236, 0.905, -0.005]],
}
/** Colours of the jackets. coin.bonus('skin') picks one, 0 is the first. */
export const JACKETS = [
  { jacket: JACKET, legs: '#59656f', pack: '#1d2226', trim: '#cfd6da' },
  { jacket: '#7c2f1c', legs: '#59626a', pack: '#2a2320', trim: '#e2d6c4' },
  { jacket: '#2f6a70', legs: '#556069', pack: '#15191c', trim: '#ffb45c' },
  { jacket: '#9aa3a8', legs: '#4c555d', pack: '#7c2f1c', trim: '#ff8a3d' },
  { jacket: '#4e5a2e', legs: '#5a5548', pack: '#3a3022', trim: '#d9cf9a' },
  { jacket: '#43305c', legs: '#4b4e59', pack: '#17191d', trim: '#8ce9ff' },
]

const worn = { key: '', body: null }
/** The runner in the jacket and with the trim this player owns. The title and every run share one body. match: a jacket for a match, where everybody wears the colour of his seat. */
export function dress({ coin }, match = null) {
  const n = JACKETS.length, skin = ((Math.round(coin.bonus('skin')) % n) + n) % n, gold = coin.unlocked('gold'), key = `${match ? match.jacket : skin} ${gold}`
  if (key === worn.key) return worn.body
  if (worn.body) { worn.body.object.removeFromParent(); worn.body.mesh.geometry.dispose(); worn.body.mesh.skeleton.dispose() }
  worn.key = key
  return worn.body = buildRunner(match ?? JACKETS[skin], gold)
}

/** Builds the runner. look is one of JACKETS, gold adds the trim for holders. */
export function buildRunner(look = JACKETS[0], gold = false) {
  const s = new Sculpt(1), trim = gold ? { color: '#ffc648', metal: 1, rough: 0.22, glow: 0.45 } : { color: look.trim, glow: 0.42, rough: 0.4 }
  const cloth = { surface: 'cloth', color: look.jacket, rough: 0.62, shade: 0.05 }, denim = { surface: 'cloth', color: look.legs, rough: 0.8, shade: 0.05 }, dark = { color: '#15181b', rough: 0.7, shade: 0 }
  const mix2 = (a, b, k) => [[a, 1 - k], [b, k]]

  // Jacket: loose at the hem, folds above the belt, wide at the shoulders.
  s.loft([
    { at: [0, 0.79, 0], w: 0.198, d: 0.148, n: 2.6, bone: 'hips' }, { at: [0, 0.815, 0], w: 0.205, d: 0.154, n: 2.6, bone: 'hips' }, { at: [0, 0.87, 0], w: 0.2, d: 0.15, n: 2.6, bone: 'hips' },
    { at: [0, 0.93, 0], w: 0.189, d: 0.139, n: 2.5, bone: mix2('hips', 'spine', 0.25) }, { at: [0, 0.955, 0], w: 0.182, d: 0.139, n: 2.4, bone: mix2('hips', 'spine', 0.4) }, { at: [0, 0.985, 0], w: 0.17, d: 0.127, n: 2.4, bone: mix2('hips', 'spine', 0.6) },
    { at: [0, 1.02, 0], w: 0.176, d: 0.133, n: 2.4, bone: 'spine' }, { at: [0, 1.06, -0.004], w: 0.167, d: 0.124, n: 2.4, bone: 'spine' }, { at: [0, 1.13, -0.006], w: 0.178, d: 0.128, n: 2.4, bone: mix2('spine', 'chest', 0.4) },
    { at: [0, 1.22, -0.008], w: 0.194, d: 0.134, n: 2.5, bone: mix2('spine', 'chest', 0.8) }, { at: [0, 1.31, -0.01], w: 0.206, d: 0.135, n: 2.5, bone: 'chest' }, { at: [0, 1.385, -0.014], w: 0.204, d: 0.126, n: 2.5, bone: 'chest' },
    { at: [0, 1.44, -0.018], w: 0.166, d: 0.108, n: 2.3, bone: 'chest' }, { at: [0, 1.48, -0.02], w: 0.112, d: 0.092, n: 2.1, bone: mix2('chest', 'neck', 0.4) }, { at: [0, 1.53, -0.01], w: 0.082, d: 0.084, n: 2, bone: 'neck' },
  ], { ...cloth, seg: 28 })
  // A reflecting band at the hem and one across the back.
  s.loft([{ at: [0, 0.825, 0], w: 0.2062, d: 0.1552, n: 2.6, bone: 'hips' }, { at: [0, 0.843, 0], w: 0.2045, d: 0.1536, n: 2.6, bone: 'hips' }], { ...trim, seg: 28, open: true })
  s.box([0.008, 0.6, 0.006], { at: [0, 1.12, 0.128], ...dark, bone: mix2('spine', 'chest', 0.5) })

  // Neck cloth and head. The hood keeps the face in shadow.
  s.loft([{ at: [0, 1.47, -0.012], w: 0.066, d: 0.07 }, { at: [0, 1.53, -0.006], w: 0.062, d: 0.066 }, { at: [0, 1.6, 0.006], w: 0.066, d: 0.076 }], { ...dark, bone: 'neck', surface: 'cloth', color: '#1c2023' })
  s.ball([0.075, 0.105, 0.092], { at: [0, 1.695, 0.006], color: '#a77b60', rough: 0.6, bone: 'head' }).ball([0.077, 0.066, 0.09], { at: [0, 1.64, 0.016], surface: 'cloth', color: '#1c2023', bone: 'head' })
  s.loft([{ at: [0, 1.668, 0.096], w: 0.013, d: 0.018 }, { at: [0, 1.69, 0.103], w: 0.012, d: 0.014 }, { at: [0, 1.715, 0.092], w: 0.009, d: 0.01 }], { color: '#a77b60', rough: 0.6, bone: 'head', seg: 10 })
  s.mirror((k) => s.ball([0.013, 0.007, 0.006], { at: [k * 0.031, 1.71, 0.09], color: '#191512', rough: 0.2, bone: 'head' }).box([0.036, 0.007, 0.012], { at: [k * 0.032, 1.728, 0.091], rot: [0, 0, k * -0.1], color: '#2a201a', bone: 'head', round: 0.003 }))
  // The hood falls from the crown onto the shoulders. A soft rim frames the face.
  const hood = (y, z, w, d, k, n = 2.2) => ({ at: [0, y, z], w, d, n, bone: mix2('chest', 'head', k) })
  s.loft([hood(1.425, -0.03, 0.168, 0.112, 0.05, 2.4), hood(1.465, -0.036, 0.15, 0.114, 0.15), hood(1.5, -0.04, 0.136, 0.112, 0.35), hood(1.535, -0.036, 0.118, 0.108, 0.6), hood(1.565, -0.03, 0.109, 0.108, 0.8), hood(1.61, -0.024, 0.113, 0.115, 1), hood(1.67, -0.022, 0.119, 0.122, 1), hood(1.72, -0.024, 0.117, 0.121, 1), hood(1.76, -0.028, 0.104, 0.11, 1), hood(1.79, -0.034, 0.08, 0.088, 1), hood(1.806, -0.042, 0.05, 0.056, 1), hood(1.812, -0.048, 0.016, 0.018, 1)], { ...cloth, seg: 28 })
  const rim = Array.from({ length: 17 }, (_, i) => { const t = (i / 16) * Math.PI * 2; return [Math.sin(t) * 0.081, 1.692 - Math.cos(t) * 0.103, 0.083 + Math.cos(t) * 0.012 - Math.abs(Math.sin(t)) * 0.014] })
  s.tube(rim, 0.015, { ...cloth, bone: 'head', seg: 8, steps: 40 }); s.tube([[0, 1.812, -0.04], [0, 1.755, -0.139], [0, 1.67, -0.146], [0, 1.57, -0.139]], 0.004, { color: look.pack, bone: 'head', seg: 5, steps: 12 })

  s.mirror((k) => {
    const S = k > 0 ? 'L' : 'R', b = (name) => name + S, two = (a, c, t) => mix2(b(a), b(c), t)
    // Sleeve.
    s.ball([0.074, 0.082, 0.078], { at: [k * 0.176, 1.405, -0.014], ...cloth, bone: [['chest', 0.45], [b('arm'), 0.55]] })
    const arm = [[0.196, 1.425, 0.062, 0], [0.206, 1.36, 0.066, 0], [0.213, 1.29, 0.061, 0], [0.219, 1.215, 0.058, 0.1], [0.222, 1.185, 0.061, 0.3], [0.223, 1.155, 0.055, 0.5], [0.225, 1.125, 0.059, 0.72], [0.228, 1.085, 0.054, 1], [0.232, 1.02, 0.05, 1], [0.235, 0.965, 0.046, 1], [0.236, 0.945, 0.05, 1], [0.237, 0.925, 0.045, 1], [0.237, 0.908, 0.043, 1]]
    s.loft(arm.map(([x, y, r, t]) => ({ at: [k * x, y, -0.016 + (1.4 - y) * 0.02], w: r * 0.94, d: r, bone: two('arm', 'fore', t) })), { ...cloth, seg: 16 })
    s.loft([{ at: [k * 0.2115, 1.31, -0.0145], w: 0.0605, d: 0.0645, bone: b('arm') }, { at: [k * 0.2125, 1.294, -0.0145], w: 0.0598, d: 0.0637, bone: b('arm') }], { ...trim, seg: 16, open: true })
    // Glove, fingers half closed.
    s.loft([{ at: [k * 0.237, 0.915, 0], w: 0.028, d: 0.034 }, { at: [k * 0.238, 0.875, 0.004], w: 0.024, d: 0.043 }, { at: [k * 0.236, 0.835, 0.008], w: 0.022, d: 0.043 }, { at: [k * 0.226, 0.81, 0.012], w: 0.021, d: 0.039 }], { ...dark, bone: b('hand'), seg: 12 })
    for (let i = 0; i < 4; i++) s.tube([[k * 0.232, 0.815, 0.043 - i * 0.021], [k * 0.215, 0.785, 0.045 - i * 0.021], [k * 0.196, 0.797, 0.045 - i * 0.021]], 0.0098, { ...dark, bone: b('hand'), seg: 7, steps: 5 })
    s.tube([[k * 0.236, 0.87, 0.043], [k * 0.224, 0.84, 0.062], [k * 0.21, 0.815, 0.062]], 0.0105, { ...dark, bone: b('hand'), seg: 7, steps: 4 })

    // Trousers: loose thigh, bunched behind the knee and over the shoe.
    const leg = [[0.93, 0.08, 0.1, -0.004, -1], [0.87, 0.088, 0.112, -0.004, 0], [0.79, 0.095, 0.108, 0, 0], [0.7, 0.086, 0.098, 0.004, 0], [0.62, 0.079, 0.09, 0.006, 0], [0.575, 0.081, 0.09, 0.005, 0.12], [0.545, 0.074, 0.084, 0.006, 0.3], [0.515, 0.078, 0.087, 0.006, 0.45], [0.485, 0.071, 0.081, 0.004, 0.6], [0.455, 0.075, 0.085, 0, 0.8], [0.4, 0.07, 0.083, -0.008, 1], [0.33, 0.067, 0.081, -0.012, 1], [0.25, 0.06, 0.071, -0.012, 1], [0.19, 0.055, 0.064, -0.012, 1], [0.165, 0.06, 0.068, -0.012, 1], [0.14, 0.053, 0.061, -0.012, 1], [0.118, 0.058, 0.066, -0.012, 1], [0.1, 0.05, 0.058, -0.012, 1]]
    s.loft(leg.map(([y, w, d, z, t]) => ({ at: [k * (0.095 + (0.93 - y) * 0.008), y, z], w, d, n: 2.2, bone: t < 0 ? [['hips', 0.55], [b('leg'), 0.45]] : two('leg', 'shin', t) })), { ...denim, seg: 18 })
    s.box([0.026, 0.15, 0.13], { at: [k * 0.185, 0.68, 0.004], ...denim, bone: b('leg'), round: 0.012 })
    s.box([0.014, 0.34, 0.006], { at: [k * 0.155, 0.32, -0.012], ...trim, bone: b('shin'), round: 0.002 })

    // Running shoe.
    const x = k * 0.103, shoe = { color: '#2b3034', rough: 0.55, shade: 0 }
    s.loft([{ at: [x, 0.066, -0.1], w: 0.03, d: 0.036 }, { at: [x, 0.07, -0.075], w: 0.041, d: 0.05 }, { at: [x, 0.076, -0.03], w: 0.045, d: 0.056 }, { at: [x, 0.07, 0.02], w: 0.046, d: 0.05 }, { at: [x, 0.056, 0.07], w: 0.049, d: 0.037 }], { ...shoe, bone: b('foot'), seg: 14 })
    s.loft([{ at: [x, 0.057, 0.06], w: 0.048, d: 0.038 }, { at: [x, 0.049, 0.11], w: 0.05, d: 0.03 }, { at: [x, 0.043, 0.155], w: 0.043, d: 0.023 }, { at: [x, 0.04, 0.18], w: 0.026, d: 0.015 }], { ...shoe, bone: b('toe'), seg: 14 })
    s.loft([{ at: [x, 0.107, -0.028], w: 0.044, d: 0.054 }, { at: [x, 0.135, -0.03], w: 0.041, d: 0.05 }], { ...dark, bone: b('foot'), seg: 14 })
    s.loft([{ at: [x, 0.021, -0.108], w: 0.034, d: 0.019, n: 3 }, { at: [x, 0.02, -0.05], w: 0.047, d: 0.019, n: 3 }, { at: [x, 0.018, 0.03], w: 0.046, d: 0.016, n: 3 }, { at: [x, 0.017, 0.085], w: 0.052, d: 0.015, n: 3 }], { color: '#b9b4a6', rough: 0.8, shade: 0, bone: b('foot'), seg: 14 })
    s.loft([{ at: [x, 0.017, 0.075], w: 0.052, d: 0.015, n: 3 }, { at: [x, 0.018, 0.13], w: 0.05, d: 0.014, n: 3 }, { at: [x, 0.024, 0.186], w: 0.03, d: 0.011, n: 3 }], { color: '#b9b4a6', rough: 0.8, shade: 0, bone: b('toe'), seg: 14 })
    s.box([0.022, 0.05, 0.008], { at: [x, 0.085, -0.118], ...trim, bone: b('foot'), round: 0.003 })

    // Straps of the pack.
    s.tube([[k * 0.1, 1.42, -0.135], [k * 0.112, 1.478, -0.05], [k * 0.116, 1.45, 0.07], [k * 0.12, 1.34, 0.128], [k * 0.135, 1.2, 0.118], [k * 0.16, 1.1, 0.02], [k * 0.13, 1.08, -0.11]], 0.0145, { color: look.pack, rough: 0.85, bone: 'chest', seg: 7, steps: 20 })
  })

  // Courier pack with a rolled top, a reflecting stripe and a small red lamp.
  const pack = { surface: 'cloth', color: look.pack, rough: 0.7, shade: 0.05, bone: 'chest' }
  s.loft([{ at: [0, 1.02, -0.19], w: 0.125, d: 0.05, n: 4 }, { at: [0, 1.05, -0.2], w: 0.142, d: 0.068, n: 4 }, { at: [0, 1.2, -0.207], w: 0.146, d: 0.075, n: 4 }, { at: [0, 1.36, -0.2], w: 0.14, d: 0.066, n: 4 }, { at: [0, 1.43, -0.192], w: 0.128, d: 0.045, n: 4 }], { ...pack, seg: 24 })
  s.cylinder(0.036, 0.036, 0.27, { at: [0, 1.455, -0.19], rot: [0, 0, Math.PI / 2], ...pack, seg: 14 }); s.mirror((k) => s.box([0.02, 0.19, 0.008], { at: [k * 0.085, 1.37, -0.262], ...dark, bone: 'chest', round: 0.003 }))
  s.box([0.2, 0.12, 0.03], { at: [0, 1.11, -0.274], ...pack, round: 0.012 }); s.box([0.23, 0.026, 0.006], { at: [0, 1.335, -0.268], ...trim, bone: 'chest', round: 0.002 }); s.box([0.15, 0.012, 0.006], { at: [0, 1.165, -0.291], ...trim, bone: 'chest', round: 0.002 })
  s.box([0.034, 0.03, 0.016], { at: [0.07, 1.115, -0.294], ...dark, bone: 'chest' }).ball(0.011, { at: [0.07, 1.115, -0.304], color: '#ff3a24', glow: 9, bone: 'chest' })

  return assemble(s)
}

function assemble(s) {
  const place = (name) => { const base = name.replace(/[LR]$/, ''), j = JOINTS[JOINTS[name] ? name : base], side = !JOINTS[name] && name.endsWith('R') ? -1 : 1; return new THREE.Vector3(j[1][0] * side, j[1][1], j[1][2]) }
  const parent = (name) => { if (JOINTS[name]) return JOINTS[name][0]; const p = JOINTS[name.slice(0, -1)][0]; return JOINTS[p] && ['hips', 'spine', 'chest'].includes(p) ? p : p + name.slice(-1) }
  const names = ['hips', 'spine', 'chest', 'neck', 'head'], bones = {}
  for (const S of ['L', 'R']) for (const n of ['leg', 'shin', 'foot', 'toe', 'arm', 'fore', 'hand']) names.push(n + S)
  const object = new THREE.Group(), root = new THREE.Group()
  object.add(root)
  for (const n of names) {
    const b = bones[n] = new THREE.Bone(), p = parent(n)
    b.name = n; b.position.copy(place(n)); if (p) { b.position.sub(place(p)); bones[p].add(b) } else root.add(b)
  }
  const mesh = new THREE.SkinnedMesh(bake(s), photoMaterial())
  mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false
  root.add(mesh); object.updateMatrixWorld(true)
  mesh.bind(new THREE.Skeleton(s.boneNames.map((n) => bones[n])))
  return { object, root, bones, mesh, home: bones.hips.position.clone() }
}
