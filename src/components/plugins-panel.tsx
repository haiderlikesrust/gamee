'use client'

import { useId } from 'react'
import { More, Switch, TextField, Toggle } from '@/components/rules/fields'
import { borrowedNames, packsOn, packWords, pluginState } from '@/components/rules/plugins'
import { Button, cx, Pill } from '@/components/ui'
import { useApi } from '@/lib/client'
import type { PackInfo, PluginMode, Plugins, PublicConfig } from '@/lib/types'

// Card packs. The creator says in words where they belong, and the AI puts them there.
// On the create page that is one sentence with a switch, in the studio there is more to set.

const MOST = 3
const MODE: Record<PluginMode, string> = { off: 'Not available', demo: 'Demo', link: 'Official site', live: 'Live' }
/** What the mode of this site means for players. */
const MEANS: Record<Exclude<PluginMode, 'off'>, string> = {
  demo: 'This site is a demo, so players use play money and get invented cards.',
  link: 'Players buy on the official site, which opens in a new tab.',
  live: 'Players pay in USDC from their own wallet and see their card right here.',
}
const FAIR = 'Packs cost USDC, never your coin, and nobody needs one to finish your game. The money goes to Collector Crypt. You and Coinop get no share of it.'

interface Props {
  value: Plugins
  onChange: (next: Plugins) => void
  config: PublicConfig | undefined
  prompt: string
  /** The name, ticker and description of the game. Card packs are refused when they use somebody else's brand. */
  words: string[]
  /** Why the server said no, in its own words. */
  refused?: string | null
}

/** One sentence and a switch, for a prompt that asks for card packs. */
export function PacksLine({ value, onChange, config, prompt, words, refused }: Props) {
  const id = useId()
  const state = pluginState(config, 'collector-crypt')
  const on = !!value['collector-crypt']
  const off = !state || state.mode === 'off'
  const said = packWords(prompt)
  return (
    <section aria-labelledby={id} className="animate-unfold mt-6 rounded-[22px] bg-sunken p-5 sm:px-6 dark:bg-line/50">
      <label className={cx('flex items-start justify-between gap-5', off ? 'cursor-default' : 'cursor-pointer')}>
        <span className="min-w-0">
          <span id={id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-lg font-semibold leading-snug">Your game has card packs{state && state.mode !== 'live' && <Pill className="h-6! bg-surface! px-2.5! dark:bg-line!">{MODE[state.mode]}</Pill>}</span>
          <span id={`${id}-about`} className="mt-1 block text-ink-2">{off ? state?.why ?? 'Checking what this site can do.' : 'Collector Crypt and Jupiter are used for the packs you describe.'}</span>
        </span>
        <Switch checked={on && !off} disabled={off} aria-labelledby={id} aria-describedby={`${id}-about`} onChange={(e) => onChange(e.target.checked ? packsOn(config, value['collector-crypt']) : {})} />
      </label>
      {on && !off && (
        <div className="mt-4 border-t border-line pt-4 dark:border-ink-3/30">
          <p className="text-[15px] font-semibold">What the AI reads</p>
          <blockquote className="mt-1 text-[17px] leading-relaxed">{said ? `“${said}”` : 'Your whole prompt. It looks for the best place for a pack by itself.'}</blockquote>
          <p className="mt-3 text-[15px] text-ink-2">It builds that into your game. Until then, packs are in the menu. They cost USDC, never your coin, and nobody needs one to finish.</p>
        </div>
      )}
      <Refused refused={refused} on={on && !off} words={words} />
    </section>
  )
}

/** Everything about card packs, for the studio. */
export function PluginsPanel({ value, onChange, config, prompt, words, refused }: Props) {
  const packs = pluginState(config, 'collector-crypt')
  const swap = pluginState(config, 'jupiter')
  const on = value['collector-crypt']
  const works = !!packs && packs.mode !== 'off'
  const patch = (next: Partial<NonNullable<typeof on>>) => onChange({ ...value, 'collector-crypt': { ...on!, ...next } })
  const said = packWords(prompt)
  return (
    <div>
      {/* One that is on can always be switched off again. */}
      <fieldset disabled={!works && !on}>
        <Toggle label="Players can open card packs" checked={!!on} onChange={(yes) => onChange(yes ? packsOn(config) : {})}
          note={!packs ? 'Checking what this site can do.' : packs.mode === 'off' ? packs.why : `Collector Crypt opens the packs, and Jupiter turns SOL into the USDC they cost. ${MEANS[packs.mode]}`} />
      </fieldset>
      <Refused refused={refused} on={!!on && works} words={words} />
      {on && works && (
        <div className="animate-unfold mt-8 space-y-8">
          <TextField label="Where do packs belong in your game?" rows={3} max={600} checked={false} value={on.idea} onChange={(idea) => patch({ idea })} placeholder="After every boss the player finds a chest with a pack in it."
            hint={on.idea.trim() ? 'The AI builds it with the next build step. Until then, packs are where they are now.' : said ? `Empty, so the AI follows your prompt: “${said}”` : 'Empty, so the AI finds a good place by itself.'} />
          <Packs chosen={on.packs} onChange={(ids) => patch({ packs: ids })} demo={packs.mode === 'demo'} />
          {swap && swap.mode !== 'off' && (
            <Toggle label="Swap with Jupiter" checked={!!value.jupiter} onChange={(yes) => onChange({ 'collector-crypt': on, ...(yes && { jupiter: {} }) })}
              note={value.jupiter ? 'A player with SOL can pay right away. They approve the swap in their own wallet.' : 'Only players who already have USDC can open a pack.'} />
          )}
          <p className="max-w-[66ch] text-[15px] text-ink-3">{FAIR} Players must be 18 or older, some countries are left out, and every player has a daily limit.</p>
        </div>
      )}
    </div>
  )
}

function Refused({ refused, on, words }: { refused?: string | null; on: boolean; words: string[] }) {
  if (refused) return <p role="alert" tabIndex={-1} data-problem="" className="mt-4 rounded-[18px] bg-down-soft px-4 py-3 text-[15px] text-down outline-offset-2">{refused}</p>
  const names = on ? borrowedNames(...words) : []
  if (!names.length) return null
  return (
    <p role="note" className="mt-4 rounded-[18px] bg-surface px-4 py-3 text-[15px] text-ink-2 dark:bg-line/50">
      <b className="font-semibold text-ink">{names.map((n) => `“${n}”`).join(' and ')} {names.length > 1 ? 'belong' : 'belongs'} to someone else.</b> Card packs are refused for a game with somebody else&apos;s brand in its name, ticker or description.
    </p>
  )
}

// ---- Which packs --------------------------------------------------------------

const dollars = (n: number) => `$${n.toLocaleString('en-US')}`
const price = (p: PackInfo) => (/^\d+$/.test(p.usdc) && p.usdc !== '0' ? dollars(Number(p.usdc) / 1e6) : 'Price on the site')
const percent = (chance: number) => `${Number((chance * 100).toFixed(2))}%`

/** What the AI may offer. Nothing picked means the cheapest one. */
function Packs({ chosen, onChange, demo }: { chosen: string[]; onChange: (ids: string[]) => void; demo: boolean }) {
  const list = useApi<{ packs: PackInfo[] }>('/api/packs')
  if (list.error && !list.data) return <p className="flex flex-wrap items-center gap-x-4 gap-y-2 text-down">The packs did not load. {list.error.message}<Button size="sm" className="h-10!" onClick={() => void list.refresh()}>Try again</Button></p>
  const gone = list.data ? chosen.filter((id) => !list.data!.packs.some((p) => p.id === id)) : []
  return (
    <fieldset>
      <legend className="text-sm font-semibold">Which packs may be offered</legend>
      <p className="mb-3 mt-1 text-[15px] text-ink-2">{chosen.length ? `${chosen.length} of ${MOST} at most.` : 'Pick up to three, or none. Then it is the cheapest one.'}{gone.length > 0 && ' One of yours cannot be picked right now, so it is left out.'}</p>
      <div className="grid gap-2 lg:grid-cols-2">
        {!list.data && <div role="status" aria-label="Loading the packs" className="h-24 animate-pulse rounded-[22px] bg-sunken" />}
        {list.data?.packs.map((p) => {
          const on = chosen.includes(p.id)
          return (
            <div key={p.id} className="rounded-[22px] bg-sunken px-5 py-4 dark:bg-line/40">
              <label className="flex min-h-11 cursor-pointer items-center gap-3.5">
                <span className="min-w-0 flex-1 font-semibold">{p.name}</span>
                <span className="num font-semibold">{price(p)}</span>
                <Switch checked={on} disabled={!on && chosen.length >= MOST} onChange={() => onChange(on ? chosen.filter((x) => x !== p.id) : [...chosen.filter((x) => !gone.includes(x)), p.id])} />
              </label>
              {p.odds.length > 0 ? <More label="What is inside"><Odds pack={p} demo={demo} /></More> : <p className="text-[15px] text-ink-2">The official site shows the current price and odds.</p>}
            </div>
          )
        })}
      </div>
    </fieldset>
  )
}

/** Players see the same numbers before they pay. */
const Odds = ({ pack, demo }: { pack: PackInfo; demo: boolean }) => (
  <div>
    <table className="num w-full text-[15px]">
      <thead className="sr-only"><tr><th>Card</th><th>Chance</th><th>Worth</th></tr></thead>
      <tbody>{pack.odds.map((o) => <tr key={o.tier}><td className="py-1 text-ink-2">{o.tier}</td><td className="py-1 text-right font-semibold">{percent(o.chance)}</td><td className="py-1 text-right text-ink-2">{dollars(o.from)} to {dollars(o.to)}</td></tr>)}</tbody>
    </table>
    <p className="mt-2 text-[13px] text-ink-3">{demo ? 'Invented odds for the demo.' : 'Collector Crypt sets the odds and can change them.'} A card can be worth less than the pack.</p>
  </div>
)
