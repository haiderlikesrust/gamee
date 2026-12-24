import { THREE } from '@ploot/engine'
import { TEMPERS } from './words.js'
import { model } from './figures.js'

// Draws the picture on a card: the same figure that later rises from it, cut in lines like an
// old copper plate. First the figure is drawn as light and direction, then a second pass turns
// that into ink lines that follow its shape. The result is copied into the card's 2D canvas.

const SHAPE_VERT = /* glsl */ `
#include <common>
#include <skinning_pars_vertex>
attribute vec3 aMat; varying vec3 vN; varying float vTone, vGlow;
void main(){
  #include <beginnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <begin_vertex>
  #include <skinning_vertex>
  vN = normalize(normalMatrix * objectNormal);
  vTone = pow(dot(color, vec3(.3, .6, .1)), .42); vGlow = aMat.z;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(transformed, 1.);
}`
const SHAPE_FRAG = /* glsl */ `
varying vec3 vN; varying float vTone, vGlow;
void main(){
  vec3 n = normalize(vN); if (!gl_FrontFacing) n = -n;
  float key = max(dot(n, normalize(vec3(-.55, .75, .6))), 0.), back = pow(1. - max(n.z, 0.), 2.5);
  float t = (.08 + key * 1.05) * mix(.5, 1.25, vTone) + back * .22;
  gl_FragColor = vec4(clamp(vGlow > .05 ? 1. : t, 0., 1.), n.xy * .5 + .5, vGlow > .05 ? 1. : .6);
}`
const INK_FRAG = /* glsl */ `
uniform sampler2D tShape; uniform vec2 uPx, uSize; uniform vec3 uPaper, uInk, uTint, uGlow; uniform float uKind, uSeed; varying vec2 vUv;
float h(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1., 0.)), f.x), mix(h(i + vec2(0., 1.)), h(i + vec2(1.)), f.x), f.y); }
// Ink of one set of lines: thicker where it is darker.
float cut(float phase, float dark, float soft){ float d = abs(fract(phase) - .5) * 2.; return smoothstep(dark + soft, dark - soft, d) * step(.02, dark); }
void main(){
  vec2 px = vUv * uSize, q = vUv - .5; vec4 s = texture2D(tShape, vUv);
  float wob = n2(px * .035 + uSeed) * 1.4, ink = 0., tint = 0., light = 0.; vec3 paper = uPaper;
  if (s.a > .3) {
    vec2 n = s.yz * 2. - 1.; float t = s.x;
    if (s.a > .8) { light = 1.; }
    else {
      ink = max(ink, cut(dot(px, vec2(.115, .175)) + n.x * 1.5 - n.y * 1.1 + wob * .2, clamp((.86 - t) * 1.12, 0., .93), .16));
      ink = max(ink, cut(dot(px, vec2(.2, -.09)) + n.x * 1.2 + wob * .2, clamp((.42 - t) * 1.7, 0., .8), .18));
      tint = .28 + .5 * (1. - t);
    }
  } else {
    float edge = smoothstep(.3, .56, length(q * vec2(.92, 1.)));
    if (uKind < .5) {            // ember: heat rising from below
      float a = atan(q.x, vUv.y + .22), r = length(vec2(q.x, vUv.y + .22));
      float t = .98 - smoothstep(.35, 1.1, r) * .62 - edge * .3 + (n2(vec2(a * 9., r * 5. - uSeed)) - .5) * .3;
      ink = cut(a * 26., clamp((.8 - t) * 1.15, 0., .85), .13); tint = .16 + (1. - t) * .35;
    } else if (uKind < 1.5) {    // root: hills under an open sky
      float a = .3 + n2(vec2(vUv.x * 3.1 + uSeed, 1.)) * .16, b = .17 + n2(vec2(vUv.x * 4.7 + uSeed, 7.)) * .14, y = vUv.y;
      float t = y > a ? .97 - smoothstep(.55, 1.05, y) * .42 + (n2(vec2(vUv.x * 5., y * 13.) + uSeed) - .55) * .25 : y > b ? .72 : .52;
      ink = y > a ? cut(px.y * .17 + wob * .5, clamp((.84 - t) * 1.1, 0., .8), .15) : cut(dot(px, y > b ? vec2(.12, .13) : vec2(-.09, .17)) + wob, clamp(.95 - t, 0., .8), .15);
      ink = max(ink, smoothstep(.006, .003, min(abs(y - a), abs(y - b)))); tint = y > a ? .08 : .34; ink *= 1. - .1 * edge;
    } else {                     // dusk: a moon behind clouds
      vec2 m = vUv - vec2(.76, .76); m.x *= uSize.x / uSize.y; float d = length(m), cloud = n2(vec2(vUv.x * 3. + uSeed, vUv.y * 9.)) * .6 + n2(vec2(vUv.x * 9., vUv.y * 25.) + uSeed) * .4;
      float t = .3 + smoothstep(.62, .14, d) * .5 + (cloud - .5) * .36 - edge * .12;
      if (d < .115) t = cloud > .62 ? .72 : 1.2;
      ink = cut(px.y * .175 + sin(px.x * .02 + uSeed) * .6 + wob * .3, clamp((.96 - t) * 1.05, 0., .88), .15); tint = d < .115 ? 0. : .5;
    }
    // Shadow on the ground around the feet.
    float g = smoothstep(.42, .1, length((vUv - vec2(.52, .135)) * vec2(1., 3.4)));
    ink = max(ink, cut(px.y * .2 + wob * .4, g * .8, .15));
  }
  float a0 = s.a > .3 ? 1. : 0., e = 0.;
  for (int i = 0; i < 8; i++) { float a = float(i) * .7854; vec4 o = texture2D(tShape, vUv + vec2(cos(a), sin(a)) * uPx * 1.7); e = max(e, abs((o.a > .3 ? 1. : 0.) - a0)); if (a0 > .5 && o.a > .3) e = max(e, smoothstep(.5, .85, length(o.yz - s.yz) * 1.25)); }
  // A sliver of bare paper keeps the figure clear of the lines behind it.
  if (a0 < .5) { float near = 0.; for (int i = 0; i < 8; i++) { float a = float(i) * .7854; near = max(near, step(.3, texture2D(tShape, vUv + vec2(cos(a), sin(a)) * uPx * 5.).a)); } ink *= 1. - near * .9; }
  ink = max(ink, e * .95);
  ink *= .86 + .14 * n2(px * .5);
  vec3 c = mix(paper, uTint, tint * .8); c = mix(c, uGlow, light); c = mix(c, uInk, ink);
  gl_FragColor = vec4(c, 1.);
}`

// Without a graphics card the plate has shades instead of lines: every line above costs the processor dearly.
const PLAIN_FRAG = /* glsl */ `
uniform sampler2D tShape; uniform vec3 uPaper, uInk, uTint, uGlow; uniform float uKind; varying vec2 vUv;
void main(){
  vec4 s = texture2D(tShape, vUv); bool on = s.a > .3; float land = uKind < .5 ? .75 : uKind < 1.5 ? step(vUv.y, .3) : .5 + .5 * vUv.y;
  vec3 c = on ? mix(uInk, mix(uPaper, uTint, .35), smoothstep(.1, .9, s.x)) : mix(uPaper, uTint, .25 + .4 * land);
  gl_FragColor = vec4(s.a > .8 ? uGlow : c, 1.);
}`

const rgb = (hex) => { const n = parseInt(hex.slice(1), 16); return new THREE.Vector3((n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255) }

export class Engraver {
  constructor(ctx) {
    this.gl = ctx.renderer.three; this.plain = ctx.renderer.plain
    this.scene = new THREE.Scene()
    this.camera = new THREE.PerspectiveCamera(22, 4 / 3, 0.1, 60)
    this.shape = new THREE.ShaderMaterial({ vertexShader: SHAPE_VERT, fragmentShader: SHAPE_FRAG, vertexColors: true, side: THREE.DoubleSide })
    this.scene.overrideMaterial = this.shape
    this.ink = new THREE.ShaderMaterial({
      // Drawn upside down, because pixels are read from the bottom up.
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.x, -position.y, 0., 1.); }', fragmentShader: this.plain ? PLAIN_FRAG : INK_FRAG, side: THREE.DoubleSide, depthTest: false, depthWrite: false,
      uniforms: { tShape: { value: null }, uPx: { value: new THREE.Vector2() }, uSize: { value: new THREE.Vector2() }, uPaper: { value: rgb('#dccaa2') }, uInk: { value: rgb('#1c130e') }, uTint: { value: rgb('#888888') }, uGlow: { value: rgb('#ffffff') }, uKind: { value: 0 }, uSeed: { value: 0 } },
    })
    this.page = new THREE.Scene(); this.page.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.ink))
    this.flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  }

  /** Points the camera so the figure fills the plate. */
  frame(object, aspect) {
    object.updateMatrixWorld(true)
    const box = new THREE.Box3()
    object.traverse((o) => { if (o.geometry) { o.geometry.computeBoundingBox(); box.union(o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld)) } })
    const mid = box.getCenter(new THREE.Vector3()), dir = new THREE.Vector3(0.1, 0.36, 1).normalize(), p = new THREE.Vector3(), c = this.camera
    c.aspect = aspect; c.updateProjectionMatrix()
    let d = 2
    for (; d < 24; d += 0.12) {
      c.position.copy(mid).addScaledVector(dir, d); c.lookAt(mid); c.updateMatrixWorld()
      let far = 0
      for (let i = 0; i < 8; i++) { p.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).project(c); far = Math.max(far, Math.abs(p.x), Math.abs(p.y)) }
      if (far < 1.3) break
    }
    // A little ground below the feet.
    c.position.y -= 0.02 * d; c.updateMatrixWorld()
  }

  /** Cuts the picture of a card and copies it into a 2D context. */
  draw(card, g, x, y, w, h) {
    const { gl, ink } = this, m = model(card), u = ink.uniforms, k = this.plain ? 1 : 2
    this.rt ??= new THREE.WebGLRenderTarget(w * k, h * k, { samples: 0, type: THREE.UnsignedByteType })
    this.out ??= new THREE.WebGLRenderTarget(w, h, { depthBuffer: false, type: THREE.UnsignedByteType })
    this.rt.setSize(w * k, h * k); this.out.setSize(w, h)
    // Wings are shown from above, everything else from the side.
    m.object.position.set(0, 0, 0); m.object.rotation.set(...(m.show ?? (card.words?.includes('winged') ? [0.62, 0.5, 0.1] : [0, 0.72, 0])))
    this.scene.add(m.object)
    this.frame(m.object, w / h)
    const target = gl.getRenderTarget(), auto = gl.autoClear
    const alpha = gl.getClearAlpha(), clear = gl.getClearColor(new THREE.Color())
    gl.setRenderTarget(this.rt); gl.setClearColor(0x000000, 0); gl.autoClear = true; gl.clear(); gl.render(this.scene, this.camera)
    u.tShape.value = this.rt.texture; u.uPx.value.set(1 / (w * 1), 1 / (h * 1)); u.uSize.value.set(w, h)
    const T = TEMPERS[card.temper]
    u.uTint.value.copy(rgb(T.ink)); u.uGlow.value.copy(rgb('#fff3d4')); u.uKind.value = ['ember', 'root', 'dusk'].indexOf(card.temper); u.uSeed.value = [...card.id].reduce((a, c) => a + c.charCodeAt(0), 0) % 37
    gl.setRenderTarget(this.out); gl.render(this.page, this.flat)
    const dots = g.createImageData(w, h)
    gl.readRenderTargetPixels(this.out, 0, 0, w, h, new Uint8Array(dots.data.buffer)); g.putImageData(dots, x, y)
    gl.setRenderTarget(target); gl.setClearColor(clear, alpha); gl.autoClear = auto
    this.scene.remove(m.object); m.dispose()
  }
}
