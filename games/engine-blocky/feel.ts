import * as THREE from 'three'
import { clamp, damp } from '../engine/math'
import { ThirdPerson, type Player } from '../engine/players'
import type { Ctx } from '../engine/types'
import type { BlockPhysics } from './collide'
import { glow } from './life'
import { DIRS } from './mesh'
import { tiles } from './textures'
import type { BlockWorld } from './world'

// What the land does with the player: swimming, breath, ladders, blocks that
// hurt, a jump that goes on while the key is held, what the eye sees under
// water, and the view from behind in narrow places.

const V = new THREE.Vector3(), HEAD = new THREE.Vector3()

export class Feel {
  /** Seconds the breath lasts under water. 0 is for ever. */
  breath: number
  /** Breath that is left, 0 to 1. */
  air = 1
  private hurtT = 0; private gulp = 0; private stood = 0; private shown = false
  private veil: THREE.Mesh; private deep: THREE.Mesh; private look: Record<'uLow' | 'uHigh', { value: THREE.Color }> = { uLow: { value: new THREE.Color() }, uHigh: { value: new THREE.Color() } }
  private fog: { near: number; far: number } | null = null
  private who: ThirdPerson | null = null; private wide = 0; private close = false

  constructor(private ctx: Ctx, private world: BlockWorld, private solids: BlockPhysics, breath: number) {
    this.breath = breath
    this.veil = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.55, depthTest: false, depthWrite: false, fog: false })); this.veil.position.z = -0.12; this.veil.renderOrder = 900; this.veil.visible = false; ctx.camera.add(this.veil)
    // Water all around: the end of the land and the sky do not show through it.
    this.deep = new THREE.Mesh(new THREE.SphereGeometry(34, 16, 10), new THREE.ShaderMaterial({ uniforms: this.look, side: THREE.BackSide, transparent: true, depthWrite: false, fog: false, vertexShader: 'varying vec3 vWay; void main(){ vWay = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: 'varying vec3 vWay; uniform vec3 uLow, uHigh; void main(){ gl_FragColor = vec4(mix(uLow, uHigh, smoothstep(-.2, .95, normalize(vWay).y)), 1.); }' }))
    this.deep.renderOrder = -1; this.deep.frustumCulled = false; this.deep.visible = false; ctx.scene.add(this.deep)
  }

  step(dt: number) {
    const p = this.ctx.player
    if (!p || p.dead) return
    this.swim(p, dt); this.breathe(p, dt)
    if (p instanceof ThirdPerson) this.narrow(p, dt)
  }

  /** Swimming, ladders, blocks that hurt and a held jump. */
  private swim(p: Player, dt: number) {
    const w = this.world, { input, physics } = this.ctx, v = p.velocity, o = w.origin, x = p.position.x - o.x, y = p.position.y - o.y, z = p.position.z - o.z, cx = Math.floor(x), cz = Math.floor(z), low = w.block(cx, Math.floor(y + 0.1), cz), mid = w.block(cx, Math.floor(y + p.height * 0.55), cz)
    this.stood = p.grounded ? this.stood + dt : 0
    if (low?.liquid || mid?.liquid) {
      const full = !!mid?.liquid, slow = Math.exp(-(full ? 3.2 : 1.6) * dt)
      v.x *= slow; v.z *= slow; v.y += physics.gravity * (full ? 0.86 : 0.4) * dt
      if (full) v.y = Math.max(v.y * Math.exp(-2.4 * dt), -2.6)
      if (input.down('jump')) { p.grounded = false; v.y = Math.min(v.y + 34 * dt, full ? 3.4 : 5.6) }
    } else if (low?.shape === 'ladder' || mid?.shape === 'ladder') {
      const want = input.down('jump') || input.move.y > 0.3 ? (p.pitch < -0.75 && !input.down('jump') ? -3 : 3.2) : input.down('crouch') ? 0 : -1.6
      v.x *= Math.exp(-6 * dt); v.z *= Math.exp(-6 * dt)
      if (want > 0 || !p.grounded) { v.y = want + physics.gravity * dt; if (want > 0) p.grounded = false }
    } else if (this.stood > 0.05 && input.down('jump') && !input.pressed('jump') && p.enabled) {
      // The key is still down after landing: up again, stair after stair.
      const jump = (p as unknown as { jump?: number }).jump ?? 0
      if (jump > 0) { p.push(0, jump - v.y, 0); this.stood = 0; this.ctx.audio.play('jump', { volume: 0.7 }); p.onJump?.() }
    }
    if ((this.hurtT -= dt) > 0) return
    // A little beyond the body, so leaning on a cactus counts.
    let worst = low?.hurts ? low : null
    for (const [i, k] of DIRS) for (const up of [0.1, 1.1]) { const b = w.block(Math.floor(x + i * (p.radius + 0.08)), Math.floor(y + up), Math.floor(z + k * (p.radius + 0.08))); if (b && b.hurts > (worst?.hurts ?? 0)) worst = b }
    if (worst) { this.hurtT = 0.5; this.harm(p, worst.hurts, worst.name) }
  }
  private harm(p: Player, amount: number, by: string) { const w = this.world, was = w.hurtBy; w.hurtBy = by; if (!p.hurt(amount)) w.hurtBy = was }

  private breathe(p: Player, dt: number) {
    const { hud } = this.ctx
    if (this.breath > 0 && this.at(p.eye) === 'water') {
      this.air = Math.max(0, this.air - dt / this.breath)
      if (this.air <= 0 && (this.gulp -= dt) <= 0) { this.gulp = 1; this.harm(p, 9, 'water') }
    } else { this.air = Math.min(1, this.air + dt / 2); this.gulp = 0 }
    if (this.air < 0.98) { this.shown = true; hud.meter('air', 'Breath', this.air, { icon: 'drop', color: '#7fd0ff' }) } else if (this.shown) { this.shown = false; hud.meter('air', 'Breath', null) }
  }
  /** Name of the liquid around a point, or null. The surface lies a little below the edge of its block. */
  private at(e: { x: number; y: number; z: number }): string | null {
    const w = this.world, o = w.origin, x = Math.floor(e.x - o.x), z = Math.floor(e.z - o.z), h = e.y - o.y, b = w.block(x, Math.floor(h), z)
    if (!b) { const [sx, , sz] = w.size; return (x < 0 || z < 0 || x >= sx || z >= sz) && h < w.sea - 0.13 ? 'water' : null }
    return b.liquid && h - Math.floor(h) < (w.block(x, Math.floor(h) + 1, z)?.liquid ? 1 : 0.87) ? b.name : null
  }

  /** Keeps the point the camera turns around out of the wall beside the player. */
  private narrow(p: ThirdPerson, dt: number) {
    if (this.who !== p) { this.who = p; this.wide = p.shoulder; this.close = false }
    if (!this.wide) return
    const side = Math.sign(this.wide), most = Math.abs(this.wide), h = this.solids.cast(HEAD.copy(p.position).setY(p.position.y + p.height * 0.92), -Math.cos(p.yaw) * side, 0, Math.sin(p.yaw) * side, most + 0.45, true), room = side * clamp((h ? h.t : 9) - 0.45, 0, most)
    p.shoulder = damp(p.shoulder, room, Math.abs(room) < Math.abs(p.shoulder) ? 30 : 5, dt)
  }
  /** Called for every drawn frame, after the controller has placed the camera. */
  frame() {
    const { camera } = this.ctx, p = this.ctx.player
    if (p instanceof ThirdPerson && this.ctx.run.active) this.follow(p, camera)
    this.dive(camera.getWorldPosition(V))
  }
  /** From behind: nothing between the head and the camera. Too close, and the view is that of the player. */
  private follow(p: ThirdPerson, camera: THREE.PerspectiveCamera) {
    const o = p.body.object
    HEAD.copy(o.position).setY(o.position.y + p.height * 0.9); V.subVectors(camera.position, HEAD)
    const l = V.length() || 1; V.multiplyScalar(1 / l)
    const h = this.solids.cast(HEAD, V.x, V.y, V.z, l + 0.3, true), free = h ? Math.max(0, h.t - 0.3) : l
    if (free < l) camera.position.copy(HEAD).addScaledVector(V, free)
    this.close = Math.min(free, l) < (this.close ? 1.9 : 1.45)
    if (this.close) { camera.position.copy(HEAD); o.visible = false }
    camera.updateMatrixWorld()
  }
  /** Colour before the eyes and all around while they are under water or in lava. */
  private dive(eye: THREE.Vector3) {
    const name = this.at(eye), { veil, deep } = this, fog = this.ctx.scene.fog, m = veil.material as THREE.MeshBasicMaterial, wet = name === 'water'
    veil.visible = name !== null; deep.visible = wet
    if (name) {
      const l = this.world.lightAt(eye), k = 0.07 + l.sky * l.sky * Math.min(1, this.ctx.sky.hemi.intensity * 0.55) + l.block * 0.2, c = tiles.color(name)
      m.color.set(c).multiplyScalar(wet ? k : 1.4); m.opacity = wet ? 0.3 : 0.86
      if (wet) { this.look.uLow.value.set(c).multiplyScalar(k * 0.42); this.look.uHigh.value.set(c).multiplyScalar(k * 0.9 + 0.25 * glow.day.value * l.sky); deep.position.copy(eye) }
    }
    if (!(fog instanceof THREE.Fog)) return
    if (wet) { this.fog ??= { near: fog.near, far: fog.far }; fog.near = 0; fog.far = 25; fog.color.copy(this.look.uLow.value).lerp(this.look.uHigh.value, 0.25) } else if (this.fog) { fog.near = this.fog.near; fog.far = this.fog.far; this.fog = null }
  }
  /** Draws what is rare once, so its shader is ready. */
  warm(on: boolean) { for (const m of [this.veil, this.deep]) { m.visible = on; m.scale.setScalar(on ? 0 : 1); m.frustumCulled = !on && m === this.veil } }
  reset() { this.air = 1; this.gulp = this.hurtT = 0; this.shown = false; this.who = null; this.close = false }
  dispose() { this.dive(V.set(0, 1e4, 0)); for (const m of [this.veil, this.deep]) { m.removeFromParent(); m.geometry.dispose(); (m.material as THREE.Material).dispose() } }
}
