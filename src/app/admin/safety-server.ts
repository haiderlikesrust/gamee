import { backupPlaces, backupState, GB, LOW_SPACE, type BackupState, type Place } from '@/lib/server/backup-state'
import { env } from '@/lib/server/env'
import { sameSeed } from '@/lib/server/launch'
import { HOUR } from '@/lib/server/rate'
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
  if (books.trouble.length) alerts.push({ bad: true, title: `${books.trouble.length === 1 ? 'One treasury' : `${books.trouble.length} treasuries`} cannot be compared with the chain`, text: `${books.trouble.slice(0, 3).map((t) => t.name).join(', ')}: ${books.trouble[0]!.message} These pay nothing until it works again. It is tried every minute.` })
  const waiting = books.short.reduce((n, g) => n + g.prizes, 0)
  if (waiting) alerts.push({ bad: true, title: waiting === 1 ? 'A prize waits because its treasury is too empty' : `${waiting} prizes wait because their treasury is too empty`, text: 'The games are listed below. Send coins or SOL to the treasury and the winners are paid by themselves.' })
  const real = env().CHAIN_MODE !== 'demo'
  if (!sameSeed()) alerts.push({ bad: true, title: 'The website and the worker have different seeds', text: 'Nobody can launch until this is right. Stop both, check TREASURY_SEED in .env.local and start them again with npm start.' })
  const names = (list: string[]) => list.slice(0, 5).join(', ') + (list.length > 5 ? ` and ${list.length - 5} more` : '')
  // The demo chain asks for no keys, and older demo data has wallets that no seed makes.
  if (real && books.noSeed.length) alerts.push({ bad: true, title: `TREASURY_SEED does not open ${books.noSeed.length === 1 ? 'one treasury' : `${books.noSeed.length} treasuries`}`, text: `${names(books.noSeed)}. Nothing can leave these wallets with this seed. Put the right one back into .env.local and start the site again.` })
  if (books.oldSeed.length) alerts.push({ bad: true, title: `${books.oldSeed.length === 1 ? 'One treasury is' : `${books.oldSeed.length} treasuries are`} still in a wallet of the old seed`, text: `${names(books.oldSeed)}. Stop the worker and run npm run move-treasuries. After putting back a copy from before a move, run it once more too.` })
  if (to) alerts.push(...backupAlerts(s, to))
  return { alerts, books, real, backups: to && { ...to, state: s } }
}
