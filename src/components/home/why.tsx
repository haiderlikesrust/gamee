import { compact } from '@/lib/client'
import type { GameCard } from '@/lib/types'
import { EarnLine } from '../game-card'
import { cardEarning } from '../game/earn'

const playersLine = (n: number) => (n > 0 ? `${compact(n)} ${n === 1 ? 'player' : 'players'} today` : null)

/** Why somebody would open the game of a coin now: what can be earned, then who else plays. brief: for a small place. */
export function Why({ game, brief }: { game: GameCard; brief?: boolean }) {
  const now = cardEarning(game)
  const more = now.is === 'win' && now.event ? now.name : brief && now.is !== 'nothing' ? null : playersLine(game.players24h)
  return <><EarnLine game={game} brief={brief} />{more && <span className="max-lg:hidden">. {more}</span>}{!brief && now.is === 'nothing' && `. ${game.symbol} is the money in it`}</>
}
