import sharp from 'sharp'
import type { Economy, GameDetail } from '../../src/lib/types'
import { addressOf, ask, askJson, Book, signIn, spread, textOf, wait, said, type Person, type Site } from './ask'

// Creators who all launch now. Each one signs in, uploads a logo, asks for a plan, launches with play money, and then
// opens the page of the new game like the first visitor. A launch counts only when that game can be played.

const PROMPTS = [
  'A shooter in an old harbour at dusk. Waves of guards come out of the containers, and every ten kills pay coins.', 'A runner over the roofs of a night city. Jump the gaps, collect coins and do not fall.',
  'A tower game: goblins walk a winding road, and I build cannons next to it.', 'A racing game on a salt lake with three laps and boosts.', 'Build with blocks on an island and survive the night.',
  'Match three gems to clear the board before the time is over.', 'A card game with creatures of the sea, one against one.', 'A racing game through a pine forest at night, with ghosts of the best laps.',
]
const WORDS = ['Amber', 'Birch', 'Comet', 'Dune', 'Ember', 'Flint', 'Grove', 'Harbor', 'Iris', 'Juniper', 'Kite', 'Lumen', 'Mesa', 'Nectar', 'Orbit', 'Pine']

const logo = (i: number) => sharp({ create: { width: 512, height: 512, channels: 3, background: { r: (i * 53) % 256, g: (i * 97) % 256, b: (i * 151) % 256 } } }).png().toBuffer()
/** Letters only, so that every coin of every test has a name of its own. */
const letters = (n: number): string => (n ? letters(Math.floor(n / 26)) + String.fromCharCode(65 + (n % 26)) : '')

export interface Launched { slug: string; mint: string; gameId: string; by: Person }

async function launch(site: Site, i: number, run: number, book: Book, together: boolean): Promise<Launched | null> {
  const from = addressOf(site, 60_000 + i), me = await signIn(site, `creator-${run}-${i}`, from, book), as = 'launching'
  if (!me) return null
  const form = new FormData()
  form.set('file', new Blob([new Uint8Array(await logo(i))], { type: 'image/png' }), 'logo.png')
  const packed = new Response(form), body = Buffer.from(await packed.arrayBuffer())
  const up = await ask(site, '/api/upload', { as: 'logo', method: 'POST', headers: { 'content-type': packed.headers.get('content-type')! }, body, cookie: me.cookie, from }, book)
  if (up.status !== 200) return null
  const { path } = JSON.parse(textOf(up)) as { path: string }, prompt = PROMPTS[i % PROMPTS.length]!
  const { data: answer } = await askJson<{ plan: { economy: Economy; rooms?: { way: string }[] } }>(site, '/api/plan', { as: 'plan', data: { prompt }, cookie: me.cookie, from }, book)
  const plan = answer?.plan
  if (!plan?.economy) return null
  const draft = { name: `${WORDS[i % WORDS.length]} ${letters(run % 100_000)}${letters(i + 1)}`, symbol: `R${letters(i + 27)}`.slice(0, 10), logo: path, description: 'A pretend coin of a load test.', links: {}, prompt, builder: 'claude', economy: plan.economy, ...(together && plan.rooms?.some((r) => r.way === 'versus') && { settings: { together: { way: 'versus' } } }) }
  const { data: got } = await askJson<{ gameId: string; slug: string; signable: { intent: string } }>(site, '/api/launch/prepare', { as: 'launch, prepare', data: { draft, firstBuy: '0' }, cookie: me.cookie, from }, book)
  if (!got?.gameId) return null
  const { status } = await askJson(site, '/api/launch/confirm', { as: 'launch, confirm', data: { gameId: got.gameId, signature: `demo:${got.signable.intent}` }, cookie: me.cookie, from }, book)
  if (status !== 200) return null
  // The first visitor, in the moment of the launch.
  const { data: game } = await askJson<GameDetail>(site, `/api/games/${got.slug}`, { as: 'the new game', from }, book)
  const n = game?.versionN ?? 0
  const page = await ask(site, `/play/${game?.mint ?? got.slug}`, { as: 'the new game', from }, book), code = await ask(site, `/api/play/${got.gameId}/${n}/main.js`, { as: 'the new game', from }, book)
  if (!n || page.status !== 200 || code.status !== 200) { book.note(as, { status: 500, ms: 0, body: Buffer.alloc(0) }, 'not playable after the launch'); return null }
  return { slug: got.slug, mint: game!.mint, gameId: got.gameId, by: me }
}

/** So many launches, spread over `within` ms. */
export async function launches(site: Site, many: number, within: number, book: Book, together = true): Promise<Launched[]> {
  const run = Math.floor(Date.now() / 1000) % 1_000_000, times: number[] = []
  const all = await Promise.all(Array.from({ length: many }, async (_, i) => {
    await wait((i / many) * within)
    const began = Date.now(), made = await launch(site, i, run, book, together)
    if (made) times.push(Date.now() - began)
    return made
  }))
  const good = all.filter((x) => x !== null), t = spread(times)
  console.log(`\n${good.length} of ${many} launched, and each could be played at once. From signing in to playing: half within ${said(t.half)}, 95 of 100 within ${said(t.most)}, the slowest ${said(t.worst)}.`)
  return good
}
