'use client'

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { IconButton } from '@/components/game/bits'
import { ChatIcon, MutedIcon, SoundIcon } from '@/components/game/icons'
import { TextButton } from '@/components/rules/fields'
import { Button, cx } from '@/components/ui'
import { LINE_MOST, READY_LINES } from '@/lib/chat-wire'
import { Face } from './people'
import type { Heard } from './talk'
import type { Chat } from './use-chat'

// The chat of a lobby, drawn over the game: new lines for a few seconds, and a small window to write in. The game around it
// never sees a word. On a phone the window is at the top, because the keys of the phone come up from below.

/** For the bar before and after a match. */
export function ChatButton({ chat, className }: { chat: Chat; className?: string }) {
  if (!chat.there) return null
  return (
    <span className="relative">
      <IconButton label={chat.unread ? 'Chat, new lines' : 'Chat'} pressed={chat.open} onClick={() => (chat.open ? chat.close() : chat.show(!coarse()))} className={className}><ChatIcon /></IconButton>
      {chat.unread && <span aria-hidden className="pointer-events-none absolute right-1.5 top-1.5 size-2.5 rounded-full bg-down ring-2 ring-bg" />}
    </span>
  )
}
const coarse = () => window.matchMedia('(pointer: coarse)').matches

/** at: under the bar, or over the picture while a match goes on. side: the bar of a phone held sideways. */
export function ChatOver({ chat, playing, docked, side, hint }: { chat: Chat; playing: boolean; docked: boolean; side: boolean; /** Says how to open it. */ hint: boolean }) {
  if (!chat.there) return null
  const left = side && docked ? 'left-[calc(var(--bar)+0.75rem)]' : 'left-[max(0.75rem,env(safe-area-inset-left))]'
  if (chat.open) return <Panel chat={chat} playing={playing} place={cx(left, docked && !side ? 'top-[calc(var(--bar)+0.75rem)]' : 'top-[calc(env(safe-area-inset-top)+0.75rem)]', playing && !docked && 'pointer-fine:[@media(min-height:36rem)]:top-[34%]')} />
  const lines = chat.fresh.slice(-5), top = docked && !side ? 'top-[calc(var(--bar)+0.75rem)]' : docked ? 'top-3' : 'top-[34%]'
  return (
    <div className="pointer-events-none absolute inset-0 z-10">
      {!docked && !chat.off && (
        <button type="button" aria-label="Chat" onClick={() => chat.show(false)} className={cx('pointer-events-auto absolute hidden size-11 touch-manipulation place-items-center rounded-full bg-black/45 text-white pointer-coarse:grid', left, top)}><ChatIcon /></button>
      )}
      {/* On a phone held sideways the numbers of the game reach down to the stick on the left. There the lines are at the bottom, between the thumbs. */}
      <div role="log" aria-label="Chat" className={cx('absolute flex max-w-[min(23rem,62%)] flex-col items-start gap-1 [@media(max-height:30rem)]:[&>*:nth-last-child(n+4)]:hidden', left, top,
        !docked && 'pointer-coarse:ml-13 pointer-coarse:max-w-[min(20rem,55%)] [@media(max-height:30rem)_and_(pointer:coarse)]:bottom-3 [@media(max-height:30rem)_and_(pointer:coarse)]:left-[21%] [@media(max-height:30rem)_and_(pointer:coarse)]:top-auto [@media(max-height:30rem)_and_(pointer:coarse)]:ml-0 [@media(max-height:30rem)_and_(pointer:coarse)]:max-w-[41%]')}>
        {lines.map((l) => (
          <p key={l.n} className="animate-swap max-w-full rounded-xl bg-black/60 px-2.5 py-1 text-[14px] leading-snug text-white [overflow-wrap:anywhere]"><Said line={l} dark /></p>
        ))}
        {hint && !chat.off && lines.length === 0 && <p className="hidden items-center gap-2 rounded-xl bg-black/45 px-2.5 py-1 text-[13px] text-white pointer-fine:flex"><kbd className="rounded-md bg-white/20 px-1.5 font-sans text-[12px] font-semibold">{chat.key}</kbd>Write to the others</p>}
      </div>
    </div>
  )
}

function Said({ line: l, dark }: { line: Heard; dark?: boolean }) {
  return (
    <>
      <Face seat={l.seat} side={l.side} name={l.name} className="mr-1.5 inline-grid! size-4.5 align-baseline text-[10px]" />
      <b className="font-semibold">{l.mine ? 'You' : l.name}</b>{l.to === 'side' && <span className={dark ? 'text-white/75' : 'text-ink-2'}> to your side</span>}<span className={dark ? 'text-white/75' : 'text-ink-2'}>: </span>{l.text}
    </>
  )
}

function Panel({ chat, playing, place }: { chat: Chat; playing: boolean; place: string }) {
  const { lines } = chat, [picked, setPicked] = useState<number | null>(null)
  const list = useRef<HTMLOListElement>(null), newest = lines.at(-1)?.n
  // The keys of a phone take half of the screen, and only this says how much is left.
  const [left, setLeft] = useState<number | null>(null), box = chat.panel
  // The newest line stays in sight, also when a sentence under the lines or the keys of a phone take some of the room.
  useLayoutEffect(() => { const el = list.current; if (el) el.scrollTop = el.scrollHeight }, [newest, chat.open, chat.problem, chat.muted.length, left])
  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return
    const measure = () => { const top = box.current?.getBoundingClientRect().top; if (top !== undefined) setLeft(Math.max(180, Math.floor(vv.offsetTop + vv.height - top - 12))) }
    measure()
    vv.addEventListener('resize', measure); vv.addEventListener('scroll', measure)
    return () => { vv.removeEventListener('resize', measure); vv.removeEventListener('scroll', measure) }
  }, [box, place])

  return (
    <div ref={box} role="dialog" aria-label="Chat" tabIndex={-1} onFocus={chat.onFocus} onBlur={chat.onBlur} style={{ maxHeight: `min(${playing ? 20 : 26}rem, ${left ?? 400}px)` }}
      onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); chat.close() } else if (e.key === 'Enter' && e.target === e.currentTarget) chat.input.current?.focus() }}
      className={cx('absolute z-20 flex w-[min(23rem,calc(100%-1.5rem))] flex-col rounded-3xl bg-surface p-3 text-ink shadow-float outline-none', place)}>
      <div className="flex items-center gap-1 pl-2">
        <h2 className="flex-1 text-[17px]">Chat</h2>
        <IconButton label={chat.off ? 'Show the chat again' : 'Mute the whole chat'} pressed={chat.off} onClick={() => chat.turn(!chat.off)}>{chat.off ? <MutedIcon /> : <SoundIcon />}</IconButton>
        <IconButton label="Close the chat" onClick={chat.close}><svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="m3.5 3.5 9 9m0-9-9 9" /></svg></IconButton>
      </div>
      {chat.off ? (
        <div className="px-2 pb-2">
          <p className="text-[15px] text-ink-2">You have muted the chat on this device, for all games.</p>
          <Button size="sm" className="mt-3" onClick={() => chat.turn(false)}>Show it again</Button>
        </div>
      ) : (
        <>
          <ol ref={list} role="log" aria-label="Lines" className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            {lines.length === 0 && <li className="px-2 py-1 text-[15px] text-ink-2">Nobody has said anything yet. Nothing here is kept.</li>}
            {lines.map((l) => (
              <li key={l.n} className="text-[15px] leading-snug [overflow-wrap:anywhere]">
                {l.mine ? <p className="px-2 py-1"><Said line={l} /></p> : (
                  <button type="button" aria-expanded={picked === l.n} onClick={() => setPicked(picked === l.n ? null : l.n)} className="w-full rounded-xl px-2 py-1 text-left hover:bg-sunken dark:hover:bg-line/60"><Said line={l} /></button>
                )}
                {picked === l.n && (
                  <div className="flex flex-wrap gap-1.5 px-2 pb-2 pt-1">
                    <Button size="sm" onClick={() => { chat.mute(l.who, true); setPicked(null) }}>Mute {l.name}</Button>
                    <Button size="sm" onClick={() => { chat.report(l.n); setPicked(null) }}>Report this line</Button>
                  </div>
                )}
              </li>
            ))}
          </ol>
          {chat.muted.map((l) => <p key={l.who} className="px-2 pt-1 text-[13px] text-ink-2">You have muted {l.name}. <TextButton className="text-[13px]!" onClick={() => chat.mute(l.who, false)}>Show again</TextButton></p>)}
          {chat.problem && <p role="alert" className={cx('mx-1 mt-1.5 rounded-xl px-2.5 py-1.5 text-[14px] leading-snug', chat.problem.bad ? 'bg-down-soft text-down' : 'bg-sunken dark:bg-bg')}>{chat.problem.text}</p>}
          {/* Only the lines above give way when there is little room. */}
          <div className="mt-2 flex shrink-0 gap-1.5 overflow-x-auto px-1 [scrollbar-width:none]">
            {READY_LINES.map((t) => <button key={t} type="button" onClick={() => void chat.send(t)} className="h-9 shrink-0 rounded-full bg-sunken px-3 text-[14px] font-semibold hover:bg-line dark:bg-line/60 dark:hover:bg-line">{t}</button>)}
          </div>
          <form className="mt-2 flex items-center gap-1.5" onSubmit={(e) => { e.preventDefault(); void chat.send(chat.text) }}>
            {chat.sides && (
              <button type="button" onClick={() => chat.setTo(chat.to === 'side' ? 'all' : 'side')} aria-label={chat.to === 'side' ? 'Only your side reads it. Press to write to everybody' : 'Everybody reads it. Press to write to your side'}
                className={cx('h-11 shrink-0 rounded-2xl px-3 text-[14px] font-semibold', chat.to === 'side' ? 'bg-ink text-bg' : 'bg-sunken dark:bg-line/60')}>{chat.to === 'side' ? 'My side' : 'All'}</button>
            )}
            <input ref={chat.input} value={chat.text} onChange={(e) => chat.write(e.target.value)} maxLength={LINE_MOST} aria-label={chat.sides && chat.to === 'side' ? 'Write to your side' : 'Write to everybody here'} placeholder="Write something" autoComplete="off" spellCheck={false} enterKeyHint="send"
              onKeyDown={(e) => { if (e.nativeEvent.isComposing) e.stopPropagation(); else if (e.key === 'Enter') { e.preventDefault(); if (!e.repeat) void chat.send(chat.text) } }}
              className="h-11 min-w-0 flex-1 rounded-2xl bg-sunken px-3.5 text-[16px] outline-none placeholder:text-ink-3 focus-visible:ring-2 focus-visible:ring-ink dark:bg-bg" />
            <Button type="submit" tone="ink" size="sm" className="h-11! rounded-2xl!">Send</Button>
          </form>
        </>
      )}
    </div>
  )
}
