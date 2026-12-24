import { cpSync, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { expect, test } from 'vitest'
import { ECONOMY, MANIFEST, sandbox } from './builder-helpers'

// Real browser, tiny stand-in engine that draws with the graphics card like the real ones. Games that look fine for a moment
// and are broken all the same: the picture stands still, the page hangs again and again, the memory runs full.

const root = sandbox({ AI_MODE: 'demo' })
mkdirSync(path.join(root, 'public/engine/v1'), { recursive: true })
writeFileSync(path.join(root, 'public/engine/v1/engine.js'), `
const post = (m) => parent.postMessage(m, '*')
export const defineGame = (g) => g
export async function boot(load) {
  const game = (await load()).default, canvas = document.body.appendChild(document.createElement('canvas'))
  canvas.width = innerWidth; canvas.height = innerHeight
  const gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true })
  const make = (type, text) => { const s = gl.createShader(type); gl.shaderSource(s, text); gl.compileShader(s); return s }
  const p = gl.createProgram()
  gl.attachShader(p, make(gl.VERTEX_SHADER, '#version 300 es\\nvoid main() { gl_Position = vec4(gl_VertexID == 1 ? 3 : -1, gl_VertexID == 2 ? 3 : -1, 0, 1); }'))
  gl.attachShader(p, make(gl.FRAGMENT_SHADER, '#version 300 es\\nprecision highp float; uniform float t; out vec4 c; void main() { c = vec4(fract(gl_FragCoord.x / 160.0), fract(gl_FragCoord.y / 90.0), fract(t), 1); }'))
  gl.linkProgram(p); gl.useProgram(p)
  const at = gl.getUniformLocation(p, 't')
  post({ t: 'hello', v: 1 }); post({ t: 'ready', v: 1 }); setTimeout(() => post({ t: 'runStart' }), 100)
  let clock = 0, told = 0, last = performance.now()
  const loop = () => {
    requestAnimationFrame(loop)
    const now = performance.now(), dt = Math.min(0.25, (now - last) / 1000)
    last = now; clock += dt
    game.update?.(clock, gl)
    if (clock - told > 5) { told = clock; post({ t: 'perf', fps: 60, low: 40, drawCalls: 12, triangles: 3400 }) }
    gl.uniform1f(at, clock); gl.drawArrays(gl.TRIANGLES, 0, 3)
  }
  requestAnimationFrame(loop)
}
`)
// The one with the test player lies outside of public/.
cpSync(path.join(root, 'public/engine'), path.join(root, 'engine-test'), { recursive: true })
const { playtest } = await import('../src/lib/server/ai/playtest')
const { build } = await import('../src/lib/server/ai/versions')

const play = async (name: string, fields: string, before = '', seconds = 8) => {
  const src = path.join(root, name), out = `${src}-out`
  mkdirSync(src, { recursive: true })
  writeFileSync(path.join(src, 'manifest.json'), JSON.stringify(MANIFEST))
  writeFileSync(path.join(src, 'main.js'), `import { defineGame } from '@ploot/engine'\n${before}\nexport default defineGame({ ${fields} })`)
  const b = await build(src, out, 'fixture')
  if ('problems' in b) throw new Error(b.problems)
  return (await playtest('fixture', out, { economy: ECONOMY, symbol: 'TEST', seconds })).report
}

test('a good game passes, also one that still loads a lot while it is played', async () => {
  // Garbage all the time, and eight megabytes of pictures a second until there are a hundred and twenty. That is no leak.
  const report = await play('good', `update(t, gl) { for (let i = 0; i < 2000; i++) junk = { i, junk: [i] }; if (t > have.length / 2 && have.length < 30) { have.push(gl.createTexture()); gl.bindTexture(gl.TEXTURE_2D, have.at(-1)); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 1024, 1024) } }`, 'let junk; const have = []', 10)
  expect(report.reasons).toEqual([])
  expect(report).toMatchObject({ ok: true, blank: false, runStarted: true })
  expect(report.memory!.now).toBeGreaterThan(100)
}, 90_000)

test('a picture that is drawn once and never again, although everything else goes on', async () => {
  const [clock, half] = await Promise.all([
    play('noclock', `update(t) { if (t > 0.5) globalThis.requestAnimationFrame = () => 0 }`),
    // The game goes on by itself and only draws no more.
    play('nodraw', `update(t, gl) { if (t > 6) gl.drawArrays = () => {} }`),
  ])
  for (const r of [clock, half]) expect(r.reasons).toContain('The picture stands still. The game has stopped drawing, and players would see the last picture for ever.')
}, 120_000)

test('a loop that ends after a few seconds, again and again', async () => {
  const report = await play('hiccup', `update(t) { if (t > next) { next = t + 1.5; work() } }`, `let next = 1
    function work() { const end = performance.now() + 4000; while (performance.now() < end); }`, 24)
  expect(report.reasons).toHaveLength(1)
  expect(report.reasons[0]).toMatch(/^The game stopped \d+ times in the middle of a run, for up to \d\.\d seconds of work at once\. .* The longest one was in \w+ at test\.js:\d+:\d+\.$/)
}, 120_000)

test('memory that grows without an end: scripts, and pictures on the graphics card', async () => {
  const [script, card] = await Promise.all([
    play('scripts', `update(t) { if (t > next) { next = t + 0.1; bag.push(new Float32Array(5e5).fill(t)) } }`, 'const bag = []; let next = 0', 10),
    play('card', `update(t, gl) { if (t > next) { next = t + 0.25; const x = gl.createTexture(); bag.push(x); gl.bindTexture(gl.TEXTURE_2D, x); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 1024, 1024) } }`, 'const bag = []; let next = 0', 10),
  ])
  for (const r of [script, card]) {
    expect(r.reasons).toEqual([expect.stringMatching(/^The game keeps more and more memory\. .* It was about \d+ MB more every second\.$/)])
    expect(r.memory!.more).toBeGreaterThan(8)
  }
}, 120_000)
