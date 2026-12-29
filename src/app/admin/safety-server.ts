import { browserTrouble, TESTERS_SAID, type TesterNote } from '@/lib/server/ai/browser-state'
import { inLine } from '@/lib/server/ai/in-line'
import { UNTESTED, type Untested } from '@/lib/server/ai/jobs'
import { about } from '@/lib/in-line'
import { backupPlaces, backupState, GB, LOW_SPACE, type BackupState, type Place } from '@/lib/server/backup-state'
import { REHEARSALS, noteOf, type Rehearsal } from '@/lib/server/chain/rehearsal'
import { clockOff } from '@/lib/server/clock'
import type { MeantNote } from '@/lib/server/ai/lock'
import { all, kvGet, type JobRow } from '@/lib/server/db'
import { env } from '@/lib/server/env'
import { keeperState, LOW_KEEPER } from '@/lib/server/keeper'
import { sameSeed } from '@/lib/server/launch'
import { stuckBuilds } from '@/lib/server/prizes-open'
import { HOUR, MINUTE } from '@/lib/server/rate'
import { booksView } from '@/lib/server/reconcile'
import type { Alert, SafetyView } from './safety'

/** Copies are made every hour and every day. Two hours late means that something is wrong. */
const TOO_OLD = 26 * HOUR

const WHERE: Record<Place['is'], string> = { data: 'The disk of the site', copies: 'The place for copies', mirror: 'The second place for copies' }
const hours = (ms: number) => (ms < 48 * HOUR ? `${Math.round(ms / HOUR)} hours` : `${Math.round(ms / (24 * HOUR))} days`)
const day = (ts: number) => new Date(ts).toLocaleString('en-GB', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }) + ' UTC'

/** What is wrong with the copies. Exported for the test. */
export function backupAlerts(s: BackupState, to: NonNullable<ReturnType<typeof backupPlaces>>, now = Date.now()): Alert[] {
  const out: Alert[] = []
  const add = (title: string, text: string) => out.push({ bad: true, title, text })
  const why = s.trouble ? ` The last try failed: ${s.trouble.message}` : ' The worker makes them, so it has to run.'
  if (!s.money) add('There is no backup yet', `The first copy goes to ${to.dir}.${why}`)
  else if (now - s.money.at > TOO_OLD) add(`The newest backup is ${hours(now - s.money.at)} old`, `Whatever happened since then would be lost with this disk.${why}`)
  else if (s.files && now - s.files.at > TOO_OLD) add(`The newest backup of all games is ${hours(now - s.files.at)} old`, `The money is copied every hour, but game versions and pictures are late.${why}`)
  else if (s.trouble) add('The last backup failed', `${s.trouble.message} It is tried again every ten minutes.`)
  if (s.mirrorTrouble) add('The second backup place does not work', `${s.mirrorTrouble.message} It is tried again every ten minutes.`)
  const disk = (is: Place['is']) => s.places.find((p) => p.is === is)?.disk ?? null
  const [data, copies, mirror] = [disk('data'), disk('copies'), disk('mirror')]
  if (copies !== null && copies === data && (!to.mirror || mirror === data)) add('Every backup is on the same disk as the site', 'When that disk dies, the copies die with it. Set BACKUP_MIRROR to a folder on another disk or on another computer.')
  else if (copies !== null && copies === mirror) add('Both backup places are on the same disk', 'Set BACKUP_MIRROR to a folder on another disk or on another computer.')
  for (const p of s.places) if (p.free !== null && p.free < LOW_SPACE) add(`${WHERE[p.is]} has only ${(p.free / GB).toFixed(1)} GB free`, `Make room at ${p.path}. Below about 1 GB no copy is made any more.`)
  return out
}

/** Coins of the last two weeks whose creator said about such words that they are no promise. */
const meantLately = () => all<{ name: string; value: string }>(`SELECT g.name, k.value FROM kv k JOIN games g ON k.key = 'meant:' || g.id WHERE g.status = 'live' AND k.updated_at > ? ORDER BY k.updated_at DESC`, Date.now() - 336 * HOUR)
  .map((r) => ({ name: r.name, quotes: (JSON.parse(r.value) as MeantNote).quotes }))

/** Builds that nobody could test here for an hour or longer, the oldest first. */
const untestedBuilds = () => all<{ name: string; value: string }>(`SELECT g.name, k.value FROM kv k JOIN jobs j ON k.key = ? || j.id JOIN games g ON g.id = j.game_id WHERE j.status IN ('queued','running')`, UNTESTED)
  .map((r) => ({ name: r.name, since: Number((JSON.parse(r.value) as Partial<Untested>).since) })).filter((b) => b.since < Date.now() - HOUR).sort((a, b) => a.since - b.since)

/** Test programs that do not work for longer than an update takes, and new coins that wait long for their first AI version. Exported for the test. */
export function rushAlerts(now = Date.now()): Alert[] {
  const out: Alert[] = [], known = kvGet<TesterNote[]>(TESTERS_SAID) ?? [], away = known.filter((t) => t.why && now - t.at > 10 * MINUTE)
  if (away.length) out.push({ bad: away.length === known.length, title: away.length === 1 ? 'One test program does not work' : `${away.length} test programs do not work`, text: `${away.length === known.length ? 'The worker tests every game by itself, one after the other.' : 'The others go on, so new versions only take longer.'} ${away.slice(0, 3).map((t) => `${new URL(t.url).host}: ${t.why}`).join(' ')} See "A rush" in docs/SERVER.md.` })
  const waiting = all<JobRow>(`SELECT * FROM jobs WHERE status = 'queued' AND milestone = 'playable' ORDER BY created_at, rowid`), last = waiting.length > 1 ? inLine(waiting.at(-1)!) : null
  if (last && (last.starts === null ? waiting.length >= 10 : last.starts > 0.5 * HOUR / 1000)) out.push({ bad: false, title: `${waiting.length} new coins wait for the first version that the AI makes`, text: `Everybody can play them already, as the game they began with.${last.starts === null ? '' : ` Going by the last ones, the AI starts with the newest in ${about(last.starts)}.`} More test programs make this faster, see "A rush" in docs/SERVER.md.` })
  return out
}

const WHAT: Record<Rehearsal, string> = { curve: 'Coins on the curve', pool: 'Coins that have moved to PumpSwap', claim: 'Creator fees of coins that have moved to PumpSwap' }
/** What pump.fun does not take from this site any more, and coins whose creator fees it pays to somebody else. Exported for the test. */
export function pumpAlerts(): Alert[] {
  const out: Alert[] = [], wrong = REHEARSALS.flatMap((what) => { const t = noteOf(what)?.trouble; return t ? [{ what, ...t }] : [] })
  if (wrong.length) {
    out.push({
      bad: true, title: wrong.some((t) => t.changed) ? 'pump.fun changed something, and this site does not fit it any more' : 'A rehearsed trade on pump.fun fails',
      text: `${wrong.map((t) => `${WHAT[t.what]}: ${t.step} fails since ${day(t.since)} (${t.why}).`).join(' ')} The worker only rehearses this, so nothing was moved.${wrong.some((t) => t.changed && t.what !== 'claim') ? ' Until it works again nobody is asked to sign such a trade, and people read that we are working on it.' : ''} It is tried again every minute. See what npm run chain:prove says.`,
    })
  }
  const lost = all<{ name: string }>(`SELECT g.name FROM kv k JOIN games g ON k.key = 'market:' || g.id WHERE g.status = 'live' AND g.origin = 'launched' AND json_extract(k.value, '$.road') = 'lost' ORDER BY g.launched_at`)
  if (lost.length) {
    out.push({
      bad: true, title: lost.length === 1 ? 'pump.fun pays the creator fees of one game to somebody else' : `pump.fun pays the creator fees of ${lost.length} games to somebody else`,
      text: `${lost.slice(0, 5).map((g) => g.name).join(', ')}${lost.length > 5 ? ` and ${lost.length - 5} more` : ''}. New trades no longer pay for building or prizes there. What these treasuries already have stays with them. Only pump.fun can do this, so ask them why.`,
    })
  }
  return out
}

/** Only runs for admins. The page re-renders on a timer, so this stays current. */
export function safetyView(): SafetyView {
  const [books, to] = [booksView(), backupPlaces()]
  const s = backupState()
  const alerts: Alert[] = []
  if (books.held) {
    const { why, madeAt } = books.held
    alerts.push({
      bad: true, title: 'No treasury pays until the books are compared with the chain',
      text: `${why === 'restored' ? `This site was put back from a copy${madeAt ? ` of ${day(madeAt)}` : ''}.` : 'This site was made again from the chain.'} The worker looks up what every treasury has paid since then, so that nobody is paid twice. ${books.compared} of ${books.games} games are done. After that payouts go on by themselves.`,
    })
  }
  const clock = clockOff()
  if (clock) alerts.push({ bad: true, title: 'No round starts or ends, because the clock may be wrong', text: `${clock} Set the clock of the computer right, or see whether the worker runs and reaches Solana. Rounds go on by themselves after that.` })
  if (books.trouble.length) alerts.push({ bad: true, title: `${books.trouble.length === 1 ? 'One treasury' : `${books.trouble.length} treasuries`} cannot be compared with the chain`, text: `${books.trouble.slice(0, 3).map((t) => t.name).join(', ')}: ${books.trouble[0]!.message} These pay nothing until it works again. It is tried every minute.` })
  const waiting = books.short.reduce((n, g) => n + g.prizes, 0)
  if (waiting) alerts.push({ bad: true, title: waiting === 1 ? 'A prize waits because its treasury is too empty' : `${waiting} prizes wait because their treasury is too empty`, text: 'The games are listed below. Send coins or SOL to the treasury and the winners are paid by themselves.' })
  const real = env().CHAIN_MODE !== 'demo'
  const keeper = real ? keeperState() : null
  if (keeper && keeper.sol < LOW_KEEPER) alerts.push({ bad: true, title: `The keeper wallet has only ${keeper.sol.toFixed(3)} SOL left`, text: `It pays the network fees of every prize and claim, and the coin accounts of new winners. When it is empty nobody is paid and no trading fee is collected. Send some SOL to ${keeper.address}.` })
  if (real) alerts.push(...pumpAlerts())
  if (!sameSeed()) alerts.push({ bad: true, title: 'The website and the worker have different seeds', text: 'Nobody can launch until this is right. Stop both, check TREASURY_SEED in .env.local and start them again with npm start.' })
  const names = (list: string[]) => list.slice(0, 5).join(', ') + (list.length > 5 ? ` and ${list.length - 5} more` : '')
  const browser = browserTrouble()
  if (browser) alerts.push({ bad: true, title: 'The worker cannot open a browser', text: `The site runs and coins can launch, but no game can be tested, so nothing is built or changed since ${day(browser.at)}. It is tried again every few minutes. On a server see "The browser" in docs/SERVER.md. ${browser.why}` })
  alerts.push(...rushAlerts())
  const stuck = stuckBuilds()
  if (stuck.length) alerts.push({ bad: true, title: stuck.length === 1 ? 'Nobody can win anything in one game, because its first version is not done' : `Nobody can win anything in ${stuck.length} games, because their first version is not done`, text: `${names(stuck.map((g) => `${g.name} (${{ failed: 'three tries failed', stopped: 'building is stopped', waiting: 'it waits for longer than usual' }[g.why]})`))}. Until then all creator fees are kept for building. Look at the failed jobs below.` })
  const slow = untestedBuilds()
  if (slow.length) alerts.push({ bad: true, title: slow.length === 1 ? 'One build waits because this server is too busy to test it' : `${slow.length} builds wait because this server is too busy to test them`, text: `${names(slow.map((b) => b.name))}. The oldest one waits since ${day(slow[0]!.since)}. Each is tried again by itself, at most an hour later. Nobody pays for that, but the money for the build stays set aside. When this stays here, the server needs more processor time or memory, see "The browser" in docs/SERVER.md.` })
  // The demo chain asks for no keys, and older demo data has wallets that no seed makes.
  if (real && books.noSeed.length) alerts.push({ bad: true, title: `TREASURY_SEED does not open ${books.noSeed.length === 1 ? 'one treasury' : `${books.noSeed.length} treasuries`}`, text: `${names(books.noSeed)}. Nothing can leave these wallets with this seed. Put the right one back into .env.local and start the site again.` })
  if (books.oldSeed.length) alerts.push({ bad: true, title: `${books.oldSeed.length === 1 ? 'One treasury is' : `${books.oldSeed.length} treasuries are`} still in a wallet of the old seed`, text: `${names(books.oldSeed)}. Stop the worker and run npm run move-treasuries. After putting back a copy from before a move, run it once more too.` })
  const said = meantLately()
  if (said.length) alerts.push({ bad: false, title: said.length === 1 ? 'One coin has words that sound like a promise of money' : `${said.length} coins have words that sound like a promise of money`, text: `Their creators say that they mean something else. Read what the pages of these coins say. ${said.slice(0, 8).map((g) => `${g.name}: “${g.quotes.join('”, “')}”`).join('. ')}.` })
  if (to) alerts.push(...backupAlerts(s, to))
  return { alerts, books, real, keeper, backups: to && { ...to, state: s } }
}
