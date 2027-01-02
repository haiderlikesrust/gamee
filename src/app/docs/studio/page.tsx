import type { Metadata } from 'next'
import { B, List, Note, P, Section, Shot, Table, To, Top } from '@/components/docs/parts'
import { docsPage } from '@/lib/docs-pages'
import { CARE, DIRECT } from '@/lib/director'
import { GROW } from '@/lib/grow'
import { STUDIO } from '@/lib/server/docs-examples'

export const metadata: Metadata = { title: 'Direct the AI', description: docsPage('studio').line }
const usd = (micros: number) => `$${(micros / 1e6).toFixed(micros % 1e6 ? 2 : 0)}`

export default function StudioPage() {
  return (
    <>
      <Top slug="studio">On the page of your game stands “This is your game”, with the button “Open the studio”. Only your wallet can open it. If you never do, the AI follows the usual plan by itself.</Top>

      <Section page="studio" id="say">
        <P>There is one box for everything. Write what you want, and the studio says what it makes of it <B>before</B> anything costs money.</P>
        <Shot name="studio" alt="The studio of a game with its plan, what is being built and what it costs">The studio with the plan of a game.</Shot>
        <Table label="What the studio makes of your words" head={['You write', 'What becomes of it']} rows={STUDIO.map((s) => [s.said, s.becomes])} />
      </Section>

      <Section page="studio" id="plan">
        <P>The plan is a list of cards, and the AI builds them from the top. The usual steps are there from the start. You can:</P>
        <List>
          <li><B>Add</B> your own card, up to {DIRECT.cards} on the plan.</li>
          <li><B>Move</B> a card up or down, or leave one out.</li>
          <li><B>Say more</B> about a step, like “The world: more snow, fewer houses”.</li>
          <li><B>Point at the picture.</B> Pause your game, mark the spot, and write what should change there.</li>
        </List>
        <P>If you asked for something that no finished block does, a card “Build a missing part” stands before the large steps. You can move it, leave it out, or ask for another try. See <To page="describe" section="blocks">Building blocks</To>.</P>
        <P>Be exact about one thing at a time. “The second boss is too fast, players die in 10 seconds” is easier to build than “make bosses better”.</P>
      </Section>

      <Section page="studio" id="care">
        <Table label="How careful the AI works" head={['Choice', 'For what', 'Costs at most']} rows={Object.values(CARE).map((c) => [c.name, c.line, usd(c.most)])} />
        <P>You can set another limit for a card, up to {usd(DIRECT.most)}. The money comes from the building money of your game, which trading fills. A card that costs more than there is waits. It never comes out of your wallet.</P>
      </Section>

      <Section page="studio" id="look">
        <P>Every new version is played by a test player before anybody gets it. If that fails, the version is not published. Do you want to look as well? Switch on <B>Show me every new version first</B>. Then you play it alone, compare it with the one that is live, and say yes or no.</P>
        <P>All versions are kept. Under <B>Versions</B> you see what changed and can go back to any of them, at once and for free.</P>
      </Section>

      <Section page="studio" id="locks">
        <P><B>A lock</B> is something the AI must leave alone: the colours, the controls, the name, a number like the walking speed, or a file. The site compares it before and after every build. You can also lock something in your own words, and then only the AI watches it.</P>
        <P><B>A test</B> is something every version must pass, like “It must load in under 5 seconds” or “You can always turn the sound off”. Once a measured test has held, a version that breaks it is kept back.</P>
        <P>You can have {DIRECT.locks} locks and {DIRECT.checks} tests. A repair may touch something locked when nothing else helps, and then you and your players can read it.</P>
      </Section>

      <Section page="studio" id="repairs">
        <P>The site keeps looking for bugs. It plays the live version, and it reads the crash reports of players. Small bugs are repaired at once, after asking you, or only in the hours you choose. When a game breaks for its players, the repair does not wait for you. If a new version crashes more than the old one, the old one comes back by itself.</P>
      </Section>

      <Section page="studio" id="grow">
        <P>When everything on the plan is built, the world can go on growing. The AI looks at how the game is played, decides what it lacks, and builds one new part: a new area, a new kind of enemy, another table. You can give it a direction, like “More snow and mountains. No towns.”</P>
        <Shot name="grow" alt="The switch for a world that grows by itself, with a field for a direction">On by default. You can switch it off at any time.</Shot>
        <List>
          <li><B>It only adds.</B> What is there stays as it is. The site compares the old and the new version, and refuses a part that changes the controls, the speed or the points.</li>
          <li><B>It has to be reachable, and run well.</B> The test player goes there, and plays for longer than in a normal test.</li>
          <li><B>A bad part never reaches players,</B> and one that crashes later is taken out again.</li>
          <li><B>It has a budget.</B> One part a day at most, up to {usd(GROW.most)} each, and only when {usd(GROW.keep)} are left for repairs.</li>
          <li><B>It needs players.</B> At least {GROW.runs} runs since the last change.</li>
        </List>
        <Note title="No promises about the result">What the AI decides to add is its own idea. If you do not like a part, go back a version and say what it should do instead.</Note>
      </Section>
    </>
  )
}
