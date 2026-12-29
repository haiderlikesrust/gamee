import { randomBytes, randomInt } from 'node:crypto'
import type { Page } from 'playwright-core'
import { createRoom, type Room } from '../../../../rooms/room'
import { BRIDGE_VERSION, gameRule, parseGameMessage, type HostToGame } from '../../bridge'
import { get, type GameRow } from '../db'
import { env } from '../env'
import { economyOf, settingsOf } from '../lookup'
import { factsWays, linesOf, missing, settle, type ManifestMatch, type MatchDraft, type MatchFormat, type MatchSettings } from '../../match'
import { blankEconomy } from '../../rules'
import { ROOM_TEST_SAYS as SAYS, roomItems, roomPlayer, roomRules, TIMES, waysOf, type Facts, type FromProgram, type ManifestRoom, type RoomInfo, type RoomLine, type RoomProof, type RoomsTested, type RoomTest, type Ticket, type Together } from '../../rooms'
import type { Economy, PlaySettings } from '../../types'
import { readManifest } from './policy'
import { onStage, sleep, type Stage } from './stage'

// Can this build be played together? Each way of its manifest is played by the game's own bot in two pages, or three
// where somebody can be beaten. The code of the rooms program runs between them, without a network. A way that fails
// makes only playing together rest: the game alone is a matter of playtest.ts.

/** Small pictures: a server without a graphics card draws two games at once. */
const VIEW = { width: 480, height: 270 }
const PLAY = 12_000
/** A match of one minute, what the program adds to it, and the time that pages need. */
const MOST = 60_000 + TIMES.lastEnd + TIMES.doneRace + 20_000
/** Metres somebody has to move before it says anything that others do not see him. */
const STEP = 4
/** The share of somebody's way that the others have to see. */
const SEEN = 0.3
/** So long both pages may load. A large game says in `match.load` how long one person may need, and here two load at once on a busy machine. */
export const loadTime = (load?: number) => Math.max(40_000, (load ?? 0) * 2000)
/** Without a graphics card and with a busy processor a screen can be seconds behind. */
const BEHIND = 10_000
/** So many times as long may everything take that depends on the machine, when it has no graphics card. A small server needs a minute for what takes four seconds here. */
const PATIENCE = 6
/** A page that takes so long to answer has no time for the match. What went wrong then says nothing about the game. */
const BREATHLESS = 2500

/** What one had moved at the first moment, against what the others have seen of him by the later one. */
export const caughtUp = (first: RoomProof[], later: RoomProof[], seats: number[]): RoomProof[] =>
  (later.length < first.length ? first : first.map((p, i) => ({ ...p, moved: p.moved.map((m, seat) => (seat === seats[i] ? m : Math.max(m, later[i]!.moved[seat] ?? 0))) })))
/** Nothing to judge by yet: a page has not answered, or nobody has gone anywhere and nobody has heard anything. A new round counts from zero, so one look right after it began would call a healthy game broken. */
export const noWordYet = (played: RoomProof[], seats: number[]) => played.length < seats.length || (played.every((p) => p.heard === 0) && seats.every((seat, i) => (played[i]!.moved[seat] ?? 0) < STEP))
const behind = (played: RoomProof[], seats: number[]) => seats.some((seat, i) => played[i] && played[i].moved[seat]! >= STEP && played.some((p, k) => k !== i && p.moved[seat]! < played[i]!.moved[seat]! * SEEN))

/** One table of the test: a way of the manifest, or a match as creators shape them. */
type Tried = ManifestRoom & { shape?: { of: 'rounds' | 'sides'; format: MatchFormat; has: ManifestMatch } }
/**
 * What a game promises in `match` and the ways of the manifest do not show: that a round can begin again on every screen, and
 * that sides and coming back work to the end. Two small tables prove it. The sizes, names and times of a format are the work of
 * the program and the engine and have tests of their own, and here every table costs a minute.
 */
export function shapesOf(rooms: readonly ManifestRoom[], has: ManifestMatch | undefined): Tried[] {
  if (!has || !rooms.length) return []
  const can = (x: ManifestMatch['has'][number]) => has.has.includes(x), there = (g: string) => has.goals.some((x) => x.is === g)
  const two: MatchDraft['sides'] = has.side >= 2 && has.most >= 4 ? { as: 'equal', of: 2, count: 2 } : { as: 'each' }, people = { least: 2, most: two.as === 'each' ? 2 : 4 }
  const most: MatchDraft['goal'] | null = can('goals') && (there('most') || there('first')) ? (there('most') ? { is: 'most', of: 'goals' } : { is: 'first', of: 'goals', to: 99 }) : there('most') ? { is: 'most', of: 'points' } : there('first') ? { is: 'first', of: 'points', to: 1_000_000 } : there('finish') ? { is: 'finish', counts: can('all') ? 'all' : 'first' } : null
  const small = (of: 'rounds' | 'sides', d: MatchDraft): Tried[] => {
    const { format } = settle({ id: of, name: of === 'rounds' ? 'Rounds' : 'Sides', sides: two, people, fill: can('bots') ? 4 : 0, time: { minutes: 1, up: 'best' }, ...d }, has.most), old = format.goal.is === 'last' ? 'last' : format.goal.is === 'finish' ? 'race' : 'fight'
    return missing(format, has).length ? [] : [{ way: 'versus', as: old, most: people.most, line: linesOf(format)[0]!, bots: can('bots'), shape: { of, format, has } }]
  }
  return [
    ...(there('last') && can('rounds') ? small('rounds', { goal: { is: 'last' }, rounds: { of: 3, win: 'best', swap: false }, ring: can('ring') ? 'fast' : null, beaten: { then: 'out', help: can('help') && two.as !== 'each' } }) : []),
    ...(most && two.as !== 'each' ? small('sides', { goal: most, ...(can('goals') && { time: { minutes: 1, up: 'best' as const, extra: false } }) }) : []),
  ]
}

export interface RoomTestOptions { /** match.load of the manifest: seconds that one person may need. */ load?: number; settings?: Pick<PlaySettings, 'dials' | 'look'>; economy: Economy; symbol: string; signal?: AbortSignal; /** For tests: what was seen of each way. */ sees?: (r: ManifestRoom, s: Seen) => void }

/** What happened with one way, for judge(). Null and missing: it did not come so far. */
export interface Seen {
  /** Only where rounds are tried: the next one began on every screen. */
  round?: boolean
  /** Every page loaded, and the match began on all of them. */
  started: boolean
  /** One proof of each page right after the start of the first match, and some seconds into the second one. */
  first: RoomProof[]; second: RoomProof[] | null
  /** After some seconds. In the order of `seats`. */
  played: RoomProof[]
  seats: number[]
  /** Of those who stay, right after the first host has gone and four seconds later. */
  without: { before: RoomProof[]; after: RoomProof[]; led: boolean } | null
  /** The numbers of living things of him who came back, and of the others at the same moment. True: they were the same once. */
  late: boolean | null
  /** Only in "last": metres that somebody who was out has still moved on another screen. */
  beaten: number | null
  /** The match ended by itself. */
  ended: boolean
  results: ({ says: number[] | null } | null)[]
  errors: string[]
  /** The pages did not load in time and nothing went wrong in them, or there is no graphics card and they could not keep up. */
  slow?: boolean
}

/** The reasons are about this machine: nothing went wrong that a game does by itself. */
export const unsureOf = (reasons: string[], s: Pick<Seen, 'slow' | 'errors'>) => reasons.length > 0 && s.slow === true && !s.errors.length

/** What the builder has to know about it. Nothing: this way works. */
export function judge(r: Pick<ManifestRoom, 'way' | 'as'>, s: Seen, shape?: 'rounds' | 'sides'): string[] {
  const out: string[] = [], alike = (p: RoomProof[]) => new Set(p.map((x) => x.begun)).size <= 1
  const errors = [...new Set(s.errors)].slice(0, 3).map((e) => `Error while playing together: ${e}`)
  if (!s.started) return [SAYS.start, ...errors]
  if (!alike(s.first) || (s.second && !alike(s.second))) out.push(SAYS.begun)

  const life = (l: RoomProof[]) => l.reduce((n, p) => n + p.moved.reduce((a, b) => a + b, 0) + p.heard, 0)
  // Each one against what he has seen of himself. Whoever stood still proves nothing.
  const pairs = s.seats.flatMap((seat, i) => s.seats.flatMap((_, k) => (i === k || !s.played[i] || !s.played[k] ? [] : [{ own: s.played[i].moved[seat] ?? 0, seen: s.played[k].moved[seat] ?? 0 }]))).filter((p) => p.own >= STEP)
  if (pairs.some((p) => p.seen < p.own * SEEN)) out.push(SAYS.moved)
  else if (!pairs.length && s.played.every((p) => p.heard === 0)) out.push(SAYS.heard)

  if (s.without) {
    const { before, after, led } = s.without
    if (!led || after.length < before.length || (pairs.length > 0 && life(after) - life(before) < 1)) out.push(SAYS.host)
  }
  if (s.late === false) out.push(SAYS.late)
  if (s.beaten !== null && s.beaten > STEP) out.push(SAYS.last)
  if (shape === 'rounds') { if (!s.round) out.push(SAYS.round) }
  // A race can end before anybody is at the finish, and then nobody has a place (sideRanks() in games/engine/room.ts).
  else if (!s.ended || s.results.some((x) => !x || (r.way === 'versus' && !((r.as ?? 'race') === 'race' ? x.says?.length : x.says?.some((n) => n > 0))))) out.push(SAYS.result)
  // The second one has to live like the first, not only begin.
  else if (!shape && (!s.second || (life(s.played) > 1 && life(s.second) === 0))) out.push(SAYS.again)
  if ([...s.first, ...s.played, ...s.without?.after ?? [], ...s.second ?? []].some((p) => p.refused > 0)) out.push(SAYS.refused)
  return [...out, ...errors]
}

/** Tests every way in the manifest of the build in dir. Nothing for a game that is for one player. */
export async function testRooms(gameId: string, dir: string, rooms: readonly Tried[], o: RoomTestOptions): Promise<RoomTest[]> {
  if (!rooms.length) return []
  return onStage(gameId, dir, { viewport: VIEW }, o.signal, async (stage) => {
    const out: RoomTest[] = []
    for (const r of rooms) {
      if (o.signal?.aborted) throw new Error('Stopped')
      const table = new Table(gameId, stage, r, o)
      let timer: NodeJS.Timeout | undefined
      const frozen = new Promise<void>((done) => { timer = setTimeout(() => { table.seen.errors.push('The game froze and stopped answering. Look for an endless loop.'); done() }, MOST + (50_000 + loadTime(o.load)) * (stage.software ? PATIENCE : 1)) })
      const work = table.run()
      work.catch(() => {})
      try { await Promise.race([work, frozen]) } catch (e) {
        if (o.signal?.aborted) throw new Error('Stopped')
        table.seen.errors.push((e as Error).message.split('\n')[0]!.slice(0, 200))
      } finally { clearTimeout(timer); await table.close() }
      o.sees?.(r, table.seen)
      const reasons = judge(r, table.seen, r.shape?.of)
      out.push({ way: r.way, as: r.way === 'versus' ? r.as ?? 'race' : null, ...(r.shape && { like: linesOf(r.shape.format).slice(0, 2).join(' ') }), ok: reasons.length === 0, reasons, ...(unsureOf(reasons, table.seen) && { unsure: true as const }) })
    }
    return out
  })
}

/**
 * The build in dir with the numbers of its creator. Null: nobody can play together on this site, so there is nothing to
 * find out and no minute to lose. The regular check does it once that changes.
 */
export async function testTogether(gameId: string, dir: string, signal?: AbortSignal): Promise<RoomTest[] | null> {
  const m = readManifest(dir)
  if ('error' in m) throw new Error(m.error)
  if (!m.manifest.rooms.length) return []
  if (!env().ROOMS_URL) return null
  const row = get<GameRow>('SELECT * FROM games WHERE id = ?', gameId)
  return testRooms(gameId, dir, [...m.manifest.rooms, ...shapesOf(m.manifest.rooms, m.manifest.match)], { economy: row ? economyOf(row) : blankEconomy(), symbol: row?.symbol ?? 'TEST', load: m.manifest.match?.load, ...(row && { settings: settingsOf(row) }), signal })
}

/** For versions.rooms. One way that does not work is enough: the site cannot tell people which of two buttons to leave alone. */
export const roomsTested = (tests: readonly RoomTest[] | null | undefined): RoomsTested => (!tests?.length || (tests.some((t) => t.unsure) && tests.every((t) => t.ok || t.unsure)) ? null : tests.every((t) => t.ok) ? 'works' : 'broken')

const word = () => randomBytes(18).toString('base64url')
const to64 = (b: Uint8Array) => Buffer.from(b.buffer, b.byteOffset, b.byteLength).toString('base64')

/** One person: a page with the game, and his place in the room. */
class Chair {
  seat = -1; ready = false; info: RoomInfo | null = null; run = word()
  proofs: RoomProof[] = []; gos: { match: number; round: number; at: number }[] = []; overs: number[] = []; results: { match: number; says: number[] | null }[] = []; done = false
  page: Page | null = null
  /** Waits for the next look into the page. */
  mail: (HostToGame | { t: 'net'; b64: string })[] = []
  constructor(readonly p: string, readonly animal: number) {}
}

class Table {
  readonly seen: Seen = { started: false, first: [], second: null, played: [], seats: [], without: null, late: null, beaten: null, ended: false, results: [], errors: [] }
  private room: Room | null = null
  private chairs: Chair[] = []
  private facts: Facts
  private open = true
  private loops: Promise<void>[] = []
  /** How many times as long this machine may take. */
  private times: number

  constructor(private gameId: string, private stage: Stage, private way: Tried, private o: RoomTestOptions) {
    this.times = stage.software ? PATIENCE : 1
    const as = way.as ?? 'race', view = waysOf((way.way === 'versus' ? { way: way.way, as } : { way: way.way }) as Together, [way], 'works').ways[0]!
    this.facts = { version: 1, settings: { dials: o.settings?.dials ?? {}, look: o.settings?.look ?? {}, minutes: 1 } as unknown as Facts['settings'], ways: [{ way: view.way, as: view.as, most: view.most, side: view.side, bots: view.bots }] }
    const { shape } = way
    if (shape) this.facts = { ...this.facts, ...factsWays({ match: { formats: [shape.format] } as MatchSettings }, { rooms: [way], match: shape.has }, 'works') }
  }

  async run() {
    const { seen, way } = this, { shape } = way, as = way.way === 'versus' ? way.as ?? 'race' : null
    // With two, a match for the last one is over as soon as one is beaten. Then nobody could see whether he stays out.
    const people = shape ? 2 : Math.min(way.most, as === 'last' ? ((way.side ?? 1) > 1 ? 4 : 3) : 2)
    const clock = setInterval(() => this.room?.tick(performance.now()), TIMES.gather)
    this.loops.push(new Promise((r) => { this.stop = () => { clearInterval(clock); r() } }))
    const all = await Promise.all(Array.from({ length: people }, (_, i) => this.sit(new Chair(word(), i * 5))))
    if (!await until(() => all.every((c) => c.ready), loadTime(this.o.load) * this.times)) { seen.slow = true; return }
    this.start(all[0]!)
    if (!await until(() => all.every((c) => c.gos.some((g) => g.at < performance.now() - 1000)), 15_000 * this.times)) return
    seen.first = await this.prove(all, 1)
    seen.started = seen.first.length === people
    if (!seen.started) return
    seen.seats = all.map((c) => c.seat)
    if (as === 'last' && !shape) void this.firstOut(all)
    await sleep(PLAY)
    seen.played = await this.prove(all, 1)

    let there = all, back: Chair | null = null
    const going = () => all.every((c) => !c.overs.length)
    for (const end = performance.now() + BEHIND * this.times; (noWordYet(seen.played, seen.seats) || behind(seen.played, seen.seats)) && going() && performance.now() < end; await sleep(500)) {
      const later = await this.prove(all, 1)
      seen.played = noWordYet(seen.played, seen.seats) ? (later.length < seen.played.length ? seen.played : later) : caughtUp(seen.played, later, seen.seats)
    }
    if (shape?.of === 'rounds') {
      // The rest of the match is more of the same, and how a match ends is seen in the ways above.
      seen.round = await until(() => all.every((c) => c.gos.some((g) => g.round === 1 && g.at < performance.now() - 1500)) || !going(), MOST) && going()
      if (seen.round) seen.second = await this.prove(all, 1)
      return
    }
    if (as !== 'turns' && !shape && going()) {
      const host = all.find((c) => c.seat === c.info?.host) ?? all[0]!
      there = all.filter((c) => c !== host)
      await this.drop(host)
      await sleep(3000)
      const before = await this.prove(there, 1)
      await sleep(4000)
      const after = await this.prove(there, 1), next = there[0]!.info?.host
      // It may just have ended, as it should when one of two is out.
      if (going()) {
        seen.without = { before, after, led: there.some((c) => c.seat === next) }
        host.ready = false; host.gos = []; back = host
        await this.sit(host)
        if (await until(() => host.ready && (as === 'last' || host.gos.length > 0), 30_000 * this.times) && going()) {
          if (as === 'last') await this.watch(host, there[0]!)
          else {
            // A thing can die or be picked up between two answers, so one equal moment is enough.
            let same = false
            for (const end = performance.now() + 6000; !same && going() && performance.now() < end; await sleep(200)) {
              const two = await this.prove([host, there[0]!], 1)
              same = two.length === 2 && two[0]!.alive === two[1]!.alive
            }
            if (same || going()) seen.late = same
          }
          there = all
        }
      }
    }

    // It can end in the moment between his page being ready and his first word of the match. Then nobody tells him of an end either.
    seen.ended = await until(() => there.every((c) => c.overs.includes(1) || (c === back && !c.gos.length)), MOST)
    if (!seen.ended) return
    await until(() => there.every((c) => c.results.some((x) => x.match === 1)), TIMES.results + 2000)
    // Whoever only watched has nothing to say.
    const said = there.filter((c) => as !== 'last' || c.gos.length > 0).map((c) => ({ c, x: c.results.find((r) => r.match === 1) ?? null }))
    // Whoever came back so late that his page was still loading at the end has not seen it, and says so. That is no fault of the game.
    seen.results = said.filter(({ c, x }) => !(c === back && x && x.says === null && said.length > 1)).map(({ x }) => x)
    if (shape) return
    await sleep(TIMES.results + 500)
    for (const c of there) { c.run = word(); this.room!.renew(c.seat, this.ticket(c), performance.now()) }
    this.start(there[0]!)
    if (!await until(() => there.every((c) => c.gos.some((g) => g.match === 2 && g.at < performance.now() - 1000)), TIMES.result + 15_000 * this.times)) return
    await sleep(4000)
    const second = await this.prove(there, 2)
    if (second.length === there.length) seen.second = second
  }
  private stop = () => {}
  /** Somebody who is out: how far he still gets on the screen of another one. */
  private async watch(out: Chair, by: Chair) {
    const [from] = await this.prove([by], 1)
    await sleep(2000)
    const [to] = await this.prove([by], 1)
    if (from && to && !by.overs.length) this.seen.beaten = Math.max(this.seen.beaten ?? 0, (to.moved[out.seat] ?? 0) - (from.moved[out.seat] ?? 0))
  }
  private async firstOut(all: Chair[]) {
    await until(() => !this.open || all.some((c) => c.done || c.overs.length), MOST)
    await sleep(TIMES.tie + 200)
    const out = all.find((c) => c.done), by = all.find((c) => !c.done && c.page)
    if (this.open && out && by && !by.overs.length) await this.watch(out, by).catch(() => {})
  }

  private ticket(c: Chair): Ticket {
    return { v: 1, id: c.run, until: Date.now() + TIMES.ticket, game: this.gameId, room: null, met: 'link', way: this.way.way, facts: this.facts, made: Date.now(), p: c.p, a: null, animal: c.animal, looks: [], ...(this.way.shape && { wants: this.way.shape.format.id }) }
  }
  private start(c: Chair) { this.room!.text(c.seat, { t: 'start' }, performance.now()) }

  private async sit(c: Chair): Promise<Chair> {
    const now = performance.now(), ticket = this.ticket(c)
    this.room ??= createRoom({ code: 'TESTTESTAA', met: 'link', first: ticket, now, random: () => randomInt(2 ** 40) / 2 ** 40, id: word })
    const page = await this.stage.context.newPage()
    page.on('pageerror', (e) => this.error(e.message))
    page.on('dialog', (d) => void d.dismiss().catch(() => {}))
    c.page = page
    if (!this.chairs.includes(c)) this.chairs.push(c)
    const line: RoomLine = {
      text: (m) => { if (c.page === page) this.hear(c, m) },
      binary: (b) => { if (c.page === page && c.ready) c.mail.push({ t: 'net', b64: to64(b) }) },
      close: () => {}, behind: () => 0, ping: () => 50,
    }
    const got = this.room.enter(ticket, line, now)
    if ('no' in got) throw new Error(`The room is closed (${got.no})`)
    c.seat = got.seat
    await page.goto(this.stage.url('bot'), { waitUntil: 'commit' })
    this.loops.push(this.talk(c, page))
    return c
  }
  /** The tab is closed. */
  private async drop(c: Chair) { const { page } = c; c.page = null; c.mail = []; this.room!.lost(c.seat, performance.now()); await page?.close().catch(() => {}) }

  /** Brings the messages of the page and of the program across, some forty times a second. The page gets no way to call us. */
  private async talk(c: Chair, page: Page) {
    while (this.open && c.page === page) {
      const mail = c.mail
      c.mail = []
      let said: { net?: string; text?: string }[]
      const asked = performance.now()
      try { said = await page.evaluate((m) => (window as unknown as { swap(m: unknown[]): { net?: string; text?: string }[] }).swap(m), mail) } catch (e) {
        if (this.open && c.page === page && !page.isClosed()) this.error((e as Error).message)
        return
      }
      // While it loads a page may take its time.
      if (this.stage.software && c.gos.length && performance.now() - asked > BREATHLESS) this.seen.slow = true
      for (const m of said) if (m.net !== undefined) this.room!.binary(c.seat, new Uint8Array(Buffer.from(m.net, 'base64')), performance.now()); else this.told(c, m.text!)
      await sleep(said.length || mail.length ? 10 : 25)
    }
  }
  private error(message: string) { if (this.seen.errors.length < 20) this.seen.errors.push(message.split('\n')[0]!.slice(0, 200)) }

  /** What the game says. */
  private told(c: Chair, raw: string) {
    let m: ReturnType<typeof parseGameMessage> = null
    try { m = parseGameMessage(JSON.parse(raw)) } catch { return }
    if (!m) return
    const { way, as, most, side } = this.facts.ways[0]!, { economy, symbol } = this.o, now = performance.now()
    const say = (x: Parameters<Room['text']>[1]) => this.room!.text(c.seat, x, now)
    if (m.t === 'hello') c.mail.push({ t: 'setup', ...this.facts.settings, signs: { name: 'Test coin', ticker: symbol, line: '' }, room: { way, as, most, side, seat: c.seat, ...(this.way.shape && { format: this.way.shape.format }) } } as HostToGame)
    else if (m.t === 'ready') {
      c.ready = true
      const nobody = { balance: 0, tier: economy.tiers[0]!, inventory: {} }
      c.mail.push({ t: 'init', v: BRIDGE_VERSION, symbol, player: roomPlayer(nobody, economy.items, way), items: roomItems(economy.items, way), tiers: [], muted: true, practice: true, spots: [], rules: roomRules(economy.rules.filter((r) => r.on && !r.who.tier && !r.who.group).map((r) => gameRule(r))) })
      if (c.info) c.mail.push({ t: 'room', room: c.info })
      say({ t: 'ready', load: this.load })
    } else if (m.t === 'error') this.error(m.message)
    else if (m.t === 'proof') c.proofs.push(m)
    else if (m.t === 'slow') say({ t: 'fit', hidden: false, slow: m.slow })
    else if (m.t === 'result') { c.results.push({ match: m.match, says: m.says }); say(m) }
    else if (m.t === 'done') { c.done = true; say(m) }
    else if (m.t === 'over' || m.t === 'score' || m.t === 'deal') say(m)
  }
  private load = 0
  /** What the program says. */
  private hear(c: Chair, m: FromProgram) {
    if (m.t === 'load') this.load = m.load
    else if (m.t === 'room') { c.info = m.room; if (c.ready) c.mail.push(m) }
    else if (m.t === 'go') { c.gos.push({ match: m.match, round: m.more?.round ?? 0, at: performance.now() + m.in }); c.mail.push(m) }
    else if (m.t === 'need' || m.t === 'dealt') c.mail.push(m)
    else if (m.t === 'over') { c.overs.push(m.match); c.mail.push({ t: 'over', match: m.match, why: m.why, places: null }) }
  }
  /** Asks all of them at the same moment. Whoever gives no answer for this match is left out. */
  private async prove(of: Chair[], match: number): Promise<RoomProof[]> {
    for (const c of of) { c.proofs = []; c.mail.push({ t: 'prove' }) }
    await until(() => of.every((c) => c.proofs.length > 0), 5000 * this.times)
    return of.flatMap((c) => c.proofs.at(-1) ?? []).filter((p) => p.match === match)
  }
  async close() {
    this.open = false; this.stop()
    await Promise.race([Promise.all(this.chairs.map((c) => c.page?.close().catch(() => {}))), sleep(3000)])
  }
}

async function until(what: () => boolean, most: number): Promise<boolean> {
  for (const end = performance.now() + most; !what();) { if (performance.now() > end) return false; await sleep(50) }
  return true
}
