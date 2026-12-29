import { fit, readyLine, wantedIn, type Part } from '../../../parts'
import type { GameLook, GamePlan } from '../../../types'
import { labels, partsOf, partsOn } from '../parts'
import { isHidden, templatesOnDisk } from '../templates'
import { cannotIn } from './can'

// What a creator hears about building blocks before the launch: which ones are ready for this game, which ones do not
// work in it, and which wish has no block at all, so that the AI has to build one. By words alone, free and at once.
// It never holds a launch up. What is impossible on this site is in can.ts, and none of that is promised here.

type Wish = Pick<Part, 'id' | 'name' | 'words'>
/** Things people ask for that no finished game of ours has as a block. Leave one out when a label in games/parts does it, see tests/gunrace-words.test.ts. */
export const NO_BLOCK: readonly Wish[] = ([
  ['hook', 'a grappling hook', ['grappl(?:e|ing) ?(?:hooks?|guns?|lines?)', 'grappling', 'hook ?shots?']],
  ['jetpack', 'a jetpack', ['jet ?packs?']],
  ['glider', 'a glider', ['(?:hang ?)?gliders?', 'wing ?suits?']],
  ['zipline', 'a zip line', ['zip ?lines?']],
  ['portal', 'portals', ['portal guns?', '(?:open|place|shoot|walk through|jump through|step through)(?:s|ing)? (?:a |the |two )?portals?']],
  ['slow', 'slow motion', ['slow ?mo(?:tion)?', 'bullet time', 'slow(?:s|ing)? (?:down )?time', 'slow(?:s|ing)? time down', '(?:stop|freeze)(?:s|ing)? time']],
  ['rewind', 'turning back time', ['(?:rewind|turn back|reverse)(?:s|ing)? time', 'time rewind']],
  ['invisible', 'invisibility', ['(?:turn|go|become|get)(?:s|ing)? invisible', 'invisibility(?: cloaks?)?', 'cloaking devices?']],
  ['drone', 'a drone to fly', ['(?:fly|control|pilot|launch|send|steer)(?:s|ing)? (?:out )?(?:a |the |your |my |own )*(?:\\w+ )?drones?']],
  ['teleport', 'teleporting', ['teleport(?:s|ing|ation)?']],
  ['mech', 'a mech to steer', ['(?:drive|pilot|control|steer|climb into|get into)(?:s|ing)? (?:a |an |the |your )?(?:\\w+ )?(?:mechs?|exo ?(?:suits?|skeletons?))']],
  ['gravity', 'gravity that changes', ['gravity guns?', '(?:flip|switch|turn|change|reverse)(?:s|ing)? (?:the )?gravity']],
  ['hostage', 'somebody to bring to safety', ['(?:rescue|save|free|escort|protect)(?:s|ing)? (?:a |an |the |all )?(?:\\w+ )?(?:hostages?|prisoners?|scientists?|vip|witness(?:es)?)']],
  ['companion', 'a companion', ['companions?', '(?:dog|wolf|robot|bird) (?:that |who )?(?:follows|helps|fights (?:with|for|beside)) (?:you|me|the player)']],
  ['hacking', 'a terminal to hack', ['hack(?:s|ing)? (?:into )?(?:a |an |the )?(?:\\w+ )?(?:computers?|terminals?|doors?|cameras?|servers?|systems?)']],
  ['lockpick', 'locks to pick', ['lock ?pick(?:s|ing)?', 'pick(?:s|ing)? (?:the |a )?locks?']],
  ['skills', 'a skill tree', ['skill ?trees?', 'talent trees?']],
  ['walls', 'walls that break', ['(?:destructible|breakable) (?:walls?|buildings?|houses?|cover|environments?|maps?|world)', '(?:break|blast|smash)(?:s|ing)? through (?:the )?walls?', '(?:walls?|buildings?|houses?) (?:that )?(?:can )?(?:collapse|be destroyed)']],
] as [string, string, string[]][]).map(([id, name, words]) => ({ id, name, words }))

const listed = (all: string[]) => (all.length < 2 ? all.join('') : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`)
/** More would be a list nobody reads. */
const MOST = 4

type From = Pick<GamePlan, 'template' | 'mix' | 'rooms'> & { look: GameLook }

/** For the plan of a game. Undefined when there is nothing to say: no wish for a part, a starting game without labels, or the switch is off. */
export function partsSaid(prompt: string, from: From): GamePlan['parts'] {
  if (!partsOn()) return undefined
  const all = labels(), has = partsOf(from.template, all)
  // A game without labels gets no parts, see partsFileFor().
  return has.length ? partsRead(prompt, from, all, has) : undefined
}

/** The same with these labels. has: what the starting game is made of. */
export function partsRead(prompt: string, { template, look, mix, rooms }: From, all: readonly Part[], has: readonly Part[]): GamePlan['parts'] {
  // What cannot be done in this game has a question of its own, and nothing here may promise it.
  const text = cannotIn(prompt, false, undefined, template).reduceRight((s, f) => `${s.slice(0, f.at)} ${s.slice(f.end)}`, prompt)
  const second = mix && !mix.only ? mix.second : null, shown = all.filter((p) => p.tried.some((t) => t === template || !isHidden(t)))
  // What the game is made of needs no word, and the second game of a mix has a line of its own.
  const wanted = wantedIn(text, shown).filter((p) => p.how !== 'engine' && !has.some((h) => h.id === p.id) && !(p.how === 'set' && p.tried.some((t) => t === second)))
  const { ready, no } = fit(wanted, { template, look, matches: rooms.length > 0, has, open: templatesOnDisk() })
  const lacking = wantedIn(text, NO_BLOCK as readonly Part[]).map((w) => w.name).slice(0, MOST), them = lacking.length > 1 ? 'them' : 'it'
  if (!ready.length && !no.length && !lacking.length) return undefined
  return {
    ...(ready.length && { ready: readyLine(ready.slice(0, MOST), wanted)! }), no: no.slice(0, MOST).map((n) => n.says),
    ...(lacking.length && { build: `We do not have a ready block for ${listed(lacking)}. The AI builds ${them} for you after the first version and tests ${them}.` }),
  }
}
