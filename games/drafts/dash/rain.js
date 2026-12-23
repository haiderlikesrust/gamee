import { THREE } from '@coinop/engine'
import { paintUniforms } from './paint.js'

// Rain that knows how fast the camera flies: at speed the drops come toward you.
// All drops live in a box around the camera and wrap around it.

const BOX = new THREE.Vector3(22, 13, 34)

export function createRain(ctx) {
  const n = ctx.renderer.touch ? 700 : 1500, g = new THREE.InstancedBufferGeometry(), seeds = new Float32Array(n * 4)
  for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random()
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3])
  g.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds, 4)); g.instanceCount = n
  const u = { uEye: { value: new THREE.Vector3() }, uRun: { value: new THREE.Vector3() }, uBox: { value: BOX }, uFall: { value: 0 }, uWarm: { value: new THREE.Color(ctx.theme.accent) }, uAmount: { value: 1 } }
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
    uniforms: u, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec4 seed; uniform vec3 uEye, uRun, uBox; uniform float uFall; varying float vA; varying float vT;
      void main(){
        float fast = .8 + .4 * seed.w; vec3 p = seed.xyz * uBox; p.y -= uFall * fast; p.x += uFall * .06;
        p = uEye + mod(p - uEye + uBox * .5, uBox) - uBox * .5; p.z += uBox.z * .32;
        // The streak follows the way of the drop as the camera sees it.
        vec3 way = normalize(vec3(.06, -1., 0.) * 24. * fast - uRun), eye = normalize(p - cameraPosition), side = normalize(cross(way, eye));
        float len = .34 + .012 * length(uRun), d = length(p - cameraPosition);
        vec3 w = p - way * position.y * len + side * position.x * (.0035 + d * .00042);
        vT = position.y; vA = smoothstep(.7, 3.2, d) * smoothstep(uBox.z * .8, uBox.z * .3, d) * (.35 + .65 * seed.w);
        gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.);
      }`,
    fragmentShader: 'uniform vec3 uWarm; uniform float uAmount; varying float vA; varying float vT; void main(){ gl_FragColor = vec4((vec3(.62, .74, .9) * .75 + uWarm * .25) * .17 * vA * uAmount * smoothstep(0., .4, vT) * smoothstep(1., .55, vT), 1.); }',
  }))
  mesh.frustumCulled = false; mesh.layers.set(2); mesh.renderOrder = 20
  ctx.scene.add(mesh)
  const last = new THREE.Vector3(), now = new THREE.Vector3()
  let first = true
  return {
    /** Under a roof no rain falls. 0 to 1. */
    amount: 1,
    frame(dt) {
      paintUniforms.uClock.value += dt; u.uFall.value += dt * 24
      now.copy(ctx.camera.position)
      if (first || now.distanceTo(last) > 5) { last.copy(now); first = false }
      if (dt > 0) u.uRun.value.lerp(last.sub(now).multiplyScalar(-1 / dt), Math.min(1, dt * 8))
      last.copy(now); u.uEye.value.copy(now); u.uAmount.value += (this.amount - u.uAmount.value) * Math.min(1, dt * 3)
      mesh.visible = u.uAmount.value > 0.02
    },
  }
}
