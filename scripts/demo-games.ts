import { createHash } from 'node:crypto'
import bs58 from 'bs58'
import sharp from 'sharp'
import nacl from 'tweetnacl'
import { GAMES } from './demo-life/games'

// Launches the games of scripts/demo-life/games.ts that are not in this database yet,
// through the site's own launch, and gives each one its picture: the title view of the
// real game.
//
//   npm run demo:games                  all that are missing
//   npm run demo:games -- last-parcel   only these
//
// It refuses to run with a real chain or a real AI.

// Prices of SOL and everything else on the internet stay out of it.
globalThis.fetch = () => Promise.reject(new Error('offline'))

/** Anybody can work out this key, so it is good for nothing else. */
const wallet = (slug: string) => bs58.encode(nacl.sign.keyPair.fromSeed(createHash('sha256').update(`coinop-demo-creator-${slug}`).digest()).publicKey)

async function main() {
  const { env } = await import('../src/lib/server/env')
  if (env().CHAIN_MODE !== 'demo' || env().AI_MODE !== 'demo') throw new Error('This only works with CHAIN_MODE=demo and AI_MODE=demo.')
  const { paintCover } = await import('../src/lib/server/ai/cover')
  const { planFor } = await import('../src/lib/server/ai/plan')
  const { confirmLaunch, prepareLaunch } = await import('../src/lib/server/launch')
  const { gameBySlug } = await import('../src/lib/server/lookup')
  const { saveImage } = await import('../src/lib/server/uploads')

  const only = process.argv.slice(2)
  for (const g of GAMES) {
    if (only.length && !only.includes(g.slug)) continue
    if (gameBySlug(g.slug)) { console.log(`${g.slug}: already there`); continue }
    const plan = await planFor(g.prompt, { mayUseModel: false })
    const logo = await saveImage(await sharp(Buffer.from(g.logo)).resize(512, 512).png().toBuffer(), { width: 512, height: 512 })
    const launch = await prepareLaunch({
      name: g.name, symbol: g.symbol, description: g.description, prompt: g.prompt, logo, links: {}, builder: 'claude',
      economy: { ...plan.economy, ...g.economy },
    }, wallet(g.slug), 0n)
    if (launch.slug !== g.slug) throw new Error(`${g.name} got the address ${launch.slug}. Its slug in games.ts has to be the same.`)
    await confirmLaunch(launch.gameId, `demo:${launch.signable.intent}`)
    console.log(`${g.slug}: ${plan.template}, picture ${(await paintCover(launch.gameId)) ?? 'missing'}`)
  }
}

main().then(() => process.exit(0), (e: unknown) => { console.error((e as Error).message); process.exit(1) })
