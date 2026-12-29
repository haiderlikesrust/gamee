'use client'

import Image from 'next/image'
import { useEffect, useState, type ReactNode } from 'react'
import { useBrowser } from './game/bits'
import { Button, ButtonLink, cx } from './ui'

/** Only fingers to play with. A laptop with a touch screen also has a mouse or a pad, so it is a computer. iPads say they are Macs, but no Mac has a touch screen. */
export function onlyFingers(n: Pick<Navigator, 'userAgent' | 'maxTouchPoints'>, finePointer: boolean): boolean {
  return /iPhone|iPad|iPod|Android/.test(n.userAgent) || (/Macintosh/.test(n.userAgent) && n.maxTouchPoints > 1) || (n.maxTouchPoints > 0 && !finePointer)
}

/** Nothing of `children` is mounted, so nothing of the game is asked for, before it is known that it can be played here. */
export function ComputerOnly({ on, name, cover, back, full, children }: { /** This game needs one. */ on: boolean; name: string; cover: string; /** The page of the coin. */ back?: string; /** It fills the window, not a box on a page. */ full?: boolean; children: ReactNode }) {
  return on ? <Gate name={name} cover={cover} back={back} full={full}>{children}</Gate> : children
}

function Gate({ name, cover, back, full, children }: { name: string; cover: string; back?: string; full?: boolean; children: ReactNode }) {
  const fingers = useBrowser<boolean | null>(() => onlyFingers(navigator, matchMedia('(any-pointer: fine)').matches), null)
  /** A key of a real keyboard or a gamepad was used. The keys on a screen never come up here, for there is nothing to type into. */
  const [keys, setKeys] = useState(false)
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null)
  useEffect(() => {
    if (!fingers || keys) return
    const found = () => setKeys(true)
    // A press on a focused button by the browser itself has no code.
    const key = (e: KeyboardEvent) => { if (e.isTrusted && /^(?:Key|Digit|Arrow|Space|Shift|Control)/.test(e.code)) found() }
    window.addEventListener('keydown', key)
    window.addEventListener('gamepadconnected', found)
    return () => { window.removeEventListener('keydown', key); window.removeEventListener('gamepadconnected', found) }
  }, [fingers, keys])
  if (fingers === false || keys) return children
  const copy = () => { navigator.clipboard.writeText(location.href).then(() => setCopied('yes'), () => setCopied('no')) }
  return (
    <div className={cx(full ? 'fixed inset-0 z-40 h-dvh' : 'absolute inset-0', 'grid items-end justify-items-center overflow-hidden bg-ink sm:items-center')}>
      {fingers && (
        <>
          <Image src={cover} alt="" fill sizes="100vw" className="object-cover" />
          <section aria-label="This race needs a computer" className="relative m-3 max-h-[calc(100%-1.5rem)] w-[calc(100%-1.5rem)] max-w-md overflow-y-auto rounded-[32px] bg-surface p-6 text-ink shadow-float max-sm:mb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <h2 className="text-[28px] leading-tight">This race needs a computer</h2>
            <p className="mt-2 text-pretty text-ink-2">{name} is driven with a keyboard or a gamepad. Open this link on your computer. If you have a keyboard here, press any letter.</p>
            <div className="mt-5 space-y-2.5">
              <Button tone="ink" size="lg" className="w-full" onClick={copy}>{copied === 'yes' ? 'Link copied' : 'Copy the link'}</Button>
              {copied === 'no' && <p role="status" className="select-all text-[15px] [overflow-wrap:anywhere]">{location.href}</p>}
              {back && <ButtonLink href={back} size="lg" className="w-full">Look at the coin</ButtonLink>}
              <ButtonLink href="/" tone="quiet" size="lg" className="w-full">Play another game</ButtonLink>
            </div>
          </section>
        </>
      )}
    </div>
  )
}
