import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { checkManifest } from '../games/engine/manifest'
import { LOOKS, manifestSchema } from '../src/lib/types'

// The engine checks manifests by hand to stay small. It must agree with the schema of the server.
const good = JSON.parse(readFileSync('games/templates/fps/manifest.json', 'utf8'))
const agree = (m: unknown) => {
  const server = manifestSchema.safeParse(m)
  let mine: unknown = null
  try { mine = checkManifest(m) } catch { /* refused */ }
  expect(mine !== null, JSON.stringify(m)?.slice(0, 300)).toBe(server.success)
  if (server.success) expect(mine).toEqual(server.data)
}
const VALUES = [undefined, null, 0, 1, -1, NaN, Infinity, 1e12, '', ' ', ' x ', 'x'.repeat(21), 'x'.repeat(200), '#12345', '#a1b2c3', true, [], {}, [1], { a: 1 }]

describe('manifest check of the engine', () => {
  it('accepts every template and cleans it the same way', () => { for (const t of ['fps', 'slasher', 'racer', 'runner']) agree(JSON.parse(readFileSync(`games/templates/${t}/manifest.json`, 'utf8'))) })
  it('agrees with the server on every changed field', () => {
    const walk = (o: Record<string, unknown>, put: (v: Record<string, unknown>) => unknown) => {
      for (const k of Object.keys(o)) {
        // The list of templates is the server's business alone.
        if (o === good && k === 'template') continue
        for (const v of VALUES) agree(put({ ...o, [k]: v }))
        const child = o[k]
        if (child && typeof child === 'object' && !Array.isArray(child)) walk(child as Record<string, unknown>, (c) => put({ ...o, [k]: c }))
      }
    }
    walk(good, (v) => v)
    for (const v of VALUES) agree(v)
    for (const c of [[{ keys: 'W', action: 'Go' }], [{ keys: 'W' }], [{ keys: 'x'.repeat(25), action: '' }], Array(13).fill({ keys: 'a', action: 'b' }), [null]]) agree({ ...good, controls: c })
    for (const look of [...LOOKS, 'photo', 'Soft', ...VALUES]) agree({ ...good, look })
    for (const without of [...VALUES, ['time'], ['weather', 'heal', 'life'], ['snow'], ['time', 'time'], [null], Array(7).fill('time')]) agree({ ...good, without })
    const [first, ...rest] = good.moments
    for (const also of [...VALUES, ['beat a wave'], [' beat a wave '], [''], ['x'.repeat(49)], [1], Array(13).fill('beat a wave')]) agree({ ...good, moments: [{ ...first, also }, ...rest] })
    agree({ ...good, extra: 1, theme: { ...good.theme, extra: 1 } })
  })
  it('gives everyday words to one moment only', () => {
    for (const t of readdirSync('games/templates')) {
      const { moments } = manifestSchema.parse(JSON.parse(readFileSync(`games/templates/${t}/manifest.json`, 'utf8')))
      const said = moments.flatMap((m) => [m.label, ...(m.also ?? [])].map((s) => s.toLowerCase()))
      expect(said.filter((s, i) => said.indexOf(s) !== i), t).toEqual([])
    }
  })
  it('takes a game from before there were looks as soft', () => { const { look: _, ...old } = good; expect(checkManifest(old).look).toBe('soft'); expect(manifestSchema.parse(old).look).toBe('soft') })
  it('names everything that is wrong at once', () => { expect(() => checkManifest({ ...good, title: '', theme: { ...good.theme, sky: 'blue' } })).toThrow(/title: .*; .*|theme\.sky: .*; title: /) })
})
