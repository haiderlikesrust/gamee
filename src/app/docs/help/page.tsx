import type { Metadata } from 'next'
import { P, Question, Section, Table, To, Top } from '@/components/docs/parts'
import { docsPage } from '@/lib/docs-pages'
import { computerGames } from '@/lib/server/docs-facts'

export const metadata: Metadata = { title: 'Questions and fixes', description: docsPage('help').line }

export default function HelpPage() {
  const keys = computerGames()
  return (
    <>
      <Top slug="help">Tap a question to open it.</Top>

      <Section page="help" id="launching">
        <div className="space-y-3">
          <Question q="The launch stopped with an error"><p>Nothing is live before your wallet has signed and the network has said yes. Your answers are still on the page, so wait a minute and press launch again. If your wallet shows a payment but no coin appears, look at the payment in your wallet first and do not launch a second time right away.</p></Question>
          <Question q="Why can I not press launch?"><p>Something is still open: a missing name, ticker or logo, or a wish the games here cannot do yet. The page shows it. For a wish, take what comes closest, or change your words.</p></Question>
          <Question q="It picked the wrong starting game"><p>Say more clearly what the player does: “shoot”, “race”, “jump”, “build”. See <To page="describe" section="better">From weak to strong</To>.</p></Question>
          <Question q="Can I find my coin on pump.fun, too?"><p>Yes. It is a coin like every other one there, with the same address. The page of your game has a link to it. Ploot uses the programs of pump.fun and is not its partner.</p></Question>
          <Question q="Can I change the name or the logo later?"><p>No. They are part of the coin on Solana. The game, its rules and its description can change.</p></Question>
        </div>
      </Section>

      <Section page="help" id="building">
        <div className="space-y-3">
          <Question q="Why does my game not change?"><p>The next step starts when its money is there, and that money comes from trades. The studio says how much is missing. <To page="money" section="build">What each build step costs</To> has the numbers.</p></Question>
          <Question q="A build failed. What now?"><p>Players keep the version they have. The money that is left is kept, and the AI tries again when there is enough for it. In the studio you can make the card smaller, or say it in other words.</p></Question>
          <Question q="I asked for something and it is not in the game yet"><p>If there is no finished block for it, the AI builds it after the first version, as soon as the money for it is there. If both tries fail, you get a message. <To page="describe" section="blocks">Building blocks</To> says how it goes on.</p></Question>
          <Question q="The new version is worse than the old one"><p>Open <b className="font-semibold text-ink">Versions</b> in your studio and go back. That works at once and is free. Then switch on “Show me every new version first”.</p></Question>
          <Question q="Can I take my game with me, or write code myself?"><p>Not at the moment. Games run on Ploot, and the AI writes them.</p></Question>
        </div>
      </Section>

      <Section page="help" id="playing">
        <div className="space-y-3">
          <Question q="Why does a game have no prizes yet?"><p>Prizes start when the AI has built the first version of a game. Until then all the money of the game pays the AI. The page of the game says how far it is.</p></Question>
          <Question q="I won and got nothing"><p>Look at “Earn” on the page of the game. It says what your last run brought and why. The most common reasons are in <To page="earn" section="not">Why a run may not count</To>.</p></Question>
          <Question q="The game is slow or stutters"><p>The game tries to fit its picture to your computer by itself. You can also choose it: open Settings in the game and set Picture to Medium or Low. Close other tabs with games or videos, and make sure your browser uses the graphics card. A smaller window helps as well.</p></Question>
          <Question q="Why can I not make a clip after my run?"><p>The run was very short, your browser cannot record the game, or recording would have slowed the game down. See <To page="earn" section="clip">A video of your best moment</To>.</p></Question>
          <Question q="Does it work on a phone?"><p>The games have touch controls. Shooters and block worlds are easier with a mouse and a keyboard.{keys.length > 0 && ` These starting games are only for a computer, with a keyboard or a gamepad: ${keys.join(', ')}.`}</p></Question>
          <Question q="Do I have to buy something to play?"><p>No. Every game can be played for free, to its end. To win coins, most games want you to hold some.</p></Question>
          <Question q="Somebody asks for my secret words"><p>That is always a scam, whoever they say they are. Mute and report them.</p></Question>
        </div>
      </Section>

      <Section page="help" id="words">
        <Table label="Words we use" head={['Word', 'What it means']} rows={[
          ['Market cap', 'The price of one coin times all coins that exist.'],
          ['Bonding', 'The moment a coin has collected enough on pump.fun to move to PumpSwap, its open market.'],
          ['First version', 'The first version of a game that the AI has made, tested and published. Prizes start with it.'],
          ['Starting game', 'A finished game of ours that the AI turns into yours.'],
          ['Building block', 'A finished and tested piece of a game, like the guns or the way a car drives.'],
          ['Treasury', 'The money of one game. It pays prizes, events, buybacks and building.'],
          ['Pot', 'One part of the treasury, for one purpose.'],
          ['Tier', 'A step for people who hold some amount of the coin.'],
          ['Run', 'One try in a game, from start to end.'],
          ['Burn', 'To destroy coins, so that fewer exist.'],
          ['Dev buy', 'What a creator buys of their own coin in the moment it launches.'],
          ['Public lobby', 'A room for playing with strangers. It counts.'],
          ['Private lobby', 'A room for friends with a link. Nothing in it counts.'],
        ]} />
        <P>Still stuck? <To href="/how">How it works</To> tells the whole idea on one page.</P>
      </Section>
    </>
  )
}
