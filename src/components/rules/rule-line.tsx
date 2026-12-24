'use client'

import { useEffect, useRef, useState } from 'react'
import { Button, cx } from '@/components/ui'
import { api, errorText } from '@/lib/client'
import type { BuybackSaid, Contest, LaunchCup, Rule } from '@/lib/types'
import { useDesk } from './context'
import { newRuleId } from './ids'
import { TimedOffer } from './timed-offer'

interface Read { rule: Rule | null; sentence: string | null; words: boolean; notes: string[]; problem: string | null; /** It was not a rule but one of these. */ contest?: Contest; event?: LaunchCup; buyback?: BuybackSaid }

const TYPING_MS = 450
const ENOUGH = 6

/**
 * The line where a rule is written the way somebody would say it. While typing it shows what was
 * understood. Enter adds it, and the line is empty again for the next one.
 */
export function RuleLine({ text, onText, onAdd }: { text: string; onText: (t: string) => void; onAdd: (r: Rule) => void }) {
  const { game, book: { economy: e } } = useDesk()
  const [read, setRead] = useState<{ of: string; got: Read } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [added, setAdded] = useState('')
  const line = useRef<HTMLTextAreaElement>(null)
  const names = (rows: { id: string; name: string }[]) => rows.filter((r) => r.name.trim()).map(({ id, name }) => ({ id, name }))
  const body = (said: string, final: boolean) => ({
    text: said, final, ...(/^[A-Z0-9]{2,10}$/.test(game.symbol) && { symbol: game.symbol }), ...(game.live ? { slug: game.live.mint } : { template: game.template }),
    economy: { items: names(e.items), tiers: names(e.tiers), groups: names(e.groups) },
  })
  const latest = useRef(body)
  latest.current = body
  const said = text.trim()

  useEffect(() => {
    if (said.length < ENOUGH) return
    const stop = new AbortController()
    const t = setTimeout(() => {
      // It asks again at every pause, so one that fails is no news.
      api<Read>('/api/rules/read', { body: latest.current(said, false), signal: stop.signal }).then((got) => setRead({ of: said, got }), () => {})
    }, TYPING_MS)
    return () => { clearTimeout(t); stop.abort() }
  }, [said])

  const add = async () => {
    if (said.length < 3 || busy) return void line.current?.focus()
    setBusy(true)
    setError(null)
    try {
      const got = await api<Read>('/api/rules/read', { body: latest.current(said, true) })
      if (got.contest || got.event || got.buyback) return setRead({ of: said, got })
      if (!got.rule) return setError(got.problem ?? 'We could not make a rule out of this. Try it in other words.')
      onAdd({ ...got.rule, id: newRuleId() })
      setAdded(`Added. ${got.sentence ?? ''} ${got.notes.join(' ')}`)
      onText('')
      setRead(null)
    } catch (x) {
      setError(errorText(x))
    } finally {
      setBusy(false)
      line.current?.focus()
    }
  }

  const got = said.length >= ENOUGH && read && (said === read.of || said.startsWith(read.of.slice(0, 12))) ? read.got : null
  return (
    <form onSubmit={(ev) => { ev.preventDefault(); void add() }}>
      <div className={cx('flex flex-wrap items-end gap-2 rounded-[24px] bg-sunken p-2 outline-ink has-[textarea:focus-visible]:outline-[2.5px] dark:bg-line/50', error && 'outline-2 outline-down')}>
        <textarea ref={line} rows={1} value={text} maxLength={300} aria-label="Write a rule in your own words" aria-invalid={error ? true : undefined} aria-describedby="rule-read" enterKeyHint="done" placeholder={`When a run ends, give 100 ${game.symbol} once a day`}
          onChange={(ev) => { onText(ev.target.value.replace(/\n/g, ' ')); setError(null); setAdded('') }}
          onKeyDown={(ev) => { if (ev.key === 'Enter' && !ev.nativeEvent.isComposing) { ev.preventDefault(); void add() } }}
          className="field-sizing-content min-h-12 min-w-0 flex-1 basis-60 resize-none bg-transparent px-3.5 py-2.5 text-lg leading-7 outline-none placeholder:text-ink-3" />
        <Button type="submit" tone="ink" size="md" busy={busy} disabled={said.length < 3} className="h-12! max-sm:w-full">Add this rule</Button>
      </div>
      <div id="rule-read" aria-live="polite" className="min-h-7 px-4 pt-2 text-[15px]">
        {error ? <p className="font-medium text-down">{error}</p>
          : got?.contest || got?.event || got?.buyback ? <div className="-mx-4 pt-1"><TimedOffer contest={got.contest} event={got.event} buyback={got.buyback} onTaken={() => { onText(''); setRead(null) }} />{got.notes.length > 0 && <p className="num mt-2 px-4 text-ink-2">{got.notes.join(' ')}</p>}</div>
          : got?.rule ? <p className="num text-ink-2"><span className="font-semibold text-ink">{got.words ? 'The AI will build:' : 'Understood:'}</span> {got.sentence}</p>
            : got?.problem ? <p className="text-ink-3">{got.problem}</p>
              : added && <p className="num text-up">{added}</p>}
      </div>
    </form>
  )
}
