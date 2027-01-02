import type { Metadata } from 'next'
import Link from 'next/link'
import { B, List, P, Section, Shot, Table, To, Top } from '@/components/docs/parts'
import { ButtonLink } from '@/components/ui'
import { DOCS, DOCS_FOR, docsPath } from '@/lib/docs-pages'
import { percentOf } from '@/lib/prizes'
import { tradeFees } from '@/lib/server/fees'
import { templatesOnDisk } from '@/lib/server/ai/templates'

export const metadata: Metadata = { title: 'Docs', description: 'How to launch a coin with its own game on Ploot, how players earn it, and what everything costs. With examples to copy.' }

export default async function DocsPage() {
  const { curve } = await tradeFees()
  return (
    <>
      <Top slug="">You launch a coin and describe a game. The AI builds the game, the coin is its money, and players can earn it by playing.</Top>
      <div className="mt-8 flex flex-wrap gap-3">
        <ButtonLink href={docsPath('launch')} tone="ink" size="lg">I want to launch a game</ButtonLink>
        <ButtonLink href={docsPath('earn')} tone="ghost" size="lg">I want to play and earn</ButtonLink>
      </div>

      <Section page="" id="idea">
        <P>Every coin on Ploot has its own game, and every game has its own coin. People trade the coin on pump.fun or right here, and each trade of a new coin pays pump.fun a fee of {percentOf(curve.totalBps)}. Of that, {percentOf(curve.creatorBps)} goes to the game and keeps it alive:</P>
        <List>
          <li><B>First it pays the AI.</B> Until the AI has built the first version of the game, all of it goes to building.</li>
          <li><B>Then it is divided.</B> Half still pays the AI, which builds the game further and repairs it. The other half fills the treasury of the game.</li>
          <li><B>The treasury pays the players.</B> The creator decides what it does: prizes, events, buybacks or more building.</li>
        </List>
        <P>Ploot adds no fee of its own.</P>
        <P>So a game with a lot of trading grows and pays quickly. A game without trading stays as it is, and pays little or nothing. <To page="money">Fees and costs</To> has the numbers.</P>
      </Section>

      <Section page="" id="quick">
        <List steps>
          <li><B>Name your coin.</B> Name, ticker and logo. Links and a first buy are optional.</li>
          <li><B>Describe the game</B> in a few sentences. Ploot picks the closest of its {templatesOnDisk().length} starting games.</li>
          <li><B>Set rules, or skip them.</B> You can change them at any time.</li>
          <li><B>Sign once in your wallet.</B> The coin is live on pump.fun, and the starting game is playable at once.</li>
          <li><B>Share the play link.</B> The AI builds the first version of your game, and then prizes start. While people trade, it goes on step by step.</li>
        </List>
        <Shot name="game" alt="The page of a game: a play window, the chart of its coin and what players can earn">The page of a game. The pictures in these docs come from a test copy of Ploot, so all coins, names and sums in them are made up.</Shot>
      </Section>

      <Section page="" id="pages">
        {(['creator', 'player'] as const).map((who) => (
          <div key={who} className="pt-2">
            <h3 className="text-xl">{DOCS_FOR[who]}</h3>
            <ul className="mt-3 grid gap-3 sm:grid-cols-2">
              {DOCS.filter((p) => p.for === who).map((p) => (
                <li key={p.slug}>
                  <Link href={docsPath(p.slug)} className="block h-full rounded-[24px] bg-surface px-6 py-5 transition hover:-translate-y-0.5">
                    <span className="block font-display text-xl font-semibold">{p.title}</span>
                    <span className="mt-1 block text-[16px] text-ink-2">{p.line}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
        <P>In a hurry? <To href="/how">How it works</To> explains the whole idea on one page.</P>
      </Section>

      <Section page="" id="site">
        <Table label="Other pages of the site" head={['Page', 'What you find there']} rows={[
          [<To key="e" href="/explore">Explore</To>, 'All coins with their games. Search them and sort them.'],
          [<To key="b" href="/building">Building now</To>, 'What the AI is working on at this moment, what comes next, and pictures from before and after a build.'],
          [<To key="s" href="/stats">Stats</To>, 'What was traded, what players have earned, and where the trading fee went.'],
          [<To key="t" href="/#starts">The starting games</To>, 'Free to play, alone or with others, without a wallet.'],
          [<To key="r" href="/earned">What you have earned</To>, 'Your own coins, game by game, and what is on its way.'],
          [<To key="m" href="/me">Your player page</To>, 'Your wins and best moments on a page you can share.'],
        ]} />
      </Section>
    </>
  )
}
