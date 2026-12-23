import { lerp, loadTexture, THREE, toColor } from '@coinop/engine'
import { LAMP } from './colors.js'
import { paintUniforms } from './paint.js'

// The sky over the city, and all light that comes from it. Night is the theme's
// own evening: real clouds lit from below by the city. Dawn, day and dusk mix a
// little of the theme into a light of their own. The creator can pick a time of
// day and a weather, and a rule can change both in the middle of a run, so
// everything here glides from one look to the next.

/**
 * keep: how much of the theme's sky and haze stays. up, turn: where the sun stands, 0 is straight ahead.
 * lamps: strength of street lamps. rooms: lit windows. city: orange glow over the horizon. torch: the runner's own lamp.
 */
const TIMES = {
  night: { keep: 1, sky: '#000000', haze: '#000000', sun: '#8fb4e6', power: 1.5, up: 0.62, turn: 0.7, air: '#a9c6ea', below: '#3b3a3c', hemi: 1.25, lamps: 1, rooms: 1, city: 1, torch: 1, env: 0.62, exposure: 1.12, bloom: 0.62, disc: 0, lift: '#16283c', dome: 1 },
  dawn: { keep: 0.22, sky: '#6d86ad', haze: '#c4a59b', sun: '#ffc490', power: 3.1, up: 0.3, turn: -0.62, air: '#cbd2e4', below: '#6a5f5c', hemi: 1.5, lamps: 0.45, rooms: 0.55, city: 0.35, torch: 0.55, env: 0.7, exposure: 1, bloom: 0.5, disc: 1, lift: '#33405a', dome: 0.8 },
  day: { keep: 0.14, sky: '#6f93b8', haze: '#a9b9c6', sun: '#fff0d8', power: 3.5, up: 0.85, turn: 0.9, air: '#dbe7f2', below: '#77736c', hemi: 1.75, lamps: 0.1, rooms: 0.1, city: 0, torch: 0.35, env: 0.8, exposure: 0.94, bloom: 0.4, disc: 0.7, lift: '#3c4a5a', dome: 1 },
  dusk: { keep: 0.35, sky: '#45608f', haze: '#b0745a', sun: '#ff9a58', power: 3, up: 0.2, turn: 0.42, air: '#c5b4c4', below: '#5a4a46', hemi: 1.35, lamps: 0.75, rooms: 0.85, city: 0.6, torch: 0.7, env: 0.66, exposure: 1.02, bloom: 0.58, disc: 1.3, lift: '#33304a', dome: 0.82 },
}
/** haze: thickness. cover: how closed the clouds are. sun: what is left of it. wet: water on the floors, times manifest.params.wetness. */
const AIR = {
  clear: { haze: 0.0074, cover: 0.45, sun: 1.12, wet: 0.14, snow: 0, veil: 0 },
  fog: { haze: 0.0185, cover: 0.3, sun: 0.55, wet: 0.45, snow: 0, veil: 0.6 },
  rain: { haze: 0.0088, cover: 1, sun: 1, wet: 1, snow: 0, veil: 0 },
  snow: { haze: 0.0125, cover: 0.85, sun: 0.85, wet: 0.35, snow: 1, veil: 0.25 },
  embers: { haze: 0.0105, cover: 0.9, sun: 0.9, wet: 0.08, snow: 0, veil: 0 },
}
/** Seconds one look needs to become the next. */
const GLIDE = 2.4

export function createSky(ctx) {
  const { scene, sky, theme, renderer } = ctx, { uWet, uSnow, uNight, uRooms, uLamp, uClock } = paintUniforms
  const uniforms = { tClouds: { value: loadTexture('/game-assets/real/light-scan/sky-storm.webp') }, uTop: { value: new THREE.Color() }, uHaze: { value: sky.fog.color }, uWarm: { value: toColor(theme.accent) }, uClock, uCity: { value: 1 }, uCover: { value: 1 }, uDome: { value: 1 }, uSun: { value: sky.sunDirection }, uSunColor: { value: new THREE.Color() } }
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 24), new THREE.ShaderMaterial({ uniforms, side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
    vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position * 100., 1.); }',
    fragmentShader: /* glsl */ `
      uniform sampler2D tClouds; uniform vec3 uTop, uHaze, uWarm, uSun, uSunColor; uniform float uClock, uCity, uCover, uDome; varying vec3 vDir;
      void main(){
        vec3 d = normalize(vDir); float h = max(d.y, 0.), a = atan(d.x, d.z) / 6.2831853;
        vec2 uv = vec2(a + uClock * .0006, .04 + h * 1.15);
        float c = dot(textureGrad(tClouds, uv, vec2(.0007, 0.), vec2(0., .0028)).rgb, vec3(.33)); c = c * c;
        vec3 col = mix(uHaze * 1.1, uTop * 1.75 * uDome, smoothstep(0., .5, h));
        // Thin places between the clouds still hold the light of the sky, thick ones the orange of the street lamps.
        col *= mix(1., .42 + 2.3 * c, uCover);
        float low = exp(-h * 7.5), side = .5 + .5 * cos((a - .06) * 6.2831853), s = max(dot(d, normalize(uSun)), 0.);
        col += uWarm * exp(-h * 13.) * (.03 + .2 * side * side * side) * uCity * (.7 + .9 * c);
        col += vec3(.3, .52, .85) * low * .16 * uCity;
        col += uSunColor * (pow(s, 7.) * .16 + pow(s, 60.) * .55 * (1. - uCover * .7)) * smoothstep(-.12, .06, d.y);
        gl_FragColor = vec4(d.y < 0. ? mix(col, uHaze * .8, min(1., -d.y * 6.)) : col, 1.);
      }` }))
  dome.frustumCulled = false; dome.renderOrder = -999
  scene.add(dome)

  // ---- What is asked for --------------------------------------------------------------

  const C = (v) => new THREE.Color(v), own = { sky: toColor(theme.sky), haze: toColor(theme.fog) }, warm = toColor(theme.accent), EMBER = toColor('#a2542a')
  /** One look as plain numbers and colours. */
  function look(time, weather) {
    const t = TIMES[time], w = AIR[weather], haze = C(t.haze).lerp(own.haze, t.keep)
    if (weather === 'embers') haze.lerp(EMBER, 0.3)
    if (weather === 'snow') haze.lerp(C('#aebccb').multiplyScalar(time === 'night' ? 0.42 : 1), 0.35)
    const top = C(t.sky).lerp(own.sky, t.keep).lerp(haze, w.veil)
    return {
      top, fog: haze.clone().multiplyScalar(time === 'night' ? 0.72 : 0.92).lerp(warm, 0.03 * t.city), haze: w.haze, cover: w.cover * (time === 'day' ? 0.8 : 1), dome: t.dome,
      sun: C(t.sun), power: t.power * w.sun, up: t.up, turn: t.turn, disc: t.disc * (weather === 'fog' ? 0.5 : 1),
      air: haze.clone().lerp(C(t.air), time === 'night' ? 0.4 : 0.6), below: C(t.below), hemi: t.hemi * (weather === 'fog' ? 1.15 : 1),
      lamps: Math.min(1, t.lamps * (weather === 'fog' && time !== 'night' ? 1.8 : 1)), rooms: t.rooms, city: t.city, torch: t.torch, env: t.env, exposure: t.exposure, bloom: t.bloom, lift: C(t.lift),
      wet: weather === 'rain' ? ctx.num('wetness') : w.wet * Math.min(1, ctx.num('wetness')), snow: w.snow,
    }
  }
  let now = look(sky.time, sky.weather), goal = now, left = 0, clouds = false, env = null

  function apply() {
    const { post } = renderer
    uniforms.uTop.value.copy(now.top); uniforms.uCity.value = now.city; uniforms.uCover.value = now.cover; uniforms.uDome.value = now.dome; uniforms.uSunColor.value.copy(now.sun).multiplyScalar(now.disc)
    sky.fog.color.copy(now.fog); sky.fog.density = now.haze
    sky.sunDirection.set(Math.sin(now.turn) * Math.cos(now.up), Math.sin(now.up), Math.cos(now.turn) * Math.cos(now.up)); sky.sun.position.copy(sky.sunDirection)
    sky.sun.color.copy(now.sun); sky.sun.intensity = now.power
    sky.hemi.color.copy(now.air); sky.hemi.groundColor.copy(now.below); sky.hemi.intensity = now.hemi
    Object.assign(post, { exposure: now.exposure, bloom: now.bloom, bloomThreshold: 1.25, vignette: 0.34, saturation: 1.02, contrast: 0.34, ao: 0.95 }); post.lift.copy(now.lift)
    uWet.value = now.wet; uSnow.value = now.snow; uNight.value = now.lamps; uRooms.value = now.rooms; uLamp.value.set('#d8e4f0').multiplyScalar(0.9 * now.torch)
    scene.environmentIntensity = now.env
  }

  /** Reflections: this sky plus a few lit signs and windows, so chrome and wet cloth have something to show. */
  function reflections() {
    const pm = new THREE.PMREMGenerator(renderer.three), s = new THREE.Scene(), d = new THREE.Mesh(dome.geometry, dome.material), k = 0.25 + 0.75 * now.lamps
    d.frustumCulled = false; s.add(d)
    const panel = (color, power, x, y, z, w, h) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power * k), side: THREE.DoubleSide, fog: false })); m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m) }
    panel(LAMP, 7, -9, 1.2, 4, 2.4, 1.1); panel(LAMP, 6, 9, 0.8, -3, 3, 0.8); panel('#ffd9a8', 8, 5, 4.5, 9, 1.4, 0.5); panel('#a9d4ff', 3, -4, 6, -9, 4, 1); panel(LAMP, 3, 0, -1, 10, 8, 0.7)
    const old = env
    env = pm.fromScene(s, 0.02, 0.1, 200); scene.environment = env.texture
    old?.dispose(); pm.dispose()
    s.traverse((o) => { if (o !== d && o.isMesh) { o.geometry.dispose(); o.material.dispose() } })
  }

  // The engine keeps the shadows. The light, the haze and the drops are ours, so it tells us when somebody asks for others.
  sky.set({ clouds: 0, drops: false })
  sky.onChange = () => {
    goal = look(sky.time, sky.weather)
    if (ctx.run.active) left = GLIDE; else { now = goal; left = 0 }
    apply(); reflections()
  }
  apply(); reflections()

  return {
    dome,
    /** Strength of the street lamps now, 0 to 1. */
    get lamps() { return now.lamps },
    /** Light along the edges of the runner is weaker by day. */
    get rim() { return 0.3 + 0.7 * now.lamps },
    /** Every drawn frame. */
    frame(dt) {
      // The clouds arrive a moment after the first picture, and the engine makes its own reflections after a lost graphics card.
      if (!clouds && uniforms.tClouds.value.image) { clouds = true; reflections() } else if (env && scene.environment !== env.texture) reflections()
      if (left <= 0 || dt <= 0) return
      const k = Math.min(1, dt / left), next = {}
      left -= dt
      for (const key in goal) next[key] = goal[key].isColor ? now[key].clone().lerp(goal[key], k) : lerp(now[key], goal[key], k)
      now = left > 0 ? next : goal
      apply(); if (left <= 0) reflections()
    },
  }
}
