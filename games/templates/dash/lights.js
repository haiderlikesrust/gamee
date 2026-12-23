import { clamp, damp, THREE } from '@coinop/engine'
import { LAMP } from './colors.js'
import { paintUniforms } from './paint.js'

// Lamps. Hundreds of them glow, but only the few nearest really light the scene:
// a small pool of lights moves along with the runner and fades in and out. By
// day they are weak (uNight in paint.js), only those in a hall stay on.

const COUNT = 4, SEEN = 58

export function createLights(ctx) {
  const pool = Array.from({ length: COUNT }, () => { const l = new THREE.PointLight(LAMP, 0, 26, 1.7); l.position.set(0, -50, 0); ctx.scene.add(l); return { light: l, lamp: null } })
  const lamps = new Set()
  // The search light of the drone. It is the only lamp that throws a shadow.
  const spot = new THREE.SpotLight('#e8f1ff', 0, 60, 0.2, 0.55, 1.1)
  spot.castShadow = !ctx.renderer.touch; spot.shadow.mapSize.setScalar(1024); spot.shadow.camera.near = 1.5; spot.shadow.camera.far = 40; spot.shadow.bias = -0.0008; spot.shadow.normalBias = 0.03; spot.shadow.radius = 3
  spot.position.set(0, 8, -10); ctx.scene.add(spot, spot.target)

  return {
    spot,
    /** A lamp in the world. power about 40 for a street lamp. always: also by day. The lights find it by themselves. */
    lamp(x, y, z, color = LAMP, power = 42, always = false) { const l = { x, y, z, color: new THREE.Color(color), power, always, used: false }; lamps.add(l); return l },
    drop(l) { lamps.delete(l); for (const p of pool) if (p.lamp === l) { p.lamp = null; p.light.intensity = 0 } l.used = false },
    clear() { for (const l of [...lamps]) this.drop(l) },
    frame(dt, z) {
      // Free lights take the nearest lamp ahead that has none yet.
      for (const p of pool) {
        if (p.lamp && (p.lamp.z < z - 9 || p.lamp.z > z + SEEN + 4)) { p.lamp.used = false; p.lamp = null }
        if (!p.lamp) {
          p.light.intensity = 0
          let best = null
          for (const l of lamps) if (!l.used && l.z > z - 8 && l.z < z + SEEN && (!best || l.z < best.z)) best = l
          if (best) { best.used = true; p.lamp = best; p.light.position.set(best.x, best.y, best.z); p.light.color.copy(best.color) }
        }
        if (!p.lamp) continue
        const l = p.lamp, d = l.z - z, near = clamp((d + 9) / 5) * clamp((SEEN - d) / 16)
        const goal = l.power * near * (l.always ? 1 : paintUniforms.uNight.value)
        p.light.position.set(l.x, l.y, l.z); p.light.intensity = Math.abs(goal - p.light.intensity) < 6 ? goal : damp(p.light.intensity, goal, 14, dt)
      }
    },
  }
}

/** Soft light in the haze under a lamp. always: also by day. For stock.model: { geometry: coneGeometry(), material: coneMaterial(ctx) } */
export function coneGeometry(height = 6, wide = 2.6, tip = 0.22) { const g = new THREE.CylinderGeometry(tip, wide, height, 20, 1, true); g.translate(0, -height / 2, 0); return g }
export function coneMaterial(o = {}) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { uPower: { value: o.power ?? 0.16 }, uNight: o.always ? { value: 1 } : paintUniforms.uNight },
    vertexShader: /* glsl */ `varying float vT; varying vec3 vN; varying vec3 vV; varying vec3 vC;
      void main(){ vT = uv.y; vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.); vN = normalize(mat3(modelMatrix * instanceMatrix) * normal); vV = normalize(cameraPosition - w.xyz); vC = instanceColor; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `varying float vT; varying vec3 vN; varying vec3 vV; varying vec3 vC; uniform float uPower, uNight;
      void main(){ float edge = abs(dot(normalize(vN), normalize(vV))); float a = pow(edge, 2.2) * pow(max(vT, 0.), 2.4) * uPower * uNight; gl_FragColor = vec4(vC * a, 1.); }`,
  })
}
/** A soft glow that always faces the viewer. It fades right before the camera, or a passed lamp would fill the picture. Small ones fade far away too, or a row of fuses would look like a fire. */
export function haloMaterial(o = {}) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uPower: { value: o.power ?? 0.55 }, uNight: paintUniforms.uNight },
    vertexShader: /* glsl */ `varying vec2 vP; varying vec3 vC; uniform float uNight;
      void main(){ vP = position.xy * 2.; vec4 mv = viewMatrix * modelMatrix * instanceMatrix * vec4(0., 0., 0., 1.); vC = instanceColor * smoothstep(2.5, 6.5, -mv.z); float s = length(instanceMatrix[0].xyz); vC *= 1. - .75 * smoothstep(10., 40., -mv.z) * step(s, 1.3); vC *= mix(1., .15 + .85 * uNight, step(1.3, s)); mv.xy += position.xy * s; mv.z += .25; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: /* glsl */ `varying vec2 vP; varying vec3 vC; uniform float uPower;
      void main(){ float d = length(vP); if (d > 1.) discard; float a = pow(1. - d, 3.) * uPower + exp(-d * d * 60.) * uPower * 2.; gl_FragColor = vec4(vC * a, 1.); }`,
  })
}
