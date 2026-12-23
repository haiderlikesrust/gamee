import type { Manifest } from '../../src/lib/types'

// The rules of manifestSchema in src/lib/types.ts without its library, which
// would be a sixth of the download. The server has checked the file by then: this
// is for games opened from a folder. tests/engine-manifest.test.ts keeps both alike.

type Bag = Record<string, unknown>
const HEX = /^#[0-9a-fA-F]{6}$/
const COLORS = ['primary', 'secondary', 'accent', 'sky', 'ground', 'fog'] as const
const TIMES = ['dawn', 'day', 'dusk', 'night'], WEATHERS = ['clear', 'fog', 'rain', 'snow', 'embers']

/** Returns a clean manifest or throws one error that lists everything wrong with it. */
export function checkManifest(input: unknown): Manifest {
  const wrong: string[] = []
  const bag = (v: unknown, at: string): Bag => { if (v && typeof v === 'object' && !Array.isArray(v)) return v as Bag; wrong.push(`${at}: must be an object`); return {} }
  const text = (v: unknown, at: string, max: number, min = 0) => { if (typeof v !== 'string' || v.length > max || v.length < min) wrong.push(`${at}: must be a text of ${min ? `${min} to ` : 'at most '}${max} characters`); return v as string }
  const trimmed = (v: unknown) => (typeof v === 'string' ? v.trim() : v)
  const amount = (v: unknown, at: string, max: number) => { if (typeof v !== 'number' || !(v > 0 && v <= max)) wrong.push(`${at}: must be a number above 0 and at most ${max}`); return v as number }
  const one = (v: unknown, at: string, of: string[]) => { if (!of.includes(v as string)) wrong.push(`${at}: must be one of ${of.join(', ')}`); return v as string }

  const m = bag(input, 'file'), scoring = bag(m.scoring, 'scoring'), theme = bag(m.theme, 'theme'), params = bag(m.params, 'params')
  if (m.engine !== 1) wrong.push('engine: must be 1')
  if (typeof m.template !== 'string') wrong.push('template: must be a text')
  if (!Array.isArray(m.controls) || m.controls.length > 12) wrong.push('controls: must be a list of at most 12')
  for (const [k, v] of Object.entries(params)) if (!['string', 'boolean'].includes(typeof v) && !Number.isFinite(v)) wrong.push(`params.${k}: must be a number, a text or true or false`)
  for (const k of COLORS) if (typeof theme[k] !== 'string' || !HEX.test(theme[k])) wrong.push(`theme.${k}: must be a colour like "#5fb4ea"`)
  const clean = {
    engine: 1, template: m.template, title: text(trimmed(m.title), 'title', 48, 1), tagline: text(trimmed(m.tagline), 'tagline', 120),
    controls: (Array.isArray(m.controls) ? m.controls : []).map((v, i) => { const c = bag(v, `controls.${i}`); return { keys: text(c.keys, `controls.${i}.keys`, 24), action: text(c.action, `controls.${i}.action`, 40) } }),
    scoring: { label: text(scoring.label, 'scoring.label', 20), maxPerSecond: amount(scoring.maxPerSecond, 'scoring.maxPerSecond', 100_000), maxPerRun: amount(scoring.maxPerRun, 'scoring.maxPerRun', 1e9) },
    theme: { ...Object.fromEntries(COLORS.map((k) => [k, theme[k]])), time: one(theme.time, 'theme.time', TIMES), weather: one(theme.weather, 'theme.weather', WEATHERS) },
    params: { ...params },
  }
  if (wrong.length) throw new Error(`manifest.json is not valid: ${wrong.join('; ')}`)
  return clean as unknown as Manifest
}
