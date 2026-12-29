import type { Metadata } from 'next'
import { B, List, Note, P, Section, Table, To, Top } from '@/components/docs/parts'
import { STEP_TEXT } from '@/lib/step-text'
import { docsPage } from '@/lib/docs-pages'
import { feeShares, keptBack, newCoinShares, percentOf as pct, roughly, today } from '@/lib/prizes'
import { chain, REAL_LAUNCH_COST } from '@/lib/server/chain'
import { env } from '@/lib/server/env'
import { tradeFees } from '@/lib/server/fees'
import { MILESTONES, stepCost } from '@/lib/types'

export const metadata: Metadata = { title: 'Fees and costs', description: docsPage('money').line }
const usd = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`

const cap = (sol: number) => `${Math.round(sol).toLocaleString('en-US')} SOL`

export default async function MoneyPage() {
  const [fees, terms, solUsd] = await Promise.all([tradeFees(), chain().launchTerms(), chain().solUsd()]), e = env()
  const early = newCoinShares({ fees }, false), f = newCoinShares({ fees }), kept = 1 - e.OPS_HAIRCUT_BPS / 10_000
  const builds = (traded: number, bps = f.build) => (traded * bps * kept) / 10_000
  // The steps of the open market are many and close together. The first two, some in between and the last one say it all.
  const steps = fees.steps.filter((_, i, all) => i < 2 || i % 4 === 1 || i === all.length - 1)
  let sum = 0
  return (
    <>
      <Top slug="money">Nobody pays a monthly price. pump.fun takes a small fee on every trade and gives a part of it to the game. That part pays the AI and the players.</Top>

      <Section page="money" id="fee">
        <P>All coins launch and trade on pump.fun. It sets the fee, and it can change it. <B>Ploot adds no fee of its own.</B> This is what a new coin pays today:</P>
        <Table label="Where the fee goes" head={['Part', 'Until the first version', 'After it', 'What it is for']} rows={[
          ['pump.fun', pct(early.others), pct(f.others), 'It runs the market. This part never reaches Ploot.'],
          ['Building and fixing', pct(early.build), pct(f.build), 'The AI that builds this game, and running it.'],
          ['The treasury of the game', pct(early.treasury), pct(f.treasury), 'Prizes, events, building or buybacks. The creator decides.'],
          ['Together', pct(early.total), pct(f.total), 'The same for buying and selling.'],
        ]} />
        <P><B>The first version</B> is the first one that the AI has made for this game, tested and published. Until it is there, everything the game gets pays the AI, and nobody can win anything. After it the money is divided, and prizes start. That happens once and is never turned back.</P>
        <P>The money of one game is never used for another one.</P>
        <Note title="pump.fun is another company">Ploot uses its programs and is not its partner. By its own rules pump.fun can change its fees, and it can hand the fees of a coin to somebody else. Ploot cannot prevent that.</Note>
      </Section>

      <Section page="money" id="example">
        <P>An example. This much comes in when people have bought and sold for these sums, all trades added up:</P>
        <Table label="Fees at different amounts of trading" head={['Traded', 'Treasury of the game', 'For the AI to build with']} rows={[1000, 10_000, 50_000, 100_000].map((t) => [usd(t), usd((t * f.treasury) / 10_000), `about ${usd(Math.round(builds(t) * 100) / 100)}`])} />
        <P>This counts from the first version on. Before it the treasury gets nothing, and the AI gets about twice as much.{e.OPS_HAIRCUT_BPS > 0 && ` The last column is a little less than ${pct(f.build)}, because ${keptBack(e.OPS_HAIRCUT_BPS)}.`}</P>
        <Note title="An example, not a forecast">Many coins are hardly traded at all. Then little comes in, prizes are small and the game grows slowly or not at all.</Note>
      </Section>

      <Section page="money" id="build">
        <P>A full build has a budget of {usd(e.TARGET_BUDGET_USD)}. It is divided into steps, and a step begins when its money is there.{e.STARTER_BUDGET_USD > 0 && ` Ploot puts in the first ${usd(e.STARTER_BUDGET_USD)}. On a day with very many launches a new game gets it a little later, once its coin has earned its first fees.`}</P>
        <Table label="The build steps and what they cost" head={['Step', 'What you get', 'Costs', 'Traded until then']} rows={MILESTONES.map((m) => {
          const cost = stepCost(e.TARGET_BUDGET_USD, e.STARTER_BUDGET_USD, m.id)
          sum += cost
          const need = Math.max(0, sum - e.STARTER_BUDGET_USD)
          return [m.name, STEP_TEXT[m.id], usd(cost), need > 0 ? `about ${roughly(need / builds(1))}` : 'nothing yet']
        })} />
        <P>The last column is worked out with the fee of a new coin. On the open market it can be more or less, see <To page="money" section="curve">From launch to the open market</To>.</P>
        <P>You can add money to building from the treasury. Set the pot <B>building</B> higher, see <To page="holders" section="treasury">Divide the treasury</To>. Changes you ask for later have their own prices, see <To page="studio" section="care">How careful, and for how much</To>.</P>
        <P>A launch costs about {Number(REAL_LAUNCH_COST) / 1e9} SOL. It goes to Solana for the accounts of a new coin and for network fees, not to Ploot.</P>
        <P>These are free:</P>
        <List>
          <li>Changing rules, contests, tiers, the shop and how the game feels</li>
          <li>Locks, tests, the order of the plan, and going back to an older version</li>
          <li>Looking for bugs. Only a repair costs money.</li>
        </List>
      </Section>

      <Section page="money" id="curve">
        <P>pump.fun starts every coin in the same way and counts in SOL. A new coin starts at a market cap of <B>{cap(terms.startCapSol)}</B>, about {today(terms.startCapSol * solUsd)} today. Its price then follows a curve: every buy moves it up, every sale moves it down.</P>
        <P>At <B>{cap(terms.fullCapSol)}</B>, about {today(terms.fullCapSol * solUsd)} today, the curve is full and the coin <B>bonds</B>. pump.fun then moves it to PumpSwap, its open market, together with the money that was collected. Nobody can take that money out again. The move usually takes a moment, and nobody can trade during it. The game goes on as before.</P>
        <P>On the open market the fee depends on the market cap. Some of the steps, as they are today:</P>
        <Table label="The fee on the open market" head={['Market cap', 'Fee of a trade', 'For the game']} rows={steps.map((s) => [s.capSol > 0 ? `From ${cap(s.capSol)}` : 'From the move on', pct(s.totalBps), pct(feeShares({ totalBps: s.totalBps, creatorBps: s.creatorBps, protocolBps: 0, lpBps: 0 }, { fees }).game)])} />
        <Note title="Coins can lose all their value">Most new coins do. Only spend what you can afford to lose, whether you create one or buy one.</Note>
      </Section>
    </>
  )
}
