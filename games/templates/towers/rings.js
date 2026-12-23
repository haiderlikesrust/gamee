import { THREE, TAU } from '@coinop/engine'

// Shows how far a post reaches: a soft disc with a clear edge that follows the ground.

const AROUND = 96, STEPS = [0, 0.25, 0.5, 0.75, 0.955, 1]
export class Ring {
  constructor(ctx, color, alpha = 0.16) {
    this.ctx = ctx; this.key = ''
    const idx = [], n = STEPS.length, geo = (this.geo = new THREE.BufferGeometry())
    for (let i = 0; i < AROUND; i++) for (let j = 0; j < n - 1; j++) { const a = i * n + j, b = ((i + 1) % AROUND) * n + j; idx.push(a, a + 1, b + 1, a, b + 1, b) }
    this.pos = new THREE.BufferAttribute(new Float32Array(AROUND * n * 3), 3); geo.setAttribute('position', this.pos); geo.setAttribute('aEdge', new THREE.BufferAttribute(Float32Array.from({ length: AROUND * n }, (_, i) => STEPS[i % n]), 1)); geo.setIndex(idx)
    this.color = { value: new THREE.Color(color) }
    this.mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uColor: this.color, uAlpha: { value: alpha }, uRim: (this.rim = { value: 0.96 }) },
      vertexShader: 'attribute float aEdge; varying float vEdge; void main(){ vEdge = aEdge; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: 'varying float vEdge; uniform vec3 uColor; uniform float uAlpha; uniform float uRim; void main(){ float rim = smoothstep(uRim, uRim + .01, vEdge) * (1. - smoothstep(.992, 1., vEdge)); gl_FragColor = vec4(uColor * (1. + rim), max(uAlpha * (.45 + .55 * vEdge * vEdge), rim * .95)); }',
    }))
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 2; ctx.scene.add(this.mesh); this.hide()
  }
  hide() { this.mesh.visible = false }
  show(x, z, radius, color) {
    if (color) this.color.value.set(color)
    this.mesh.visible = true
    const key = `${x.toFixed(2)},${z.toFixed(2)},${radius.toFixed(2)}`; if (key === this.key) return
    this.key = key
    // The edge is the same width on the ground for a small circle and a wide one.
    this.rim.value = 1 - 0.27 / radius
    const { physics } = this.ctx, a = this.pos.array; let i = 0
    for (let k = 0; k < AROUND; k++) { const s = Math.sin((k / AROUND) * TAU), c = Math.cos((k / AROUND) * TAU); for (const q of STEPS) { const px = x + s * radius * q, pz = z + c * radius * q; a[i++] = px; a[i++] = physics.fieldAt(px, pz) + 0.14; a[i++] = pz } }
    this.pos.needsUpdate = true
  }
}
