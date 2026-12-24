import * as THREE from 'three'
import { expect, test, vi } from 'vitest'

// The look for computers without a graphics card. The rest of the engine must not notice it: with a card no text changes,
// and a test on a server still finds shaders that are only broken for players who have one.

vi.stubGlobal('location', { search: '?bot=1' })
const { cut, hint, plain, tryShaders, usePlain, useShortBodies } = await import('../games/engine/plain')

/** Takes any text without the word BROKEN. */
interface Part { text: string; ok: boolean }
interface Program { parts: Part[]; ok: boolean }
class Card {
  VERTEX_SHADER = 1; FRAGMENT_SHADER = 2; COMPILE_STATUS = 3; LINK_STATUS = 4; RENDERER = 5
  built: string[] = []
  getExtension() { return null }
  getParameter() { return 'SwiftShader' }
  createShader(): Part { return { text: '', ok: false } }
  createProgram(): Program { return { parts: [], ok: false } }
  shaderSource(s: Part, t: string) { s.text = t }
  getShaderSource(s: Part) { return s.text }
  compileShader(s: Part) { s.ok = !s.text.includes('BROKEN') }
  attachShader(p: Program, s: Part) { p.parts.push(s) }
  linkProgram(p: Program) { p.ok = p.parts.every((s) => s.ok); this.built.push(...p.parts.map((s) => s.text)) }
  getProgramParameter(p: Program, _: number) { return p.ok }
  getProgramInfoLog() { return '' }
  getShaderParameter(s: Part) { return s.ok }
  getShaderInfoLog(s: Part) { return `ERROR: 0:${s.text.split('\n').findIndex((l) => l.includes('BROKEN')) + 1}: 'BROKEN' : undeclared identifier\n` }
  deleteShader() {}
  deleteProgram() {}
}
const three = (card: Card) => ({ getContext: () => card, shadowMap: { autoUpdate: true }, compile() {} }) as unknown as THREE.WebGLRenderer
/** What three.js does with the two texts of a material. */
function build(card: Card, vertex: string, fragment: string) {
  const p = card.createProgram()
  for (const t of [vertex, fragment]) { const s = card.createShader(); card.shaderSource(s, t); card.compileShader(s); card.attachShader(p, s) }
  card.linkProgram(p)
  return { ok: card.getProgramParameter(p, card.LINK_STATUS), texts: p.parts.map((s) => s.text) }
}
const before = { ...THREE.ShaderChunk }

test('with a graphics card nothing is marked and no shader part of three.js changes', () => {
  expect(plain.on).toBe(false)
  expect(cut('full;', 'short;')).toBe('full;')
  expect(hint('diffuseColor.rgb *= .5;').trim().split('\n').every((l) => l.startsWith('//'))).toBe(true)
  expect({ ...THREE.ShaderChunk }).toEqual(before)
})

test('without one the short text is built, and the full one only when the short one does not fit', async () => {
  const card = new Card()
  expect(usePlain(three(card))).toBe(true)
  expect(plain.on).toBe(true)
  const text = `void main() {\n${cut(`float full = 1.;\n${cut('float inner = 1.;', 'float inside = 2.;')}`, 'float brief = 1.;')}}`
  const good = build(card, 'vertex', text)
  expect(good.ok).toBe(true)
  expect(good.texts[1]).toContain('float brief')
  expect(good.texts[1]).not.toMatch(/full|inner|inside|\/\//)
  // A game's own lines can need something that was cut.
  const own = build(card, 'vertex', cut('float rich = 1.;', 'float BROKEN = 1.;'))
  expect(own).toMatchObject({ ok: true, texts: ['vertex', expect.stringContaining('rich')] })
  expect(plain.whole).toBe(1)
  expect(await tryShaders(three(card), new THREE.Scene(), new THREE.Camera())).toEqual({ tried: 2, broken: [], whole: 1 })
})

test('a shader that is only broken in full is found at the end of a test, with its line', async () => {
  const card = new Card()
  usePlain(three(card))
  useShortBodies()
  const head = '#define SHADER_TYPE MeshStandardMaterial\nlayout(location = 0) out highp vec4 pc_fragColor;\n'
  // The rich materials of the realistic look get a short body. It leaves out what the game wrote into the long one.
  const drawn = build(card, 'vertex', `${head}void main() {\nreflectedLight.BROKEN += 1.;\n}`)
  expect(drawn.ok).toBe(true)
  expect(drawn.texts[1]).not.toContain('BROKEN')
  const { broken } = await tryShaders(three(card), new THREE.Scene(), new THREE.Camera())
  expect(broken).toEqual([expect.stringMatching(/'BROKEN' : undeclared identifier In this line: reflectedLight\.BROKEN \+= 1\.;$/)])
})
