'use client'

import { useEffect, useState } from 'react'
import { Button, cx, Sheet, useToast } from '@/components/ui'
import { useWallet } from '@/components/wallet'
import { IconButton } from './bits'
import { HomeScreenIcon } from './icons'

interface InstallPrompt extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}
declare global {
  interface Window { __installPrompt?: InstallPrompt | null }
}

/** An installed game runs without browser bars from the first frame. A tab only gets there by asking. */
export const isApp = () => ['standalone', 'fullscreen'].some((m) => window.matchMedia(`(display-mode: ${m})`).matches) && !document.fullscreenElement

type Device = 'ios' | 'android' | 'computer'
/** iPads say they are Macs, and only the touch screen gives them away. */
const deviceOf = (n: Navigator): Device => (/iPhone|iPad|iPod/.test(n.userAgent) || (/Macintosh/.test(n.userAgent) && n.maxTouchPoints > 1) ? 'ios' : /Android/.test(n.userAgent) ? 'android' : 'computer')

function howTo(n: Navigator): string {
  const ua = n.userAgent
  const device = deviceOf(n)
  // Browsers inside other apps leave out the Safari part, or add their own name.
  if (device === 'ios') return /Safari\//.test(ua) && !/Phantom|Solflare|Backpack/i.test(ua) ? 'Open the Share menu of your browser, then tap Add to Home Screen.' : 'This app cannot do it for you. Open the game in Safari, open the Share menu there, then tap Add to Home Screen.'
  if (device === 'android') return 'Open the browser menu, then tap Install app or Add to Home screen.'
  if (/Edg\//.test(ua)) return 'In Edge, open the menu (three dots), then Apps, then Install this site as an app.'
  if (/Firefox\//.test(ua)) return 'Firefox cannot install games. Open this page in Chrome or Edge, then press Install again.'
  if (/Chrome\//.test(ua)) return 'In Chrome, open the menu (three dots), then Cast, save and share, then Install page as app.'
  if (/Safari\//.test(ua)) return 'In Safari, open the File menu, then Add to Dock.'
  return 'Open this page in Chrome or Edge, then press Install again.'
}

const AFTER: Record<Device, string> = {
  ios: 'It then opens without the browser bars.',
  android: 'It then opens without the browser bars.',
  computer: 'It opens in its own window, and your wallet extension works there too.',
}

/** Installs through the browser's own prompt when it offered one, and explains where to find it otherwise. */
function useInstall(name: string, onOpenChange: (open: boolean) => void) {
  const toast = useToast()
  const { isDemo } = useWallet()
  const [prompt, setPrompt] = useState<InstallPrompt | null>(null)
  const [installed, setInstalled] = useState(true)
  const [help, setHelp] = useState<{ device: Device; text: string } | null>(null)

  useEffect(() => {
    setInstalled(isApp())
    const ready = () => setPrompt(window.__installPrompt ?? null)
    const done = () => { setInstalled(true); window.__installPrompt = null }
    ready()
    window.addEventListener('installready', ready)
    window.addEventListener('appinstalled', done)
    return () => { window.removeEventListener('installready', ready); window.removeEventListener('appinstalled', done) }
  }, [])

  const install = async () => {
    if (!prompt) {
      setHelp({ device: deviceOf(navigator), text: howTo(navigator) })
      onOpenChange(true)
      return
    }
    await prompt.prompt()
    const { outcome } = await prompt.userChoice
    // Each prompt works once.
    window.__installPrompt = null
    setPrompt(null)
    if (outcome === 'accepted') toast(`${name} is installed. Find it with your other apps.`, 'good')
  }
  const close = () => { setHelp(null); onOpenChange(false) }

  const sheet = (
    <Sheet open={help !== null} onClose={close} title={help?.device === 'computer' ? `Install ${name}` : `Add ${name} to your home screen`}>
      {help && <>
        <p className="text-ink-2">{help.text}</p>
        <p className="mt-3 text-[15px] text-ink-3">{AFTER[help.device]}{help.device === 'ios' && !isDemo && ' Wallets cannot connect there, so open the game inside your wallet app when you want to use your coins.'}</p>
      </>}
      <Button tone="ink" className="mt-6 w-full" onClick={close}>Got it</Button>
    </Sheet>
  )
  return { installed, install: () => void install(), sheet }
}

interface Props { name: string; onOpenChange: (open: boolean) => void; className?: string; /** No room for words, so only the picture. */ compact?: boolean }

/** Installs the game as its own app window. Wallet extensions keep working there, so this is the PC version. */
export function InstallButton({ name, onOpenChange, className, compact }: Props) {
  const { installed, install, sheet } = useInstall(name, onOpenChange)
  if (installed) return null
  return (
    <>
      {compact ? <IconButton label={`Install ${name}`} onClick={install} className={className}><HomeScreenIcon /></IconButton>
        : <Button size="sm" className={cx('h-10! rounded-full!', className)} onClick={install}>
          <span className="pointer-coarse:hidden">Install on PC</span><span className="hidden pointer-coarse:inline">Install</span>
        </Button>}
      {sheet}
    </>
  )
}

/** Stands in for the fullscreen button where the browser has no fullscreen for pages, such as on an iPhone. */
export function AddToHomeScreen({ name, onOpenChange, compact }: Props) {
  const { installed, install, sheet } = useInstall(name, onOpenChange)
  if (installed) return null
  return (
    <>
      <IconButton label="Add to home screen" onClick={install} className={cx(!compact && 'sm:hidden')}><HomeScreenIcon /></IconButton>
      {!compact && <Button size="sm" className="h-10! rounded-full! max-sm:hidden" onClick={install}><HomeScreenIcon />Add to home screen</Button>}
      {sheet}
    </>
  )
}
