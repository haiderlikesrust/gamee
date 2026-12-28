'use client'

import { useEffect, useState } from 'react'
import { useBrowser, useCopy } from '@/components/game/bits'
import { CheckIcon, CopyIcon, ShareIcon } from '@/components/game/icons'
import { Button, Sheet, Spinner, Tabs } from '@/components/ui'
import { Choice } from '@/components/rules/fields'
import { linesOf, oldWay } from '@/lib/match'
import { allEven } from '@/lib/places'
import { roomPath, TIMES, WAY_NAMES, type RoomWay } from '@/lib/rooms'
import { FREE_LINE, PRACTICE_LINE } from './lines'
import type { Link, LinkView } from './link'
import { PeopleList } from './people'
import type { RoomGame } from './room-game'
import { formatIn, freePlaces, needsOneMore, PRACTICE_FRIENDS, present, PRIVATE_COUNTS, placedIn, startWords, whyNotTogether } from './room-words'

/** The link of a room, to send or to copy. On a phone sending is the large button. */
export function InviteLink({ path, name }: { path: string; name: string }) {
  const copy = useCopy()
  const native = useBrowser(() => typeof navigator.share === 'function' && window.matchMedia('(pointer: coarse)').matches, false)
  const url = useBrowser(() => location.origin + path, '')
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const t = setTimeout(() => setCopied(false), 2500)
    return () => clearTimeout(t)
  }, [copied])
  const take = async () => setCopied(await copy(url))
  const send = async () => {
    try { await navigator.share({ title: name, text: `Play ${name} with me.`, url }) } catch (e) {
      // Closing the menu is an answer. Anything else means it never opened.
      if (!(e instanceof DOMException && e.name === 'AbortError')) await take()
    }
  }
  const copyWords = <>{copied ? <CheckIcon className="size-5" /> : <CopyIcon className="size-5" />}{copied ? 'Copied' : 'Copy link'}</>
  return (
    <div className="space-y-2">
      {native && <Button tone="ink" size="lg" className="w-full" onClick={() => void send()}><ShareIcon className="size-5" />Send the link</Button>}
      <div className="flex items-center gap-2 rounded-[20px] bg-sunken p-1.5 pl-4 dark:bg-bg">
        <span translate="no" title={url} className="min-w-0 flex-1 select-all truncate text-[15px] text-ink-2">{url.replace(/^https?:\/\//, '').replace(/^(.{0,14}).*(#room=.*)$/, '$1…$2')}</span>
        <Button tone={native ? 'quiet' : 'ink'} className={native ? 'bg-surface!' : ''} onClick={() => void take()}>{copyWords}</Button>
        {/* Next to the button and not in it, or the button has no name for a screen reader. */}
        <span role="status" className="sr-only">{copied && 'Link copied'}</span>
      </div>
    </div>
  )
}

/** Before a match with friends: the link, who is here, and Start. In a room of strangers only who is here. */
export function RoomSheet({ open, onClose, game, link, view }: { open: boolean; onClose: () => void; game: RoomGame; link: Link; view: LinkView }) {
  const { room, code, match } = view
  const [pressed, setPressed] = useState(false)
  const phase = room?.phase, waits = phase === 'waiting' || phase === 'result'
  useEffect(() => {
    if (!pressed) return
    // Everybody has so long to load. After that it begins without whoever is not there.
    const t = setTimeout(() => setPressed(false), TIMES.load + 2000)
    return () => clearTimeout(t)
  }, [pressed])
  useEffect(() => { if (!waits) setPressed(false) }, [waits])
  if (!room || !code) return null
  const ways = view.frame?.facts.ways ?? [], formats = view.frame?.facts.formats ?? [], format = formatIn(view), apart = whyNotTogether(format, room.people.length), loading = room.people.some((p) => p.state === 'loading')
  // Without a coin: who can really play now, and whether anybody can hear a press. In a private lobby by himself the link comes first.
  const free = !!game.free, count = free ? present(room) : room, lost = free && view.step === 'lost', by = free && count.people.length === 1
  const places = phase === 'result' && match?.over ? match.places : null, came = (seat: number) => placedIn(view, format, seat), own = places ? came(room.seat) : null
  return (
    <Sheet calm open={open} onClose={onClose} title={view.open ? 'Public lobby' : 'Private lobby'}>
      <div className="space-y-5">
        {lost && <p role="status" className="flex items-center gap-2.5 rounded-[20px] bg-sunken px-4 py-3.5 font-semibold dark:bg-bg"><Spinner className="shrink-0" />Connection lost. Coming back</p>}
        {!view.open && !lost && <div className="space-y-3"><p className="text-ink-2">Send this link to your friends. Whoever opens it plays with you. {game.free ? PRACTICE_FRIENDS : PRIVATE_COUNTS}</p><InviteLink path={game.free ? game.free.link(code) : roomPath(game.mint, code)} name={game.name} /></div>}
        {!view.open && formats.length > 1 && waits && (
          <Choice label="How you play" hideLabel value={format?.id ?? ''} onChange={(id) => { const f = formats.find((x) => x.id === id); if (f) link.way(oldWay(f).way, f.id) }} options={formats.map((f) => ({ id: f.id, name: f.name }))} />
        )}
        {format && <p className="num px-3 text-[15px] text-ink-2">{formats.length > 1 && !(waits && !view.open) ? `${format.name}. ` : ''}{linesOf(format).join(' ')}</p>}
        {!view.open && !formats.length && ways.length > 1 && waits && (
          <Tabs<RoomWay> label="How you play" value={room.way} onChange={link.way} options={ways.map((w) => ({ id: w.way, label: WAY_NAMES[w.way] }))} />
        )}
        <section aria-label="Here now">
          <p className="mb-2 flex items-baseline justify-between gap-3 px-3 text-[15px] text-ink-2"><span>{!places ? 'Here now' : own && allEven(own) ? 'The last match was a draw' : 'The last match'}</span><span className="num">{room.people.length} of {room.most}</span></p>
          <PeopleList room={room} places={places} sides={match?.sides} came={came} />
          <p className="num mt-2 px-3 text-[15px] text-ink-2">{freePlaces(room, format)}</p>
        </section>
        {!view.open && (
          <div className="space-y-3">
            {waits ? (
              <Button tone={needsOneMore(count, format) || by || lost ? 'quiet' : 'ink'} size="lg" className="w-full" disabled={needsOneMore(count, format) || pressed || lost} onClick={() => { setPressed(true); link.start() }}>
                {pressed ? <><Spinner />{loading ? 'Waiting until everybody has loaded' : 'Starting'}</> : startWords(count, format)}
              </Button>
            ) : <p className="rounded-[20px] bg-sunken px-4 py-3.5 text-center text-[15px] dark:bg-bg">The match goes on.</p>}
            <p className="px-3 text-[15px] text-ink-2">Anybody here can press Start.</p>
            {waits && format && oldWay(format).way === 'versus' && (apart ? !free && <p className="px-3 text-[15px] text-ink-2">{apart}</p> : (
              <div>
                <Button size="lg" className="w-full" disabled={pressed || lost} onClick={link.seek}>{room.people.length > 1 ? 'Play against others together' : 'Play against others'}</Button>
                <p className="mt-2 px-3 text-[15px] text-ink-2">{room.people.length > 1 ? 'Everybody here comes along, and you stay on one side.' : 'You go into a public lobby.'}{!game.free && ' There it counts.'}</p>
              </div>
            ))}
          </div>
        )}
        {view.open && game.free && <div><Button size="lg" className="w-full" onClick={() => { onClose(); game.free!.friends() }}>Play with friends instead</Button><p className="mt-2 px-3 text-[15px] text-ink-2">Anybody can come in here. With friends you get a lobby of your own, and a link to send.</p></div>}
        {view.open && !game.free && <p className="px-3 text-[15px] text-ink-2">Anybody can come in here. For a lobby of your own, leave this one and press Private lobby. Nothing counts in there.</p>}
        <p className="border-t border-line px-3 pt-4 text-[13px] text-ink-3">{game.free ? PRACTICE_LINE : FREE_LINE}</p>
      </div>
    </Sheet>
  )
}
