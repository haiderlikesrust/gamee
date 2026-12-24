import { rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { Manifest } from '../../types'
import { env } from '../env'
import { recordSpend } from '../ledger'
import type { BuildContext, BuildResult } from './builder'
import { wireWords } from './demo-wiring'
import { seeded } from './flavor'
import { describeReport } from './playtest'
import { keepLocked } from './order-part'
import { manifestText } from './policy'
import { copySource, versionDir } from './versions'

// Demo mode has no model. This builder makes small real changes to the theme and
// the tuning numbers, shows where rules in words belong, and sends all of it through
// the same scan, playtest and publish path as a real build. Everything it says is
// labelled "Demo builder".

const STEPS: Record<string, string[]> = {
  playable: ['picking colours and light for this game', 'tuning speed and difficulty'],
  core: ['adjusting how the game handles', 'raising the pressure a little'],
  world: ['repainting the sky, ground and fog', 'changing the time of day'],
  economy: ['balancing runs around the shop', 'checking holder perks'],
  depth: ['stretching the difficulty curve', 'making later rounds tougher'],
  polish: ['warming up the accent colours', 'smoothing the pace'],
}
const TIMES = ['dawn', 'day', 'dusk', 'night'] as const

export async function demoBuild(c: BuildContext): Promise<BuildResult> {
  if (env().AI_MODE !== 'demo') throw new Error('The demo builder only runs with AI_MODE=demo')
  const { job, ws } = c
  const r = seeded(`demo:${job.game_id}:${job.milestone ?? job.kind}:${job.created_at}`)
  const steps = STEPS[job.milestone ?? ''] ?? ['replaying the reported problem', 'making a small adjustment']
  const before = ws.original

  if (!c.resumed) c.say('info', `Demo builder: ${steps[0]}.`)
  await c.wait(1500)

  // Real money is not involved, but the numbers move like a real build would.
  recordSpend(job.game_id, job.id, `demo-${job.id}`, (job.budget_usd / 1e6) * (0.55 + r.next() * 0.3), 'Demo builder, no real charge')

  const theme: Manifest['theme'] = { ...before.theme }
  const shift = (hex: string, amount: number) => '#' + [1, 3, 5].map((i) => Math.max(0, Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) + (r.next() * 2 - 1) * amount))).toString(16).padStart(2, '0')).join('')
  theme.primary = shift(theme.primary, 26)
  theme.accent = shift(theme.accent, 26)
  theme.ground = shift(theme.ground, 14)
  if (job.milestone === 'world' && !before.without.includes('time')) theme.time = TIMES[(TIMES.indexOf(theme.time) + 1 + Math.floor(r.next() * 2)) % 4]!

  // One or two numbers, by a few percent, so the game stays as playable as it was.
  const params = { ...before.params }
  const numbers = Object.entries(before.params).filter((e): e is [string, number] => typeof e[1] === 'number' && e[1] > 0)
  const changed: string[] = []
  for (let i = 0; i < 2 && numbers.length; i++) {
    const [key, value] = numbers.splice(Math.floor(r.next() * numbers.length), 1)[0]!
    const sign = r.next() < 0.5 ? -1 : 1
    const next = value * (1 + sign * (0.04 + r.next() * 0.05))
    if (!Number.isInteger(value)) params[key] = Number(next.toPrecision(3))
    // One step on a small whole number would be a big change, for example 3 lives to 2.
    else if (value >= 10) params[key] = Math.round(next) === value ? value + sign : Math.round(next)
    // A dial has to stay where the creator can turn it.
    const dial = before.dials.find((d) => d.key === key)
    if (dial) params[key] = Math.min(dial.max, Math.max(dial.min, params[key] as number))
    if (params[key] !== value) changed.push(words(key))
  }

  const wired = job.kind === 'autofix' ? null : wireWords(c.game, ws.root, c.from, before)
  const save = (m: Manifest) => writeFileSync(path.join(ws.root, 'manifest.json'), manifestText(job.kind === 'autofix' ? m : keepLocked(c.orders.locks, c.orders.before.manifest, m)))
  save({ ...before, theme, params, ...(wired && { moments: wired.moments, packs: wired.packs }) })
  c.say('info', `Demo builder: ${wired ? 'putting what was said in words into the game' : steps[1]}.`)
  await c.wait(1500)

  let test = await c.test()
  let tuned = changed, built = wired?.notes ?? []
  if (!test.ok) {
    c.say('info', 'Demo builder: that did not play well, so only the look changes.')
    tuned = []
    built = []
    rmSync(ws.root, { recursive: true, force: true })
    copySource(path.join(versionDir(job.game_id, c.from), 'src'), ws.root)
    save({ ...before, theme })
    test = await c.test()
  }
  if (!test.ok) throw new Error(`The playtest failed: ${test.tested ? describeReport(test.tested.report) : test.text}`)

  const look = theme.time !== before.theme.time ? `moved the game to ${theme.time} and refreshed its colours` : 'refreshed the colours'
  const did = `${look}${tuned.length ? `, and adjusted ${tuned.join(' and ')}` : ''}`
  return {
    tested: test.tested!,
    notes: `Demo builder: ${did}.${built.length ? ` ${built.map((n) => `${n[0]!.toUpperCase()}${n.slice(1)}.`).join(' ')} It cannot read, so this only shows where your words belong.` : job.kind === 'milestone' ? '' : ' Demo mode cannot write game code.'}`,
    // It cannot fix code. Crashes it no longer sees are closed, the rest stay open.
    fixedBugs: c.bugs.filter((b) => b.source === 'auto').map((b) => b.id),
  }
}

const words = (key: string) => key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_.]+/g, ' ').toLowerCase()
