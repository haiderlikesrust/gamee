import type { Metadata } from 'next'
import { B, H, List, Note, P, Section, Shot, Table, To, Top, Turns } from '@/components/docs/parts'
import { docsPage } from '@/lib/docs-pages'
import { CUP_LIMITS } from '@/lib/types'
import { COIN_RULES_A_DAY, COIN_RUN_SECONDS, describeBuyback, describeContest, describeRulePay, describeSplit, POT_RULE } from '@/lib/rules'
import { EVENT_STEPS } from '@/lib/server/docs-facts'
import { COIN, CONTESTS, contestSaid, EXAMPLE, recipes, RULES, ruleSaid } from '@/lib/server/docs-examples'

export const metadata: Metadata = { title: 'Rules and rewards', description: docsPage('rules').line }

export default function RulesPage() {
  return (
    <>
      <Top slug="rules">You write what should happen, the way you would say it. The site turns it into a rule that every player can read. The coin in these examples is called {COIN}.</Top>

      <Section page="rules" id="sentence">
        <P>A rule has two halves: <B>when</B> something happens, and <B>then</B> what somebody gets. You can add for whom it is and how often it works.</P>
        <Shot name="rule" alt="A rule in the chapter Rules, shown as one sentence whose parts can be tapped">Tap any part of a finished sentence to change it.</Shot>
        <P>A game can have 20 rules. You write them before the launch or later in your studio under <B>Rules</B>, and they are free. What a game can notice depends on the game: a shooter knows a headshot, a race knows a clean lap. The page shows you the list.</P>
        <Note title="Nothing on the list fits?">Write it anyway. If the site does not know the moment yet, the rule waits, and the AI builds it into the game. The page of the game says when it works.</Note>
      </Section>

      <Section page="rules" id="examples">
        <P>What the site makes of a sentence depends on the game. “A boss” becomes “the armoured gunner” in the first example that pays coins, because that is what the boss of that starting game is called.</P>
        {RULES.map((group) => (
          <div key={group.title} className="pt-2">
            <h3 className="text-xl">{group.title}</h3>
            <ul className="mt-3 space-y-3">
              {group.rules.map(({ said, game }) => { const r = ruleSaid(said, game); return <Turns key={said} said={said} into={r.into} note={r.words ? 'The AI has to build this first. Until then the rule waits.' : undefined} /> })}
            </ul>
          </div>
        ))}
      </Section>

      <Section page="rules" id="coins">
        <P>A rule that pays coins always says “up to”. The coins come out of the prize pot, and trading fills it. If you do not change it, this holds: {describeRulePay(EXAMPLE.treasury, COIN)}</P>
        <List>
          <li>One player gets coins from rules {COIN_RULES_A_DAY} times a day at most.</li>
          <li>Only a run of {COIN_RUN_SECONDS} seconds or longer can bring coins.</li>
          <li>They are sent once a day at midnight UTC, or as often as you say, up to every hour.</li>
          <li>They begin when the AI has built the first version of your game. Before that no rule pays coins.</li>
          <li>A rule can only give. It can never take coins from a player.</li>
        </List>
        <P>A good amount is one that you could pay every day. Start small: raising it makes people happy, and lowering it does not.</P>
      </Section>

      <Section page="rules" id="contests">
        <P>In a contest the best players of a round share a part of the prize pot. A game can have up to four at the same time, with rounds from 10 minutes to 4 weeks. The first round begins when the AI has built the first version of your game. You can write one as well:</P>
        <ul className="space-y-3">{CONTESTS.map((c) => <Turns key={c} said={c} into={describeContest({ ...contestSaid(c).contest, boosts: false }, COIN).split('. ').slice(0, 2).join('. ').replace(/\.?$/, '.')} />)}</ul>
        <P>You also choose what counts (the best run or all runs added up), how the prize is divided, how many coins a winner has to hold, and whether a winner sits out the next round. {POT_RULE}</P>
      </Section>

      <Section page="rules" id="events">
        <P>An event happens once, at a time you pick. It pays from its own savings, and the prize is set aside when it starts. While it runs the game can be different: always night, thick fog, or twice as fast.</P>
        <Table label="How long ahead an event is announced" head={['It pays', 'Announced and lasting at least']} rows={EVENT_STEPS.map((s) => [`Up to ${s.share}% of the savings`, s.minutes === 60 ? 'An hour' : `${s.minutes} minutes`])} />
        <P>Up to {CUP_LIMITS.waiting} events can wait at the same time. You can plan the first one together with the launch, for example “one hour after the launch, for 30 minutes”. That hour then counts from the moment the first version of your game is there, because prizes start with it.</P>
      </Section>

      <Section page="rules" id="recipes">
        <P>Not sure where to begin? These three work as they are. You set them under <B>Money</B> and <B>Rules</B>.</P>
        {recipes().map((r) => (
          <div key={r.name} className="rounded-[24px] bg-surface p-5 sm:p-6">
            <H>{r.name}</H>
            <p className="mt-1 text-[16px] text-ink-2">{r.text}</p>
            <ul className="mt-4 list-disc space-y-2 pl-5 text-[16px] leading-relaxed text-ink-2 marker:text-ink-3">
              <li><B>Money:</B> {describeSplit(r.economy.treasury.fees, 'fees')}</li>
              {r.economy.treasury.contests.map((c) => <li key={c.id}><B>{c.name}:</B> {describeContest(c, COIN).split('. ')[0]}.</li>)}
              {r.says.map((s) => <li key={s}><B>Rule:</B> {ruleSaid(s, s.includes('golem') || s.includes('row') ? 'slasher' : 'fps').into}</li>)}
              {(r.economy.treasury.buybacks ?? []).map((b) => <li key={b.id}><B>Buyback:</B> {describeBuyback(b, COIN)}</li>)}
            </ul>
          </div>
        ))}
        <Note title="Only what is there can be paid">A new coin has an empty prize pot. Promise your players a rhythm, like “every 30 minutes”, and never a sum. What players see is in <To page="earn">Earn by playing</To>.</Note>
      </Section>
    </>
  )
}
