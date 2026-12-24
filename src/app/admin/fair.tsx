'use client'

import Link from 'next/link'
import { useState, type ReactNode } from 'react'
import { CopyAddress, StillLeft } from '@/components/game/bits'
import { Button, Pill, useToast } from '@/components/ui'
import { ago, api, coins, errorText, gamePath, shortAddress, usd, type ApiState } from '@/lib/client'
import { COUNTED_LINES, ROUND_LINES, type DoubtView, type FairGame, type FairOrder, type FairView } from '@/lib/fair-wire'
import type { Alert } from './safety'

// Runs that would have won and were not paid: they came out differently when our side played them again, had no tape, or
// came so many at once that we did not get to them. Somebody else has the place, and no coins are set aside for them.

const count = (n: number, one: string, many = `${one}s`) => `${coins(n)} ${n === 1 ? one : many}`
const PAY_NONE = 'Without a press from you nothing is paid, and after 30 days a line is closed. The player reads all of that.'
/** "3 of 12 runs of this version came out differently when we played them again." */
const differs = ({ runs, other }: { runs: number; other: number }) =>
  !runs ? 'No other run of this version was played again yet.' : `${other === 0 ? 'None' : other} of ${count(runs, 'run')} of this version came out differently when we played ${runs === 1 ? 'it' : 'them'} again.`
/** A round that is over for longer than this waits for more than a few tapes. */
const LONG = 20 * 60_000

/** For the top of the page. Null means that nobody has to do anything. */
export function fairAlerts(v: FairView | undefined): Alert[] {
  if (!v) return []
  const out: Alert[] = [], same = v.same.reduce((n, s) => n + s.runs, 0)
  if (same) out.push({ bad: true, title: `${count(same, 'run')} came out the same after all`, text: 'We got to them too late for their round. One press pays them out of the pot of their game. The list is below, under “Runs to look at”.' })
  if (v.total > same) out.push({ bad: true, title: `${count(v.total - same, 'run')} ${v.total - same === 1 ? 'waits' : 'wait'} for your look`, text: 'They would have won and did not come out the same on our side. Somebody else has their place, and nothing is locked. The list is below, under “Runs to look at”.' })
  if (v.queue.trouble) out.push({ bad: true, title: 'Runs are not played again right now, so new rounds cannot be paid', text: v.queue.trouble })
  else if (v.rounds.since && Date.now() - v.rounds.since > LONG) out.push({ bad: true, title: `${count(v.rounds.waiting, 'round')} ${v.rounds.waiting === 1 ? 'is' : 'are'} over and not paid yet`, text: 'Their best runs are still being played again. That takes some minutes, or half an hour when very many came in at once.' })
  return out
}

export function FairSection({ state: { data, error, refresh } }: { state: ApiState<FairView> }) {
  const toast = useToast()
  const [sending, setSending] = useState<string | null>(null)
  /** What the server said after a press. It is newer than what the page has, until the next look. */
  const [after, setAfter] = useState<{ was: FairView | undefined; now: FairView } | null>(null)
  const view = after && after.was === data ? after.now : data

  const send = async (key: string, order: FairOrder, said: string) => {
    setSending(key)
    try {
      const now = await api<FairView>('/api/admin/fair', { body: order })
      setAfter({ was: data, now })
      toast(now.done?.left ? `${count(now.done.paid, 'run')} paid. The pot cannot pay the other ${coins(now.done.left)} in full right now, so they stay on the list.` : said, 'good')
    } catch (e) {
      toast(errorText(e), 'bad')
      void refresh()
    } finally {
      setSending(null)
    }
  }

  return (
    <section className="mt-10" aria-labelledby="fair">
      <h2 id="fair" className="text-2xl">Runs to look at</h2>
      {!view ? <p className="mt-2 text-ink-2">{error ? `The list did not load. ${error.message}` : 'Loading.'}</p> : (
        <>
          {view.same.map((s) => <Same key={s.game.id} of={s} sending={sending} send={send} />)}
          {view.games.filter((g) => g.atFault).map((g) => <AtFault key={`${g.game.id}-${g.version}`} of={g} sending={sending} send={send} />)}
          {view.games.filter((g) => g.unproven.runs >= SEVERAL).map((g) => <Unproven key={`${g.game.id}-${g.version}`} of={g} sending={sending} send={send} />)}
          {view.doubts.length === 0 ? <p className="mt-2 text-ink-2">Nothing to look at. Whoever wins with a run alone is played again on our side, and only a run that gives the same score takes a place that pays.</p> : (
            <ul className="mt-3 divide-y divide-line rounded-card bg-surface px-6 lg:px-8">
              {view.doubts.map((d) => <Doubt key={d.id} of={d} sending={sending} send={send} />)}
            </ul>
          )}
          <p className="num mt-3 max-w-[80ch] text-sm text-ink-3">
            {view.total > view.doubts.length && `These are the first ${view.doubts.length} of ${coins(view.total)}. The next ones come up when these are decided. `}{view.total > COUNTED_LINES && `Everything above by game counts the first ${coins(COUNTED_LINES)} of them, and so does each press. `}{view.more > 0 && `${coins(view.more)} more in the last 30 days got no line, because one round had more than ${ROUND_LINES} of them. `}{view.doubts.length > 0 && `${PAY_NONE} `}
            {view.rounds.waiting ? `${count(view.rounds.waiting, 'round')} ${view.rounds.waiting === 1 ? 'is' : 'are'} over and ${view.rounds.waiting === 1 ? 'waits' : 'wait'} until its best runs were played again. ` : ''}{view.queue.waiting ? `${count(view.queue.waiting, 'run')} ${view.queue.waiting === 1 ? 'waits' : 'wait'} to be played again. ` : ''}
            {count(view.tapes.count, 'tape')} on the disk, {coins(view.tapes.mb)} of at most {coins(view.tapes.mostMb)} MB.
          </p>
        </>
      )}
    </section>
  )
}

/** Counted by players, because one player can send many odd runs. Our own test counts more than all of them. */
const why = (g: FairGame) => (g.tested === false ? 'It did not come out the same in our own test.' : `A run of ${g.differing} of ${count(g.players, 'player')} came out differently when we played it again.`)
type Send = (key: string, order: FairOrder, said: string) => Promise<void>
/** From this many runs on there is one press for all of them. */
const SEVERAL = 3
const FROM_POT = 'The coins come out of the pot of the game, after everything that other players were promised.'

/** The text of a box and a button that asks once more before it does anything. */
function Box({ title, children, question, yes, tone, press, busy, off, onYes }: { title: ReactNode; children: ReactNode; question: string; yes: string; tone: 'ink' | 'danger'; /** Null: there is nothing to press. */ press: string | null; busy: boolean; off: boolean; onYes: () => void }) {
  const [asking, setAsking] = useState(false)
  return (
    <div className="mt-3 flex flex-col gap-4 rounded-card bg-sunken p-6 sm:flex-row sm:items-center sm:gap-8 lg:px-8">
      <div className="min-w-0 flex-1">
        <h3 className="num text-lg">{title}</h3>
        {children}
        {asking && <p role="status" className="num mt-3 font-medium">{question}</p>}
      </div>
      {press && (asking ? (
        <div className="flex shrink-0 gap-2">
          <Button autoFocus tone={tone} busy={busy} disabled={off} onClick={onYes}>{yes}</Button>
          <Button onClick={() => setAsking(false)}>Leave it</Button>
        </div>
      ) : <Button tone={tone === 'ink' ? 'ink' : undefined} className="shrink-0 self-start sm:self-center" onClick={() => setAsking(true)}>{press}</Button>)}
    </div>
  )
}

/** We were too late with them, and then they were right. */
function Same({ of: s, sending, send }: { of: FairView['same'][number]; sending: string | null; send: Send }) {
  const key = `same-${s.game.id}`
  return (
    <Box title={<><Game of={s.game} />: {count(s.runs, 'run')} came out the same after all</>} press={s.runs === 1 ? 'Pay it' : `Pay all ${coins(s.runs)}`} tone="ink" yes={`Yes, pay ${s.runs === 1 ? 'it' : 'them'}`} busy={sending === key} off={!!sending}
      question={`Pay ${count(s.runs, 'run')}, up to ${coins(s.coins)} ${s.game.symbol} in all? That cannot be taken back.`} onYes={() => void send(key, { do: 'paySame', game: s.game.id }, `${count(s.runs, 'run')} of ${s.game.name} ${s.runs === 1 ? 'is' : 'are'} paid now.`)}>
      <p className="num mt-1 max-w-[80ch] text-[15px]">We got to {s.runs === 1 ? 'it' : 'them'} too late for {s.runs === 1 ? 'its' : 'their'} round, and then {s.runs === 1 ? 'it' : 'they'} gave the same score. {FROM_POT}</p>
    </Box>
  )
}

/** One person can make many wallets, and then the list is full of them. */
function Unproven({ of: g, sending, send }: { of: FairGame; sending: string | null; send: Send }) {
  const key = `no-${g.game.id}-${g.version}`, { runs, wallets } = g.unproven
  return (
    <Box title={<><Game of={g.game} />, version {g.version}: {count(runs, 'run')} with nothing to prove them</>} press={`Do not pay these ${coins(runs)}`} tone="danger" yes="Yes, pay none of them" busy={sending === key} off={!!sending}
      question={`Close ${count(runs, 'line')}? Their players read that we could not confirm the run. That cannot be taken back.`} onYes={() => void send(key, { do: 'noGame', game: g.game.id, version: g.version }, `${count(runs, 'line')} closed. Nothing was paid.`)}>
      <p className="num mt-1 max-w-[80ch] text-[15px]">{wallets === 1 ? 'They belong to one wallet that has' : `They belong to ${coins(wallets)} wallets that have`} never sent us a run of this game that came out the same. Each has no tape, a tape that does not fit, the presses of another player{g.never >= SEVERAL && g.tested ? ', or another score when we played it again' : ''}. That can still be bad luck, so look at one or two first.</p>
    </Box>
  )
}

/** The game does not come out the same, so its players cannot be blamed. When our own test of it is fine that is less certain. */
function AtFault({ of: g, sending, send }: { of: FairGame; sending: string | null; send: Send }) {
  const key = `${g.game.id}-${g.version}`, doubt = g.tested === true
  return (
    <Box title={<><Game of={g.game} />, version {g.version}: {doubt ? 'many runs come out differently' : 'the game is at fault'}</>} press={g.waiting === 0 ? null : g.waiting === 1 ? 'Pay the one with another score' : `Pay all ${g.waiting} with another score`} tone="ink" yes={`Yes, pay ${g.waiting === 1 ? 'it' : 'them'}`} busy={sending === key} off={!!sending}
      question={`Pay ${count(g.waiting, 'run')}, up to ${coins(g.coins)} ${g.game.symbol} in all? That cannot be taken back.`} onYes={() => void send(key, { do: 'payGame', game: g.game.id, version: g.version }, `${count(g.waiting, 'run')} of ${g.game.name} ${g.waiting === 1 ? 'is' : 'are'} paid now.`)}>
      <p className="num mt-1 max-w-[80ch] text-[15px]">{why(g)} {doubt ? 'It came out the same in our own test, so be careful.' : 'That says nothing against its players.'} The AI has it on its list, and until then whoever would win in it comes to you.</p>
      {g.never >= SEVERAL && <p className="num mt-1 max-w-[80ch] text-[15px] font-medium">{g.never === g.differing ? `None of these ${coins(g.never)} players has` : `${coins(g.never)} of these players have not`} had a single run here that came out the same. {doubt ? 'They can all be one person with many wallets. Look at their tapes before you pay them all.' : 'If they came all at once, look at their tapes first.'}</p>}
      {g.others > 0 && <p className="num mt-1 max-w-[80ch] text-[15px]">{g.others === 1 ? 'One run here is on the list' : `${g.others} runs here are on the list`} for another reason, such as no tape. Look at {g.others === 1 ? 'it' : 'them'} below.</p>}
    </Box>
  )
}

const CAME = { same: 'It gave the same score when we played it later.', other: 'It gave another score when we played it later.' } as const
function Doubt({ of: d, sending, send }: { of: DoubtView; sending: string | null; send: Send }) {
  const [asking, setAsking] = useState<'pay' | 'no' | null>(null)
  const busy = sending === d.id, all = d.now >= d.coins
  const amount = `${coins(d.coins)} ${d.game.symbol}`, now = `${coins(d.now)} ${d.game.symbol}`
  return (
    <li className="flex flex-col gap-x-10 gap-y-5 py-6 lg:flex-row">
      <div className="min-w-0 flex-1">
        <h3 className="num flex min-h-7 flex-wrap items-center gap-x-3 gap-y-1 text-lg"><span><Game of={d.game} />, {d.text}</span><Pill><span className="num"><StillLeft ts={d.until} /></span></Pill></h3>
        <p className="num text-[15px] text-ink-2"><CopyAddress value={d.wallet} label="Address" className="-my-2" /> would have won {amount}, about {usd(d.usd)}. Its round was settled {ago(d.at)}, version {d.version}.</p>
        <ul className="mt-3 max-w-[80ch] space-y-1">{d.reasons.map((r) => <li key={r} className="font-medium">{r}</li>)}{d.came && <li className="font-medium">{CAME[d.came]}</li>}</ul>
        {d.notes.length > 0 && <ul className="mt-1 max-w-[80ch] space-y-1 text-[15px] text-ink-2">{d.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
        <dl className="num mt-4 flex flex-wrap gap-x-10 gap-y-3">
          <Fact name="Their score">{d.score === null ? 'Not one run' : coins(d.score)}</Fact>
          <Fact name="Played again by us">{d.ours !== null ? coins(d.ours) : d.tape ? 'No score' : 'Not possible'}</Fact>
          <Fact name="Tape">{d.tape ? `${minutes(d.tape.minutes)}, ${count(d.tape.runs, 'run')}, ${coins(Math.ceil(d.tape.kb))} KB` : 'None'}</Fact>
          <Fact name="The pot can pay now">{all ? 'All of it' : d.now ? `${now} of it` : 'Nothing'}</Fact>
        </dl>
        <p className="num mt-3 text-[15px] text-ink-2">{differs(d.differs)}</p>
      </div>
      <div className="shrink-0 lg:w-64">
        {asking ? (
          <div role="group" aria-label={asking === 'pay' ? 'Pay this run' : 'Do not pay this run'}>
            <p className="num text-[15px]">{asking === 'pay' ? <>Send {all ? amount : <>{now} and not {amount}, because the pot has no more for it,</>} to <span className="whitespace-nowrap">{shortAddress(d.wallet)}</span>? That cannot be taken back.</> : 'The player reads that we could not confirm the run. Nothing is paid, and that cannot be taken back.'}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button autoFocus tone={asking === 'pay' ? 'ink' : 'danger'} busy={busy} disabled={!!sending} onClick={() => void send(d.id, { do: asking, id: d.id }, asking === 'pay' ? `${all ? amount : now} goes out now.` : 'Not paid.')}>{asking === 'pay' ? 'Yes, pay' : 'Yes, do not pay'}</Button>
              <Button onClick={() => setAsking(null)}>Back</Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2 lg:justify-end">
            <Button tone="ink" disabled={!d.now} onClick={() => setAsking('pay')}>Pay</Button>
            <Button onClick={() => setAsking('no')}>Do not pay</Button>
            {!d.now && <p className="w-full text-[15px] text-ink-2 lg:text-right">The pot has nothing free for it right now. Try again when it has filled up.</p>}
          </div>
        )}
      </div>
    </li>
  )
}

const minutes = (m: number) => { const n = m < 10 ? Math.round(m * 10) / 10 : Math.round(m); return m < 1 ? `${Math.max(1, Math.round(m * 60))} seconds` : n === 1 ? '1 minute' : `${n} minutes` }
const Game = ({ of }: { of: DoubtView['game'] }) => <Link href={gamePath(of.mint)} className="underline-offset-4 hover:underline">{of.name}</Link>
const Fact = ({ name, children }: { name: string; children: ReactNode }) => <div><dt className="text-sm text-ink-3">{name}</dt><dd className="font-semibold">{children}</dd></div>
