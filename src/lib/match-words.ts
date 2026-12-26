import { FIT, KNOWN, settle, type KnownId, type MatchDraft, type Settled } from './match'

// src/lib/match-words.ts: what a sentence of a creator says about matches, in the parts of match.ts. The same for the box on
// the page (at once, without the AI) and as a check of what the AI has read. English. Other languages go through the AI, which
// fills the same draft (draftSchema). Nothing is guessed here: what no word says is missing in the draft, and settle() asks.

export interface Said { /** The words that made it. */ said: string; draft: MatchDraft }
export const MATCH_NOT = {
  crowd: `Up to ${FIT.people} people fit into one match. More play in several matches at the same time, and an event or a contest counts all of them.`,
  stake: 'Nobody pays to play, and nobody loses coins. The prize comes from the prize pot, and trading fills it.',
  chance: 'Who wins is never drawn. A role or a place to start can be drawn, the prize goes to whoever won.',
  sides: `One side has at most ${FIT.side} people.`,
} as const
export interface MatchSaid { formats: Said[]; not: { said: string; why: keyof typeof MATCH_NOT }[] }

const NUMBERS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, twenty: 20 }
const N = `(\\d{1,4}|${Object.keys(NUMBERS).join('|')})`, num = (s: string) => NUMBERS[s.toLowerCase()] ?? Number(s)
const re = (s: string) => new RegExp(s.replaceAll('#', N), 'i')
/** Words for ready-made settings. The first that fits wins, so the longer ones stand in front. */
const NAMES: [RegExp, KnownId][] = [
  [/\bbattle ?royale?\b|\bbr\b|\blast (one|man|player|team|squad|side) standing\b/i, 'battle-royale'], [/\bcapture the flag\b|\bctf\b|\bsteal (the|their|each other'?s) flag/i, 'capture-the-flag'], [/\bsearch and destroy\b|\bs&d\b|\b(plant|defuse) (the|a) bomb\b|\bbomb (site|mode)\b/i, 'search-and-destroy'],
  [/\bking of the hill\b|\bkoth\b|\bhold the (hill|point|middle|zone)\b|\bhold the (tower|castle) (the )?(longest|for)\b/i, 'king-of-the-hill'], [/\bgun ?game\b|\bnew (gun|weapon) (for|after|with) (every|each) kill\b/i, 'gun-game'], [/\binfection\b(?! (?:spreads|has|is|that|from))|\binfected (?:mode|match(?:es)?)\b|\bzombie tag\b/i, 'infection'], [/\bhide (and|n|&) seek\b|\bprop hunt\b/i, 'hide-and-seek'],
  [/\bjuggernaut\b/i, 'juggernaut'], [/\bboss (raid|fight) together\b|\braid (the|a) boss\b|\bboss raid\b/i, 'boss-raid'], [/\bteam death ?match\b|\btdm\b/i, 'team-deathmatch'], [/\bfree for all\b|\bffa\b|\bdeath ?match\b/i, 'free-for-all'], [/\brelays?\b(?! (?:station|tower|satellite|point))/i, 'relay'], [/\btime (attack|trial)\b|\bbest (lap|time) wins\b/i, 'time-attack'],
  [/\btournament\b|\bknock ?out\b|\bworst (are|is|half) out\b/i, 'tournament'], [/\b(co-?op|together|as a team)\b.*\b(waves?|zombies|surviv\w+)\b|\bsurviv\w+ .*\b(together|waves|as a team)\b/i, 'survival'], [/\brac(e|es|ing) (each other|against|other)\b/i, 'race'], [/\bduels?\b/i, 'duel'],
]
/** Solo, duos, trios, squads: each is a format of its own when several of them stand there. */
const SIZES: [RegExp, string, number][] = [[/\bsolos?\b/i, 'Solo', 1], [/\bduos?\b/i, 'Duos', 2], [/\btrios?\b/i, 'Trios', 3], [/\b(squads?|quads?)\b/i, 'Squads', 4]]

export function readMatch(text: string): MatchSaid {
  const out: MatchSaid = { formats: [], not: [] }, t = text.trim(), hit = (r: RegExp) => r.exec(t)
  const known = NAMES.find(([r]) => r.test(t)), base: MatchDraft = known ? { ...KNOWN[known[1]], known: known[1] } : {}, said: string[] = known ? [hit(known[0])![0]] : []
  const set = (m: RegExpExecArray | null, d: (m: RegExpExecArray) => MatchDraft) => { if (m) { said.push(m[0]); Object.assign(base, d(m)) } }

  // ---- Sides: "4v4", "duo vs duo", "1 against 7", "one hunter against all"
  const pair = hit(re('\\b# ?(?:v|vs\\.?|versus|against|on|contra|contre|gegen) ?#\\b')), words = /\b(solo|duo|trio|squad|quad)s? ?(?:v|vs\.?|versus|against|contra|contre|gegen) ?(solo|duo|trio|squad|quad)s?\b/i.exec(t), all = hit(re('\\b# (?:\\w+ )?(?:against|vs\\.?|versus) (?:all|everybody|everyone|the (?:rest|others))\\b'))
  const sizeOf = (w: string) => SIZES.find(([r]) => r.test(w))![2]
  if (pair) {
    const [a, b] = [num(pair[1]!), num(pair[2]!)]
    if (Math.max(a, b) > FIT.side) out.not.push({ said: pair[0], why: 'sides' })
    else if (a === b) { said.push(pair[0]); Object.assign(base, { sides: { as: 'equal', of: a, count: 2 }, people: { least: 2, most: a * 2 } }); if (!known || known[1] === 'duel') base.name = `${a} v ${a}` }
    else { said.push(pair[0]); const [few, many] = a < b ? [a, b] : [b, a]; Object.assign(base, { sides: { as: 'uneven', sizes: [few, 0] }, people: { least: few + 1, most: few + many } }) }
  } else if (words) { const a = sizeOf(words[1]!); said.push(words[0]); Object.assign(base, { sides: { as: 'equal', of: a, count: 2 }, people: { least: 2, most: a * 2 }, name: words[0].replace(/^./, (c) => c.toUpperCase()).slice(0, 24) }) }
  else set(all, (m) => ({ sides: { as: 'uneven', sizes: [Math.min(num(m[1]!), 4), 0] } }))
  const sized = hit(re('\\b(?:# )?(?:teams|sides|groups) of #\\b'))
  // "3 teams of 4" says both numbers, and the second one is not the number of people.
  set(sized, (m) => { const of = Math.min(num(m[2]!), FIT.side), count = m[1] ? Math.min(12, num(m[1])) : 0; return { sides: { as: 'equal', of, ...(count >= 2 && { count }) }, ...(count >= 2 && { people: { least: 2, most: Math.min(FIT.people, of * count) } }) } })
  if (!sized) set(hit(re('\\b# teams\\b')), (m) => ({ sides: { as: 'equal', of: Math.max(2, Math.floor(FIT.people / num(m[1]!) / 2)), count: Math.min(12, Math.max(2, num(m[1]!))) } }))
  set(hit(/\b(everyone|everybody|every man|each) for (himself|themselves|herself)\b|\bno teams\b/i), () => ({ sides: { as: 'each' } }))

  // ---- How many
  const people = (sized?.[1] ? null : re('\\b(?:up to )?# ?(?:-| )?(?:people|players|drivers|racers|friends|man|person)\\b').exec(sized ? t.replace(sized[0], ' ') : t))
  if (people) { const n = num(people[1]!); if (n > FIT.people) out.not.push({ said: people[0], why: 'crowd' }); if (n >= 2) { said.push(people[0]); base.people = { least: base.sides?.as === 'together' ? 1 : Math.min(base.people?.least ?? 2, n), most: Math.min(FIT.people, n) } } }

  // ---- What wins, how often, how long
  set(hit(re('\\bfirst (?:\\w+ )?to #(?: (kills|points|goals|wins|rounds|flags|caps|captures))?\\b')), (m) => (/rounds|wins/i.test(m[2] ?? '') ? { rounds: { of: Math.min(15, num(m[1]!) * 2 - 1), win: 'best', swap: false } } : /flags|caps|captures/i.test(m[2] ?? '') || base.goal?.is === 'carry' ? { goal: { is: 'carry', times: Math.min(20, num(m[1]!)), from: 'others' } } : { goal: { is: 'first', of: /kills/i.test(m[2] ?? '') || known?.[1] === 'team-deathmatch' ? 'beaten' : /goals/i.test(m[2] ?? '') ? 'goals' : 'points', to: num(m[1]!) } }))
  set(hit(re('\\b(?:to|until|till) # (?:kills|frags)\\b')), (m) => ({ goal: { is: 'first', of: 'beaten', to: num(m[1]!) } }))
  set(hit(/\bmost (kills|points|score|goals)\b/i), (m) => ({ goal: { is: 'most', of: /kills/i.test(m[1]!) ? 'beaten' : /goals/i.test(m[1]!) ? 'goals' : 'points' } }))
  set(hit(re('\\b(?:best of|(?:al )?mejor de|(?:au )?meilleur des?|melhor de) #\\b')), (m) => ({ rounds: { of: Math.min(15, num(m[1]!) | 1), win: 'best', swap: base.rounds?.swap ?? false } }))
  set(hit(re('\\b# waves\\b')), (m) => ({ goal: { is: 'waves', n: Math.min(50, num(m[1]!)) }, sides: { as: 'together' } }))
  set(hit(re('\\b#[ -]?minutes?\\b')), (m) => ({ time: { minutes: Math.min(15, num(m[1]!)), up: base.time?.up ?? 'best' } }))

  set(hit(/\b(?:two|2) halves\b|\bhalf.?time\b/i), () => ({ time: { minutes: 6, up: 'best', ...base.time, halves: true } }))
  set(hit(/\bgolden goal\b|\bnext goal wins\b/i), () => ({ goal: base.goal ?? { is: 'most', of: 'goals' }, time: { minutes: 5, up: 'best', ...base.time, extra: true } }))

  // ---- Being beaten, the ring, computers, who joins
  set(hit(/\b(one|1|a single) life\b|\bno respawns?\b|\bdead is dead\b/i), () => ({ beaten: { then: 'out', help: base.beaten?.help ?? false } }))
  set(hit(re('\\b# lives\\b')), (m) => ({ beaten: { then: 'back', lives: Math.min(20, Math.max(2, num(m[1]!))), after: 3, help: false } }))
  set(hit(re('\\brespawns?(?: after # ?s\\w*)?\\b')), (m) => (/\bno respawn/i.test(t) || base.beaten?.lives ? {} : { beaten: { then: 'back', after: m[1] ? Math.min(30, num(m[1])) : 3, help: false } }))
  set(hit(/\b(revive|help (?:each other|them|him|a friend) up|pick (?:each other|them) up)\b/i), () => ({ beaten: { ...(base.beaten ?? { then: 'out' }), help: true } }))
  set(hit(/\b(?:swap|switch|change) (?:sides|roles)\b/i), () => ({ rounds: { of: Math.max(3, base.rounds?.of ?? 3), win: base.rounds?.win ?? 'best', swap: true } }))
  set(hit(/\bno (ring|zone|circle|storm)\b/i), () => ({ ring: null })); if (!/\bno (ring|zone|circle|storm)\b/i.test(t)) set(hit(/\b(?:(fast|quick|slow)\w* )?(?:closing |shrinking )?(ring|circle|storm)\b(?: closes (fast|slow))?/i), (m) => ({ ring: (/fast|quick/i.test(m[0]) ? 'fast' : /slow/i.test(m[0]) ? 'slow' : 'normal') as 'fast' }))
  set(hit(/\bfriendly fire\b/i), () => ({ friendlyFire: !/\bno friendly fire\b/i.test(t) }))
  set(hit(/\b(no|without) (bots|computers|ai players)\b/i), () => ({ fill: 0 }))
  set(hit(/\bonly (with|for|between) friends\b|\bprivate (match|room|lobby)\b|\binvite only\b/i), () => ({ join: ['link'] }))
  if (/\b(entry fee|stake|wager|bet|buy.?in|pay to (enter|join|play)|losers? pays?)\b/i.test(t)) out.not.push({ said: hit(/\b(entry fee|stake|wager|bet|buy.?in|pay to (enter|join|play)|losers? pays?)\b/i)![0], why: 'stake' })
  if (/\b(random (winner|player wins)|winner (is|gets) (drawn|picked at random)|raffle|lottery)\b/i.test(t)) out.not.push({ said: hit(/\b(random (winner|player wins)|winner (is|gets) (drawn|picked at random)|raffle|lottery)\b/i)![0], why: 'chance' })

  /** Everything between the first and the last of the words, as it stands there. Too far apart: only the first. */
  const quote = (parts: string[]) => {
    const at = parts.map((p) => t.indexOf(p)), from = Math.min(...at), to = Math.max(...at.map((a, i) => a + parts[i]!.length))
    return to - from <= 160 ? t.slice(from, to) : parts[0]!
  }
  const sizes = pair || words ? [] : SIZES.filter(([r]) => r.test(t))
  if (sizes.length) for (const [r, name, of] of sizes) {
    const d: MatchDraft = { ...base, sides: of === 1 ? { as: 'each' } : { as: 'equal', of }, name: sizes.length > 1 || base.known === 'battle-royale' || !known ? name : `${base.name} ${name}`.slice(0, 24), ...(of > 1 && base.goal?.is === 'last' && !base.beaten && { beaten: { then: 'out', help: true } }) }
    if (base.known === 'battle-royale' && !base.people) d.people = { least: 2, most: of === 1 ? 16 : FIT.people }
    out.formats.push({ said: quote([hit(r)![0], ...said]), draft: d })
  }
  else if (said.length) out.formats.push({ said: quote(said), draft: base })
  return out
}
/** For the page: each format complete, with what was taken without being said and what is still to ask. */
export const readAndSettle = (text: string, most?: number): (Settled & { said: string })[] => readMatch(text).formats.map((f) => ({ said: f.said, ...settle(f.draft, most) }))
