'use client'

import Link from 'next/link'
import { useId, useState, type FormEvent, type ReactNode } from 'react'
import { Nothing } from '@/components/game-card'
import { useProblem } from '@/components/game/use-player'
import { Switch } from '@/components/rules/fields'
import { Button, Field, Sheet, Spinner, cx, useToast } from '@/components/ui'
import { useWallet } from '@/components/wallet'
import { api, ApiFailure, errorText } from '@/lib/client'
import { FACES, HANDLE, NAME_MOST, profilePath, SHOWS_FIRST, type MyProfile, type ProfileSet } from '@/lib/profile'
import { faceName } from '@/lib/faces'
import { Face } from './face'
import { PlayerProfile } from './player-profile'
import { SharePage } from './share-page'
import { useMyProfile } from './use-my-name'

const linkClass = 'font-semibold underline decoration-line decoration-2 underline-offset-4 hover:decoration-ink'

/** Where a player makes, changes, closes and deletes the page. */
export function MyProfilePage() {
  const { session, ready, connecting, signIn } = useWallet()
  const { mine, error, refresh, put } = useMyProfile()
  const problem = useProblem()
  return (
    <>
      <h1 className="text-4xl sm:text-5xl">Your player page</h1>
      <p className="mt-3 max-w-xl text-lg text-ink-2">Your games, wins, coins earned and best moments on one page you can share. Nobody sees it until you make it public.</p>
      <div className="mt-10">
        {!ready || (session && !mine && !error) ? <p role="status" className="flex items-center gap-3 text-ink-2"><Spinner /> Loading</p>
          : !session ? <Nothing title="Connect the wallet you play with" text="Then pick a name and choose what others may see. Your wallet address never stands on the page." action={<Button tone="ink" busy={connecting} onClick={() => signIn().catch(problem)}>Connect wallet</Button>} />
          : !mine ? <Nothing title="This did not load" text={error!} action={<Button tone="ink" onClick={() => void refresh()}>Try again</Button>} />
          : mine.off ? <Closed why={mine.off} saved={mine.set !== null} put={put} />
          // A new form for another wallet, and after deleting.
          : <Mine key={`${session} ${mine.set !== null}`} mine={mine} put={put} />}
      </div>
    </>
  )
}

function Closed({ why, saved, put }: { why: string; saved: boolean; put: (p: MyProfile) => void }) {
  return (
    <div className="rounded-card bg-surface p-5 sm:p-7">
      <h2 className="text-2xl">We have closed your page</h2>
      <p className="mt-2 max-w-[70ch] text-ink-2 wrap-anywhere">{why}</p>
      <p className="mt-2 max-w-[70ch] text-ink-2">Nobody can see it. Your scores, your prizes and your coins are not touched by this.</p>
      {saved && <div className="mt-5"><Delete put={put} /></div>}
    </div>
  )
}

/** A name as an address: small letters, and _ for everything else. */
const asHandle = (name: string) => name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 20)

function Mine({ mine, put }: { mine: MyProfile; put: (p: MyProfile) => void }) {
  const toast = useToast()
  const { set: saved, page } = mine
  const [set, setSet] = useState<ProfileSet>(saved ?? { handle: '', name: '', face: 0, open: false, found: false, shows: SHOWS_FIRST })
  const [own, setOwn] = useState(saved !== null)
  const [busy, setBusy] = useState<'save' | 'open' | null>(null)
  const [wrong, setWrong] = useState<{ name?: string; handle?: string }>({})
  const change = (more: Partial<ProfileSet>) => setSet((s) => ({ ...s, ...more }))
  const dirty = !saved || (['handle', 'name', 'face', 'found'] as const).some((k) => saved[k] !== set[k]) || saved.shows.earned !== set.shows.earned || saved.shows.made !== set.shows.made

  async function send(next: ProfileSet, what: 'save' | 'open') {
    setBusy(what)
    setWrong({})
    try {
      const got = await api<MyProfile>('/api/profile', { method: 'PUT', body: next })
      put(got)
      // Turning it on or off leaves what is typed and not saved.
      if (got.set) setSet((s) => (what === 'open' ? { ...s, open: got.set!.open, found: got.set!.found } : got.set!))
      setOwn(true)
      toast(what === 'open' || !saved ? (next.open ? 'Your page is public.' : what === 'open' ? 'Your page is hidden.' : 'Saved. Only you can see it.') : 'Saved.', 'good')
    } catch (e) {
      const code = e instanceof ApiFailure ? e.code : undefined
      if (code === 'bad_name') setWrong({ name: errorText(e) })
      else if (code?.includes('handle')) setWrong({ handle: errorText(e) })
      else toast(errorText(e), 'bad')
    } finally { setBusy(null) }
  }
  function save(e: FormEvent) {
    e.preventDefault()
    const bad = { ...(set.name.trim() ? {} : { name: 'Pick a name.' }), ...(HANDLE.test(set.handle) ? {} : { handle: 'Use 3 to 20 small letters, numbers or underscores.' }) }
    if (Object.keys(bad).length) return setWrong(bad)
    void send(set, 'save')
  }

  return (
    <div className="space-y-12">
      <form onSubmit={save} className="grid items-start gap-4 lg:grid-cols-2">
        <section className="rounded-card bg-surface p-5 sm:p-7">
          <h2 className="text-2xl">Name and picture</h2>
          <div className="mt-5 space-y-5">
            <Field label="Name" error={wrong.name} hint="Not your real name, unless you want everybody to know it.">
              {(p) => <input {...p} className={cx(p.className, 'h-12')} value={set.name} maxLength={NAME_MOST * 2} autoComplete="off" onChange={(e) => change({ name: e.target.value, ...(own ? {} : { handle: asHandle(e.target.value) }) })} />}
            </Field>
            <Field label="Address of the page" error={wrong.handle} hint={saved ? 'You can change it once a day. Links to the old one stop working.' : 'Small letters, numbers and underscores.'}>
              {(p) => <span className="flex items-center rounded-control bg-sunken pl-4 focus-within:outline-2 focus-within:outline-solid focus-within:outline-ink dark:bg-line/50">
                <span className="text-ink-2" aria-hidden>ploot.games/p/</span>
                <input {...p} className={cx(p.className, 'h-12 min-w-0 flex-1 bg-transparent! pl-0! outline-none!')} value={set.handle} maxLength={20} autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="off" onChange={(e) => { setOwn(true); change({ handle: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '') }) }} />
              </span>}
            </Field>
            <fieldset>
              <legend className="text-sm font-semibold">Picture</legend>
              <div className="mt-2 grid grid-cols-6 gap-2 sm:max-w-96">
                {Array.from({ length: FACES }, (_, n) => (
                  <label key={n} className="relative block cursor-pointer">
                    <input type="radio" name="face" checked={set.face === n} onChange={() => change({ face: n })} aria-label={faceName(n)} className="peer absolute inset-0 size-full cursor-pointer appearance-none rounded-[28%] outline-none" />
                    <Face n={n} size={56} className="pointer-events-none relative h-auto w-full outline-offset-2 outline-ink peer-checked:outline-3 peer-checked:outline-solid peer-focus-visible:outline-3 peer-focus-visible:outline-dashed" />
                  </label>
                ))}
              </div>
            </fieldset>
          </div>
        </section>
        <section className="rounded-card bg-surface p-5 sm:p-7">
          <h2 className="text-2xl">Who sees what</h2>
          <div className="mt-3 divide-y divide-line">
            <Choice label="Make my page public" checked={set.open} busy={busy !== null} onChange={(open) => (saved ? void send({ ...saved, open, found: open && saved.found }, 'open') : change({ open, found: open && set.found }))}
              hint={set.open ? 'Everybody with the address can see it. You can hide it again at any time.' : 'Off. Whoever opens the address reads that there is no page.'} />
            <Choice label="Show what I have earned" checked={set.shows.earned} onChange={(earned) => change({ shows: { ...set.shows, earned } })} hint="The coins that games have paid you, and what they are worth today." />
            <Choice label="Show coins I have launched" checked={set.shows.made} onChange={(made) => change({ shows: { ...set.shows, made } })} hint="The page of a coin names the wallet that launched it, so this ties your name to your wallet." />
            <Choice label="Let search engines list it" checked={set.open && set.found} disabled={!set.open} onChange={(found) => change({ found })} hint={set.open ? 'Off means that they are asked not to.' : 'Only for a public page.'} />
          </div>
          <p className="mt-4 rounded-control bg-sunken px-4 py-3 text-[15px] text-ink-2 dark:bg-line/50">Your wallet address is not on the page. But scores and prizes also stand on the pages of the games, next to your wallet. Somebody who compares the numbers can find out which wallet is yours.</p>
        </section>
        <div className="flex flex-wrap items-center gap-2 lg:col-span-2">
          <Button type="submit" tone="ink" busy={busy === 'save'} disabled={!dirty || busy !== null}>{saved ? 'Save changes' : set.open ? 'Make my page and publish it' : 'Make my page'}</Button>
          {saved && <Delete put={put} />}
          {saved && dirty && <p className="px-2 text-[15px] text-ink-2">You have changes that are not saved.</p>}
        </div>
      </form>

      {saved && page && (
        <section aria-labelledby="others">
          <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-4">
            <div>
              <h2 id="others" className="text-3xl">{saved.open ? 'This is what others see' : 'This is what others would see'}</h2>
              <p className="mt-1 text-ink-2">{saved.open ? <>At <Link href={profilePath(saved.handle)} className={linkClass}>ploot.games{profilePath(saved.handle)}</Link></> : 'It is hidden. Only you can see this.'}</p>
            </div>
            {saved.open && <SharePage handle={saved.handle} name={saved.name} />}
          </div>
          <div className="mt-6 rounded-[36px] border border-line p-4 sm:p-8"><PlayerProfile page={page} preview /></div>
        </section>
      )}
      {!saved && <p className="text-[15px] text-ink-2">What counts comes from our server: runs in the games of coins, first places, and matches won in public lobbies. Private lobbies and free try pages are not on it. <Link href="/earned" className={linkClass}>See what you have earned</Link></p>}
    </div>
  )
}

function Choice({ label, hint, checked, disabled, busy, onChange }: { label: string; hint: ReactNode; checked: boolean; disabled?: boolean; busy?: boolean; onChange: (on: boolean) => void }) {
  const id = useId()
  return (
    <div className="flex items-start justify-between gap-5 py-4">
      <div className="min-w-0"><label htmlFor={id} className="block cursor-pointer font-semibold">{label}</label><p id={`${id}-hint`} className="mt-0.5 text-[15px] text-ink-2">{hint}</p></div>
      <Switch id={id} aria-describedby={`${id}-hint`} checked={checked} disabled={disabled || busy} onChange={(e) => onChange(e.target.checked)} />
    </div>
  )
}

function Delete({ put }: { put: (p: MyProfile) => void }) {
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  async function gone() {
    setBusy(true)
    try {
      const left = await api<MyProfile>('/api/profile', { method: 'DELETE' })
      setOpen(false)
      put(left)
      toast('Your page is deleted.', 'good')
    } catch (e) { toast(errorText(e), 'bad') } finally { setBusy(false) }
  }
  return (
    <>
      <Button onClick={() => setOpen(true)}>Delete my page</Button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Delete your page?">
        <p className="text-ink-2">Its name, address, picture and settings are gone at once, and somebody else can take the address. Your scores, prizes and coins stay as they are. To hide it for a while, turn off “Make my page public”.</p>
        <div className="mt-6 flex flex-wrap gap-2"><Button tone="ink" busy={busy} onClick={() => void gone()}>Delete it</Button><Button onClick={() => setOpen(false)}>Keep it</Button></div>
      </Sheet>
    </>
  )
}
