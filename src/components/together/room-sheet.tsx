'use client'

import { useEffect, useState } from 'react'
import { useBrowser, useCopy } from '@/components/game/bits'
import { CheckIcon, CopyIcon, ShareIcon } from '@/components/game/icons'
import { Button, Sheet, Spinner, Tabs } from '@/components/ui'
import { roomPath, TIMES, WAY_NAMES, type RoomWay } from '@/lib/rooms'
import type { GameDetail } from '@/lib/types'
import { FREE_LINE } from './lines'
import type { Link, LinkView } from './link'
import { PeopleList } from './people'
import { freePlaces, friendsCount, needsOneMore, startWords } from './room-words'

/** Only call it in the browser. */
export const roomLink = (mint: string, code: string) => location.origin + roomPath(mint, code)

/** The link of a room, to send or to copy. On a phone sending is the large button. */
export function InviteLink({ mint, name, code }: { mint: string; name: string; code: string }) {
  const copy = useCopy()
  const native = useBrowser(() => typeof navigator.share === 'function' && window.matchMedia('(pointer: coarse)').matches, false)
  const url = useBrowser(() => roomLink(mint, code), '')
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
export function RoomSheet({ open, onClose, game, link, view }: { open: boolean; onClose: () => void; game: GameDetail; link: Link; view: LinkView }) {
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
  const ways = view.frame?.facts.ways ?? [], loading = room.people.some((p) => p.state === 'loading')
  const places = phase === 'result' && match?.over ? match.places : null
  return (
    <Sheet calm open={open} onClose={onClose} title={view.open ? 'Who is here' : 'Play with friends'}>
      <div className="space-y-5">
        {!view.open && <div className="space-y-3"><p className="text-ink-2">Send this link to your friends. Whoever opens it plays with you.</p><InviteLink mint={game.mint} name={game.name} code={code} /></div>}
        {!view.open && ways.length > 1 && waits && (
          <Tabs<RoomWay> label="How you play" value={room.way} onChange={link.way} options={ways.map((w) => ({ id: w.way, label: WAY_NAMES[w.way] }))} />
        )}
        <section aria-label="Here now">
          <p className="mb-2 flex items-baseline justify-between gap-3 px-3 text-[15px] text-ink-2"><span>{places ? 'The last match' : 'Here now'}</span><span className="num">{room.people.length} of {room.most}</span></p>
          <PeopleList room={room} places={places} />
          <p className="num mt-2 px-3 text-[15px] text-ink-2">{freePlaces(room)}</p>
        </section>
        {!view.open && (
          <div className="space-y-3">
            {waits ? (
              <Button tone={needsOneMore(room) ? 'quiet' : 'ink'} size="lg" className="w-full" disabled={needsOneMore(room) || pressed} onClick={() => { setPressed(true); link.start() }}>
                {pressed ? <><Spinner />{loading ? 'Waiting until everybody has loaded' : 'Starting'}</> : startWords(room)}
              </Button>
            ) : <p className="rounded-[20px] bg-sunken px-4 py-3.5 text-center text-[15px] dark:bg-bg">The match goes on.</p>}
            <p className="px-3 text-[15px] text-ink-2">Anybody here can press Start. {friendsCount(room.way, room.as)}</p>
          </div>
        )}
        {view.open && <p className="px-3 text-[15px] text-ink-2">Anybody can come in here. For a room of your own, leave this match and press With friends.</p>}
        <p className="border-t border-line px-3 pt-4 text-[13px] text-ink-3">{FREE_LINE}</p>
      </div>
    </Sheet>
  )
}
