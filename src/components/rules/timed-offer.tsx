'use client'

import type { BuybackSaid, Contest, LaunchCup } from '@/lib/types'
import { BuybackOffer, openBuyback, withBuyback } from './buyback-said'
import { contestLine, MOST_CONTESTS } from './contests'
import { useDesk } from './context'
import { Example, Examples } from './entry'
import { TextButton } from './fields'
import { newId } from './ids'
import { launchEventLine, useLaunchEvents } from './launch-events'

/** What was written as a rule and is a contest or an event. It is only offered, because a creator says what is paid. */
export function TimedOffer({ contest, event, buyback, onTaken }: { contest?: Contest; event?: LaunchCup; buyback?: BuybackSaid; onTaken: () => void }) {
  const { book: { economy: e, events }, change, game, goTo, showNew, terms } = useDesk()
  const { add, full } = useLaunchEvents()
  const go = () => { onTaken(); goTo('money') }
  if (buyback) {
    const open = openBuyback(buyback, e)
    if (!open) return <p className="text-[15px] text-ink-2">{buyback.note ?? 'Your game has this already.'} <TextButton className="ml-0! inline! min-h-0! py-0!" onClick={go}>Go to the money</TextButton></p>
    return <BuybackOffer said={open} terms={terms} title="This is about the money for buybacks. It counts once you add it." onTake={() => { go(); change(withBuyback(e, open, !!game.live, !!events?.length)) }} />
  }
  if (contest && e.treasury.contests.length < MOST_CONTESTS) {
    return (
      <Examples title="This is a contest, not a rule. It counts once you add it.">
        <Example name={contest.name} text={contestLine(contest, game.symbol)} onTake={() => {
          const mine = { ...contest, id: newId() }
          onTaken()
          goTo('money')
          change({ treasury: { ...e.treasury, contests: [...e.treasury.contests, mine] } })
          showNew(mine.id)
        }} />
      </Examples>
    )
  }
  if (event && !game.live && !full) {
    return (
      <Examples title="This is an event, not a rule. It counts once you add it.">
        <Example name={event.name} text={launchEventLine(event, game.symbol)} onTake={() => { onTaken(); add(event) }} />
      </Examples>
    )
  }
  return contest || event ? <p className="text-[15px] text-ink-2">{contest ? 'That is a contest, and this game has as many as it can have.' : 'That is an event. You plan it in the chapter Money.'} <TextButton className="ml-0! inline! min-h-0! px-0!" onClick={go}>Go to Money</TextButton></p> : null
}
