import type { Metadata } from 'next'
import { B, List, Note, P, Section, Table, To, Top } from '@/components/docs/parts'
import { STEP_TEXT } from '@/lib/step-text'
import { docsPage } from '@/lib/docs-pages'
import { env } from '@/lib/server/env'
import { tradeFees } from '@/lib/server/fees'
import { MILESTONES } from '@/lib/types'

export const metadata: Metadata = { title: 'Fees and costs', description: docsPage('money').line }
const pct = (bps: number) => `${bps / 100}%`
const usd = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`

export default function MoneyPage() {
  const f = tradeFees(), e = env(), builds = (traded: number) => (traded * f.opsBps * (1 - e.OPS_HAIRCUT_BPS / 10_000)) / 10_000
  let share = 0
  return (
    <>
      <Top slug="money">Nobody pays a monthly price. A small fee on every trade pays for the game, for the players and for the AI.</Top>

      <Section page="money" id="fee">
        <Table label="Where the fee goes" head={['Part', 'Of every trade', 'What it is for']} rows={[
          ['The treasury of the game', pct(f.treasuryBps), 'Prizes, events, building or buybacks. The creator decides.'],
          ['Building and fixing', pct(f.opsBps), 'The AI that builds this game, and running it.'],
          ['Meteora', pct(f.meteoraBps), 'The exchange. Its share is fixed.'],
          ['Together', pct(f.totalBps), 'The same for buying and selling.'],
        ]} />
        <P>The money of one game is never used for another one.</P>
      </Section>

      <Section page="money" id="example">
        <P>An example. This much comes in when people have bought and sold for these sums, all trades added up:</P>
        <Table label="Fees at different amounts of trading" head={['Traded', 'Treasury of the game', 'For the AI to build with']} rows={[500, 2000, 10_000, 50_000].map((t) => [usd(t), usd((t * f.treasuryBps) / 10_000), `about ${usd(Math.round(builds(t) * 100) / 100)}`])} />
        <P>The last column is a little less than {pct(f.opsBps)}, because {e.OPS_HAIRCUT_BPS / 100}% of it is kept back for changes in the price of SOL.</P>
        <Note title="An example, not a forecast">Many coins are hardly traded at all. Then little comes in, prizes are small and the game grows slowly or not at all.</Note>
      </Section>

      <Section page="money" id="build">
        <P>A full build has a budget of {usd(e.TARGET_BUDGET_USD)}. It is divided into steps, and a step begins when its money is there.{e.STARTER_BUDGET_USD > 0 && ` Ploot puts in the first ${usd(e.STARTER_BUDGET_USD)}.`}</P>
        <Table label="The build steps and what they cost" head={['Step', 'What you get', 'Costs', 'Traded until then']} rows={MILESTONES.map((m) => {
          share += m.share
          const cost = (e.TARGET_BUDGET_USD * m.share) / 100, need = Math.max(0, (e.TARGET_BUDGET_USD * share) / 100 - e.STARTER_BUDGET_USD)
          return [m.name, STEP_TEXT[m.id], usd(cost), `about ${usd(Math.ceil(need / builds(1) / 10) * 10)}`]
        })} />
        <P>You can add money to building from the treasury. Set the pot <B>building</B> higher, see <To page="holders" section="treasury">Divide the treasury</To>. Changes you ask for later have their own prices, see <To page="studio" section="care">How careful, and for how much</To>.</P>
        <P>These are free:</P>
        <List>
          <li>Changing rules, contests, tiers, the shop and how the game feels</li>
          <li>Locks, tests, the order of the plan, and going back to an older version</li>
          <li>Looking for bugs. Only a repair costs money.</li>
        </List>
      </Section>

      <Section page="money" id="curve">
        <P>A new coin starts at a market cap of <B>{usd(e.START_CAP_USD)}</B>. Until <B>{usd(e.BOND_CAP_USD)}</B> its price follows a curve: every buy moves it up, every sale moves it down. At {usd(e.BOND_CAP_USD)} the coin <B>bonds</B>. The money that was collected moves into a regular pool on Meteora and is locked there for good. Trading goes on with the same fee, and the game goes on as before.</P>
        <Note title="Coins can lose all their value">Most new coins do. Only spend what you can afford to lose, whether you create one or buy one.</Note>
      </Section>
    </>
  )
}
