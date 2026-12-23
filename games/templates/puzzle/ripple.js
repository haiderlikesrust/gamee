import { easeOut, THREE, toColor } from '@coinop/engine'

// Rings of light that run over the stones when a special one is made or goes off. They only add
// light, so what lies under them stays visible.

const LOOK = {
  vertexShader: 'varying vec2 vP; varying vec3 vC; varying float vR; void main() { vP = position.xz; vC = instanceColor; vR = length(instanceMatrix[0].xyz); gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.); }',
  fragmentShader: /* glsl */ `varying vec2 vP; varying vec3 vC; varying float vR;
void main() {
  float r = length(vP), a = atan(vP.y, vP.x); if (r > 1.) discard;
  /* Measured in cells, so a wide ring is as fine as a small one: a sharp front, and light that trails
     behind it in rays, as through cut glass. */
  float d = (r - 1.) * vR + .16, rays = .5 + .5 * sin(a * 17. + sin(a * 5.) * 2.) * sin(a * 11. + 1.7);
  float front = exp(-d * d * 420.), trail = d < 0. ? exp(d * 2.1) * (.25 + .75 * rays) : exp(-d * d * 420.);
  gl_FragColor = vec4(vC * (front * (.55 + .6 * rays) + trail * .2), 1.);
}`,
}

export class Ripples {
  constructor(ctx) {
    this.list = []
    this.copies = ctx.copies((s) => s.geometry(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2)), { max: 32, shadow: false })
    const m = new THREE.ShaderMaterial({ ...LOOK, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending })
    for (const x of this.copies.meshes) { x.material = m; x.renderOrder = 3 }
  }
  /** o: { color, radius, life, power (brightness), wait }. even: runs at one speed, for a wave that stones follow. */
  add(at, { color = '#ffffff', radius = 1, life = 0.45, power = 1, wait = 0, even = false } = {}) {
    const copy = this.copies.add({ at }); copy.visible = false
    this.list.push({ copy, color: toColor(color).clone(), radius, life, power, even, t: -wait })
  }
  clear() { for (const r of this.list) r.copy.remove(); this.list.length = 0 }
  update(dt) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const r = this.list[i], k = (r.t += dt) / r.life
      if (k >= 1) { r.copy.remove(); this.list.splice(i, 1); continue }
      r.copy.visible = k >= 0; if (k < 0) continue
      r.copy.scale.setScalar(r.radius * (0.12 + 0.88 * (r.even ? k : easeOut(k)))); r.copy.color.copy(r.color).multiplyScalar(r.power * (1 - k) ** 1.4)
    }
  }
}
