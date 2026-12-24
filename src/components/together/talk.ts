import { LATELY, LINES_KEPT, NOT_SENT, type ChatKey, type ChatLine, type talkDown } from '@/lib/chat-wire'
import type { z } from 'zod'

// The chat as this page has heard it. The page draws it and the game never sees a word of it. It lives in the memory of the
// page only: who comes later or loads the page again starts with an empty one.

/** at: on the clock of the page. mine: said from here. */
export interface Heard extends ChatLine { at: number; mine: boolean }
export interface TalkView {
  /** People can write here now. */ on: boolean
  /** "My side" means something. */ sides: boolean
  lines: readonly Heard[]
  /** Nothing of these people is shown, by their number in this room. */ muted: readonly number[]
  /** One sentence for this person: why his line did not go out, or what became of a report. n goes up with each. */ says: { n: number; text: string; bad: boolean } | null
  /** Goes up with every press of the key for it in the game. */ asked: number
  /** That key. */ key: ChatKey
}
export const NO_TALK: TalkView = { on: false, sides: false, lines: [], muted: [], says: null, asked: 0, key: 'Enter' }
export const REPORTED = 'Reported. We read the last lines of this chat and throw them away after 14 days.'
export const NOT_REPORTED = 'This line could not be reported. Try it once more.'

type Down = z.infer<ReturnType<typeof talkDown>[number]>
export const isTalk = (m: { t: string }): m is Down => m.t === 'talk' || m.t === 'line' || m.t === 'unsaid' || m.t === 'reported'

export const says = (t: TalkView, text: string, bad: boolean): TalkView => ({ ...t, says: { n: (t.says?.n ?? 0) + 1, text, bad } })
/** What one message changes. "reported" is not among them: the site has to be asked first. */
export function hear(t: TalkView, m: Exclude<Down, { t: 'reported' }>, seat: number, now: number): TalkView {
  if (m.t === 'talk') return { ...t, on: m.on, sides: m.sides }
  if (m.t === 'unsaid') return says(t, NOT_SENT[m.why], true)
  const { t: _, ...line } = m, last = t.lines.at(-1)
  // The numbers begin again when the program was started again, and then its numbers for people mean somebody else.
  const had = last && line.n <= last.n ? { ...t, lines: [], muted: [] } : t
  return { ...had, lines: [...had.lines, { ...line, at: now, mine: line.seat === seat }].slice(-LINES_KEPT) }
}
export const mute = (t: TalkView, who: number, is: boolean): TalkView => ({ ...t, muted: is ? [...new Set([...t.muted, who])] : t.muted.filter((w) => w !== who) })
/** What he has said here lately. The program reads the next line together with these, and older ones have nothing to do with it. */
export const saidLately = (t: TalkView, now: number): string[] => t.lines.filter((l) => l.mine && now - l.at < LATELY).map((l) => l.text)
/** What is to be read. */
export const shown = (t: TalkView): readonly Heard[] => (t.muted.length ? t.lines.filter((l) => !t.muted.includes(l.who)) : t.lines)
