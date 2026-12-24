import { THREE, approach } from '@ploot/engine'

// Rain, snow and embers over the whole valley. The engine lets them fall around the camera,
// and up there hardly any would be seen. How the ground looks then is in ground.js.

/** Turns wet or white. ground.js and plants.js draw with it. */
export const LYING = { uWet: { value: 0 }, uSnow: { value: 0 } }

/** fall: metres a second, up is negative. wide, long: metres. sway: metres to the side. many: share of all drops. */
const KINDS = {
  rain: { fall: 25, wide: 0.024, long: 1.5, sway: 0, many: 1, color: '#b4c3d2', alpha: 0.4 },
  snow: { fall: 1.9, wide: 0.075, long: 0.15, sway: 0.7, many: 0.85, color: '#ffffff', alpha: 0.8 },
  embers: { fall: -1.2, wide: 0.08, long: 0.16, sway: 0.9, many: 0.35, color: '#ff8238', alpha: 1, glow: 3 },
}
const SIZE = new THREE.Vector3(64, 15, 40)

export class Weather {
  constructor(ctx) {
    const n = (this.max = ctx.renderer.plain ? 200 : ctx.renderer.touch ? 900 : 1700), g = (this.shape = new THREE.InstancedBufferGeometry()), seeds = Float32Array.from({ length: n * 4 }, () => Math.random())
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3])
    g.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds, 4))
    this.u = { uSize: { value: SIZE }, uTime: { value: 0 }, uFall: { value: 0 }, uForm: { value: new THREE.Vector3() }, uColor: { value: new THREE.Color() }, uAlpha: { value: 0 }, uSoft: { value: 0 } }
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: this.u, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        attribute vec4 seed; uniform vec3 uSize, uForm; uniform float uTime, uFall; varying vec2 vP; varying float vA;
        void main(){
          vec3 p = seed.xyz * uSize; float fast = .8 + .4 * seed.w;
          p.y = mod(p.y - uTime * uFall * fast, uSize.y); vA = smoothstep(0., 1., p.y) * smoothstep(uSize.y, uSize.y - 2., p.y);
          p.xz += uForm.z * vec2(sin(uTime * 1.2 + seed.w * 40.), cos(uTime + seed.x * 40.)) - uSize.xz * .5; p.z += 1.;
          vec3 way = normalize(vec3(.1, -1., .04)), eye = p - cameraPosition, side = normalize(cross(way, eye));
          float wide = uForm.x * max(1., length(eye) / 42.);
          vP = position.xy; gl_Position = projectionMatrix * viewMatrix * vec4(p + side * position.x * wide - way * position.y * uForm.y, 1.);
        }`,
      fragmentShader: 'uniform vec3 uColor; uniform float uAlpha, uSoft; varying vec2 vP; varying float vA; void main(){ float line = (1. - abs(vP.x)) * smoothstep(0., .2, vP.y) * smoothstep(1., .5, vP.y), dot_ = smoothstep(1., .35, length(vec2(vP.x, vP.y * 2. - 1.))); gl_FragColor = vec4(uColor, mix(line, dot_, uSoft) * vA * uAlpha); }',
    }))
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 20; this.mesh.visible = false; ctx.scene.add(this.mesh)
    this.kind = null; this.fresh = true
  }
  /** kind: what ctx.sky.weather says. */
  set(kind) {
    this.kind = kind; const k = KINDS[kind], { u } = this
    this.mesh.visible = !!k; if (!k) return
    this.shape.instanceCount = Math.round(this.max * k.many)
    u.uFall.value = k.fall; u.uForm.value.set(k.wide, k.long, k.sway); u.uColor.value.set(k.color).multiplyScalar(k.glow ?? 1); u.uAlpha.value = k.alpha; u.uSoft.value = kind === 'rain' ? 0 : 1
  }
  /** The ground takes some seconds to get wet or white. In the first picture it already is. */
  step(dt, seconds) {
    this.u.uTime.value = seconds
    const by = this.fresh ? 1 : dt / 7, to = (u, on) => { u.value = approach(u.value, on ? 1 : 0, by) }
    this.fresh = false; to(LYING.uWet, this.kind === 'rain'); to(LYING.uSnow, this.kind === 'snow')
  }
}
