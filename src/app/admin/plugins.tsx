'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { CheckIcon } from '@/components/game/icons'
import { Button, cx, Pill, Stat, useToast } from '@/components/ui'
import { ago, api, coins, errorText, gamePath, shortAddress } from '@/lib/client'
import { PLUGINS, type OrderStatus, type PluginId, type PluginMode, type PluginState } from '@/lib/types'
import { Cell, Table } from './table'

/** One thing that has to be there before a plugin works with real money. */
export interface Need { done: boolean; what: string; how: string }
export interface OrderLine { id: string; slug: string; game: string; wallet: string; mode: PluginMode; status: OrderStatus; pack: string; usdc: string; memo: string | null; error: string | null; at: number }
export interface PluginView {
  plugins: { id: PluginId; state: PluginState; stopped: boolean; needs: Need[] }[]
  limits: { packs: number; usd: number; countries: number }
  /** The last 24 hours. going: orders where money is on its way right now. */
  day: { packs: number; usdc: string; players: number; going: number }
  attention: OrderLine[]
}

const LABEL: Record<PluginMode, string> = { off: 'Off', demo: 'Demo', link: 'Official site', live: 'Live' }
const NOW: Record<PluginId, Record<Exclude<PluginMode, 'off'>, string>> = {
  'collector-crypt': {
    demo: 'Play money and invented cards. Nothing real can be bought.',
    link: 'Players buy on the official site. No money moves here.',
    live: 'Players pay for real packs from their own wallet.',
  },
  jupiter: { demo: 'Swaps play money. Nothing real is swapped.', link: 'Players swap from their own wallet.', live: 'Players swap from their own wallet.' },
}
/** Why an order is on the list and what helps. */
const WHY: Partial<Record<OrderStatus, string>> = {
  swapping: 'The swap has not been confirmed. Nobody has to pay again.',
  paying: 'The payment has not been confirmed. Nobody has to pay again.',
  paid: 'Paid, but the pack is not open yet. Coinop keeps trying.',
  refund_due: 'Paid and never opened. Ask Collector Crypt about this memo.',
  opened: 'The seller says it sent the card, but it is not in the wallet. Ask Collector Crypt about this memo.',
}
const STATE: Partial<Record<OrderStatus, string>> = { swapping: 'Swapping', paying: 'Paying', paid: 'Paid', refund_due: 'Never opened', opened: 'Card not seen' }

export function PluginSection({ view: v }: { view: PluginView }) {
  const demo = v.plugins.some((p) => p.state.mode === 'demo')
  return (
    <>
      <section className="mt-10" aria-labelledby="plugins">
        <h2 id="plugins" className="text-2xl">Plugins</h2>
        <div className="mt-3 grid grid-cols-2 gap-x-6 gap-y-7 rounded-card bg-surface p-6 sm:grid-cols-4 lg:p-8">
          <Stat label="Packs, 24 h" value={v.day.packs} hint={demo ? 'Demo packs' : undefined} />
          <Stat label="Paid for packs, 24 h" value={`${coins(v.day.usdc)} USDC`} hint={demo ? 'Play money' : 'None of it is ours'} />
          <Stat label="Pack buyers, 24 h" value={v.day.players} />
          <Stat label="Being paid or opened" value={v.day.going} />
        </div>
        <p className="mt-3 text-sm text-ink-3">Each wallet can open {v.limits.packs} {v.limits.packs === 1 ? 'pack' : 'packs'} and spend {coins(v.limits.usd)} USDC in 24 hours. Visitors from {v.limits.countries} countries, and from places we cannot tell, are left out{demo ? ' as soon as the packs are real' : ''}.</p>
        <div className="mt-5 grid gap-4 lg:grid-cols-2">{v.plugins.map((p) => <PluginCard key={p.id} {...p} />)}</div>
      </section>

      <Table title="Pack orders that need a look" empty={v.attention.length === 0 ? 'None right now.' : null} label="Pack orders that need a look" head={['Game', 'Player', 'Pack', 'State', 'Price', 'Since', 'Why', 'Order']}>
        {v.attention.map((o) => (
          <tr key={o.id}>
            <Cell left><Link href={gamePath(o.slug)} className="inline-flex min-h-10 items-center font-semibold underline-offset-4 hover:underline">{o.game}</Link></Cell>
            <Cell text><span title={o.wallet}>{shortAddress(o.wallet)}</span></Cell>
            <Cell text>{o.pack}{o.mode === 'demo' && <span className="text-ink-3">, demo</span>}</Cell>
            <Cell text><span className={cx((o.status === 'refund_due' || o.status === 'opened') && 'font-medium text-down')}>{STATE[o.status] ?? o.status}</span></Cell>
            <Cell>{coins(o.usdc)} USDC</Cell>
            <Cell>{ago(o.at)}</Cell>
            <td className="min-w-72 max-w-md py-2.5 pl-6 text-left align-middle text-[15px] text-ink-2">{o.error ?? WHY[o.status]}</td>
            <Cell text><span className="select-all text-[13px] text-ink-2">{o.memo ?? o.id}</span></Cell>
          </tr>
        ))}
      </Table>
    </>
  )
}

function PluginCard({ id, state, stopped, needs }: PluginView['plugins'][number]) {
  const toast = useToast()
  const router = useRouter()
  const [sending, setSending] = useState(false)
  // The state comes from the server with the page, so the button waits until that is back.
  const [refreshing, start] = useTransition()
  const { name } = PLUGINS[id]
  const left = needs.filter((n) => !n.done).length

  const toggle = async () => {
    setSending(true)
    try {
      await api('/api/admin/plugins', { body: { plugin: id, on: stopped } })
      toast(stopped ? `${name} takes new orders again.` : `${name} takes no new orders.`, 'good')
      start(() => router.refresh())
    } catch (e) {
      toast(errorText(e), 'bad')
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="flex flex-col rounded-card bg-surface p-6 lg:p-8">
      <div className="flex min-h-9 flex-wrap items-center gap-x-3 gap-y-2">
        <h3 className="text-xl">{name}</h3>
        <Pill tone={stopped ? 'down' : state.mode === 'live' ? 'up' : 'plain'}>{stopped ? 'Stopped' : LABEL[state.mode]}</Pill>
      </div>
      <p className="mt-2 text-[15px] text-ink-2">{stopped ? 'Nobody can start a new order. Orders that are already paid for are still finished.' : state.mode === 'off' ? state.why : NOW[id][state.mode]}</p>

      <h4 className="mt-6 font-sans text-sm font-semibold tracking-normal">{left === 0 ? 'Everything for live is there' : `${left} of ${needs.length} still missing before live`}</h4>
      <ul className="mt-2 space-y-2.5">
        {needs.map((n) => (
          <li key={n.what} className="flex gap-3">
            <span className={cx('mt-0.5 grid size-5 shrink-0 place-items-center', n.done ? 'text-up' : 'text-ink-3')}>{n.done ? <CheckIcon className="size-5" /> : <span className="size-2 rounded-full bg-current" />}</span>
            <span className="min-w-0">
              <span className={cx('block text-[15px]', n.done && 'text-ink-2')}>{n.what}<span className="sr-only">{n.done ? ', done' : ', missing'}</span></span>
              {!n.done && <span className="block text-[13px] text-ink-3 wrap-anywhere">{n.how}</span>}
            </span>
          </li>
        ))}
      </ul>

      {(state.mode !== 'off' || stopped) && (
        <div className="mt-auto pt-6"><Button tone={stopped ? 'ink' : 'quiet'} busy={sending || refreshing} onClick={() => void toggle()}>{stopped ? 'Take new orders again' : 'Stop new orders'}</Button></div>
      )}
    </div>
  )
}
