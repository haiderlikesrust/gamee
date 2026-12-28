import type { Metadata } from 'next'
import { B, List, Note, P, Prompt, Section, Shot, Table, To, Top } from '@/components/docs/parts'
import { LINE_MOST, REPORT_DAYS } from '@/lib/chat-wire'
import { docsPage } from '@/lib/docs-pages'
import { MATCH_PRIZE } from '@/lib/limits'
import { KIND_NAMES } from '@/lib/rooms'
import { describeMatchPrize } from '@/lib/rules'
import { templateManifest } from '@/lib/server/ai/plan'
import { templatesOnDisk } from '@/lib/server/ai/templates'
import { COIN } from '@/lib/server/docs-examples'
import { SAID_TOGETHER } from '@/lib/server/docs-facts'

export const metadata: Metadata = { title: 'Playing together', description: docsPage('together').line }

export default function TogetherPage() {
  const rows = templatesOnDisk().map((id) => {
    const m = templateManifest(id), rooms = m.rooms ?? [], versus = rooms.filter((r) => r.way === 'versus'), team = rooms.find((r) => r.way === 'team')
    return [m.title, versus.length ? versus.map((r) => KIND_NAMES[r.as ?? 'race']).join(', ') : 'No', team ? `Up to ${team.most}` : 'No', String(Math.max(m.match?.most ?? 0, ...rooms.map((r) => r.most)))]
  })
  return (
    <>
      <Top slug="together">Every starting game can be played with other people. You decide whether yours should be, and how. Playing alone is always possible.</Top>

      <Section page="together" id="which">
        <Table label="Ways to play together, for every starting game" head={['Starting game', 'Against each other', 'As one team', 'Most people']} rows={rows} />
        <P>The AI can shape these into your own kind of match: two against two, four squads, rounds, a shrinking circle, or one strong player against the rest. What a game can be shaped into depends on the game. If something you ask for does not work there, the page says so before the launch.</P>
      </Section>

      <Section page="together" id="try">
        <P>Every starting game can be played for free before you launch anything, for example <To href="/try/racer">the racing game</To>. Nobody needs a wallet, a coin or an account. Below the game you choose:</P>
        <Table label="Ways to try a starting game" head={['Choice', 'What happens']} rows={[
          ['Alone', 'You press Play in the game.'],
          ['With others', 'You go to whoever is here. When nobody is, the page says so. You can wait, play with friends instead, or start alone. Most games add computer players then.'],
          ['With friends', 'You get a link to send. Whoever opens it comes into the same lobby, on a phone too.'],
        ]} />
        <P>All of it is practice. A match there gives no coins, no points and no prizes, and it is on no leaderboard. If playing together is not possible right now, the choice is not there and you can still play alone.</P>
      </Section>

      <Section page="together" id="ask">
        <P>Write it into your description, or choose it below the description. These work:</P>
        <div className="space-y-3">{SAID_TOGETHER.map((s) => <Prompt key={s}>{s}</Prompt>)}</div>
      </Section>

      <Section page="together" id="lobbies">
        <Shot name="lobbies" alt="The list of public lobbies of a game, and the button for a private one">The lobbies of a game.</Shot>
        <Table label="Public and private lobbies" head={['', 'Public', 'Private']} rows={[
          ['Who comes in', 'Anybody. The site picks the lobby.', 'Only people with your link'],
          ['Contests, rules and prizes', 'Count', 'Nothing counts'],
          ['Good for', 'Playing for coins', 'Playing with friends, trying something out'],
        ]} />
        <P>Why can nobody pick one exact public lobby? Friends could meet there and let each other win. That is also why a private lobby earns nothing.</P>
      </Section>

      <Section page="together" id="prize">
        <P>You can give the winner of a public match a part of the prize pot. The site then tells players: “{describeMatchPrize({ share: 3, minHold: 10_000 }, COIN)}”</P>
        <List>
          <li>Prizes start when the AI has built the first version of the game.</li>
          <li>One match pays {MATCH_PRIZE.share}% of the pot at most, however you set it.</li>
          <li>One player can win {MATCH_PRIZE.wins} such prizes a day.</li>
          <li>Beating the same person again on one day brings no second prize.</li>
          <li>The creator’s own wallet never wins.</li>
        </List>
      </Section>

      <Section page="together" id="chat">
        <P>People in a lobby can write to everybody or only to their team, with up to {LINE_MOST} characters a line. You can switch the chat off for your game.</P>
        <P>Links, wallet addresses and anything about secret words are held back. Everybody can mute a player or report a line. Reported lines are kept for {REPORT_DAYS} days, all others are not kept.</P>
        <Note title="Nobody from Ploot asks for your secret words">Not in a chat, not anywhere. More in <To page="earn" section="safe">Stay safe</To>.</Note>
      </Section>
    </>
  )
}
