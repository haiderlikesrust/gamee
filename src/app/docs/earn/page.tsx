import type { Metadata } from 'next'
import { B, List, Note, P, Section, Shot, Table, To, Top } from '@/components/docs/parts'
import { ButtonLink } from '@/components/ui'
import { docsPage } from '@/lib/docs-pages'
import { NOBODY_LINE } from '@/lib/fair'
import { CLIP } from '@/lib/clip'
import { LEAST_HOLD } from '@/lib/rooms'
import { COIN_RULES_A_DAY, COIN_RUN_SECONDS } from '@/lib/rules'
import { payoutsOn } from '@/lib/server/games'
import { BRAND } from '@/lib/types'

export const metadata: Metadata = { title: 'Earn by playing', description: docsPage('earn').line }

export default function EarnPage() {
  const hold = LEAST_HOLD.toLocaleString('en-US')
  return (
    <>
      <Top slug="earn">Every game pays in its own coin, from a pot that trading fills. Prizes start when the AI has built the first version of a game. You never pay to play, and you never lose coins by losing a run.</Top>
      {!payoutsOn() && <div className="mt-6"><Note title="Payouts are switched off right now">Contests and rules go on and are written down, but nothing is sent until payouts run again.</Note></div>}

      <Section page="earn" id="first">
        <List steps>
          <li><B>Open a game</B> and look at “Earn”. It lists everything that pays there right now.</li>
          <li><B>Connect your wallet and sign in</B> before you start. A run without a wallet is only for fun.</li>
          <li><B>Hold enough of the coin.</B> Most games ask for some, usually {hold}. The page says how many you need.</li>
          <li><B>Start from the beginning.</B> If the game has kept your progress, choose “From the start”. Going on from a saved place does not count.</li>
          <li><B>Play.</B> After the run a green box says what it could bring you, and when.</li>
        </List>
        <Shot name="play" alt="A game on its own page, in full screen, with the coin and what can be won above it">A game on its own page.</Shot>
        <div className="pt-1"><ButtonLink href="/explore" tone="ink" size="lg">Find a game</ButtonLink></div>
      </Section>

      <Section page="earn" id="ways">
        <Table label="Three ways to earn" head={['Way', 'How it works', 'Example']} rows={[
          ['A contest', 'Be among the best when a round ends. The best share a part of the prize pot.', 'Every 30 minutes the best 3 share 4%.'],
          ['An event or a match', 'An event is one big contest at a fixed time. In some games the winner of a public match gets a prize, too.', 'Saturday at 20:00, for two hours.'],
          ['A rule', `Do what the rule says. Coins from rules come ${COIN_RULES_A_DAY} times a day at most, for a run of at least ${COIN_RUN_SECONDS} seconds.`, 'Beat a boss, get up to 500 coins, once a day.'],
        ]} />
        <P>Not every game has all of them. A creator can also decide to pay nothing and put everything into building.</P>
      </Section>

      <Section page="earn" id="paid">
        <List>
          <li><B>Contests and events</B> pay after they end. Larger prizes can be looked at by a person first.</li>
          <li><B>Rules</B> pay at midnight UTC, or as often as the game says, up to every hour.</li>
          <li><B>The coins come to your wallet by themselves.</B> There is nothing to claim, and no page that asks you to. <To href="/earned">What you have earned</To> lists them all.</li>
          <li><B>Keep the coins you hold until then.</B> If you sell before the payment, the prize goes to others.</li>
        </List>
        <P>Every amount in dollars is what it is worth at this moment. The pot grows and shrinks, and so does the price of the coin.</P>
      </Section>

      <Section page="earn" id="not">
        <Table label="Reasons why a run brings nothing" head={['Reason', 'What to do']} rows={[
          ['No wallet was connected', 'Connect and sign in first, then start.'],
          ['You went on from saved progress', 'Choose “From the start”.'],
          ['It was a private lobby', 'Play alone or join a public lobby.'],
          ['You hold too few coins', 'The page of the game says how many it takes, and until when.'],
          ['Nobody played', NOBODY_LINE.replace(/^[^.]*\. /, '')],
          ['The score cannot be right', 'The site plays the run of a winner again before it pays. If the result is another one, the run is out.'],
          ['You are the creator', 'The wallet that launched the coin never earns in its own game.'],
          ['The game has no first version yet', 'Prizes start with it. A run from before that moment counts for the board, but not for a prize.'],
          ['The pot is empty', 'Then even a win is worth nothing. Look at the pot before you play for it.'],
        ]} />
      </Section>

      <Section page="earn" id="clip">
        <P>After a run, press <B>Make a clip</B> over the game. You get a video of up to {CLIP.seconds} seconds with the best moment of that run. Save it, or share it from there.</P>
        <List>
          <li>The video has no sound, and it stays on your device until you share it.</li>
          <li>It works in the newest Chrome, Edge and Safari.</li>
          <li>There is no clip when the run was very short, or when recording would slow the game down on your device.</li>
        </List>
      </Section>

      <Section page="earn" id="page">
        <P>On <To href="/me">your player page</To> you choose a name, an address and a face. It shows the games you have played, your first places, the matches you have won and your best moments.</P>
        <List>
          <li><B>Nobody sees it until you make it public.</B> You can hide it again at any time, or delete it.</li>
          <li><B>You decide whether it shows what you have earned,</B> and whether search engines may list it.</li>
          <li><B>Only what counts is on it.</B> Private lobbies and the free starting games are for practice.</li>
        </List>
      </Section>

      <Section page="earn" id="safe">
        <List>
          <li><B>Never write down your secret words</B> for anybody. Nobody from Ploot will ask for them.</li>
          <li><B>Our account on X is</B> <To href={`https://x.com/${BRAND.x}`}>@{BRAND.x}</To>. Be careful with others that use our name.</li>
          <li><B>Read what your wallet shows</B> before you sign. Signing in is a message and costs nothing.</li>
          <li><B>A game cannot reach your wallet.</B> It runs in a locked box. Buying something always opens a window of the site, never one of the game.</li>
          <li><B>Do not buy a coin only to win.</B> The coin can lose more than the prize is worth.</li>
        </List>
        <P>More about risks: <To href="/how#risks">What can go wrong</To>.</P>
      </Section>
    </>
  )
}
