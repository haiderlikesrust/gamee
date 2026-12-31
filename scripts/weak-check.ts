import { execFileSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { BRIDGE_VERSION, parseGameMessage, type HostToGame } from '../src/lib/bridge'
import { bundle, formatViolations, writeBundle } from '../src/lib/server/ai/policy'
import { onStage, sleep } from '../src/lib/server/ai/stage'
import { copySource } from '../src/lib/server/ai/versions'
import { standIn } from '../src/lib/server/signs'

// How a game would run on a weak computer. The processor is slowed down by the browser, and the work of the
// graphics card is measured on this one for every step of quality and then worked out for weaker cards.
//
//   npx tsx scripts/weak-check.ts fps boatrace      these games, one after the other
//   options: slow=4   how many times slower the processor is      size=1920x1080      shots=<folder>      draws=14 lists the dearest draws
//            start=0,0.7 loads the game with this quality and sharpness

const args = process.argv.slice(2), opt = (k: string, d: string) => args.find((a) => a.startsWith(k + '='))?.slice(k.length + 1) ?? d
const slow = Number(opt('slow', '4')), [W, H] = opt('size', '1920x1080').split('x').map(Number) as [number, number], shots = opt('shots', ''), first = opt('start', ''), start = first && { quality: Number(first[0]), scale: Number(first.slice(2)) }
process.env.DATA_DIR ??= mkdtempSync(path.join(tmpdir(), 'weak-'))

/** Times every single thing the card draws, so nothing waits in between. where: the size it is drawn into. */
const EACH = `(() => { if (window.parent === window) return
  const m = (window.__e = { on: true, by: {}, lost: 0 }); let gl = null, ext = null, open = [], size = 'screen', prog = null; const P = WebGL2RenderingContext.prototype, names = new WeakMap(); let count = 0
  const get = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (k, o) { const c = get.call(this, k, o); if (k === 'webgl2' && c && !gl) { gl = c; ext = c.getExtension('EXT_disjoint_timer_query_webgl2') } return c }
  const src = P.shaderSource, link = P.attachShader, use = P.useProgram, texts = new WeakMap()
  P.shaderSource = function (x, t) { texts.set(x, t); return src.call(this, x, t) }
  P.attachShader = function (p, x) { const t = texts.get(x) || ''; if (this.getShaderParameter(x, this.SHADER_TYPE) === this.FRAGMENT_SHADER) { const n = /SHADER_NAME (\\S+)/.exec(t), u = [...t.matchAll(/uniform \\w+ (\\w+)/g)].map((q) => q[1]).filter((q) => !/^(viewMatrix|cameraPosition|isOrtho|toneMapping|diffuse|opacity|emissive)/.test(q)).slice(-3); names.set(p, (n ? n[1] : '?') + '#' + (++count) + '(' + u.join(',') + ')') } return link.call(this, p, x) }
  P.useProgram = function (p) { prog = p; return use.call(this, p) }
  const sweep = (all) => { while (open.length && (all || open.length > 3000 || gl.getQueryParameter(open[0].q, gl.QUERY_RESULT_AVAILABLE))) { const r = open.shift(), v = gl.getQueryParameter(r.q, gl.QUERY_RESULT) / 1e6; gl.deleteQuery(r.q); const k = r.k, b = (m.by[k] ??= { ms: 0, n: 0, v: 0 }); b.ms += v; b.n++; b.v += r.v } }
  m.sweep = () => { sweep(false); return open.length }
  for (const f of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'generateMipmap']) { const old = P[f]; P[f] = function (...a) { if (!m.on || this !== gl || !ext) return old.apply(this, a)
    const q = gl.createQuery(), vp = gl.getParameter(gl.VIEWPORT); gl.beginQuery(ext.TIME_ELAPSED_EXT, q); old.apply(this, a); gl.endQuery(ext.TIME_ELAPSED_EXT)
    open.push({ q, k: (f === 'generateMipmap' ? 'mipmaps' : vp[2] + 'x' + vp[3] + ' ' + (names.get(prog) || '?')), v: f === 'drawElements' ? a[1] : f === 'drawArrays' ? a[2] : f === 'drawElementsInstanced' ? a[1] * a[4] : f === 'drawArraysInstanced' ? a[2] * a[3] : 0 }); if (open.length % 64 === 0) sweep(false) } }
})()`

/** Times every picture: the card by its own timer. */
const METER = `(() => { if (window.parent === window) return
  const real = requestAnimationFrame.bind(window), m = (window.__m = { on: false, gpu: [], n: 0 }); let gl = null, ext = null, open = [], due = [], asked = false
  const get = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (k, o) { const c = get.call(this, k, o); if (k === 'webgl2' && c && !gl) { gl = c; ext = c.getExtension('EXT_disjoint_timer_query_webgl2') } return c }
  const beat = (t) => { asked = false; const l = due; due = []; const on = m.on && ext, q = on ? gl.createQuery() : null; if (q) gl.beginQuery(ext.TIME_ELAPSED_EXT, q)
    for (const [, f] of l) f(t)
    if (q) { gl.endQuery(ext.TIME_ELAPSED_EXT); open.push(q) } if (m.on) { m.n++ }
    while (open.length && gl.getQueryParameter(open[0], gl.QUERY_RESULT_AVAILABLE)) { const r = open.shift(); if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) m.gpu.push(gl.getQueryParameter(r, gl.QUERY_RESULT) / 1e6); gl.deleteQuery(r) } }
  let id = 1; window.requestAnimationFrame = (f) => { due.push([++id, f]); if (!asked) { asked = true; real(beat) } return id }; window.cancelAnimationFrame = (n) => { due = due.filter((x) => x[0] !== n) } })()`

const mid = (l: number[], p = 0.5) => { const s = [...l].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * p))]! : NaN }
const clock = () => { try { return Number(execFileSync('nvidia-smi', ['--query-gpu=clocks.gr', '--format=csv,noheader,nounits'], { encoding: 'utf8' }).trim()) } catch { return NaN } }
const STEPS = [[2, 1], [1, 1], [0, 1], [0, 0.5]] as const

for (const id of args.filter((a) => !a.includes('='))) {
  const dir = mkdtempSync(path.join(tmpdir(), 'weakg-')); copySource(path.resolve('games/templates/' + id), dir)
  const code = await bundle(dir); if ('errors' in code) throw new Error(formatViolations(code.errors)); writeBundle(dir, code)
  const tier = { id: 'everyone', name: 'Everyone', minHold: 0, perks: { scoreMultiplier: 1, extraLives: 0, discount: 0, unlocks: [], items: [] } }
  await onStage(id, dir, { viewport: { width: W, height: H }, deviceScaleFactor: 1 }, undefined, async ({ context, url }) => {
    await context.addInitScript(opt('draws', '') ? EACH : METER); const page = await context.newPage(), errs: string[] = []; page.on('pageerror', (e) => errs.push(String(e).slice(0, 200)))
    // The game may live in a process of its own, which has to be slowed down too.
    const cdp = [await context.newCDPSession(page)], rate = async (r: number) => { const f = page.frames().find((x) => x !== page.mainFrame()); if (f && cdp.length < 2) { const s = await context.newCDPSession(f).catch(() => null); if (s) { cdp.push(s) } } await Promise.all(cdp.map((s) => s.send('Emulation.setCPUThrottlingRate', { rate: r }).catch(() => {}))) }
    const post = (m: unknown) => page.evaluate((x) => (window as never as { send(m: unknown): void }).send(x), m), heard = async () => (JSON.parse(await page.evaluate(() => (window as never as { take(): string }).take())) as unknown[]).map(parseGameMessage)
    await rate(slow); const t0 = Date.now(); await page.goto(url('bot'), { waitUntil: 'commit' })
    for (let ready = false; !ready; await sleep(50)) { if (Date.now() - t0 > 170_000) { console.log(id, 'never ready', errs); return } for (const m of await heard()) { if (m?.t === 'hello') await post({ t: 'setup', dials: {}, look: {}, minutes: 0, signs: await standIn(), ...(start && { picture: { real: start, light: start } }) }); if (m?.t === 'ready') ready = true } }
    const load = (Date.now() - t0) / 1000, frame = page.frames().find((f) => f !== page.mainFrame())!
    await rate(1); await post({ t: 'init', v: BRIDGE_VERSION, symbol: 'TEST', player: { balance: 0, tier, groups: [], badges: [], inventory: {} }, items: [], tiers: [tier], muted: true, practice: true, spots: [], rules: [] } satisfies Record<string, unknown> as unknown as HostToGame)
    if (opt('draws', '')) {
      const tell = async (what: string, per: number) => { for (let i = 0; i < 40 && await frame.evaluate('window.__e.sweep()') as number > 0; i++) await sleep(100); const by = await frame.evaluate('window.__e.by') as Record<string, { ms: number; n: number; v: number }>, list = Object.entries(by).sort((a, b) => b[1].ms - a[1].ms); console.log(`${id} ${what}: card ${(list.reduce((t, x) => t + x[1].ms, 0) / per).toFixed(2)} ms at ${clock()} MHz, ${(list.reduce((t, x) => t + x[1].v, 0) / per / 1e6).toFixed(2)}M corners\n` + list.slice(0, Number(opt('draws', '14'))).map(([k, x]) => `   ${(x.ms / per).toFixed(3)} ms  ${(x.n / per).toFixed(1)}x  ${(x.v / per / 1000).toFixed(0)}k  ${k}`).join('\n')) }
      await frame.evaluate('window.__e.on = false'); await tell(`loading, ready after ${load.toFixed(1)} s`, 1); await sleep(4000)
      for (const [q, s] of STEPS.slice(0, 3)) { await frame.evaluate(`window.plootPicture(${q}, ${s})`); await sleep(700); const n = 40; await frame.evaluate(`new Promise((ok) => { const e = window.__e; e.by = {}; e.on = true; let i = 0; const f = () => { if (i++ < ${n}) requestAnimationFrame(f); else { e.on = false; ok(0) } }; requestAnimationFrame(f) })`); await tell(`step ${q}`, n) }
      return
    }
    await sleep(5000)
    const got = STEPS.map(() => ({ busy: [] as number[], gpu: [] as number[], big: [] as number[], huge: [] as number[], calls: 0, tris: 0, hz: [] as number[] })), prof = cdp.at(-1)!
    await prof.send('Profiler.enable'); await prof.send('Profiler.setSamplingInterval', { interval: 500 })
    // Round after round, so every step sees the same kind of scenes. Half of what the timer of the card shows is waiting for the processor. In 4K and 8K it waits for nothing: the difference is the price of the pixels alone.
    for (const big of [0, 0, 2, 4]) { if (big) { await page.setViewportSize({ width: W * big, height: H * big }); await sleep(600) }
      for (const [i, [q, s]] of STEPS.entries()) {
        const g = got[i]!; await frame.evaluate(`window.plootPicture(${q}, ${s})`); await sleep(600)
        await frame.evaluate('Object.assign(window.__m, { on: true, gpu: [], n: 0 })'); if (!big) await prof.send('Profiler.start'); await sleep(900)
        const idle = big ? null : (await prof.send('Profiler.stop')).profile, m = await frame.evaluate('window.__m.on = false, window.__m') as { gpu: number[]; n: number }
        if (idle) { const none = new Set(idle.nodes.filter((n) => n.callFrame.functionName === '(idle)').map((n) => n.id)); g.busy.push(idle.samples!.reduce((t, k, j) => t + (none.has(k) ? 0 : idle.timeDeltas![j]!), 0) / 1000 / Math.max(1, m.n)); g.gpu.push(...m.gpu) } else { (big === 2 ? g.big : g.huge).push(...m.gpu); if (big === 4) g.hz.push(clock()) }
        const c = await frame.evaluate(`window.plootPicture(${q}, ${s})`) as { calls: number; triangles: number }; g.calls = Math.max(g.calls, c.calls); g.tris = Math.max(g.tris, c.triangles)
        if (shots && big === 0 && g.busy.length === 2) { await sleep(300); await page.screenshot({ path: `${shots}/${id}-q${q}-${s}.jpg`, type: 'jpeg', quality: 88 }) }
      } }
    console.log(`${id}: ready in ${load.toFixed(1)} s with a processor ${slow} times slower`)
    for (const [i, [q, s]] of STEPS.entries()) { const g = got[i]!, pixels = (mid(g.huge) - mid(g.big)) / 12 * mid(g.hz) / 2700; console.log(`  step ${q} at ${s}: processor ${mid(g.busy).toFixed(1)} ms, slowed ${(mid(g.busy) * slow).toFixed(0)} | card ${mid(g.gpu).toFixed(1)}, 4K ${mid(g.big).toFixed(1)}, 8K ${mid(g.huge).toFixed(1)} ms at ${mid(g.hz)} MHz: pixels ${pixels.toFixed(3)} ms, about ${(pixels * 50).toFixed(0)} on an Iris Xe and ${(pixels * 150).toFixed(0)} on a UHD 620 | ${g.calls} calls, ${Math.round(g.tris / 1000)}k triangles`) }
    if (opt('profile', '')) for (const q of [2, 0]) { await frame.evaluate(`window.plootPicture(${q}, 1)`); await sleep(800); const s = cdp.at(-1)!; await s.send('Profiler.enable'); await s.send('Profiler.setSamplingInterval', { interval: 200 }); await s.send('Profiler.start'); await sleep(3000); const { profile: p } = await s.send('Profiler.stop'), by = new Map(p.nodes.map((n) => [n.id, n])), self = new Map<string, number>(); p.samples!.forEach((k, i) => { const n = by.get(k)!.callFrame, w = `${n.functionName || '(nameless)'}:${n.lineNumber}:${n.columnNumber}`; self.set(w, (self.get(w) ?? 0) + p.timeDeltas![i]! / 1000) }); console.log(`  step ${q}, ms of 3000:`, [...self].sort((a, b) => b[1] - a[1]).slice(0, 22).map(([k, v]) => `${k} ${v.toFixed(0)}`).join(', ')) }
    if (errs.length) console.log('  errors', [...new Set(errs)].slice(0, 4))
  }, { own: true })
}
process.exit(0)
