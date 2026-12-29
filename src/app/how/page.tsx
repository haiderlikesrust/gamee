import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import { MoneyFlow } from '@/components/money-flow'
import { RuleBuilder } from '@/components/rule-sentence'
import { Page } from '@/components/shell'
import { ButtonLink } from '@/components/ui'
import { REPORT_DAYS } from '@/lib/chat-wire'
import { ROUND_LENGTH } from '@/lib/limits'
import { COIN_RULES_A_DAY, POT_RULE } from '@/lib/rules'
import { newCoinShares, percentOf, today } from '@/lib/prizes'
import { chain } from '@/lib/server/chain'
import { env, roomsAt } from '@/lib/server/env'
import { tradeFees } from '@/lib/server/fees'
import { ofTrades } from '@/lib/split'
import { payoutsOn, payoutsPaused } from '@/lib/server/games'
import { DUST } from '@/lib/server/treasury'
import { siteStates } from '@/lib/server/plugins/settings'
import { GAMES_SHOW_SPOTS } from '@/lib/types'
import { Milestones } from './milestones'

export const metadata: Metadata = {
  title: 'How it works',
  description: 'Where the coins that players earn come from, what a trade pays for, how a rule works, what each build step costs, and what can go wrong.',
}

const dollars = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`

export default async function HowPage() {
  const e = env(), [fees, terms, solUsd] = await Promise.all([tradeFees(), chain().launchTerms(), chain().solUsd()])
  const { treasury, build } = newCoinShares({ fees }), { curve } = fees, together = roomsAt() !== null
  /** Rounded, because the price of SOL moves all the time. */
  const cap = (sol: number) => `${Math.round(sol)} SOL, about ${today(sol * solUsd)} today`
  const packs = GAMES_SHOW_SPOTS ? siteStates()['collector-crypt'].mode : 'off'
  const every = e.AUTOFIX_INTERVAL_MINUTES === 60 ? 'every hour' : `every ${e.AUTOFIX_INTERVAL_MINUTES} minutes`
  return (
    <Page className="pt-4 sm:pt-6">
      <h1 className="max-w-4xl text-[44px] leading-none tracking-[-0.03em] sm:text-6xl lg:text-[68px]">The coin pays for the game. The game gives the coin a use.</h1>
      <ol className="mt-10 grid gap-x-10 gap-y-7 sm:grid-cols-2 lg:grid-cols-4">
        <Step title="Launch the coin">It goes live on pump.fun like every coin there, at a market cap of {cap(terms.startCapSol)}. You can buy first.</Step>
        <Step title="Describe the game">Ploot starts from the closest game in its library, so there is something to play at once.</Step>
        <Step title="People trade">Every buy and sell of a new coin pays pump.fun a {percentOf(curve.totalBps)} fee. Of that, {percentOf(curve.creatorBps)} goes to this game. Ploot adds no fee.</Step>
        <Step title="The AI builds, then players earn">First all of the game’s part pays the AI. Once the first version is built, half of it goes on building, and the creator decides how much of the other half players can earn, in the coin.</Step>
      </ol>

      <Chapter id="money" title="Follow a trade" text="pump.fun takes the fee and pays the game its part. The second bar is the thin slice, enlarged.">
        <MoneyFlow fees={fees} />
        <div className="mt-8 grid gap-x-12 gap-y-7 px-1 md:grid-cols-3">
          <Point title="Pots never mix">From the first version on, each part goes into a pot of its own in the moment it comes in. Neither the creator nor the AI can turn prize money into something else later.</Point>
          <Point title="Players are paid in the coin">The pot first buys the game’s coin on the market, then pays it to the players who earned it. {payoutsOn() ? 'Everybody can see each payment on the game’s page.' : 'Payouts are switched off on this site right now.'}</Point>
          <Point title="Buybacks">The pot buys the game’s coin on the market and takes it out of the supply for good. The creator decides how much goes there and when it is used, for example every hour or every 100 matches. If they do not say when, it happens by itself.</Point>
        </div>
      </Chapter>

      <Chapter id="earn" title="Where do the coins that players earn come from?" text="Only from two places: the fees that people pay when they trade the coin, and what players spend in the shop of the game. No new coins are made for it. Prizes start when the AI has built the first version of a game.">
        <div className="grid gap-x-12 gap-y-7 rounded-card bg-surface p-5 sm:p-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
          <div>
            <h3 className="text-2xl">Little trading, little to earn</h3>
            <p className="mt-2 max-w-[56ch] text-ink-2">Two games with the same rules: both put half of their share into prizes, and a contest pays a tenth of that pot each day. The first version is built, so prizes are open. This is what the first day pays, before the {percentOf(curve.totalBps)} fee for buying the coins.</p>
            <p className="mt-3 max-w-[56ch] text-ink-2">These are examples, not a forecast. A small game pays cents or nothing: with less than {Number(DUST) / 1e9} SOL no coins are bought, and the money stays in the pot. Every game shows what is really in it at that moment.</p>
          </div>
          <dl className="num grid content-center gap-3 sm:grid-cols-2">
            {[10_000, 100_000].map((traded) => (
              <div key={traded} className="rounded-[22px] bg-sunken px-5 py-4 dark:bg-line/50">
                <dt className="text-[15px] text-ink-2">{dollars(traded)} traded</dt>
                <dd className="mt-1 font-display text-3xl font-semibold leading-tight">{dollars(ofTrades(50, traded, treasury) / 10)}</dd>
                <dd className="mt-1 text-[15px] leading-snug text-ink-2">for all winners of the day together, out of a prize pot of {dollars(ofTrades(50, traded, treasury))}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div className="mt-8 grid gap-x-12 gap-y-7 px-1 md:grid-cols-3">
          <Point title="Three ways to earn">Win a place in a contest, win one in an event, or do what a rule asks for. The creator decides which of them a game has. Some games have none.</Point>
          <Point title="What you need">A wallet that is connected before the run. Most games also want you to hold some of their coin until the payout, which makes it cost more to play with a hundred new wallets. If a game has kept your progress, start “From the start”: a run that goes on from there is only for fun.</Point>
          <Point title="When it is paid">{payoutsPaused() ? 'Payouts are paused right now. Contests and events still end on time, but what they and the rules pay is only written down until payouts run again. So keep the coins that a game wants you to hold.' : 'Contests and events pay when they end, most of them within a minute. Rules pay when the day ends at midnight UTC, or as often as the creator says, up to every hour.'} {payoutsOn() ? 'The coins come to your wallet, and you do not have to claim them. Only a very small prize waits until you hold some of the coin.' : 'Payouts are switched off on this site right now, so nothing is sent yet.'}</Point>
        </div>
      </Chapter>

      <Chapter id="rules" title="Write a rule" text="A game can have 20 of these. Tap a part of the sentence, then choose what should stand there.">
        <RuleBuilder />
        <div className="mt-8 grid gap-x-12 gap-y-7 px-1 md:grid-cols-3">
          <Point title="Your own words work too">Write what you want to happen. The AI adds it to the game, and the page of the game says when it is in.</Point>
          <Point title="Rules can pay coins">Always “up to” an amount. All rules together have a limit per day, and one player gets coins from them {COIN_RULES_A_DAY} times a day at most. The creator says how often they are sent, from every hour to once a day.</Point>
          <Point title="Everybody can read them">Every rule stands on the game’s page as the sentence you see here, together with a list of all changes.</Point>
        </div>
      </Chapter>

      <Chapter id="freedom" title="What a creator decides" text="A new game starts empty. All of this can be set before launch and changed at any time after it, for free.">
        <dl className="grid gap-x-12 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
          <Choice title="Contests">Up to four, from every {ROUND_LENGTH.min / 60_000} minutes to every {ROUND_LENGTH.max / 604_800_000} weeks: how much is paid, to how many players, and what counts. A round that has started finishes by the rules it started with. {POT_RULE}</Choice>
          <Choice title="Events">Ten minutes to two weeks long. The more one pays, the longer ahead it is announced and the longer it lasts. The prize is set aside at the start, and the game can be different while it runs: always night, thick fog, twice as fast.</Choice>
          {together && <Choice title="Playing together">Alone, as a team, or against each other, for every game that can do it. The creator says how many, whether the winner of a match gets a prize, and whether people can write to each other. Everybody can join a public lobby or open one. A private lobby is for friends, by link, and nothing in it counts. Playing alone is always possible.</Choice>}
          <Choice title="Holding the coin">Tiers with more score, extra lives, lower prices or items for free. Nothing is locked. The tier goes when the coins do.</Choice>
          <Choice title="Other kinds of players">Perks for those who come back often, the first ones who played, past winners, or holders of another coin from here.</Choice>
          <Choice title="The shop">What it sells, for how many coins, how many there are and until when. What somebody bought cannot be taken away or made weaker.</Choice>
          <Choice title="The coin in the game">Its logo and ticker hang in the game on posters, flags and boards. The creator can add a short line, say where they want them, or switch it off.</Choice>
          <Choice title="How it feels">The numbers the game runs on, its light and weather, and how long a run lasts. That works at once, without the AI.</Choice>
          {packs !== 'off' && <Choice title="Card packs">Write “rip a pack after every boss” and the AI works it in. {packs === 'demo' ? 'On this demo site that is play money and invented cards.' : 'The cards are real and graded, and Collector Crypt sells them.'} Packs cost USDC, never the coin, and can never give an advantage in the game.</Choice>}
          <Choice title="What the AI builds">A wish for every step, changes you ask for later, and a list of things it must never add.</Choice>
          <Choice title="Not on offer">Interest for holding, raffles, entry fees, and paying yourself. The creator’s wallet gets nothing from the treasury.</Choice>
        </dl>
      </Chapter>

      <Chapter id="build" title="How far does trading carry a game?" text={<>A full build has a budget of {dollars(e.TARGET_BUDGET_USD)}, earned in steps. {e.STARTER_BUDGET_USD > 0 && `Ploot puts in the first ${dollars(e.STARTER_BUDGET_USD)}. `}Move the slider.</>}>
        <Milestones buildBps={build} haircutBps={e.OPS_HAIRCUT_BPS} targetUsd={e.TARGET_BUDGET_USD} starterUsd={e.STARTER_BUDGET_USD} />
        <div className="mt-8 grid gap-x-12 gap-y-7 px-1 md:grid-cols-3">
          <Point title="Who writes it">Claude or ChatGPT, whichever the creator picked. The work is paid from this coin’s own fees, never from another coin’s.</Point>
          <Point title="Regular bug checks">A bot plays the live version again, {every} when there are few games and less often when there are many. It also reads the crash reports. If something is broken and the game can pay for it, the AI repairs it. If a new version crashes more than the old one, the old one comes back.</Point>
          <Point title={`At ${Math.round(terms.fullCapSol)} SOL, the coin bonds`}>That is a market cap of about {today(terms.fullCapSol * solUsd)} today. Until then the price follows from how much has been bought. Then pump.fun moves the coin to PumpSwap, its open market, and nobody can take out the money that was collected. There the game’s part depends on the market cap. <a href="/docs/money#curve" className="font-semibold text-ink underline decoration-line decoration-2 underline-offset-4 hover:decoration-ink">All steps</a></Point>
        </div>
      </Chapter>

      <section id="risks" className="mt-28 scroll-mt-6 sm:mt-36" aria-labelledby="risks-title">
        <h2 id="risks-title" className="text-4xl sm:text-5xl">What can go wrong</h2>
        <dl className="mt-9 grid gap-x-12 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
          <Choice title="The coin can go to zero">Most new coins lose most of their value. Early buyers and the creator can sell at any time. Never spend money you need.</Choice>
          <Choice title="What you earn can shrink">A prize follows the trading until its round ends, and it is paid in the coin. The price of that coin can fall before you get it and after.</Choice>
          <Choice title="A build can fail">The AI sometimes breaks things or runs out of budget. A failed version is not published, but the money it used is gone. If the first version fails, prizes start later: the money that comes in is kept for the next try.</Choice>
          <Choice title="pump.fun makes its own rules">All coins here launch and trade on pump.fun. It is another company, and Ploot is not its partner. It can change its fees, and it can hand the fees of a coin to somebody else. Ploot cannot prevent that.</Choice>
          <Choice title="Scores can be cheated">Games run in the player’s browser. Ploot refuses impossible scores, but not every trick, which is why payouts have limits.</Choice>
          {together && <Choice title="A match can be cheated too">In a match the browsers tell each other what happened. When they do not agree on a winner, nobody gets the prize. People who have agreed on it beforehand can still trick it, so a prize is small and every day has a limit.</Choice>}
          {together && <Choice title="Strangers can write to you">Links, wallet addresses and anything about secret words are held back in a chat, but no filter catches everything. You can mute one person or everybody. Only reported lines are kept, for {REPORT_DAYS} days. Nobody from Ploot ever asks for your secret words.</Choice>}
          {together && <Choice title="Others see what you do in a match">A game cannot reach the internet. When you play with others, it can pass on what happens in the game to the people in your room, and to nobody else. It never gets your wallet address.</Choice>}
          <Choice title="Rules can change">The creator can change prices, tiers and rules after you bought the coin. Running rounds and things you own are safe, and every change is listed.</Choice>
          <Choice title="A game can stop growing">No trades means no fees, and no fees means no new builds, fixes or prizes. The last working version stays online.</Choice>
          <Choice title="A creator can play too">The creator’s own wallet cannot win or earn anything. Nobody can prove who owns a second one.</Choice>
          <Choice title="Ploot holds the treasuries">Every game has a treasury wallet of its own, and Ploot keeps its key. It uses that key only for what the rules say, and the creator’s wallet gets nothing from it. In an emergency Ploot can stop payouts or move a treasury by hand, and the page of the game says so.</Choice>
          <Choice title="Names can be taken down">Coins and games that use somebody else’s name or characters can be removed.</Choice>
          <Choice title="Code can have holes">Games run in a locked box with no access to your wallet. Read what your wallet shows you before you sign, every time.</Choice>
          {packs !== 'off' && <Choice title="A pack can disappoint">A card can be worth less than its pack. Players must be 18, some countries are left out, and nobody needs a pack to finish a game.</Choice>}
        </dl>
      </section>

      <div className="mt-24 flex flex-wrap items-center gap-3">
        <ButtonLink href="/create" tone="ink" size="lg">Launch a coin</ButtonLink>
        <ButtonLink href="/#games" tone="ghost" size="lg">Play a game first</ButtonLink>
      </div>
    </Page>
  )
}

function Step({ title, children }: { title: string; children: ReactNode }) {
  return (
    <li>
      <h2 className="text-xl">{title}</h2>
      <p className="mt-1.5 text-ink-2">{children}</p>
    </li>
  )
}

function Chapter({ id, title, text, children }: { id: string; title: string; text: ReactNode; children: ReactNode }) {
  return (
    <section id={id} className="mt-28 scroll-mt-6 sm:mt-36" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="text-4xl sm:text-5xl">{title}</h2>
      <p className="mb-9 mt-4 max-w-2xl text-lg text-ink-2">{text}</p>
      {children}
    </section>
  )
}

function Point({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <h3 className="text-xl">{title}</h3>
      <p className="mt-1.5 text-ink-2">{children}</p>
    </div>
  )
}

function Choice({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <dt className="font-display text-xl font-semibold">{title}</dt>
      <dd className="mt-1.5 max-w-[52ch] text-ink-2">{children}</dd>
    </div>
  )
}
