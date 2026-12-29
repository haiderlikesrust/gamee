import type { Page } from 'playwright-core'
import { BRIDGE_VERSION, parseGameMessage, TapeBox, type GameSetup, type GameToHost, type HostToGame, type Seal } from '../../bridge'
import type { Truth } from '../../fair'
import { unpack } from '../../tape-form'
import { tell, type Told } from '../../tape-tell'
import { onStage, sleep } from '../ai/stage'
import { standIn } from '../signs'

// Plays a game with keys and mouse like somebody who has never seen it, and keeps the tape. No bot, because a tape only
// has what a person does. For the check of every new version (ai/same.ts) and for scripts. No wallet, no database, no network.

const KEYS = ['KeyW', 'KeyD', 'Space', 'KeyW', 'KeyA', 'ShiftLeft', 'KeyS', 'ArrowUp', 'ArrowRight', 'KeyE', 'ArrowLeft', 'Digit1', 'Digit2', 'KeyF']
const SIZES = [[1280, 720], [1920, 1080], [900, 700]] as const
/** Where the processor draws, a large window takes a second for one picture, and no run would ever end. How large it is changes nothing about the question. */
const SMALL = [[480, 300], [560, 320], [400, 320]] as const, PATIENCE = 4
const tier = { id: 'player', name: 'Player', minHold: 0, perks: { scoreMultiplier: 1, extraLives: 0, discount: 0, unlocks: [], items: [] } }

export interface Filmed {
  setup: GameSetup
  /** As the page would send them, one for each run. */
  pieces: Uint8Array[]
  /** All of them unpacked and behind each other. */
  tape: Uint8Array
  told: Told
  /** What a page knows about this visit. */
  truth: Truth
  size: readonly [number, number]
}
type RunEnd = Extract<GameToHost, { t: 'runEnd' }>
/** Takes the place of the page, for a visit that a server really hears of. */
export interface Host {
  init: HostToGame
  /** Somebody pressed Play: the seed of this run. */
  seed: (nth: number) => number | Promise<number>
  /** Takes a seal and gives the number that comes back. */
  seal: (nth: number, seed: number, s: Seal) => number | null | Promise<number | null>
  start: (nth: number, seed: number) => Promise<unknown>
  end: (nth: number, m: RunEnd) => Promise<unknown>
}
export interface FilmOptions {
  /** How long a run may take, for games with a clock. */
  seconds: number
  /** How many runs. */
  runs?: number
  /** Another number is another window, other seeds and other numbers later. */
  n?: number
  /** Sent to the game before it starts, on top of the length of a run. */
  setup?: Partial<GameSetup>
  /** What the game is told about its player, shop and rules. Without it there is nothing to tell. */
  init?: HostToGame
  /** Without it the visit belongs to nobody. */
  host?: Host
  /** How well the hands play: milliseconds that a key stays down at least. */
  hold?: number
  /** Plays instead of the hands that press anything, for a game where those never get anywhere. ready: before the page opens. */
  hands?: { ready?: (page: Page) => Promise<unknown>; play: (page: Page) => Promise<unknown> }
  /** Gives up after this many milliseconds. */
  most?: number
  signal?: AbortSignal
}

/** Runs came to an end, and the game handed in no tape of them. */
export class NoTape extends Error { override name = 'NoTape' }

/** One visit, or null when no run came to an end in time. */
export async function filmVisit(gameId: string, dir: string, { seconds, runs: wanted, n = 0, setup: more, init: about, host, hold = 60, hands, most = 60_000 + seconds * 4000, signal }: FilmOptions): Promise<Filmed | null> {
  let size: readonly [number, number] = SIZES[n % SIZES.length]!
  const setup: GameSetup = { dials: {}, look: {}, minutes: seconds / 60, ...more }
  const truth: Truth = { runs: [], items: [], tiers: [tier], rules: [], had: [tier], groups: [], badges: [], balance: 0, owned: {}, packs: 0 }
  // The player sees signs with a logo, and our side plays the run again without. So what comes out never hangs on them.
  const signs = await standIn()
  const pieces = await onStage(gameId, dir, { viewport: { width: size[0], height: size[1] } }, signal, async ({ context, url, software }) => {
    if (software) size = SMALL[n % SMALL.length]!
    const [width, height] = size, runs = wanted ?? (software ? 1 : 2)
    const page = await context.newPage(), box = new TapeBox(), got: Uint8Array[] = []
    // The page of the playtest hands messages over as text, which loses the bytes of a tape.
    // It also answers for how long a run lasts at once, like our page does. A game that waits too long starts without knowing it, and then the tape does not fit.
    await page.addInitScript(`if (window === top) { window.tapes = []; const setup = ${JSON.stringify({ t: 'setup', ...setup, signs })}; addEventListener('message', (e) => { const m = e.data; if (m && m.t === 'hello') e.source.postMessage(setup, '*'); if (m && m.t === 'tape') window.tapes.push({ i: m.i, of: m.of, data: btoa(String.fromCharCode(...new Uint8Array(m.data))) }) }) }`)
    await page.setViewportSize({ width, height })
    await hands?.ready?.(page)
    await page.goto(url())
    const send = (m: HostToGame) => page.evaluate((x) => (window as unknown as { send: (m: unknown) => void }).send(x), m)
    const init: HostToGame = host?.init ?? about ?? { t: 'init', v: BRIDGE_VERSION, symbol: 'TEST', player: { balance: 0, tier, groups: [], badges: [], inventory: {} }, items: [], tiers: [tier], muted: true, practice: false, spots: [], rules: [] }
    let playing = false, seed = 0, gave = 0
    const nth = () => truth.runs.length + 1
    const sealed = async (s: Seal) => { const v = host ? await host.seal(nth(), seed, s) : s.why === 'time' ? seed * 7919 + s.n : null; if (v !== null && s.why !== 'end') await send({ t: 'luck', n: s.n, v }) }
    for (const until = Date.now() + most * (software ? PATIENCE : 1); truth.runs.length < runs && Date.now() < until && !signal?.aborted;) {
      for (const raw of JSON.parse(await page.evaluate('take()') as string) as unknown[]) {
        const m = parseGameMessage(raw)
        if (m?.t === 'ready') await send(init)
        if (m?.t === 'play') { seed = await host?.seed(nth()) ?? 1000 + n * 10 + truth.runs.length; gave = Date.now(); await send({ t: 'seed', seed }) }
        if (m?.t === 'runStart') { playing = true; await host?.start(nth(), seed) }
        if (m?.t === 'seal') await sealed(m.seal)
        if (m?.t === 'runEnd') { playing = false; if (m.seal) await sealed(m.seal); truth.runs.push({ seed, score: m.score, tookMs: Date.now() - gave }); await host?.end(truth.runs.length, m) }
        // Nobody here has a coin.
        if (m?.t === 'buy') await send({ t: 'purchase', requestId: m.requestId, ok: false })
      }
      if (!playing) { await sleep(700); await page.frames().find((f) => f !== page.mainFrame())?.locator('[data-a=play]').first().click({ timeout: software ? 10_000 : 800 }).catch(() => {}); continue }
      if (hands) { await hands.play(page); continue }
      const k = KEYS[Math.floor(Math.random() * KEYS.length)]!
      await page.keyboard.down(k); await page.mouse.move(Math.random() * width, Math.random() * height, { steps: 3 }); if (Math.random() < 0.5) await page.mouse.click(Math.random() * width, Math.random() * height)
      await sleep(hold + Math.random() * 200); await page.keyboard.up(k)
    }
    await sleep(600)
    for (const p of await page.evaluate('window.tapes') as { i: number; of: number; data: string }[]) {
      const m = parseGameMessage({ t: 'tape', i: p.i, of: p.of, data: new Uint8Array(Buffer.from(p.data, 'base64')).buffer }), whole = m?.t === 'tape' ? box.add(m) : null
      if (whole) got.push(whole)
    }
    return got
  })
  if (!truth.runs.length) return null
  if (pieces.length < truth.runs.length) throw new NoTape('The game gave no tape of its runs.')
  const tape = new Uint8Array(Buffer.concat(await Promise.all(pieces.map((p) => unpack(p)))))
  return { setup, pieces, tape, told: tell(tape), truth, size }
}
