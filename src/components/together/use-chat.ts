'use client'

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import type { TalkTo } from '@/lib/chat-wire'
import { NOT_SENT } from '@/lib/chat-wire'
import type { Link, LinkView } from './link'
import { saidLately, shown, type Heard } from './talk'

// What the chat of this page is doing: open or not, who has the keyboard, what stands in the field. chat.tsx draws it.
//
// The game keeps its keys until somebody writes, and has them back when he is done: keys() in link.ts tells it both times.

/** So long a new line stays readable over the game. */
const STAYS = 9000
const OFF = 'ploot:chat'
const readOff = () => { try { return localStorage.getItem(OFF) === 'off' } catch { return false } }
const keepOff = (off: boolean) => { try { if (off) localStorage.setItem(OFF, 'off'); else localStorage.removeItem(OFF) } catch { /* storage is blocked, so it holds until the page is loaded again */ } }

export type Chat = ReturnType<typeof useChat>
export function useChat({ link, view, playing, covered, focusGame, onNote }: {
  link: Link | null; view: LinkView
  /** A match is on, so whoever has sent his line wants to play on. */ playing: boolean
  /** A sheet of the page lies over everything. */ covered: boolean
  focusGame: () => void; onNote: (text: string, tone?: 'plain' | 'bad') => void
}) {
  const { talk } = view
  const [off, setOff] = useState(false), [open, setOpen] = useState(false), [typing, setTyping] = useState(false)
  const [text, setText] = useState(''), [to, setTo] = useState<TalkTo>('all'), [problem, setProblem] = useState<{ text: string; bad: boolean } | null>(null)
  const input = useRef<HTMLInputElement>(null), panel = useRef<HTMLDivElement>(null), last = useRef('')
  /** The field gets the keyboard when the panel comes up. Not after a press on a phone: there it would bring up the keys over half of the game. */
  const wants = useRef(false)
  const there = talk.on, can = there && !off
  useEffect(() => setOff(readOff()), [])

  const show = useCallback((keyboard: boolean) => {
    void import('@/lib/chat').catch(() => {})
    wants.current = keyboard; setOpen(true)
    if (keyboard) input.current?.focus({ preventScroll: true })
  }, [])
  useEffect(() => { if (open && wants.current) { wants.current = false; input.current?.focus({ preventScroll: true }) } }, [open])
  const close = useCallback(() => { setOpen(false); setTyping(false); setProblem(null); focusGame() }, [focusGame])
  /** Somebody clicked into the game, or a sheet came up: the focus is where it belongs already. */
  const fold = useCallback(() => { setOpen(false); setTyping(false); setProblem(null) }, [])

  useEffect(() => { link?.keys(can && !covered, open && typing) }, [link, can, covered, open, typing])
  useEffect(() => { if (covered || !there) fold() }, [covered, there, fold])
  // The match begins. Who is in the middle of a line may finish it.
  const was = useRef(playing)
  useEffect(() => { if (was.current === playing) return; was.current = playing; if (playing && open && text === '') close() }, [playing, open, text, close])

  // Enter was pressed in the game. A press is behind it, or it is a game that wants the keyboard of the page for itself.
  const asked = useRef(talk.asked)
  useEffect(() => {
    if (asked.current === talk.asked) return
    asked.current = talk.asked
    if (can && !covered && navigator.userActivation?.isActive !== false) show(true)
  }, [talk.asked, can, covered, show])
  // And on the page around it, when nothing else has the focus.
  useEffect(() => {
    if (!can || covered || open) return
    const press = (e: KeyboardEvent) => { if (e.key === 'Enter' && !e.repeat && !e.defaultPrevented && document.activeElement === document.body) { e.preventDefault(); show(true) } }
    window.addEventListener('keydown', press)
    return () => window.removeEventListener('keydown', press)
  }, [can, covered, open, show])

  /** Where the focus went, a moment later: another window leaves it in the field, a click into the game does not. */
  const moved = () => {
    setTimeout(() => {
      if (panel.current?.contains(document.activeElement)) return
      setTyping(false)
      if (playing && document.activeElement?.tagName === 'IFRAME') fold()
    }, 0)
  }

  // Why a line did not go out, or that a report has arrived.
  const heard = useRef(talk.says?.n ?? 0)
  useEffect(() => {
    if (!talk.says || heard.current === talk.says.n) return
    heard.current = talk.says.n
    if (talk.says.bad && last.current) { const back = last.current; setText((t) => t || back) }
    last.current = ''
    if (open) setProblem(talk.says); else onNote(talk.says.text, talk.says.bad ? 'bad' : 'plain')
  }, [talk.says, open, onNote])

  const send = async (raw: string) => {
    const typed = raw === text
    if (!raw.trim()) return close()
    // The program checks every line again. This is only so that nobody waits for the answer.
    const read = await import('@/lib/chat').then((m) => m.readLine(raw, saidLately(talk, performance.now())), () => ({ text: raw.trim() }))
    if ('no' in read) return setProblem({ text: NOT_SENT[read.no], bad: true })
    if (!link?.chat(talk.sides ? to : 'all', read.text)) return setProblem({ text: 'Not connected right now. Send it again in a moment.', bad: true })
    if (typed) { last.current = raw; setText('') }
    setProblem(null)
    if (playing) close()
  }

  // ---- Lines over the game ----------------------------------------------------------------------

  const [, again] = useState(0), lines = off ? [] : shown(talk), now = performance.now(), fresh = there ? lines.filter((l) => now - l.at < STAYS) : []
  const next = fresh[0]?.at
  useEffect(() => {
    if (next === undefined) return
    const t = setTimeout(() => again((n) => n + 1), Math.max(50, next + STAYS - performance.now() + 20))
    return () => clearTimeout(t)
  }, [next])
  const [read, setRead] = useState(0), newest = lines.at(-1)?.n ?? 0
  useEffect(() => { if (open) setRead(newest) }, [open, newest])

  const muted: Heard[] = talk.muted.flatMap((who) => talk.lines.findLast((l) => l.who === who) ?? [])
  return {
    /** There is a chat here at all. */ there,
    /** The whole chat is muted on this device. */ off, turn(is: boolean) { keepOff(is); setOff(is) },
    open, show, close, panel: panel as RefObject<HTMLDivElement | null>, input: input as RefObject<HTMLInputElement | null>,
    onFocus: () => setTyping(true), onBlur: moved,
    text, write(t: string) { setText(t); setProblem(null) }, send, problem,
    to, setTo, sides: talk.sides, key: talk.key,
    lines, fresh, unread: !open && lines.some((l) => l.n > read && !l.mine), muted,
    mute: (who: number, is: boolean) => link?.mute(who, is), report: (n: number) => link?.report(n),
  }
}
