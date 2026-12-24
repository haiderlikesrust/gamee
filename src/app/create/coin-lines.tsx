import type { ReactNode } from 'react'
import { contestLine, MOST_CONTESTS, offeredContest } from '@/components/rules/contests'
import { dryPrizes } from '@/components/rules/earn-ways'
import { TextButton } from '@/components/rules/fields'
import { newId } from '@/components/rules/ids'
import { LooseLines } from '@/components/rules/loose'
import { halfToPrizes } from '@/lib/split'
import { cx } from '@/components/ui'
import { coinLinesOf, contestsOf, looseOf, notesOf, type Loose, type Talk } from '@/lib/brief'
import { lengthOf } from '@/lib/limits'
import { runsByItself, undecided } from '@/lib/rules'
import type { BuybackSaid, Contest, Economy } from '@/lib/types'

/** The rulebook with this contest in it. When nothing goes to prizes, half does from then on, or there would be nothing to win. The page says so before the press. */
export function withContest(e: Economy, c: Contest, buyback?: BuybackSaid, asked?: Contest[]): Economy {
  const treasury = { ...e.treasury, contests: [...e.treasury.contests, { ...c, id: newId() }] }
  return { ...e, treasury: dryPrizes(runsByItself({ ...e, treasury }, false, buyback, asked), null, '') ? halfToPrizes(treasury) : treasury }
}

export interface Said {
  /** Contests that can be added with one press. says: how it differs from what was asked for. */
  contests: { contest: Contest; words: string[]; says?: string }[]
  /** Words that no contest was made of. The next step has a rule or an event for them. */
  rest: string[]
  /** Words with a sentence about them, because the site can do them only another way. */
  notes: { wish: string; says: string }[]
  /** Words that nothing came from. */
  loose: Loose[]
}

const bare = (s: string) => ` ${s.toLowerCase().replace(/[^\p{L}\p{N}%]+/gu, ' ').trim()} `
const about = (a: string, b: string) => bare(a).includes(bare(b)) || bare(b).includes(bare(a))

/** Everything that was said about who earns coins, and every word of it in one place only. Null when nothing was. */
export function coinsOf(talk: Talk): Said | null {
  const loose = looseOf(talk), told = notesOf(talk).filter((n) => n.id === 'rule')
  const contests = contestsOf(talk).map(({ offer, words }) => { const says = told.filter((n) => words.some((w) => about(n.wish, w))).map((n) => n.says); return { contest: offeredContest(offer), words, ...(says.length > 0 && { says: says.join(' ') }) } })
  const notes = told.filter((n) => !contests.some((c) => c.words.some((w) => about(n.wish, w))))
  const rest = coinLinesOf(talk).filter((line) => !loose.some((l) => l.words === line) && !contests.some((c) => c.words.includes(line)) && !notes.some((n) => about(n.wish, line)))
  return contests.length + rest.length + notes.length + loose.length ? { contests, rest, notes, loose } : null
}

const Row = ({ words, children, action }: { words: string[]; children: ReactNode; action?: ReactNode }) => (
  <li className={cx('flex flex-wrap items-center gap-x-6', action ? 'py-1.5' : 'py-2.5')}>
    <p className="num min-w-0 flex-1 basis-60 text-pretty leading-snug text-ink-2 [overflow-wrap:anywhere]"><b className="font-semibold text-ink">“{words.join('”, “')}”</b> {children}</p>
    {action}
  </li>
)

/**
 * What was said about who earns coins, as one list under the brief. Whoever launches from here never sees the next step, so
 * a contest of the description counts from the launch, one that came up in the questions can be added with one press, and words
 * that nothing came from can be made a rule.
 */
export function CoinLines({ contests, rest, notes, loose, economy, symbol, buyback, asked, onChange, onMake, onNothing }: Said & {
  economy: Economy; symbol: string; /** What the description says about buybacks. */ buyback?: BuybackSaid; /** The contests it asks for. */ asked?: Contest[] | undefined; onChange: (next: Economy) => void; onMake: (line: Loose) => void; onNothing: (words: string) => void
}) {
  const mine = economy.treasury.contests, dry = dryPrizes(runsByItself(economy, false, buyback, asked), null, 'there is nothing to win')
  const there = (c: Contest) => mine.find((x) => lengthOf(x) === lengthOf(c))
  /** Counts because the creator wrote it, as long as they have not divided the money themselves. */
  const itself = (c: Contest) => (undecided(economy.treasury) ? runsByItself(economy, false, buyback, asked).treasury.contests.find((x) => x.id.startsWith('said-') && lengthOf(x) === lengthOf(c)) : undefined)
  // One sentence can ask for two contests. The second one goes by its name.
  const named = contests.map(({ contest, words }, i) => (words.length && !contests.slice(0, i).some((c) => c.words.some((w) => words.includes(w))) ? words : [contest.name]))
  const many = rest.length > 1
  return (
    <LooseLines lines={loose} onMake={onMake} onNothing={onNothing} label="What was said about coins">
      {contests.map(({ contest, says }, i) => {
        const set = there(contest), auto = set ? undefined : itself(contest), full = mine.length >= MOST_CONTESTS
        return auto
          ? <Row key={lengthOf(contest)} words={named[i]!}>counts from the launch. {contestLine(auto, symbol)}{says && ` ${says}`} You can change it in the next step.</Row>
          : set
          ? <Row key={lengthOf(contest)} words={named[i]!}>is in your rules. {contestLine(set, symbol)} You can change it in the next step.{dry && ` ${dry}`}</Row>
          : <Row key={lengthOf(contest)} words={named[i]!} action={!full && <TextButton aria-label={`Add this contest: ${contest.name}`} onClick={(e) => { const list = e.currentTarget.closest('ul'); onChange(withContest(economy, contest, buyback, asked)); list?.focus({ preventScroll: true }) }}>Add this contest</TextButton>}>
              is not set yet. {contestLine(contest, symbol)}{says && ` ${says}`}{full ? ` ${MOST_CONTESTS} contests is the most a game can have.` : dry && ' Half of what comes in then goes to prizes.'}
            </Row>
      })}
      {rest.length > 0 && <Row words={rest}>{economy.rules.some((r) => r.then.some((t) => t.do === 'coins')) ? `${many ? 'wait' : 'waits'} in the next step, as far as your rules do not have ${many ? 'them' : 'it'} yet.` : `${many ? 'are' : 'is'} not set yet. The next step has what fits, and nothing pays before you add it there.`}</Row>}
      {notes.map((n) => <Row key={n.says} words={[n.wish]}>{n.says}</Row>)}
    </LooseLines>
  )
}
