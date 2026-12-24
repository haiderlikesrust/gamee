import { offGames, namedGame, putOn, takeOff } from '../src/lib/server/off'

// Takes one game off the site, or puts it back. The coin itself stays on Solana, and whoever holds it can still sell it.
//
//   npm run off -- <address of the coin> "Why. Everybody who opens its page reads this."
//   npm run off -- <address of the coin> --back
//   npm run off                                     shows the games that are off

const [address, ...rest] = process.argv.slice(2), back = rest.includes('--back'), why = rest.filter((w) => w !== '--back').join(' ').trim()

function main(): void {
  if (!address) {
    const off = offGames()
    return console.log(off.length ? off.map((g) => `${g.name} ($${g.symbol}) ${g.mint}\n  off since ${new Date(g.at).toISOString().slice(0, 16).replace('T', ' ')} UTC: ${g.why}`).join('\n') : 'No game is off the site.')
  }
  const row = namedGame(address)
  if (!row) throw new Error(`There is no game with the address ${address.slice(0, 60)}. Nothing was changed.`)
  if (back) return console.log(putOn(row) ? `${row.name} is back on the site.` : `${row.name} was not off. Nothing was changed.`)
  if (why.length < 3 || why.length > 300) throw new Error(`Say why in 3 to 300 letters: npm run off -- ${row.mint} "It uses the name of somebody else." Everybody who opens its page reads this. Nothing was changed.`)
  console.log(takeOff(row, why) ? `${row.name} is off the site. To put it back: npm run off -- ${row.mint} --back` : `${row.name} is off already. Nothing was changed.`)
}

try { main() } catch (e) { console.error(`\n${e instanceof Error ? e.message : String(e)}`); process.exit(1) }
