'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { drop, finalEconomy, knownDials, load, pack, reviveEconomy, reviveSettings, save as keep } from '@/components/rules/draft'
import { revivePlugins, usablePlugins } from '@/components/rules/plugins'
import { problemsOf, refusedField, type Problems } from '@/components/rules/problems'
import { PLAIN_SIGNS } from '@/components/rules/signs'
import type { Suggested } from '@/components/rules/suggest'
import { useWallet, WalletCancelled } from '@/components/wallet'
import { api, ApiFailure, errorText, useApi } from '@/lib/client'
import type { StudioTogether } from '@/lib/server/creator'
import type { Economy, GameDetail, Plugins, PublicConfig, Settings } from '@/lib/types'
import type { Work } from './changes'

/** What the server can refuse about card packs. */
const ABOUT_PACKS = ['no_plugin', 'no_pack', 'brand', 'wording']

/** Nobody can play it together, or nobody knows yet. */
const NO_ROOMS: StudioTogether = { rooms: [], tested: null, said: null }

/** The settings as they are compared and sent. Signs that nobody has touched are the same as signs that were put back. */
const settled = (s: Settings, game: GameDetail): Settings => ({ ...knownDials(s, game.dials), signs: s.signs ?? PLAIN_SIGNS })

const draftKey = (mint: string) => `ploot:studio:${mint}`

/** The rules as they are saved, the version the creator works on, and the way from one to the other. */
export function useWork(game: GameDetail, config: PublicConfig | undefined, onSaved: () => void) {
  const { session, signIn } = useWallet()
  const { mint } = game
  const mine = session === game.creator
  // The one place that also has the wallets somebody picked by hand.
  const read = useApi<{ economy: Economy; together?: StudioTogether }>(mine ? `/api/games/${mint}/economy` : null)
  const [saved, setSaved] = useState<Work | null>(null)
  const [work, setWork] = useState<Work | null>(null)
  const [suggested, setSuggested] = useState<Suggested>({})
  const [refused, setRefused] = useState<Problems>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** The error is about words that sound impossible, and the creator can mean something else by them. */
  const [canMean, setCanMean] = useState(false)

  const first = read.data?.economy
  useEffect(() => {
    if (!first || saved) return
    const now: Work = { economy: first, settings: game.settings, plugins: game.plugins }
    const draft = load(draftKey(mint)) as { economy?: unknown; settings?: unknown; plugins?: unknown; suggested?: Suggested } | null
    setSaved(now)
    setWork(draft ? { economy: reviveEconomy(draft.economy), settings: reviveSettings(draft.settings), plugins: revivePlugins(draft.plugins) } : now)
    setSuggested(draft?.suggested ?? {})
  }, [first, saved, mint, game.settings, game.plugins])

  // What would be sent. A row that was only looked at does not count as a change.
  const ready = useMemo<Work | null>(() => work && { economy: finalEconomy(work.economy), settings: settled(work.settings, game), plugins: usablePlugins(work.plugins, config) }, [work, game, config])
  const base = useMemo<Work | null>(() => saved && { economy: finalEconomy(saved.economy), settings: settled(saved.settings, game), plugins: usablePlugins(saved.plugins, config) }, [saved, game, config])
  const differs = (k: keyof Work) => !!ready && !!base && pack(ready[k]) !== pack(base[k])
  const dirty = differs('economy') || differs('settings') || differs('plugins')

  useEffect(() => {
    if (!work) return
    const write = () => { if (dirty) keep(draftKey(mint), { ...work, suggested }); else drop(draftKey(mint)) }
    const t = setTimeout(write, 250)
    window.addEventListener('pagehide', write)
    return () => { clearTimeout(t); window.removeEventListener('pagehide', write) }
  }, [work, suggested, dirty, mint])

  const change = useCallback((next: Partial<Work>) => {
    setWork((w) => w && { ...w, ...next })
    setRefused((r) => (Object.keys(r).length ? {} : r))
    setError(null)
    setCanMean(false)
  }, [])

  const problems = useMemo<Problems>(() => ({ ...(work ? problemsOf(work, game.dials) : {}), ...refused }), [work, game.dials, refused])

  /** One part after the other. What is through stays saved when a later part is refused. Resolves to the field that needs a fix, or to null. meant: they were told that something in it cannot be built, and mean something else. */
  const save = async (meant = false): Promise<{ ok: boolean; field: string | null }> => {
    if (!ready || !saved) return { ok: false, field: null }
    setBusy(true)
    setError(null)
    setCanMean(false)
    const url = `/api/games/${mint}`, so = meant ? '?meant=1' : ''
    let now = saved, book: Work = ready, sending: keyof Work = 'economy'
    const through = (part: Partial<Work>) => {
      now = { ...now, ...part }
      book = { ...book, ...part }
      setSaved(now)
      setWork(book)
    }
    try {
      await signIn()
      if (differs('economy')) through(await api<{ economy: Economy }>(`${url}/economy${so}`, { method: 'PATCH', body: ready.economy }))
      sending = 'settings'
      if (differs('settings')) through(await api<{ settings: Settings }>(`${url}/settings${so}`, { method: 'PATCH', body: ready.settings }))
      sending = 'plugins'
      if (differs('plugins')) through(await api<{ plugins: Plugins }>(`${url}/plugins`, { method: 'PUT', body: ready.plugins }))
      setSuggested({})
      onSaved()
      return { ok: true, field: null }
    } catch (e) {
      const field = !(e instanceof ApiFailure) ? null : sending === 'plugins' && ABOUT_PACKS.includes(e.code ?? '') ? 'packs.said' : refusedField(e.message, book)
      if (field) setRefused({ [field]: errorText(e) })
      else if (!(e instanceof WalletCancelled)) setError(errorText(e))
      setCanMean(e instanceof ApiFailure && e.code === 'open_line')
      if (now !== saved) onSaved()
      return { ok: false, field }
    } finally {
      setBusy(false)
    }
  }

  const undo = () => { if (saved) { setWork(saved); setSuggested({}); setRefused({}); setError(null); setCanMean(false) } }

  return { mine, read, together: read.data?.together ?? NO_ROOMS, saved: base, work, ready, dirty, change, suggested, setSuggested, problems, save, undo, busy, error, canMean }
}
