'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { api, ApiFailure, errorText, gamePath } from '@/lib/client'
import { CARE, CARES, DIRECT, type Care } from '@/lib/director'
import type { PlanView } from '@/lib/plan-view'
import type { Builder, GameDetail } from '@/lib/types'
import { useBrowser } from '../game/bits'
import { ruleKey, save } from '../rules/draft'
import { Choice, countOf, NumberField, TextButton } from '../rules/fields'
import { useKept } from '../rules/use-kept'
import { Button, ButtonLink, cx, useToast } from '../ui'
import type { Plan } from './use-plan'
import { MAKER, money, soundsLikeRule, sumOf, understand, type How } from './words'

const READ_MS = 500
const asText = (raw: unknown) => (typeof raw === 'string' ? raw : null)
interface RuleRead { rule: unknown; sentence: string | null; words: boolean; contest?: unknown; event?: unknown }

/** One box for everything a creator wants. What it becomes and what it can cost stands below it before anything is pressed. */
export function Say({ game, plan, view }: { game: GameDetail; plan: Plan; view: PlanView }) {
  const id = useId(), router = useRouter(), toast = useToast()
  // The same place as the box had before, so a wish that was half written is still there.
  const [kept, setKept] = useKept(`ploot:ask:${game.mint}`, asText)
  const [more, setMore] = useState(false)
  const [how, setHow] = useState<How>({})
  /** The creator does not mean what we read, and wants exactly these words. sure: also what we say cannot be built. */
  const [word, setWord] = useState(false)
  const [sure, setSure] = useState(false)
  const [wrong, setWrong] = useState<{ text: string; open?: boolean } | null>(null)
  const [rule, setRule] = useState<{ of: string; line: string } | null>(null)
  const zone = useBrowser(() => Intl.DateTimeFormat().resolvedOptions().timeZone, 'UTC')
  const box = useRef<HTMLTextAreaElement>(null)
  const text = kept ?? '', said = text.trim()
  const sum = how.most
  const badSum = sum === undefined ? undefined : !(sum >= CARE[how.care ?? view.build.care ?? 'normal'].least && sum <= DIRECT.most) ? `Between ${money(CARE[how.care ?? view.build.care ?? 'normal'].least)} and ${money(DIRECT.most)}.` : undefined
  const u = useMemo(() => understand(text, view, badSum ? { ...how, most: undefined } : how, zone, word), [text, view, how, zone, word, badSum])
  const isCard = !u || u.is === 'card'
  const write = (t: string) => { setKept(t || null); setWord(false); setSure(false); setWrong(null) }

  // Rules cost nothing, so the same reader as in the rulebook looks at it first. Without an answer it is a card.
  const maybeRule = !word && u?.is === 'card' && u.actions.length === 1 && soundsLikeRule(said, game.symbol)
  useEffect(() => {
    if (!maybeRule) return
    const stop = new AbortController()
    const t = setTimeout(() => {
      api<RuleRead>('/api/rules/read', { body: { text: said.slice(0, 300), slug: game.mint }, signal: stop.signal })
        .then((r) => setRule((r.rule && !r.words) || r.contest || r.event ? { of: said, line: r.sentence ?? 'A contest for your players.' } : null), () => {})
    }, READ_MS)
    return () => { clearTimeout(t); stop.abort() }
  }, [maybeRule, said, game.mint])
  const isRule = maybeRule && rule?.of === said ? rule : null

  const send = async () => {
    if (isRule) { save(ruleKey(game.mint), said); setKept(null); return router.push(`${gamePath(game.mint)}/studio/rules`) }
    if (!u?.actions.length || badSum || plan.busy) return void box.current?.focus()
    const r = await plan.send({ actions: u.actions, ...(sure && { meant: true }) })
    if (r === true) {
      setKept(null); setWord(false); setSure(false); setWrong(null); setHow({}); setMore(false)
      toast(u.is === 'card' ? 'It is on the plan.' : 'Saved.', 'good')
      box.current?.focus()
    } else if (r) setWrong({ text: errorText(r), open: r instanceof ApiFailure && ['open_line', 'refused'].includes(r.code ?? '') })
  }
  const base = sumOf(view, badSum ? { ...how, most: undefined } : how)

  return (
    <section aria-labelledby={id} className="rounded-card bg-surface p-5 sm:p-8">
      <form onSubmit={(e) => { e.preventDefault(); void send() }}>
        <h2 className="text-2xl sm:text-[30px]"><label id={id} htmlFor={`${id}-box`}>What should change?</label></h2>
        <textarea ref={box} id={`${id}-box`} rows={2} maxLength={DIRECT.cardText} value={text} aria-describedby={`${id}-says`} placeholder="Make the second boss slower, but let it throw rocks."
          onChange={(e) => write(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void send() } }}
          className="field-sizing-content mt-4 block max-h-80 min-h-24 w-full resize-none rounded-[22px] bg-sunken px-5 py-4 text-lg leading-relaxed outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ink dark:bg-line/50" />
        <div id={`${id}-says`} aria-live="polite" className="num mt-3 min-h-12 text-[15px] leading-relaxed text-ink-2 sm:text-base">
          {wrong ? <p role="alert" className="font-medium text-down">{wrong.text}</p>
            : isRule ? <p>This is a rule, and rules cost nothing: <span className="text-ink">{isRule.line}</span> You save it in your rulebook.</p>
              : <p className={cx((u?.is === 'refused' || u?.is === 'problem') && 'text-ink')}>{u?.line ?? 'Say it in your own words. The AI builds it into your game.'}{isCard && !badSum && <> It costs at most <b className="font-semibold text-ink">{money(u?.most ?? base.most)}</b>{u?.usually ?? base.usually}</>}</p>}
          {text.length > DIRECT.cardText * 0.7 && <p className="text-[13px] text-ink-3">{countOf(text, DIRECT.cardText)}</p>}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
          {u?.is === 'versions' ? <ButtonLink href={`${gamePath(game.mint)}/studio/versions${u.version ? `#v${u.version}` : ''}`} tone="ink" size="lg" className="max-sm:w-full">{u.button}</ButtonLink>
            : u?.is !== 'refused' && <Button type="submit" tone="ink" size="lg" className="max-sm:w-full" busy={plan.busy} disabled={said.length < 3 || (!isRule && (!u?.button || !!badSum))}>{isRule ? 'Open it in Rules' : u?.button ?? 'Put it on the plan'}</Button>}
          {(isRule || (u && !isCard) || wrong?.open) && <TextButton onClick={() => { setWord(true); if (wrong?.open || u?.is === 'refused') setSure(true); setWrong(null); box.current?.focus() }}>I did not mean it that way</TextButton>}
          {isCard && !isRule && !more && <TextButton className="sm:ml-auto" onClick={() => setMore(true)}>Spend more or less</TextButton>}
        </div>
        {isCard && !isRule && more && (
          <div className="mt-5 space-y-5 border-t border-line pt-5">
            <CareChoice value={how.care ?? view.build.care ?? 'normal'} onChange={(care) => setHow({ ...how, care })} />
            <div className="grid gap-5 sm:grid-cols-2">
              <NumberField label="Spend at most" before="$" decimals checked value={sum === undefined ? NaN : sum / 1e6} onChange={(n) => setHow({ ...how, most: Number.isFinite(n) ? Math.round(n * 1e6) : undefined })} error={badSum} hint={`Left empty it is ${money(CARE[how.care ?? view.build.care ?? 'normal'].most)}. What is not used stays with your game.`} />
              <Choice label="Which AI" value={how.by ?? view.build.by ?? view.builder} onChange={(by: Builder) => setHow({ ...how, by: by === (view.build.by ?? view.builder) ? undefined : by })} options={[{ id: 'claude', name: MAKER.claude }, { id: 'chatgpt', name: MAKER.chatgpt }]} />
            </div>
            <TextButton onClick={() => { setMore(false); setHow({}) }}>Back to the usual</TextButton>
          </div>
        )}
      </form>
    </section>
  )
}

/** How careful the AI works, with what each way costs at most. */
export function CareChoice({ value, onChange, label = 'How careful' }: { value: Care; onChange: (c: Care) => void; label?: string }) {
  return <Choice label={label} value={value} onChange={onChange} options={CARES.map((c) => ({ id: c, name: `${CARE[c].name}, ${money(CARE[c].most)}` }))} hint={`${CARE[value].line} At most ${money(CARE[value].most)} for one change.`} />
}
