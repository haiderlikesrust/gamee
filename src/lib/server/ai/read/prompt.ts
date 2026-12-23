import { blankEconomy } from '../../../rules'
import { KEPT_ACTIONS, type Moment, type Rule, type Without } from '../../../types'
import { readRule } from './index'
import { takeTime } from './times'
import { Clause, writtenOut } from './words'

// Rules that somebody wrote into the description of the game: "when you beat the boss you get 500
// coins". The AI that builds a game can never pay a coin, so such a sentence does nothing until it
// is a rule. The page offers it, and the creator decides. Card packs are left out: the AI builds
// those from the same words by itself, and a rule would offer the pack a second time.

const MOST = 4
/** Every one is read in full, and a description can be long. */
const TRIES = 14
const LONGEST = 300
const BEGINS = /(?<![\p{L}\p{N}])(?:whenever|when|every ?time|each time|after (?:every|each|the)|every|each|if (?:you|they|somebody|someone|a player)|whoever|cuando|cada|quand|chaque|wenn|nach jedem|quando|sempre que)(?![\p{L}\p{N}])/giu

/** "give 200 LAMP": nobody has told the server the ticker, but capitals behind a number are one. These are not. */
const TICKER = /\d\s+\$?(?!(?:HP|XP|MP|KO|KOS|AI|NPCS?|FPS|DPS|RPM|KMH|MPH|PM|AM|UTC|SOL|USDC?|EUR|VR|PVP|AOE)\b)([A-Z][A-Z0-9]{1,9})\b/

/** Whether a player gets something to keep. The AI cannot give that, whatever the description says. */
const gives = (r: Rule) => r.then.every((t) => t.do !== 'words') && r.then.some((t) => (KEPT_ACTIONS as readonly string[]).includes(t.do))

/** What was understood word for word, and what gives something to keep. The rest of a description is for the AI. */
export function rulesInPrompt(prompt: string, moments: Moment[], without: readonly Without[] = []): Rule[] {
  const parts = prompt.split(/(?<=[.!?;])\s+|\n+/).flatMap((s) => {
    const starts = [...s.matchAll(BEGINS)].map((m) => m.index)
    // Up to where the next one begins, without the "and" in front of it.
    const cut = starts.map((from, i) => s.slice(from, starts[i + 1]).replace(/[\s,]+(?:and|but|y|et|und|e)?\s*$/i, ''))
    // The whole sentence too, for "give them 50 points when the boss is beaten".
    // "In the first hour after the launch, every boss gives ...": the time counts for what stands behind it, or too much would be promised.
    const timed = takeTime(Clause.of(writtenOut(s))), time = timed && 'time' in timed ? timed.time : undefined
    return [...(starts[0] === 0 && starts.length === 1 ? [] : [{ text: s, whole: true, time }]), ...cut.map((text) => ({ text, whole: false, time }))]
  }).map((p) => ({ ...p, text: p.text.trim() })).filter((p) => p.text.length > 9 && p.text.length <= LONGEST).slice(0, TRIES)

  const terms = { symbol: TICKER.exec(prompt)?.[1] ?? 'coins', economy: blankEconomy(), moments, without }
  const found = new Map<string, Rule>()
  for (const { text, whole, time } of parts) {
    const { rule: read, words } = readRule(text, terms), then = read?.then.filter((t) => t.do !== 'pack') ?? []
    if (!read || !then.length) continue
    const rule = { ...read, then, ...(read.time ?? time ? { time: read.time ?? time } : {}) }
    // "It is always night" is about the whole game, and no rule for the start of a run.
    if ((!words || (!whole && gives(rule))) && (rule.when.on !== 'start' || /start|begin/i.test(writtenOut(text)))) found.set(JSON.stringify(rule.when), rule)
  }
  return [...found.values()].slice(0, MOST)
}
