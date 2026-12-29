import type { Metadata } from 'next'
import { B, List, Note, P, Section, Table, To, Top, Turns } from '@/components/docs/parts'
import { docsPage } from '@/lib/docs-pages'
import { describeGroup, describeItem, describePerks, describeSplit, describeTier, POT_RULE, TREASURY_PLANS } from '@/lib/rules'
import { BUYBACKS, buybackSaid, COIN, EXAMPLE, termsOf } from '@/lib/server/docs-examples'
import { EFFECTS } from '@/lib/types'

export const metadata: Metadata = { title: 'Holders, shop and treasury', description: docsPage('holders').line }

export default function HoldersPage() {
  const g = termsOf('fps')
  return (
    <>
      <Top slug="holders">Three things that give people a reason to hold and use your coin. All of them start empty, and you change them for free.</Top>

      <Section page="holders" id="tiers">
        <P>A tier is a step on a ladder. Whoever holds enough of the coin stands on it and gets its perks in the game. When the coins go, the tier goes too. An example with three steps:</P>
        <Table label="Example of a ladder for holders" head={['Tier', 'Hold', 'What it gives']} rows={EXAMPLE.tiers.map((t) => [t.name, t.minHold ? `${t.minHold.toLocaleString('en-US')} ${COIN}` : 'Nothing', t.minHold ? describePerks(t.perks, g) : 'The whole game, without extras'])} />
        <P>Players read the same thing as a sentence: “{describeTier(EXAMPLE.tiers[2]!, g)}”</P>
        <List>
          <li>The first tier is always open to everyone. You can add five more.</li>
          <li>Perks are more score, extra lives, a lower price in the shop, items for free and a gold look.</li>
          <li>Keep the first real step low. Most people try a new coin with a few dollars.</li>
          <li>Score boosts count in a contest only if you allow it there.</li>
        </List>
      </Section>

      <Section page="holders" id="groups">
        <P>Not everything has to depend on money. A group gives perks to people for what they did:</P>
        <Table label="Example of groups" head={['Group', 'Who is in it', 'What it gives']} rows={EXAMPLE.groups.map((x) => [x.name, describeGroup(x, g), describePerks(x.perks, g)])} />
        <P>Other groups are people who spent some amount in the shop, who hold the coin of another game from Ploot, or whose wallets you list yourself. Players can see how many you have listed, but not which.</P>
      </Section>

      <Section page="holders" id="shop">
        <P>The shop sells up to 12 things for your coin. What players spend goes into the treasury of the game.</P>
        <Table label="Example of a shop" head={['Item', 'Price and effect', 'Text for players']} rows={EXAMPLE.items.map((i) => [i.name, describeItem(i, g), i.description])} />
        <P>There are six effects: {Object.values(EFFECTS).map((e) => e.label.toLowerCase()).join(', ')}.</P>
        <List>
          <li><B>A price in dollars</B> stays the same when the coin moves. A price in coins gets dearer when the coin rises.</li>
          <li><B>A limited number, or only until a date,</B> makes something special. The site counts for you.</li>
          <li><B>What somebody bought is theirs.</B> You cannot take it away or make it weaker.</li>
        </List>
        <Note title="Nobody may need the shop to finish">Every game has to be playable to its end without buying anything. The AI is told so, too.</Note>
      </Section>

      <Section page="holders" id="treasury">
        <P>The treasury gets its part of the fees from the first version of your game on. Before that everything pays the AI. It has four pots, and you say how much goes into each: <B>prizes</B>, savings for <B>events</B>, <B>building</B> and <B>buybacks</B>. You can start from one of these:</P>
        <Table label="Ready plans for the treasury" head={['Plan', 'Where the money goes']} rows={TREASURY_PLANS.map((p) => [p.name, describeSplit(p.treasury.fees, 'fees')])} />
        <P>If you decide nothing, the game runs by itself: half for prizes, half for buybacks. {POT_RULE} So one lucky evening can never empty it.</P>
        <Note title="Not on offer">You cannot pay yourself from the treasury, give interest for holding, or run a raffle. That is the same for every creator, and it is why players can trust the pots.</Note>
      </Section>

      <Section page="holders" id="buybacks">
        <P>A buyback uses treasury money to buy your coin on the market. The coins are then burned, so they are gone for good. You write how much and how often:</P>
        <ul className="space-y-3">{BUYBACKS.map((b) => { const r = buybackSaid(b); return <Turns key={b} said={b} into={r.into} /> })}</ul>
        <P>It can also hang on something in the game, like every 100 runs. Buybacks start with the first version of your game, like prizes. A buyback only happens when there is enough money in its pot, and it does not promise anything about the price.</P>
        <P>Next: <To page="studio">Direct the AI</To>.</P>
      </Section>
    </>
  )
}
