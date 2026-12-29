import { readLine } from '../src/lib/chat'
import { LATELY, LINES_KEPT, REPORT_LINES, SAID_KEPT, SAME_MS, TALK, type ChatLine, type Kept, type TalkTo } from '../src/lib/chat-wire'
import { meter, type FromProgram } from '../src/lib/rooms'

// The chat of one room. A line is read here before anybody gets it, and the sender on it is the one whose connection it came
// from. The last lines are remembered while the room lives, only so that somebody can report one. Nothing is written down.

/** One person, as long as there is this room. Whoever leaves and comes back is the same, so a mute holds and nothing begins anew. */
export interface Talker {
  /** A number nobody else in this room gets. A seat can belong to somebody else a minute later. */
  readonly who: number
  /** What he has said lately, for lines that only make sense together. */
  readonly said: Voice['said']
  readonly rate: ReturnType<typeof meter>; readonly reports: ReturnType<typeof meter>
  /** What his page was told about the chat. */
  told: string
}
/** What is counted for somebody who writes: his last lines, and how fast. On try pages everybody behind one connection has one together. */
export interface Voice { readonly said: { text: string; at: number }[]; readonly rate: ReturnType<typeof meter> }
let shared: Voice | undefined
/**
 * Whoever comes into a room while this runs shares the voice. It does not go through room.ts, because a change there makes the
 * worker play every game with matches again.
 */
export function sharing<T>(voice: Voice | undefined, enter: () => T): T {
  shared = voice
  try { return enter() } finally { shared = undefined }
}
/** Somebody in this moment. side: null when he has none, or everybody plays for himself. */
export interface Here { talker: Talker; seat: number; name: string; run: string; side: number | null; say(m: FromProgram): void }
/** So many people of one room are remembered after they have left. */
const PEOPLE = 200

/** keep: puts a report away for our site and gives its number, or null when there are too many. */
export function createTalk(keep: (r: Omit<Kept, 'open'>) => string | null) {
  let people = 0, count = 0
  const lines: (ChatLine & { at: number; run: string; heard: Set<number>; /** Who has reported it, and under which number. */ told: Map<number, string> })[] = [], known = new Map<string, Talker>()
  return {
    /** p: the number of this person in his ticket. Whoever shares a voice shares his number too, so a mute holds for whoever comes back as somebody new. */
    talker(p: string): Talker {
      const voice = shared, like = voice && [...known.values()].find((t) => t.said === voice.said)
      const t = known.get(p) ?? { who: like?.who ?? ++people, said: voice?.said ?? [], rate: voice?.rate ?? meter(TALK.perSecond, TALK.atOnce), reports: meter(0.1, 3), told: '' }
      known.delete(p); known.set(p, t)
      if (known.size > PEOPLE) known.delete(known.keys().next().value!)
      return t
    },

    speak(me: Here, to: TalkTo, raw: string, on: boolean, here: readonly Here[], now: number) {
      const { talker } = me, no = (why: Extract<FromProgram, { t: 'unsaid' }>['why']) => me.say({ t: 'unsaid', why })
      if (!on) return no('off')
      // Never to everybody instead: he has said that only his side should read it.
      if (to === 'side' && me.side === null) return no('side')
      if (!talker.rate(now)) return no('fast')
      const said = talker.said.filter((x) => now - x.at < LATELY), read = readLine(raw, said.map((x) => x.text))
      if ('no' in read) return no(read.no)
      if (said.some((x) => x.text === read.text && now - x.at < SAME_MS)) return no('same')
      talker.said.splice(0, Infinity, ...said.slice(1 - SAID_KEPT), { text: read.text, at: now })
      const line: ChatLine = { n: ++count, seat: me.seat, who: talker.who, name: me.name, ...(me.side !== null && { side: me.side }), to, text: read.text }, heard = new Set<number>()
      for (const h of here) if (to === 'all' || h.side === me.side) { heard.add(h.talker.who); h.say({ t: 'line', ...line }) }
      lines.push({ ...line, at: now, run: me.run, heard, told: new Map() })
      if (lines.length > LINES_KEPT) lines.shift()
    },

    /** Only a line that he has got himself and not said himself. With it goes what he could read around it, and nothing else. */
    report(me: Here, n: number, now: number) {
      const read = lines.filter((l) => l.heard.has(me.talker.who)), at = read.findIndex((l) => l.n === n), it = read[at]
      if (!it || it.who === me.talker.who) return me.say({ t: 'reported', id: null })
      // The same line again from the same person is the same report, or one angry person looks like many.
      const id = it.told.get(me.talker.who) ?? (me.talker.reports(now)
        ? keep({ at: now, run: it.run, by: me.run, n, lines: read.slice(Math.max(0, Math.min(read.length, at + 6) - REPORT_LINES), at + 6).map(({ run: _, heard: __, told: ___, ...l }) => l) }) : null)
      if (id) it.told.set(me.talker.who, id)
      me.say({ t: 'reported', id })
    },
  }
}
export type Talk = ReturnType<typeof createTalk>
