import { randomUUID } from 'node:crypto'
import sharp from 'sharp'
import { TEMPLATES, USD } from '../../types'
import { addEvent, all, get, run, tx, type GameRow } from '../db'
import { storedBrief } from '../brief'
import { lookOf, themeOf } from '../first-cover'
import { budget, recordSpend } from '../ledger'
import { settingsOf } from '../lookup'
import { DAY, HOUR, MINUTE, SECOND } from '../rate'
import { saveImage } from '../uploads'
import { dropView, hasTwin, isEmpty, titleView, viewIsNear } from './cover'
import { HOLD_USD, mayPaint, NO_MONEY, painting, shotKey, type Order } from './cover-orders'
import { coverPrompt, type CoverBrief } from './cover-prompt'
import { ImageRefused, makeImage } from './images'
import { AiPausedError, BudgetError, generationCost, StoppedError, type ChargeSource } from './openrouter'
import { PictureLost } from './openrouter-images'
import { chargeNote, imageProvider } from './pictures'
import { withoutBuybacks } from './read/buyback'

// The painted picture of a coin: ordered in the moment the coin is live, paid from the game's own building money, made
// once. Every order is a row in `covers`, so a crash, a restart or a second worker finds out where things stand:
//
// - A row belongs to one painter for as long as he renews his lease. Whoever comes second sees that and stops.
// - The id of a request is written down before its picture is there. As long as nobody knows how it ended, nothing new
//   is sent: its price is looked up first, and booked by that id if there is one.
// - A game pays for two pictures at the very most. The second one only if the first was paid and then lost.
//
// A game without a painted picture shows its own title view, see cover.ts, so whatever goes wrong here is a log line.

/** Kept aside when that was not enough. A picture that costs more than this is not painted. */
const MOST_USD = 0.2 * USD
const MAX_PAID = 2
/** A filter can refuse a harmless picture. First comes one without a fight, then one without a word of the creator. A refused picture costs nothing. */
const MAX_REFUSED = 3
/** What the picture model makes of 16:9. */
const SIZE = { width: 1536, height: 864, minSide: 512 }
/** How long to wait after a try that failed. After the last one the title view stays. */
const PAUSES = [30 * SECOND, 2 * MINUTE, 10 * MINUTE, HOUR]
const LEASE = 90 * SECOND
/** The title view is worth waiting for, but not forever: the coin is live and people are looking. */
const WAIT_FOR_VIEW = 3 * MINUTE
/** A generation that has no record this long after it was sent was not billed. */
const LOOK_AGAIN = MINUTE

/** For a worker that has just started: nobody else is painting, and what was given up may work with today's settings. */
export function resetPainters() {
  run(`UPDATE covers SET lease_until = 0 WHERE state = 'painting'`)
  run(`UPDATE covers SET state = 'waiting', tries = 0, next_at = 0, finished_at = NULL WHERE state = 'given_up' AND paid < ? AND refused < ?`, MAX_PAID, MAX_REFUSED)
}

/** Takes the next picture that can be painted now, the newest coin first. */
function take(): Order | undefined {
  return tx(() => {
    const now = Date.now()
    const next = all<Order>(`SELECT c.* FROM covers c JOIN games g ON g.id = c.game_id
      WHERE c.state IN ('waiting','painting') AND c.next_at <= ? AND c.lease_until <= ? AND g.status = 'live' AND g.off_at IS NULL AND g.config IS NULL AND g.version_n IS NOT NULL ORDER BY g.launched_at DESC LIMIT 50`, now, now)
      .find((c) => c.asked || now - c.created_at > WAIT_FOR_VIEW || !viewIsNear(get<GameRow>('SELECT * FROM games WHERE id = ?', c.game_id)!))
    if (!next) return
    const mine: Order = { ...next, state: 'painting', owner: randomUUID(), lease_until: now + LEASE }
    run(`UPDATE covers SET state = 'painting', owner = ?, lease_until = ? WHERE game_id = ?`, mine.owner, mine.lease_until, mine.game_id)
    return mine
  })
}

/** Writes down how a try ended and lets go of the row. Does nothing when somebody else has it by now. */
const leave = (c: Order, change: Partial<Order>) => {
  // A request that has ended for certain does not have to be looked up any more.
  if (change.asked === null) run('UPDATE covers SET asked = NULL WHERE game_id = ? AND owner = ?', c.game_id, c.owner)
  const n: Order = { ...c, state: 'waiting', error: null, ...change }
  const over = n.state === 'done' || n.state === 'given_up'
  // Now it can take longer, up to forever. So the worker looks once more for a moment of this game that no other coin shows.
  if (n.error && !c.error) run(`DELETE FROM kv WHERE key = ? AND json_extract(value, '$.image') IS NULL`, shotKey(c.game_id))
  run(`UPDATE covers SET state = ?, tries = ?, refused = ?, held_usd = COALESCE(?, held_usd), next_at = ?, error = ?, finished_at = ?, owner = NULL, lease_until = 0 WHERE game_id = ? AND owner = ?`,
    n.state, n.tries, n.refused, over ? 0 : change.held_usd ?? null, n.next_at, n.error?.slice(0, 300) ?? null, over ? Date.now() : null, c.game_id, c.owner)
}

/** One try at one picture. Returns false when nothing can be painted right now. */
export async function paintNext(signal: AbortSignal): Promise<boolean> {
  const c = painting() ? take() : undefined
  if (!c) return false
  const lost = new AbortController()
  const renew = setInterval(() => {
    // A database that is busy or a full disk is no reason to stop the whole worker. The lease lasts for three more tries.
    try {
      if (run('UPDATE covers SET lease_until = ? WHERE game_id = ? AND owner = ?', Date.now() + LEASE, c.game_id, c.owner).changes !== 1) lost.abort()
    } catch (e) { console.error(`[cover] ${c.game_id}: ${(e as Error).message}`) }
  }, LEASE / 4)
  try {
    leave(c, await attempt(c, AbortSignal.any([signal, lost.signal])))
  } catch (e) {
    leave(c, afterwards(c, e))
  } finally {
    clearInterval(renew)
  }
  return true
}

/** What follows from a try that did not end with a picture. */
function afterwards(c: Order, e: unknown): Partial<Order> {
  const now = Date.now()
  const error = (e as Error).message.split('\n')[0]!
  // Its request may have made a picture. The next try starts by looking that up.
  if (e instanceof StoppedError) return { next_at: now }
  if (e instanceof AiPausedError) return { next_at: now + MINUTE, error }
  // Trading fees may pay for it later. Until then the money that is there belongs to the build.
  if (e instanceof BudgetError) return { held_usd: 0, next_at: now + 5 * MINUTE, error: `${NO_MONEY} money yet. ${error}` }
  console.error(`[cover] ${c.game_id}: ${error}`)
  if (e instanceof ImageRefused) return { refused: c.refused + 1, state: c.refused + 1 < MAX_REFUSED ? 'waiting' : 'given_up', next_at: now, error, asked: null }
  const tries = c.tries + 1
  if (e instanceof PictureLost) return { tries, next_at: now + LOOK_AGAIN, error }
  if (tries > PAUSES.length || paidFor(c) >= MAX_PAID) return { tries, state: 'given_up', error, asked: null }
  return { tries, next_at: now + PAUSES[tries - 1]!, error, asked: null }
}

const paidFor = (c: Order) => get<{ paid: number }>('SELECT paid FROM covers WHERE game_id = ?', c.game_id)?.paid ?? MAX_PAID

/** Books what a picture cost and counts it, in one step. */
const charge = (c: Order, id: string, usd: number, source: ChargeSource) => tx(() => {
  recordSpend(c.game_id, null, id, usd, chargeNote('cover picture', source))
  // What was kept aside for this has been spent now.
  run('UPDATE covers SET paid = paid + 1, held_usd = MAX(0, held_usd - ?), asked = CASE WHEN asked = ? THEN NULL ELSE asked END WHERE game_id = ?', Math.ceil(usd * USD), id, c.game_id)
})
/** Puts building money aside for one picture, as far as nothing else has it. */
const setAside = (c: Order) => tx(() => run('UPDATE covers SET held_usd = MAX(held_usd, MIN(?, held_usd + ?)) WHERE game_id = ? AND owner = ?',
  c.error?.startsWith(NO_MONEY) ? MOST_USD : HOLD_USD, Math.max(0, budget(c.game_id).available), c.game_id, c.owner))
const held = (c: Order) => get<{ usd: number }>('SELECT held_usd usd FROM covers WHERE game_id = ? AND owner = ?', c.game_id, c.owner)?.usd ?? 0

async function attempt(c: Order, signal: AbortSignal): Promise<Partial<Order>> {
  if (c.asked) {
    const wait = await lookUp(c, c.asked)
    if (wait) return { next_at: Date.now() + wait }
  }
  const g = get<GameRow>('SELECT * FROM games WHERE id = ?', c.game_id)
  if (!g || !mayPaint(g)) return { state: 'done' }
  if (paidFor(c) >= MAX_PAID || c.tries > PAUSES.length) return { state: 'given_up', error: c.error ?? 'Two pictures were paid for and lost.' }

  setAside(c)
  const reference = await titleView(g)
  const { data } = await makeImage({
    prompt: (hasReference) => coverPrompt({ ...briefOf(g, c.refused), hasReference }), reference: reference ?? undefined,
    // The next step up costs nearly twice as much, the one below saves less than a cent. See openrouter-images.ts.
    aspect: 'wide', quality: 'high', provider: imageProvider(g), signal,
    budgetUsd: () => held(c) / USD,
    onSent: (id) => {
      if (run('UPDATE covers SET asked = ?, asked_at = ? WHERE game_id = ? AND owner = ?', id, Date.now(), c.game_id, c.owner).changes !== 1) throw new StoppedError('Another worker paints this picture')
    },
    onCharge: (id, usd, source) => charge(c, id, usd, source),
  })
  if (await isEmpty(data)) throw new Error('The picture model sent a picture with nothing on it.')
  // Two coins with the same words can get nearly the same picture. Then the second one is turned around, which nobody sees, because no writing is in it.
  const image = await saveImage(await hasTwin(g, data) ? await sharp(data).flop().png().toBuffer() : data, SIZE)
  tx(() => {
    // Our own title view may have arrived while this was painted. Only somebody else's picture stays.
    if (!mayPaint(get<GameRow>('SELECT * FROM games WHERE id = ?', g.id)!)) return
    run('UPDATE games SET cover = ? WHERE id = ?', image, g.id)
    addEvent(g.id, 'good', 'cover', 'The game has its own cover picture now.')
  })
  await dropView(g.id)
  return { state: 'done' }
}

/** Finds out how an earlier request ended. Returns how long to wait before anything else, or 0 when it is settled. */
async function lookUp(c: Order, id: string): Promise<number> {
  const age = Date.now() - (c.asked_at ?? 0)
  const cost = await generationCost(id, [0])
  if (typeof cost === 'number' && cost > 0) charge(c, id, cost, 'generation')
  // Nobody could be asked for a whole day. The dearest it can have been is what was kept aside.
  else if (cost === 'unknown' && age > DAY) charge(c, id, HOLD_USD / USD, 'unknown')
  else if (cost === 'unknown') return 5 * MINUTE
  else if (cost === 'none' && age < LOOK_AGAIN) return LOOK_AGAIN - age
  else run('UPDATE covers SET asked = NULL WHERE game_id = ? AND asked = ?', c.game_id, id)
  return 0
}

/** What changes after a filter refused the picture, see MAX_REFUSED. */
function briefOf(g: GameRow, refused: number): Omit<CoverBrief, 'hasReference'> {
  const plain = refused > 1
  // What it says about coins, and what this site cannot do, is nothing for a picture.
  const [brief, settings] = [storedBrief(g.id), settingsOf(g)]
  return {
    name: plain ? '' : g.name, description: plain ? '' : g.description, prompt: plain ? '' : withoutBuybacks(g.prompt), wishes: plain ? [] : Object.values(settings.wishes),
    ...(!plain && brief && { brief: { game: brief.game, must: brief.must.map((m) => m.text) } }), never: plain ? [] : [...(brief?.never ?? []), settings.never], another: brief?.not.some((n) => n.id === 'kind') ?? false,
    template: g.template as CoverBrief['template'], ...(g.second && Object.hasOwn(TEMPLATES, g.second) && { second: g.second as CoverBrief['template'] }), look: lookOf(g), theme: themeOf(g), seed: g.id, ...(refused ? { calm: true } : {}),
  }
}

