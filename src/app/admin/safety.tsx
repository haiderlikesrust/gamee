'use client'

import Link from 'next/link'
import type { ReactNode } from 'react'
import { Pill } from '@/components/ui'
import { ago, gamePath } from '@/lib/client'
import type { BackupState } from '@/lib/server/backup-state'
import type { KeeperState } from '@/lib/server/keeper'
import type { BooksView } from '@/lib/server/reconcile'
import { Cell, Table } from './table'

export interface Alert { bad: boolean; title: string; text: string }
export interface SafetyView {
  alerts: Alert[]
  books: BooksView
  /** Coins are worth something here. */
  real: boolean
  /** The wallet that pays network fees, as the worker saw it last. */
  keeper: KeeperState | null
  /** Null when this site makes no copies by itself. */
  backups: { dir: string; mirror: string | null; state: BackupState } | null
}

const gb = (bytes: number) => `${(bytes / 1e9).toLocaleString('en-US', { maximumFractionDigits: 0 })} GB`
const some = (n: number, one: string, many: string) => (n ? [`${n} ${n === 1 ? one : many}`] : [])

/** What the last comparison after a restore came to, as a sentence. */
function outcome({ report }: BooksView): string | null {
  if (!report?.doneAt) return null
  const f = report.found
  const found = [...some(f.prizes, 'prize', 'prizes'), ...some(f.moves, 'purchase or burn', 'purchases and burns'), ...some(f.fees, 'fee claim', 'fee claims'), ...some(f.purchases, 'shop purchase', 'shop purchases'), ...some(f.byHand, 'transfer by hand', 'transfers by hand'), ...some(f.sentIn, 'gift', 'gifts')]
  return `Compared after the last ${report.why === 'restored' ? 'restore' : 'recovery'}, ${ago(report.doneAt)}. ${found.length ? `Added what the copy did not know: ${found.join(', ')}.` : 'Nothing was missing.'}${report.without.length ? ` Not compared: ${report.without.join(', ')}.` : ''}${aiSince(report)}`
}

/** What the AI had cost since the copy was made, and what its key was charged beyond that. */
export function aiSince({ ai }: Pick<NonNullable<BooksView['report']>, 'ai'>): string {
  if (!ai) return ''
  const found = ai.found >= 0.005 ? ` The AI had cost $${ai.found.toFixed(2)} since the copy was made. That is in the books again, so it is not spent twice.` : ''
  return found + (ai.unknown !== null && ai.unknown >= 0.05 ? ` The AI key was charged $${ai.unknown.toFixed(2)} more that no record explains. Some games may be able to spend that much once more.` : '')
}

/** Whether the books fit the chain, and where the copies are. */
export function SafetySection({ view: { books, backups, real, keeper } }: { view: SafetyView }) {
  const last = outcome(books)
  const s = backups?.state
  const free = s?.places.filter((p) => p.free !== null).map((p) => `${gb(p.free!)} on ${{ data: 'the site’s disk', copies: 'the disk with the copies', mirror: 'the second place' }[p.is]}`)
  return (
    <>
      <section className="mt-10" aria-labelledby="safety">
        <h2 id="safety" className="text-2xl">Books and backups</h2>
        <ul className="mt-3 divide-y divide-line rounded-card bg-surface px-6 lg:px-8">
          <Row name="Books" pill={books.held ? <Pill tone="down">{books.compared} of {books.games} compared</Pill> : books.trouble.length ? <Pill tone="down">{books.trouble.length} not compared</Pill> : <Pill tone="up">Compared with the chain</Pill>}>
            <p>Before a treasury pays, the site reads from the chain what has left it since the last look. It also goes over every game about every ten minutes.</p>
            {last && <p className="mt-1 text-ink-2">{last}</p>}
            {books.report?.found.notes.map((n) => <p key={n} className="mt-1 text-ink-2">{n}</p>)}
          </Row>
          {keeper && <Row name="Keeper wallet" pill={<Pill>{keeper.sol.toFixed(3)} SOL</Pill>}><p className="wrap-anywhere">It pays network fees and the coin accounts of new winners. Seen {ago(keeper.at)}. {keeper.address}</p></Row>}
          {backups && s ? (
            <>
              <Row name="Money, every hour" pill={s.money ? <Pill>{ago(s.money.at)}</Pill> : <Pill tone="down">No copy yet</Pill>}><p className="wrap-anywhere">{s.money ? `${backups.dir}, ${s.money.name}` : `It goes to ${backups.dir}.`}</p></Row>
              <Row name="All games, every day" pill={s.files ? <Pill>{ago(s.files.at)}</Pill> : <Pill tone="down">No copy yet</Pill>}><p>Every version, every picture, and the money once more. 48 hourly and 30 daily copies are kept.</p></Row>
              <Row name="Second place" pill={!backups.mirror ? <Pill tone={real ? 'down' : 'plain'}>Not set</Pill> : s.mirrored ? <Pill>{ago(s.mirrored.at)}</Pill> : <Pill tone="down">No copy yet</Pill>}>
                <p className="wrap-anywhere">{backups.mirror ?? 'BACKUP_MIRROR: a folder on another disk, or one that another computer shares.'}</p>
                {!!free?.length && <p className="mt-1 text-ink-2">Free: {free.join(', ')}.</p>}
              </Row>
            </>
          ) : <Row name="Backups" pill={<Pill>Off</Pill>}><p>Coins are play money here, so nothing is copied by itself. BACKUP_DIR switches it on, and npm run backup makes one copy now.</p></Row>}
        </ul>
        <p className="mt-3 max-w-[80ch] text-sm text-ink-3">To put a copy back, stop the site and type npm run restore. Seed and keys are never in a copy: keep those on paper or offline.</p>
      </section>

      {books.short.length > 0 && (
        <Table title="Prizes that wait for coins" empty={null} label="Prizes that wait for coins" head={['Game', 'Prizes', 'Coins missing']}>
          {books.short.map((g) => <tr key={g.mint}><Cell left><Game {...g} /></Cell><Cell>{g.prizes}</Cell><Cell>{g.coins}</Cell></tr>)}
        </Table>
      )}
      {books.byHand.length > 0 && (
        <Table title="Moved by hand" empty={null} label="Treasury money that was moved by hand" head={['Game', 'What', 'Noticed']}>
          {books.byHand.map((m) => <tr key={`${m.mint}-${m.at}-${m.what}`}><Cell left><Game {...m} /></Cell><Cell>{m.what}</Cell><Cell>{ago(m.at)}</Cell></tr>)}
        </Table>
      )}
    </>
  )
}

const Game = ({ mint, name }: { mint: string; name: string }) => <Link href={gamePath(mint)} className="inline-flex min-h-10 items-center font-semibold underline-offset-4 hover:underline">{name}</Link>

function Row({ name, pill, children }: { name: string; pill: ReactNode; children: ReactNode }) {
  return (
    <li className="py-5">
      <h3 className="flex min-h-7 flex-wrap items-center gap-3 text-lg">{name}{pill}</h3>
      <div className="mt-1 max-w-[90ch] text-[15px]">{children}</div>
    </li>
  )
}
