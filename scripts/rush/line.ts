import type { GameDetail } from '../../src/lib/types'
import { askJson, Book, said, spread, wait, type Site } from './ask'
import { launches } from './launches'

// How long a new coin waits for the first version that an AI made for it. Needs a running worker. With AI_MODE=demo the
// model is pretended and quick, so what is measured is everything after it: the test in the browser and the line in front of it.

/** After this nobody counts any more. */
const LONGEST = 3 * 3_600_000

export async function line(site: Site, many: number, within: number, book: Book, together = true) {
  const began = Date.now(), games = await launches(site, many, within, book, together), open = new Map(games.map((g) => [g.slug, Date.now()])), took: number[] = []
  let told = Date.now()
  while (open.size && Date.now() - began < LONGEST) {
    for (const [slug, since] of [...open]) {
      const { data } = await askJson<GameDetail>(site, `/api/games/${slug}`, { as: 'the game', from: '10.99.0.1' }, book)
      if ((data?.versionN ?? 0) > 1) { open.delete(slug); took.push(Date.now() - since) }
      await wait(100)
    }
    if (Date.now() - told > 60_000) { told = Date.now(); console.log(`${((Date.now() - began) / 60_000).toFixed(0)} min: ${took.length} have their first AI version, ${open.size} wait`) }
    await wait(1000)
  }
  const t = spread(took)
  console.log(`\n${took.length} of ${games.length} got their first AI version, ${(took.length / ((Date.now() - began) / 3_600_000)).toFixed(0)} an hour. Half within ${said(t.half)}, the last after ${said(t.worst)}.${open.size ? ` ${open.size} never did.` : ''}`)
}
