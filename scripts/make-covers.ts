import { paintCover, withoutCover } from '../src/lib/server/ai/cover'

// Gives every live game without a picture of its own one: the title view of the real
// game. The worker does the same after each new version, so this is for games that
// are already there.
//
//   npm run covers             games that have none, or one of an older version
//   npm run covers -- --all    also the ones this has made before

async function main() {
  const games = withoutCover(process.argv.includes('--all'))
  let made = 0
  for (const g of games) {
    const image = await paintCover(g.id)
    if (image) made++
    console.log(`${g.slug}: ${image ?? 'no picture'}`)
  }
  console.log(games.length ? `${made} of ${games.length} pictures made.` : 'Every live game has a picture.')
}

main().then(() => process.exit(0), (e: unknown) => { console.error((e as Error).message); process.exit(1) })
