import { clamp, sculpt, THREE } from '@coinop/engine'

// The light in the inn. The lamp on the table throws the shadows, the hearth tints the edges, and
// the window lets in whatever time it is outside: TIMES has one line for each. The creator and the
// rules choose the time through ctx.sky, so nothing else in the game has to know about it.

const LAMP = new THREE.Vector3(-3.4, 7.4, -1.5), BRASS = '#b58a44'

/**
 * low, high   colours of the window at the bottom and at the top
 * ray, power  light that falls in through it, patch is the bright shape it draws on the oak
 * air, hemi, env   how bright the room itself is
 * lamp        how much the lamp still matters
 * moon, wet   how much of the moon and of the rain on the glass can be seen
 */
const TIMES = {
  night: { low: [0.018, 0.03, 0.055], high: [0.05, 0.085, 0.15], ray: '#6f95d8', power: 0.5, patch: 0, air: '#5a6a8c', hemi: 0.42, env: 0.16, lamp: 1, moon: 1, wet: 1 },
  dawn: { low: [0.95, 0.42, 0.16], high: [0.2, 0.27, 0.42], ray: '#ffb487', power: 1.9, patch: 0.75, air: '#8c7884', hemi: 0.6, env: 0.2, lamp: 0.9, moon: 0, wet: 0.35 },
  day: { low: [1.15, 1.22, 1.2], high: [0.62, 0.86, 1.18], ray: '#fff0d6', power: 2.7, patch: 1.5, air: '#b6c2cf', hemi: 1.25, env: 0.34, lamp: 0.6, moon: 0, wet: 0 },
  dusk: { low: [1.25, 0.4, 0.1], high: [0.2, 0.13, 0.26], ray: '#ff8a48', power: 2.1, patch: 1.05, air: '#80606e', hemi: 0.5, env: 0.18, lamp: 0.95, moon: 0, wet: 0.15 },
}
const NUMBERS = ['power', 'patch', 'hemi', 'env', 'lamp', 'moon', 'wet'], COLORS = ['low', 'high', 'ray', 'air']
const light = (t) => ({ ...t, low: new THREE.Color(...t.low), high: new THREE.Color(...t.high), ray: new THREE.Color(t.ray), air: new THREE.Color(t.air) })
/** Moves a toward b by k, 0 to 1. */
function blend(a, b, k) { for (const n of NUMBERS) a[n] += (b[n] - a[n]) * k; for (const c of COLORS) a[c].lerp(b[c], k); return a }

/** The lamp that stands at the far left corner of the table. Its flame is the light of the game. */
function lampModel(brass) {
  const s = sculpt(), g = { color: brass, metal: 0.85, rough: 0.32 }
  s.lathe([[0, 0], [0.62, 0], [0.66, 0.06], [0.6, 0.14], [0.42, 0.2], [0.36, 0.3], [0.5, 0.42], [0.52, 0.62], [0.4, 0.78], [0.22, 0.84], [0, 0.84]], { ...g, seg: 30 })
  s.lathe([[0.26, 0.82], [0.32, 0.86], [0.32, 0.94], [0.2, 0.98]], { ...g, seg: 24 }); s.torus(0.33, 0.03, { at: [0, 0.95, 0], ...g, seg: 26 })
  s.capsule(0.03, 0.16, { at: [0.4, 0.9, 0], rot: [0, 0, 1.57], ...g }); s.cylinder(0.08, 0.08, 0.03, { at: [0.5, 0.9, 0], rot: [0, 0, 1.57], ...g })
  s.mirror((k) => s.tube([[k * 0.36, 0.92, 0], [k * 0.62, 1.25, 0], [k * 0.6, 1.9, 0], [k * 0.3, 2.36, 0], [0, 2.5, 0]], 0.024, { ...g, seg: 7 }))
  s.lathe([[0.2, 2.18], [0.3, 2.22], [0.24, 2.36], [0.1, 2.44], [0, 2.46]], { ...g, seg: 20 })
  return s.mesh()
}
function lampFlame() {
  const m = sculpt().loft([{ at: [0, 0, 0], w: 0.05 }, { at: [0, 0.12, 0], w: 0.095 }, { at: [0, 0.3, 0], w: 0.07 }, { at: [0, 0.5, 0], w: 0.012 }], { color: '#ffca7a', glow: 9, seg: 12 }).mesh()
  m.position.y = 1.04; m.traverse((o) => { o.castShadow = false })
  return m
}
function lampGlass() {
  const p = [[0.2, 0.98], [0.3, 1.12], [0.32, 1.34], [0.24, 1.66], [0.18, 1.95], [0.19, 2.2]].map(([r, y]) => new THREE.Vector2(r, y))
  return new THREE.Mesh(new THREE.LatheGeometry(p, 28), new THREE.MeshStandardMaterial({ color: '#ffdca8', emissive: '#ff9a3c', emissiveIntensity: 0.35, transparent: true, opacity: 0.16, roughness: 0.08, metalness: 0, side: THREE.DoubleSide, depthWrite: false }))
}

/** The shape of the window on the table. It multiplies what lies below it, so the grain of the oak stays. */
function sunPatch() {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(7.4, 5.6), new THREE.ShaderMaterial({
    uniforms: { uLight: { value: new THREE.Color(0, 0, 0) } }, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.DstColorFactor, blendDst: THREE.OneFactor,
    vertexShader: 'varying vec2 v; void main(){ v = uv; vec3 p = position; p.x += p.y * .55; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.); }',
    fragmentShader: `varying vec2 v; uniform vec3 uLight;
      void main(){ vec2 p = v * vec2(2., 3.), e = abs(fract(p) - .5); float soft = mix(.05, .12, 1. - v.y); float a = smoothstep(.47, .47 - soft, e.x) * smoothstep(.46, .46 - soft * 1.5, e.y); gl_FragColor = vec4(uLight * a * (.65 + .35 * v.y), 1.); }`,
  }))
  m.rotation.x = -Math.PI / 2; m.position.set(-2.6, 0.006, 0.4); m.renderOrder = 2; m.visible = false
  return m
}

/** Lights the room. pane is what the window is drawn with. */
export function makeLight(ctx, pane) {
  const { scene, sky } = ctx, { post } = ctx.renderer
  // Only the lamp throws shadows.
  const lamp = new THREE.SpotLight('#ffcb94', 1, 46, 1.12, 0.75, 1.6); lamp.position.copy(LAMP); lamp.target.position.set(0.9, 0, 0.5); lamp.castShadow = true
  lamp.shadow.mapSize.setScalar(ctx.renderer.touch ? 1024 : 2048); lamp.shadow.bias = -0.0005; lamp.shadow.normalBias = 0.02; lamp.shadow.radius = 3; lamp.shadow.camera.near = 1.5; lamp.shadow.camera.far = 30
  const hearth = new THREE.PointLight('#ff9654', 1, 30, 1.5); hearth.position.set(9.5, 1.8, -9)
  // The flame of the lamp itself, for the faces across the table.
  const flame = new THREE.PointLight('#ffc184', 1, 20, 1.4); flame.position.set(-4.6, 4.6, -1.6)
  const ray = new THREE.DirectionalLight('#6f95d8', 0.5), patch = sunPatch(); ray.position.set(-9, 7, -12)
  scene.add(lamp, lamp.target, flame, hearth, ray, ray.target, patch)

  let model = null, gilded = null
  const glass = lampGlass(), stand = new THREE.Group(), fire = lampFlame(); stand.position.set(-5.7, 0, -3.5); stand.scale.setScalar(1.12); stand.add(glass, fire); scene.add(stand)
  const strength = ctx.num('lampPower'), goal = light(TIMES.night), now = light(TIMES.night), night = light(TIMES.night), dawn = light(TIMES.dawn), small = light(TIMES.night)
  let t = 0, late = 0, lateGoal = 0, lit = 1, litGoal = 1, first = true

  /** What the sky does for a game outdoors is taken back: this is a room. */
  const air = () => { sky.sun.visible = false; sky.hemi.color.copy(now.air); sky.hemi.groundColor.set('#3a2213'); sky.hemi.intensity = now.hemi; scene.environmentIntensity = now.env; post.lift.set(0.05, 0.05, 0.08) }
  sky.onChange = () => { blend(goal, light(TIMES[sky.time]), 1); if (first) blend(now, goal, 1); first = false; air() }
  sky.set({ sky: '#0c0f16', horizon: '#0d0b0a', ground: '#0c0806', fog: 0, clouds: 0 })
  Object.assign(post, { vignette: 0.46, exposure: 0.86, saturation: 0.88, contrast: 0.3, bloom: 0.42, ao: 0.85 })

  return {
    stand,
    /** Brass for everyone, gold for the top rank. */
    gild(gold) { if (gold === gilded) return; gilded = gold; if (model) { model.removeFromParent(); model.traverse((o) => o.geometry?.dispose()) } model = lampModel(gold ? '#f0c04e' : BRASS); model.traverse((o) => { o.castShadow = false }); stand.add(model) },
    /** How late it is, 0 is midnight and 1 the morning, and how bright the lamp burns, 0 to 1. now skips the change. Only a night gets late. */
    hour(hour, lamp = 1, at = false) { lateGoal = hour; litGoal = lamp; if (at) { late = hour; lit = lamp } },
    update(dt) {
      t += dt; late += clamp(lateGoal - late, -dt * 0.3, dt * 0.3); lit += clamp(litGoal - lit, -dt * 0.7, dt * 0.7)
      const dark = sky.time === 'night', want = dark && late > 0 ? blend(blend(small, night, 1), dawn, late * late) : goal
      blend(now, want, 1 - Math.exp(-3.2 * dt)); air()
      ray.color.copy(now.ray); ray.intensity = now.power; patch.visible = now.patch > 0.02; patch.material.uniforms.uLight.value.copy(now.ray).multiplyScalar(now.patch)
      pane.uTime.value = t; pane.uLow.value.copy(now.low); pane.uHigh.value.copy(now.high); pane.uWet.value = now.wet; pane.uMoon.value.set(now.moon, dark ? late : 0)
      fire.scale.set(lit, lit * (1 + Math.sin(t * 9.7) * 0.05), lit); fire.visible = lit > 0.03; glass.material.emissiveIntensity = 0.35 * lit
      const flick = 1 + Math.sin(t * 11.3) * 0.012 + Math.sin(t * 7.1 + 1) * 0.016 + Math.sin(t * 2.3) * 0.02
      lamp.intensity = 205 * strength * flick * lit * now.lamp
      flame.intensity = 62 * strength * flick * lit * now.lamp
      hearth.intensity = 95 * strength * (1 + Math.sin(t * 9) * 0.1 + Math.sin(t * 5.3 + 2) * 0.12 + Math.sin(t * 13.7) * 0.06)
    },
  }
}
