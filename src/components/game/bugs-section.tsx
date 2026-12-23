'use client'

import { useState } from 'react'
import { Button, Card, cx, Field, Sheet, useToast } from '@/components/ui'
import { api, errorText } from '@/lib/client'
import type { BugView, GameDetail } from '@/lib/types'
import { Ago, Until } from './bits'

const STATUS: Record<BugView['status'], { text: string; className: string }> = {
  open: { text: 'Waiting', className: 'text-ink' },
  fixing: { text: 'Being fixed', className: 'text-ink' },
  fixed: { text: 'Fixed', className: 'text-up' },
  ignored: { text: 'Not a bug', className: 'text-ink-3' },
}
const ORDER: BugView['status'][] = ['fixing', 'open', 'fixed', 'ignored']

/** Sends a report, or backs up an open one when the text is the same. */
async function report(slug: string, sessionId: string, version: number | null, message: string) {
  const detail = `Version ${version ?? 'unknown'}, window ${window.innerWidth}x${window.innerHeight}, ${navigator.userAgent}`
  await api(`/api/games/${slug}/bugs`, { body: { sessionId, source: 'player', message, detail } })
}

export function Bugs({ game, onReport, getSession, onSent }: { game: GameDetail; onReport: () => void; getSession?: () => Promise<string>; onSent?: () => void }) {
  const toast = useToast()
  const [all, setAll] = useState(false)
  const [backed, setBacked] = useState<string[]>([])
  const [sending, setSending] = useState<string | null>(null)
  const metoo = async (b: BugView) => {
    setSending(b.id)
    try {
      await report(game.slug, await getSession!(), game.versionN, b.message)
      setBacked((ids) => [...ids, b.id])
      onSent?.()
      toast('Thanks, that helps the AI pick what to fix.', 'good')
    } catch (e) {
      toast(errorText(e), 'bad')
    } finally {
      setSending(null)
    }
  }
  const bugs = [...game.bugs].sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status) || b.lastSeen - a.lastSeen)
  const shown = all ? bugs : bugs.slice(0, 5)
  return (
    <Card className="flex flex-col">
      <div className="flex items-center justify-between gap-4">
        <h3 className="text-xl">Known bugs</h3>
        <Button size="sm" className="h-10!" onClick={onReport}>Report a bug</Button>
      </div>
      <p className="mt-2 text-[15px] text-ink-2">
        The AI replays the game every hour and fixes what it can afford. What a player reports gets fixed once a second player has it too.
        {game.nextAutofixAt && <> Next check <Until ts={game.nextAutofixAt} due="is starting" />.</>}
      </p>
      {bugs.length === 0 ? <p className="mt-6 text-[15px] text-ink-3">Nothing broken right now. Crashes are reported on their own, you only need to tell us what looks wrong.</p> : (
        <ul className="mt-5 space-y-4">
          {shown.map((b) => (
            <li key={b.id} className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="text-[15px] leading-snug [overflow-wrap:anywhere]">{b.message}</p>
                <p className="num mt-0.5 text-[13px] text-ink-3">
                  {b.source === 'auto' ? 'Crash report' : 'From a player'}{b.count > 1 && `, seen ${b.count} times`}, <Ago ts={b.lastSeen} />
                </p>
              </div>
              {getSession && b.source === 'player' && b.status === 'open' && !backed.includes(b.id)
                ? <Button size="sm" className="h-10! shrink-0" busy={sending === b.id} onClick={() => void metoo(b)} aria-label={`I have this bug too: ${b.message}`}>Me too</Button>
                : <span className={cx('shrink-0 whitespace-nowrap text-[13px] font-semibold', STATUS[b.status].className)}>
                    {STATUS[b.status].text}{b.status === 'fixed' && b.fixedIn ? ` in version ${b.fixedIn}` : ''}
                  </span>}
            </li>
          ))}
        </ul>
      )}
      {bugs.length > 5 && <Button size="sm" tone="ghost" className="-ml-3.5 mt-3 h-10! self-start" onClick={() => setAll(!all)}>{all ? 'Show less' : `Show all ${bugs.length}`}</Button>}
    </Card>
  )
}

export function ReportSheet({ open, onClose, slug, getSession, version, onSent }: {
  open: boolean
  onClose: () => void
  slug: string
  /** The play session the report belongs to. Opens one when nothing has been played yet. */
  getSession: () => Promise<string>
  version: number | null
  onSent: () => void
}) {
  const toast = useToast()
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const send = async () => {
    const message = text.trim()
    if (message.length < 10) return setError('Write at least 10 characters so the AI knows what to look for.')
    setBusy(true)
    setError(null)
    try {
      await report(slug, await getSession(), version, message)
      setText('')
      onClose()
      onSent()
      toast('Thanks. The AI fixes it once a second player has it too.', 'good')
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet open={open} onClose={onClose} title="Report a bug">
      <form onSubmit={(e) => { e.preventDefault(); void send() }} className="space-y-5">
        <Field label="What went wrong?" hint="Say what you did and what happened. We add the game version, window size and browser." error={error}>
          {(p) => <textarea {...p} className={cx(p.className, 'min-h-32 resize-y py-3')} maxLength={300} value={text} onChange={(e) => setText(e.target.value)} placeholder="I jumped onto the second island and fell through it" />}
        </Field>
        <Button type="submit" tone="ink" busy={busy} className="w-full">Send report</Button>
      </form>
    </Sheet>
  )
}
