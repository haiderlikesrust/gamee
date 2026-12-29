import { FIT } from '../../src/lib/match-parts'
import type { Manifest } from '../../src/lib/types'

// The rules of manifestSchema in src/lib/types.ts without its library, which
// would be a sixth of the download. The server has checked the file by then: this
// is for games opened from a folder. tests/engine-manifest.test.ts keeps both alike.

type Bag = Record<string, unknown>
const HEX = /^#[0-9a-fA-F]{6}$/
const COLORS = ['primary', 'secondary', 'accent', 'sky', 'ground', 'fog'] as const
const ID = /^[a-z0-9][a-z0-9-]{0,31}$/, MOMENT = /^[a-z0-9][a-z0-9-]{0,39}$/, DIAL = /^[A-Za-z][A-Za-z0-9]{0,39}$/
const LOOKS = ['soft', 'real', 'blocky'], TIMES = ['dawn', 'day', 'dusk', 'night'], WEATHERS = ['clear', 'fog', 'rain', 'snow', 'embers'], PLACES = ['menu', 'shop', 'world', 'moment'], WITHOUT = ['time', 'weather', 'life', 'heal', 'damage', 'speed']
const GOALS = ['last', 'most', 'first', 'hold', 'carry', 'plant', 'finish', 'waves', 'reach', 'boss', 'game', 'own'], BEATEN = ['out', 'back', 'side'], ABLE = ['help', 'rounds', 'ring', 'uneven', 'roles', 'bots', 'climb', 'find', 'turns', 'relay', 'all', 'goals'], GOAL = /^[a-z0-9][a-z0-9-]{0,23}$/
const WAYS = ['team', 'versus'], KINDS = ['race', 'fight', 'last', 'turns']

/** Returns a clean manifest or throws one error that lists everything wrong with it. */
export function checkManifest(input: unknown): Manifest {
  const wrong: string[] = []
  const bag = (v: unknown, at: string): Bag => { if (v && typeof v === 'object' && !Array.isArray(v)) return v as Bag; wrong.push(`${at}: must be an object`); return {} }
  const text = (v: unknown, at: string, max: number, min = 0) => { if (typeof v !== 'string' || v.length > max || v.length < min) wrong.push(`${at}: must be a text of ${min ? `${min} to ` : 'at most '}${max} characters`); return v as string }
  const trimmed = (v: unknown) => (typeof v === 'string' ? v.trim() : v)
  const amount = (v: unknown, at: string, max: number) => { if (typeof v !== 'number' || !(v > 0 && v <= max)) wrong.push(`${at}: must be a number above 0 and at most ${max}`); return v as number }
  const key = (v: unknown, at: string, shape: RegExp) => { if (typeof v !== 'string' || !shape.test(v)) wrong.push(`${at}: is not a valid name`); return v as string }
  const real = (v: unknown, at: string, above = -Infinity) => { if (typeof v !== 'number' || !Number.isFinite(v) || v <= above) wrong.push(`${at}: must be a number${above === 0 ? ' above 0' : ''}`); return v as number }
  const whole = (v: unknown, at: string, min: number, max: number) => { if (!Number.isInteger(v) || (v as number) < min || (v as number) > max) wrong.push(`${at}: must be a whole number from ${min} to ${max}`); return v as number }
  /** Lists that older games do not have. */
  const rows = (name: string, max: number): Bag[] => { const v = m[name]; if (v === undefined) return []; if (!Array.isArray(v) || v.length > max) { wrong.push(`${name}: must be a list of at most ${max}`); return [] } return v.map((x, i) => bag(x, `${name}.${i}`)) }
  const words = (name: string, of: string[], from: Bag = m) => { const v = from[name.split('.').at(-1)!]; if (v === undefined) return []; if (!Array.isArray(v) || v.length > of.length) { wrong.push(`${name}: must be a list of at most ${of.length}`); return [] } return v.map((x, i) => one(x, `${name}.${i}`, of)) }
  /** `match`: what the game can do in the formats of its creator. */
  const formats = () => {
    if (m.match === undefined) return {}
    const f = bag(m.match, 'match'), goals = Array.isArray(f.goals) && f.goals.length > 0 && f.goals.length <= 20 ? f.goals : (wrong.push('match.goals: must be a list of 1 to 20'), [])
    return { match: { most: whole(f.most, 'match.most', 2, FIT.people), side: whole(f.side, 'match.side', 1, FIT.side), ...(f.together === undefined ? {} : { together: whole(f.together, 'match.together', 1, FIT.people) }), goals: goals.map((x, i) => {
      const g = bag(x, `match.goals.${i}`), is = one(g.is, `match.goals.${i}.is`, GOALS)
      if ((is === 'own') !== (g.id !== undefined)) wrong.push('match: a goal of its own needs a name, and only that one')
      return { is, ...(g.id === undefined ? {} : { id: key(g.id, `match.goals.${i}.id`, GOAL) }) }
    }), beaten: words('match.beaten', BEATEN, f), has: words('match.has', ABLE, f), ...(f.variants === undefined ? {} : { variants: variants(f.variants) }), ...(f.load === undefined ? {} : { load: whole(f.load, 'match.load', 20, 60) }), ...(f.least === undefined ? {} : { least: least(f.least) }) } }
  }
  const least = (v: unknown) => { const l = bag(v, 'match.least'); return { seconds: whole(l.seconds, 'match.least.seconds', 1, 3600), ...(l.per === undefined ? {} : { per: key(l.per, 'match.least.per', DIAL) }) } }
  const variants = (v: unknown) => {
    if (!Array.isArray(v) || !v.length || v.length > FIT.formats) { wrong.push(`match.variants: must be a list of 1 to ${FIT.formats}`); return [] }
    const all = v.map((x, i) => { const at = `match.variants.${i}`, k = bag(x, at); return { id: key(k.id, `${at}.id`, GOAL), name: text(trimmed(k.name), `${at}.name`, 16, 1) } })
    if (new Set(all.map((k) => k.id)).size !== all.length) wrong.push('match.variants: lists the same one twice')
    return all
  }
  const one = (v: unknown, at: string, of: string[]) => { if (!of.includes(v as string)) wrong.push(`${at}: must be one of ${of.join(', ')}`); return v as string }

  /** Other ways to say a moment. */
  const phrases = (v: unknown, at: string) => { if (!Array.isArray(v) || v.length > 12) { wrong.push(`${at}: must be a list of at most 12`); return [] } return v.map((x, i) => text(trimmed(x), `${at}.${i}`, 48, 1)) }

  const m = bag(input, 'file'), scoring = bag(m.scoring, 'scoring'), theme = bag(m.theme, 'theme'), params = bag(m.params, 'params')
  if (m.engine !== 1) wrong.push('engine: must be 1')
  if (typeof m.template !== 'string') wrong.push('template: must be a text')
  if (!Array.isArray(m.controls) || m.controls.length > 12) wrong.push('controls: must be a list of at most 12')
  for (const [k, v] of Object.entries(params)) if (!['string', 'boolean'].includes(typeof v) && !Number.isFinite(v)) wrong.push(`params.${k}: must be a number, a text or true or false`)
  for (const k of COLORS) if (typeof theme[k] !== 'string' || !HEX.test(theme[k])) wrong.push(`theme.${k}: must be a colour like "#5fb4ea"`)
  const clean = {
    engine: 1, template: m.template, look: m.look === undefined ? 'soft' : one(m.look, 'look', LOOKS), title: text(trimmed(m.title), 'title', 48, 1), tagline: text(trimmed(m.tagline), 'tagline', 120),
    controls: (Array.isArray(m.controls) ? m.controls : []).map((v, i) => { const c = bag(v, `controls.${i}`); return { keys: text(c.keys, `controls.${i}.keys`, 24), action: text(c.action, `controls.${i}.action`, 40) } }),
    scoring: { label: text(scoring.label, 'scoring.label', 20), maxPerSecond: amount(scoring.maxPerSecond, 'scoring.maxPerSecond', 100_000), maxPerRun: amount(scoring.maxPerRun, 'scoring.maxPerRun', 1e9) },
    theme: { ...Object.fromEntries(COLORS.map((k) => [k, theme[k]])), time: one(theme.time, 'theme.time', TIMES), weather: one(theme.weather, 'theme.weather', WEATHERS) },
    params: { ...params },
    dials: rows('dials', 16).map((d, i) => { const at = `dials.${i}`; return { key: key(d.key, `${at}.key`, DIAL), label: text(trimmed(d.label), `${at}.label`, 32, 1), hint: d.hint === undefined ? '' : text(trimmed(d.hint), `${at}.hint`, 80), min: real(d.min, `${at}.min`), max: real(d.max, `${at}.max`), step: real(d.step, `${at}.step`, 0) } }),
    moments: rows('moments', 24).map((o, i) => ({ key: key(o.key, `moments.${i}.key`, MOMENT), label: text(trimmed(o.label), `moments.${i}.label`, 48, 1), ...(o.also === undefined ? {} : { also: phrases(o.also, `moments.${i}.also`) }), ...(o.place === undefined ? {} : { place: whole(o.place, `moments.${i}.place`, 1, 3) }) })),
    packs: rows('packs', 4).map((p, i) => { const at = `packs.${i}`; return { id: key(p.id, `${at}.id`, ID), place: one(p.place, `${at}.place`, PLACES), title: text(trimmed(p.title), `${at}.title`, 24, 1), line: text(trimmed(p.line), `${at}.line`, 80) } }),
    without: words('without', WITHOUT),
    rooms: rows('rooms', 5).map((r, i) => { const at = `rooms.${i}`; if (r.bots !== undefined && typeof r.bots !== 'boolean') wrong.push(`${at}.bots: must be true or false`); return {
      way: one(r.way, `${at}.way`, WAYS), ...(r.as === undefined ? {} : { as: one(r.as, `${at}.as`, KINDS) }), ...(r.side === undefined ? {} : { side: whole(r.side, `${at}.side`, 2, 4) }),
      most: whole(r.most, `${at}.most`, 2, 8), line: text(trimmed(r.line), `${at}.line`, 60, 1), bots: r.bots ?? false } }),
    ...formats(),
  }
  const ways = clean.rooms
  if (new Set(ways.map((r) => `${r.way} ${r.way === 'versus' ? r.as ?? 'race' : ''}`)).size !== ways.length) wrong.push('rooms: lists the same way twice')
  if (ways.some((r) => r.side !== undefined && (r.as !== 'last' || r.most < r.side * 2))) wrong.push('rooms: "side" is only for "last", with room for two sides')
  if (ways.some((r) => r.way !== 'versus' && r.as !== undefined)) wrong.push('rooms: "as" is only for the way "versus"')
  if (ways.some((r) => r.as === 'turns' && r.most !== 2)) wrong.push('rooms: a game with turns is for exactly 2 people')
  if (wrong.length) throw new Error(`manifest.json is not valid: ${wrong.join('; ')}`)
  return clean as unknown as Manifest
}
