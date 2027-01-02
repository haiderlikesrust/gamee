import type { Metadata } from 'next'
import { B, List, Note, P, Prompt, Section, Shot, Table, To, Top } from '@/components/docs/parts'
import { ButtonLink } from '@/components/ui'
import { docsPage } from '@/lib/docs-pages'
import { chain, REAL_LAUNCH_COST } from '@/lib/server/chain'
import { PROMPTS } from '@/lib/server/docs-examples'
import { percentOf } from '@/lib/prizes'
import { higgsfieldOn } from '@/lib/server/docs-facts'

export const metadata: Metadata = { title: 'Launch a game', description: docsPage('launch').line }

export default async function LaunchPage() {
  const cost = Number(REAL_LAUNCH_COST) / 1e9, terms = await chain().launchTerms()
  return (
    <>
      <Top slug="launch">Three steps and one signature. Only the first two need an answer from you, and the page remembers what you typed if you leave.</Top>

      <Section page="launch" id="before">
        <List>
          <li><B>A Solana wallet</B> such as Phantom or Solflare. You connect it at the end, so you can look at everything first.</li>
          <li><B>About {cost} SOL</B> for the accounts that a new coin needs on Solana, and for network fees. What you want to buy of your own coin comes on top.</li>
          <li><B>A name, a ticker, a logo</B> and an idea in a few sentences.</li>
        </List>
        <Note title="A coin is public and permanent">Name, ticker and logo cannot be changed after the launch, and nobody can undo one. The game, its rules and its description can change.</Note>
      </Section>

      <Section page="launch" id="coin">
        <Shot name="coin" alt="Step 1 of the launch with name, ticker, logo and description filled in">Step 1, filled in for an invented coin.</Shot>
        <Table label="Fields of step 1" head={['Field', 'What to write', 'Example']} rows={[
          ['Name', 'The name of the coin and its game. Up to 32 characters.', 'Lantern Bay'],
          ['Ticker', '2 to 10 letters or numbers. Players see it everywhere in the game.', 'GLOW'],
          ['Logo', 'A picture up to 25 MB. You can move and cut it. It also hangs in the game on posters and flags.', 'A lantern on dark blue'],
          ['Description', 'Optional, up to 500 characters. What people read under the name.', 'Keep the harbour lit until morning.'],
          ['Links', 'Optional. X, Telegram and a website.', 'x.com/yourgame'],
          ['Dev buy', 'Optional. How much SOL you spend on your own coin in the same moment it launches. Everybody can see it.', '0.5'],
        ]} />
        {terms.firstSlotTaxBps > 0 && <P>pump.fun takes {percentOf(terms.firstSlotTaxBps)} more from a buy in the first second of a coin. That is also true for a dev buy, so it pays {percentOf(terms.fees.totalBps + terms.firstSlotTaxBps)}. The page counts that in when it tells you how many coins you get.</P>}
        <P>Do not use the name, logo or characters of somebody else. Such coins and games can be taken down.</P>
      </Section>

      <Section page="launch" id="game">
        <P>Describe the game in your own words, from 8 up to 2,000 characters. Ploot picks the closest starting game by itself and shows it behind your words, with your coin in it. Words in yellow change that preview, like “night” or “snow”. Press <B>Try it</B> to play the starting game, or <B>Surprise me</B> if you have no idea yet.</P>
        <Prompt label="An example">{PROMPTS[0]!.prompt}</Prompt>
        <Shot name="prompt" alt="Step 2 of the launch with a description of a game, over moving pictures of the starting game that fits it">Step 2. What you see is a preview of the starting game, not the finished one.</Shot>
        <P>Press <B>Next</B>, and a sheet shows what the AI is going to build. Is it the wrong starting game? Close the sheet and say more clearly what the player does.</P>
        <Shot name="check" alt="The sheet Check your game beside the preview, with the starting game and what the AI builds">The sheet “Check your game”.</Shot>
        <P>In it are a few choices. All of them have a sensible answer already:</P>
        <List>
          <li><B>Questions from the AI.</B> Short ones with answers to tap, about what your description leaves open. Skip what you do not care about.</li>
          <li><B>Building blocks.</B> If you ask for something special, like a grappling hook, a line says whether it is ready or the AI builds it for you. See <To page="describe" section="blocks">Building blocks</To>.</li>
          <li><B>What must be in it, and what never.</B> One line each. The AI gets them with every build step.</li>
          <li><B>Playing together.</B> Alone, as a team or against each other. See <To page="together">Playing together</To>.</li>
          <li><B>Who builds it.</B> Claude or ChatGPT. You can change that later.</li>
          <li><B>Your coin in the game.</B> Its logo and ticker on posters, flags and boards. On, unless you switch it off.</li>
          {higgsfieldOn() && <li><B>Pictures from Higgsfield.</B> The AI may order pictures for your game there. They are paid from the building money of your game.</li>}
        </List>
        <Note title="Ploot does not launch what it cannot build">If you ask for something the games here cannot do, the page says so before the launch and offers what comes closest. You take that or change your words. Until then the launch button waits.</Note>
      </Section>

      <Section page="launch" id="rules">
        <P>Everything in this step is optional, and all of it can be changed after the launch for free. Skip it, and your game runs by itself: half of the treasury’s fees fill the prize pot, which pays the best players of every day, and half buy back the coin.</P>
        <P>Prizes, contests, events and buybacks start when the AI has built the first version of your game. What you set here waits until then.</P>
        <Shot name="book" alt="Step 3 of the launch, with the chapters for money, rules, players, shop and feel">Step 3. Open only the chapters you care about.</Shot>
        <List>
          <li><B>Money, contests and events:</B> <To page="rules">Rules and rewards</To>.</li>
          <li><B>Players, shop and treasury:</B> <To page="holders">Holders, shop and treasury</To>.</li>
          <li><B>Feel:</B> light, weather, how long a run lasts, and the numbers the game runs on, like how fast somebody walks.</li>
          <li><B>Notes for the AI:</B> a wish for every build step.</li>
        </List>
        <P>Did you write a rule into your description, like “give 500 coins for every boss”? Then it waits here as a finished rule. It counts once you add it.</P>
      </Section>

      <Section page="launch" id="sign">
        <List steps>
          <li>The box beside the steps, or below them on a phone, always shows your coin, the fee and what your wallet pays. Read it once more.</li>
          <li>Press <B>Launch</B>. If you have not yet, you connect your wallet and sign in. That is a message, not a payment.</li>
          <li>Read what your wallet shows you. Then sign.</li>
          <li>A sheet says that your coin is live, with the link to play and the link to your studio.</li>
        </List>
        <Shot name="summary" alt="The summary before the launch, with the coin, the game and what the wallet pays">The box, before anything is signed. In our test copy a launch costs nothing.</Shot>
        <P>Your coin launches on pump.fun, at a market cap of <B>{Math.round(terms.startCapSol)} SOL</B> like every new coin there. If the wallet or the network says no, nothing is launched and your answers are still there.</P>
      </Section>

      <Section page="launch" id="first-hour">
        <P>The starting game is playable at once. The AI begins with your own version of it as soon as it is its turn. When that first version is published, prizes start, and the AI goes on as people trade. A good first hour:</P>
        <List steps>
          <li><B>Play your own game</B> full screen, so you know what people see.</li>
          <li><B>Watch the AI at work</B> on <To href="/building">Building now</To>. Everybody can see it there, so it is a good link to share, too.</li>
          <li><B>Share the play link,</B> not only the chart. A game is the reason to stay.</li>
          <li><B>Prepare one short contest.</B> For example every 30 minutes, for the best 3. It begins by itself once the first version is there. See <To page="rules" section="contests">Contests</To>.</li>
          <li><B>Open the studio</B> and say what should come first. See <To page="studio">Direct the AI</To>.</li>
        </List>
        <div className="pt-3"><ButtonLink href="/create" tone="ink" size="lg">Launch a coin</ButtonLink></div>
      </Section>
    </>
  )
}
