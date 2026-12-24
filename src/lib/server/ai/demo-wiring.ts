import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { wordsMoment } from '../../bridge'
import { SPOT_LINES, type Manifest, type Moment, type Rule, type TemplateId } from '../../types'
import type { GameRow } from '../db'
import { economyOf, settingsOf } from '../lookup'
import { spotsWith } from '../plugins/settings'
import { publicText } from './tools'
import { lackingFor, publishedHooks } from './wiring'

// The scripted builder cannot read, so it cannot build a rule in words. It shows
// where one belongs: the moment comes at a fixed time of a run, and what should
// happen is said on screen with a flash of light. That is enough to see a rule
// go from waiting to live without paying a model.
// A wish for the signs with the coin gets one more sign, near the place where a run begins.

const FILE = 'demo-rules.js'
const FIRST = 12
const APART = 8
const OFFER = 'demo-offer'
/** One more sign in every base game, where a player sees it early and nothing happens. Chosen by eye. */
const SIGNS: Partial<Record<TemplateId, string>> = {
  blocks: 'flag({ at: [10, 29, -1.3], turn: 4.53, height: 4 })',
  cards: 'mark({ at: [2.7, 0.006, 0.05], flat: true, size: 0.4 })',
  dash: 'flag({ at: [-4.8, 0, 16], turn: 3.14, height: 5 })',
  fps: 'flag({ at: [-2.9, 0, 21], turn: 0.3, height: 5 })',
  puzzle: `mark({ at: [-7.3, 0.012, 3.6], flat: true, size: 2, show: 'name', color: '#d0a75c' })`,
  racer: 'flag({ at: [71, 3.2, 121], turn: 1.57, height: 7 })',
  runner: 'flag({ at: [-3.4, 0, 3.4], turn: 2.9, height: 3.4 })',
  slasher: 'flag({ at: [3.6, 0, 14], turn: 3.4, height: 5 })',
  towers: 'flag({ at: [0, 0.1, -12.5], turn: 0.5, height: 6 })',
}

const text = (s: string, max: number) => publicText(s, max) ?? 'A rule of the creator'
/** Ends the sentence "When ...". */
export function momentLabel(words: string): string {
  const said = words.replace(/^\s*(?:when(?:ever)?|if|every time|each time|as soon as)\s+/i, '').replace(/[.!?,;:\s]+$/, '')
  if (said.length <= 48) return said || 'something happens'
  return said.slice(0, 48).replace(/\s+\S*$/, '')
}

/** What the manifest needs now, and what was built, for the notes. */
export interface Wired { moments: Moment[]; packs: Manifest['packs']; notes: string[] }

/** Writes the code for every rule in words and hooks it into main.js. Null when nothing waits. */
export function wireWords(game: GameRow, root: string, from: number, before: Manifest): Wired | null {
  const file = path.join(root, FILE), main = path.join(root, 'main.js')
  const old = existsSync(file) ? readFileSync(file, 'utf8') : ''
  const economy = economyOf(game)
  const lacks = lackingFor(economy.rules, before.moments, publishedHooks(game.id, from))
  const mine = (r: Rule) => old.includes(`"${wordsMoment(r.id)}"`) || old.includes(`onRule("${r.id}"`)
  const rules = economy.rules.filter((r) => r.on && (r.when.on === 'words' || r.then.some((t) => t.do === 'words')) && (lacks.has(r.id) || mine(r)))
  const fresh = rules.filter((r) => lacks.has(r.id))
  const offer = spotsWith(game.id, null).length > 0 && !before.packs.length
  const { signs } = settingsOf(game), sign = signs && signs.on !== false && signs.wish ? SIGNS[game.template as TemplateId] : undefined
  const hangs = !!sign && !old.includes('ctx.signs.')
  if (!fresh.length && !offer && !hangs) return null

  // Moments of rules that are gone leave with their code.
  const moments: Moment[] = before.moments.filter((m) => !old.includes(`ctx.moment(${JSON.stringify(m.key)})`))
  const hooks: string[] = [], steps: string[] = [], notes: string[] = []
  const at = () => FIRST + steps.length * APART
  for (const r of rules) {
    if (r.when.on === 'words') {
      const key = wordsMoment(r.id)
      if (!moments.some((m) => m.key === key)) moments.push({ key, label: momentLabel(r.when.text) })
      if (fresh.includes(r)) notes.push(`"${momentLabel(r.when.text)}" now happens ${at()} seconds into a run`)
      steps.push(`      if (due('${key}', ctx, ${at()})) ctx.moment(${JSON.stringify(key)})`)
    }
    for (const t of r.then) {
      if (t.do !== 'words') continue
      hooks.push(`      ctx.onRule(${JSON.stringify(r.id)}, () => show(ctx, ${JSON.stringify(text(t.text, 80))}))`)
      if (fresh.includes(r)) notes.push(`"${text(t.text, 60)}" is said on screen when its rule happens`)
    }
  }
  const packs: Manifest['packs'] = offer
    ? [{ id: 'packs', place: 'menu', title: 'Card packs', line: SPOT_LINES[0] }, { id: OFFER, place: 'moment', title: 'Card packs', line: SPOT_LINES[3] }] : before.packs
  if (packs.some((p) => p.id === OFFER)) steps.push(`      if (due('offer', ctx, ${at()})) ctx.offerPack(${JSON.stringify(OFFER)})`)
  if (sign) hooks.push(`      ctx.signs.${sign}`)
  if (hangs) notes.push('one more sign with the coin is near the start')
  if (offer) notes.push('card packs are in the menu and offered once in a run')

  writeFileSync(file, `// Written by the demo builder. It cannot read what is said in words, so it only shows where it belongs.

const show = (ctx, text) => { ctx.hud.toast(text, { tone: 'good', seconds: 4 }); ctx.fx.tint(ctx.theme.accent, 0.35, 0.8) }

export function withRules(game) {
  let seen = new Set()
  const due = (key, ctx, seconds) => { if (seen.has(key) || ctx.run.seconds < seconds) return false; seen.add(key); return true }
  return {
    ...game,
    async setup(ctx) {
      await game.setup(ctx)
${hooks.join('\n')}
    },
    startRun(ctx) { seen = new Set(); game.startRun(ctx) },
    update(dt, ctx) {
      game.update(dt, ctx)
${steps.join('\n')}
    },
  }
}
`)
  if (!old) {
    const code = readFileSync(main, 'utf8')
    // Every template ends its header like this. A game that does not keeps its rules waiting.
    // Many games have a `game` of their own, so this one needs another name.
    if (code.split('export default defineGame(').length !== 2) { rmSync(file); return null }
    writeFileSync(main, `import { withRules } from './${FILE}'\n${code.replace('export default defineGame(', 'const ownGame = defineGame(').trimEnd()}\n\nexport default withRules(ownGame)\n`)
  }
  return { moments, packs, notes }
}
