import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { checkManifest } from '../games/engine/manifest'
import { ABLE, FIT, GOALS } from '../src/lib/match-parts'
import { ROOM_KINDS, ROOM_WAYS, WAY_MOST } from '../src/lib/rooms'
import { LOOKS, manifestSchema, MOST_DIALS, MOST_MOMENTS } from '../src/lib/types'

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
  it('accepts four templates and cleans them the same way', () => { for (const t of ['fps', 'slasher', 'racer', 'runner']) agree(JSON.parse(readFileSync(`games/templates/${t}/manifest.json`, 'utf8'))) })
  it('accepts every template', () => { for (const t of readdirSync('games/templates')) if (existsSync(`games/templates/${t}/manifest.json`)) expect(() => checkManifest(JSON.parse(readFileSync(`games/templates/${t}/manifest.json`, 'utf8'))), t).not.toThrow() })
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
  it('agrees on which places a moment can mean', () => {
    const many = (n: number) => ({ ...good, moments: Array.from({ length: n }, (_, i) => ({ key: `m${i}`, label: `thing ${i}` })) }); agree(many(MOST_MOMENTS)); agree(many(MOST_MOMENTS + 1)); expect(checkManifest(many(MOST_MOMENTS)).moments).toHaveLength(MOST_MOMENTS)
    const turned = (n: number) => ({ ...good, params: Object.fromEntries(Array.from({ length: n }, (_, i) => [`p${i}`, 1])), dials: Array.from({ length: n }, (_, i) => ({ key: `p${i}`, label: `Dial ${i}`, min: 0, max: 2, step: 1 })) }); agree(turned(MOST_DIALS)); agree(turned(MOST_DIALS + 1)); expect(checkManifest(turned(MOST_DIALS)).dials).toHaveLength(MOST_DIALS)
    for (const place of [...VALUES, 2, 3, 4, 1.5]) agree({ ...good, moments: [{ key: 'won', label: 'You win', place }] })
    expect(checkManifest({ ...good, moments: [{ key: 'won', label: 'You win' }] }).moments[0]).not.toHaveProperty('place')
  })
  it('agrees on every way to play together', () => {
    const base = { way: 'versus', as: 'last', most: 8, line: 'Up to {n} people. The last one standing wins.', bots: true }
    const rooms = (...r: unknown[]) => agree({ ...good, rooms: r })
    for (const v of VALUES) { agree({ ...good, rooms: v }); for (const k of ['way', 'as', 'side', 'most', 'line', 'bots']) { rooms({ ...base, [k]: v }); rooms({ way: 'team', most: 4, line: 'Together', [k]: v }) } }
    let fits = 0
    for (const way of [...ROOM_WAYS, 'alone']) for (const as of [undefined, ...ROOM_KINDS, 'duel']) for (const side of [undefined, 1, 2, 3, 4, 5]) for (const most of [1, 2, 3, 4, 6, WAY_MOST, WAY_MOST + 1, 2.5]) {
      const r = { way, as, side, most, line: `${way} ${as}` }
      rooms(r)
      if (manifestSchema.safeParse({ ...good, rooms: [r] }).success) fits++
    }
    // 2 to 8 people: a team, a race (said or not), a fight and "last" have five sizes here, turns one, and "last" has its sides on top.
    expect(fits).toBe(5 + 4 * 5 + 1 + 3 + 2 + 1)
    rooms({ ...base, as: undefined }, { ...base, as: 'race' }); rooms({ ...base, as: 'fight' }, { ...base, as: 'race' }, base); rooms(base, base); rooms(base, { ...base, side: 2 })
    rooms({ way: 'team', most: 4, line: 'a' }, { way: 'team', most: 2, line: 'b' }); rooms(...Array(6).fill(base)); rooms({ ...base, extra: 1 }); rooms({ ...base, line: ' x '.repeat(20) }); rooms({ ...base, line: 'x'.repeat(61) })
    const { rooms: _, ...before } = good
    expect(checkManifest(before).rooms).toEqual([])
    expect(() => checkManifest({ ...good, rooms: [{ way: 'team', as: 'race', most: 9, line: '' }] })).toThrow(/rooms\.0\.most.*rooms\.0\.line.*only for the way "versus"/)
  })
  it('agrees on what a game can do in the formats of its creator', () => {
    const base = { most: 8, side: 4, goals: [{ is: 'last' }, { is: 'own', id: 'king-of-cows' }], beaten: ['out', 'back'], has: ['help', 'ring'] }, match = (m: unknown) => agree({ ...good, match: m })
    match(base); expect(manifestSchema.safeParse({ ...good, match: base }).success).toBe(true); expect(checkManifest((({ match: _, ...old }) => old)(good))).not.toHaveProperty('match')
    for (const v of VALUES) { match(v); for (const k of Object.keys(base)) match({ ...base, [k]: v }); match({ ...base, goals: [{ is: 'last', id: v }] }); match({ ...base, goals: [{ is: 'own', id: v }] }); match({ ...base, goals: [v] }); match({ ...base, has: [v] }) }
    for (const most of [2, FIT.people, FIT.people + 1]) for (const side of [1, FIT.side, FIT.side + 1]) match({ ...base, most, side })
    match({ ...base, goals: GOALS.map((is) => ({ is })) }); match({ ...base, goals: GOALS.filter((g) => g !== 'own').map((is) => ({ is })) }); match({ ...base, goals: Array(21).fill({ is: 'last' }) }); match({ ...base, has: [...ABLE] }); match({ ...base, has: [...ABLE, 'ring'] }); match({ ...base, beaten: ['out', 'back', 'side', 'out'] }); match({ ...base, extra: 1 })
    // Kinds of match on one map, and seconds to load.
    const car = { id: 'car', name: 'Car' }, boat = { id: 'boat', name: 'Boat' }; expect(manifestSchema.safeParse({ ...good, match: { ...base, variants: [car, boat], load: 45 } }).success).toBe(true)
    match({ ...base, variants: [car, boat] }); match({ ...base, variants: [car, car] }); match({ ...base, variants: [] }); match({ ...base, variants: Array.from({ length: FIT.formats + 1 }, (_, i) => ({ id: `k${i}`, name: 'x' })) }); match({ ...base, variants: [{ ...car, extra: 1 }] })
    for (const v of VALUES) { match({ ...base, variants: v }); match({ ...base, variants: [v] }); match({ ...base, variants: [{ ...car, id: v }] }); match({ ...base, variants: [{ ...car, name: v }] }); match({ ...base, load: v }) }
    for (const load of [19, 20, 45, 45.5, 60, 61]) match({ ...base, load })
  })
  it('takes a game from before there were looks as soft', () => { const { look: _, ...old } = good; expect(checkManifest(old).look).toBe('soft'); expect(manifestSchema.parse(old).look).toBe('soft') })
  it('names everything that is wrong at once', () => { expect(() => checkManifest({ ...good, title: '', theme: { ...good.theme, sky: 'blue' } })).toThrow(/title: .*; .*|theme\.sky: .*; title: /) })
})
