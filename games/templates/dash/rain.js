import { THREE } from '@ploot/engine'
import { paintUniforms } from './paint.js'

// Rain, snow and embers that know how fast the camera flies: at speed they come
// toward you. All drops live in a box around the camera and wrap around it.

const BOX = new THREE.Vector3(22, 13, 34)
/** fall: metres per second, up is negative. long, stretch: length of a streak, at rest and per metre of speed. wide, far: half its width, close by and per metre away. sway: metres. soft: round instead of drawn out. */
const KINDS = {
  rain: { fall: 24, long: 0.34, stretch: 0.012, wide: 0.0035, far: 0.00042, sway: 0, soft: 0, share: 1, color: [0.62, 0.74, 0.9], warm: 0.25, power: 0.17 },
  snow: { fall: 2.1, long: 0.05, stretch: 0.0022, wide: 0.016, far: 0.0009, sway: 0.5, soft: 1, share: 1, color: [0.86, 0.92, 1], warm: 0.08, power: 0.8 },
  embers: { fall: -1.3, long: 0.045, stretch: 0.0026, wide: 0.012, far: 0.0008, sway: 0.7, soft: 1, share: 0.32, color: [1, 0.42, 0.12], warm: 0.2, power: 3.4 },
}

export function createRain(ctx) {
  const n = ctx.renderer.plain ? 190 : ctx.renderer.touch ? 700 : 1500, g = new THREE.InstancedBufferGeometry(), seeds = new Float32Array(n * 4)
  for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random()
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3])
  g.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds, 4)); g.instanceCount = n
  const u = { uEye: { value: new THREE.Vector3() }, uRun: { value: new THREE.Vector3() }, uBox: { value: BOX }, uFall: { value: 0 }, uSpeed: { value: 24 }, uLong: { value: new THREE.Vector2() }, uWide: { value: new THREE.Vector2() }, uSway: { value: 0 }, uSoft: { value: 0 }, uClock: paintUniforms.uClock, uColor: { value: new THREE.Color() }, uAmount: { value: 0 } }
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
    uniforms: u, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec4 seed; uniform vec3 uEye, uRun, uBox; uniform vec2 uLong, uWide; uniform float uFall, uSpeed, uSway, uClock; varying float vA; varying vec2 vT;
      void main(){
        float fast = .8 + .4 * seed.w; vec3 p = seed.xyz * uBox; p.y -= uFall * fast; p.x += uFall * .06;
        p.xz += uSway * vec2(sin(uClock * 1.3 + seed.x * 40.), cos(uClock * 1.1 + seed.z * 40.));
        p = uEye + mod(p - uEye + uBox * .5, uBox) - uBox * .5; p.z += uBox.z * .32;
        // The streak follows the way of the drop as the camera sees it.
        vec3 way = normalize(vec3(.06, -1., 0.) * uSpeed * fast - uRun), eye = normalize(p - cameraPosition), side = normalize(cross(way, eye));
        float d = length(p - cameraPosition), wide = uWide.x + d * uWide.y, len = max(uLong.x + uLong.y * length(uRun), wide * 2.);
        vec3 w = p - way * position.y * len + side * position.x * wide;
        vT = position.xy; vA = smoothstep(.7, 3.2, d) * smoothstep(uBox.z * .8, uBox.z * .3, d) * (.35 + .65 * seed.w);
        gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.);
      }`,
    fragmentShader: 'uniform vec3 uColor; uniform float uAmount, uSoft; varying float vA; varying vec2 vT; void main(){ float t = vT.y, line = smoothstep(0., .4, t) * smoothstep(1., .55, t), dot_ = smoothstep(1., .2, length(vec2(vT.x, t * 2. - 1.))); gl_FragColor = vec4(uColor * vA * uAmount * mix(line, dot_, uSoft), 1.); }',
  }))
  mesh.frustumCulled = false; mesh.layers.set(2); mesh.renderOrder = 20
  ctx.scene.add(mesh)
  const last = new THREE.Vector3(), now = new THREE.Vector3(), warm = new THREE.Color(ctx.theme.accent)
  let first = true, kind = ''

  function change(name) {
    const k = KINDS[kind = name]
    u.uSpeed.value = k.fall; u.uLong.value.set(k.long, k.stretch); u.uWide.value.set(k.wide, k.far); u.uSway.value = k.sway; u.uSoft.value = k.soft; g.instanceCount = Math.round(n * k.share)
    u.uColor.value.setRGB(...k.color).multiplyScalar(1 - k.warm).add(warm.clone().multiplyScalar(k.warm)).multiplyScalar(k.power)
  }

  return {
    /** Under a roof nothing falls. 0 to 1. */
    amount: 1,
    frame(dt) {
      const want = KINDS[ctx.sky.weather] ? ctx.sky.weather : '', goal = want && want === kind ? this.amount : 0
      // One kind fades out before the next one comes.
      if (want && want !== kind && u.uAmount.value < 0.03) change(want)
      paintUniforms.uClock.value += dt; u.uFall.value += dt * u.uSpeed.value
      now.copy(ctx.camera.position)
      if (first || now.distanceTo(last) > 5) { last.copy(now); first = false }
      if (dt > 0) u.uRun.value.lerp(last.sub(now).multiplyScalar(-1 / dt), Math.min(1, dt * 8))
      last.copy(now); u.uEye.value.copy(now); u.uAmount.value += (goal - u.uAmount.value) * Math.min(1, dt * 3)
      paintUniforms.uRain.value = kind === 'rain' ? u.uAmount.value : 0
      mesh.visible = u.uAmount.value > 0.02
    },
  }
}
