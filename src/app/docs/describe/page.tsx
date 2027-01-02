import type { Metadata } from 'next'
import Image from 'next/image'
import { B, List, Note, P, Prompt, Section, Shot, Table, To, Top } from '@/components/docs/parts'
import { docsPage } from '@/lib/docs-pages'
import { BETTER, MIXED, PROMPTS } from '@/lib/server/docs-examples'
import { blockGames, PART, readyBlocks } from '@/lib/server/docs-facts'
import { starterOf } from '@/lib/server/starters'

export const metadata: Metadata = { title: 'Describe your game', description: docsPage('describe').line }

const listed = (all: string[]) => (all.length < 2 ? all.join('') : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`)
const usd = (n: number) => `$${(n / 1_000_000).toFixed(2)}`

export default function DescribePage() {
  const games = blockGames(), ready = readyBlocks()
  return (
    <>
      <Top slug="describe">The AI builds from your words. Four clear sentences bring you further than a long page of ideas.</Top>

      <Section page="describe" id="parts">
        <Table label="The four parts of a good description" head={['Say', 'So the AI knows', 'Example']} rows={[
          ['What the player does', 'Which kind of game it is', 'A first-person shooter. Take the town back house by house.'],
          ['Where it is', 'What to build, and in which light', 'A lighthouse town at night, fog, wet streets.'],
          ['How it is won and lost', 'When a run ends', 'Hold the harbour until the boat comes. You lose when the lamp goes out.'],
          ['What makes it yours', 'What nobody else has', 'Every house you free lights its windows again.'],
        ]} />
        <P>Put the thing the player does first. “Shoot”, “race”, “jump”, “build”, “defend” or “play cards” is what decides the starting game.</P>
      </Section>

      <Section page="describe" id="better">
        <ul className="space-y-3">
          {BETTER.map((b) => (
            <li key={b.weak} className="rounded-[24px] bg-surface p-5 sm:px-6">
              <p className="text-[14px] font-medium text-ink-3">Weak</p>
              <p className="text-[17px] text-ink-2">{b.weak}</p>
              <p className="mt-4 text-[14px] font-medium text-ink-3">Strong</p>
              <p className="text-[17px] leading-relaxed">{b.strong}</p>
              <p className="mt-4 border-t border-line pt-3 text-[15px] text-ink-2">{b.why}</p>
            </li>
          ))}
        </ul>
      </Section>

      <Section page="describe" id="examples">
        <P>Each of these leads to another starting game. Copy one, then change it until it is yours. The pictures show the starting game, not what the AI makes of the description.</P>
        <ul className="space-y-8 pt-2">
          {PROMPTS.map(({ id, prompt }) => {
            const s = starterOf(id)
            return s && (
              <li key={id} className="grid items-start gap-3 sm:grid-cols-[190px_minmax(0,1fr)] sm:gap-5">
                <div>
                  <Image src={`/brand/covers/${id}.png`} alt="" width={380} height={238} sizes="(min-width: 640px) 190px, 100vw" className="aspect-[16/10] w-full rounded-[18px] object-cover" />
                  <p className="mt-2 text-[15px]"><span className="font-semibold">{s.name}</span> · <To href={`/try/${id}`}>Try it</To></p>
                </div>
                <Prompt>{prompt}</Prompt>
              </li>
            )
          })}
        </ul>
        <P>A description can also mix two of these games. Write what the player does in both, and the page says how it read you, for example “Racing game with parts of the shooter”. One press puts the other one first or leaves it out.</P>
        <Prompt>{MIXED}</Prompt>
        <P>The first game gives the rules, the look and the ways to play together. You start with that one alone, and the AI builds the parts of the second into it step by step. Some pairs fit better than others, and the page warns you when there is little room for the second.</P>
      </Section>

      <Section page="describe" id="blocks">
        <P>Some starting games are made of <B>building blocks</B>. A block is a finished piece that was tested by itself, like the guns, the soldiers who shoot back, or the way a car drives. The AI puts your game around them, so it does not write again what already works. It cannot change the blocks that carry the game, so a build cannot break them.</P>
        <P>These games have blocks today: <B>{listed(games)}</B>. In all others the AI builds your wishes in its usual steps.</P>
        <P>When your description asks for something special, the page tells you before the launch which of these it is:</P>
        <Shot name="blocks" alt="The line about building blocks: carry a case is ready, and the AI builds a grappling hook">For a shooter where you carry a case to a boat and swing on a grappling hook.</Shot>
        <Table label="What happens when you ask for something special" head={['There is', 'For example', 'What happens']} rows={[
          ['A ready block', ready.map((r) => `${r.name} (${r.game})`).join(', '), 'The AI takes it and fits it into your game.'],
          ['No block yet', 'A grappling hook, a glider, a zip line', 'The AI builds the block for you, right after the first version.'],
          ['A block for another game', 'Carry a case, in a car race', 'The page says so, and which starting game has it.'],
        ]} />
        <P><B>A missing block never stops your game.</B> It is a card of its own on your plan, before the large steps, and it is tested like every version. The AI has two tries and {PART.end / 60_000} minutes for it. If it does not work out, players keep the version they have, you get a message, and the plan goes on. You can ask for another try in the <To page="studio">studio</To>.</P>
        <P>One try costs {usd(PART.most)} at most, and all missing blocks of a game together {usd(PART.all)}, unless you say that it may be more. That comes from the building money of your game. When there is not enough yet, the card waits for it.</P>
      </Section>

      <Section page="describe" id="questions">
        <P>After you have written your description, the AI may ask a few things that it leaves open. For example how a run should end, or how hard it should be. Tap an answer, write your own, or skip it. What you answer goes to every build step.</P>
        <P>Two lists help when you know exactly what you want:</P>
        <List>
          <li><B>Must be in it:</B> “A dog that finds hidden doors”</li>
          <li><B>Never:</B> “No blood”, “No timer”, “No jokes”</li>
        </List>
      </Section>

      <Section page="describe" id="limits">
        <List>
          <li><B>Names of others.</B> No brands, no known characters, no real people, no real car makes. Say what you like about that game instead.</li>
          <li><B>A world with thousands of people in one place.</B> A match has room for up to 24, depending on the game. <To page="together" section="which">See what each game can do.</To></li>
          <li><B>Paying to get in, betting and raffles.</B> Players never put coins at risk in a game.</li>
          <li><B>Money for yourself from the treasury.</B> The wallet of the creator gets nothing from it.</li>
        </List>
        <Note title="It is an AI">It can misunderstand you, and a build can fail. Every version is tested before players get it, you can go back to any older one, and you can say in the <To page="studio">studio</To> what should be different.</Note>
      </Section>
    </>
  )
}
