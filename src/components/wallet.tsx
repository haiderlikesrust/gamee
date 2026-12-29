'use client'

import type { WalletContextState } from '@solana/wallet-adapter-react'
import type { Connection } from '@solana/web3.js'
import { createContext, lazy, Suspense, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { api, errorText, shortAddress } from '@/lib/client'
import type { PublicConfig, Signable } from '@/lib/types'
import { Button, ButtonLink, cx, Sheet, Spinner, useToast } from './ui'

// One wallet interface for every mode.
// Demo: a throwaway keypair in this browser. It signs in exactly like a real wallet.
// Devnet and mainnet: any wallet-standard wallet. The Solana code is only fetched
// when somebody opens the picker or comes back with a wallet they used before.

export type ChainMode = PublicConfig['chainMode']

export interface WalletOption { name: string; icon: string }

export interface WalletState {
  address: string | null
  connecting: boolean
  isDemo: boolean
  /** Wallets found in this browser. Empty until the picker has been opened once. */
  wallets: WalletOption[]
  /** Resolves with the address. Without a name it opens the picker. */
  connect: (name?: string) => Promise<string>
  disconnect: () => Promise<void>
  /** Connects if needed, then makes sure the server knows this wallet. Safe to call before every action. */
  signIn: () => Promise<string>
  /** Returns the transaction signature. Demo intents return `demo:<intent>`. */
  send: (signable: Signable) => Promise<string>
  /** Signs without sending and returns the signed bytes as base64. Our server checks, stores and sends them. Demo intents return `demo:<intent>`. */
  sign: (signable: Signable) => Promise<string>
  /** Signs a text of our server, which costs nothing and sends nothing. The signature in base58. */
  signMessage: (text: string) => Promise<string>
  /** False until the saved wallet has been looked up. Avoids a flash of "Connect". */
  ready: boolean
  /** The wallet the server has signed in, if it is this one. */
  session: string | null
  admin: boolean
}

/** The person closed the picker or said no in their wallet. Nothing went wrong. */
export class WalletCancelled extends Error {
  constructor(message = 'You cancelled in your wallet. Nothing was sent.') {
    super(message)
    this.name = 'WalletCancelled'
  }
}

const WalletContext = createContext<WalletState | null>(null)

export function useWallet(): WalletState {
  const w = useContext(WalletContext)
  if (!w) throw new Error('useWallet() needs <WalletProvider> above it')
  return w
}

const DEMO_KEY = 'ploot:demo-wallet'
const DEMO_ON = 'ploot:demo-connected'
const REAL_KEY = 'ploot:wallet-name'

const store = {
  get(key: string) { try { return localStorage.getItem(key) } catch { return null } },
  set(key: string, value: string) { try { localStorage.setItem(key, value) } catch { throw new Error('This browser blocks saved data, so a wallet cannot be kept here. Allow site data for Ploot and try again.') } },
  drop(key: string) { try { localStorage.removeItem(key) } catch { /* nothing was saved */ } },
}

interface DemoKey { address: string; secret: string }

function savedDemoKey(): DemoKey | null {
  try {
    const k = JSON.parse(store.get(DEMO_KEY) ?? 'null') as DemoKey | null
    return k && typeof k.address === 'string' && typeof k.secret === 'string' ? k : null
  } catch {
    return null
  }
}

const loadCrypto = async () => {
  const [nacl, bs58] = await Promise.all([import('tweetnacl'), import('bs58')])
  return { nacl: nacl.default, bs58: bs58.default }
}

async function createDemoKey(): Promise<DemoKey> {
  const { nacl, bs58 } = await loadCrypto()
  const pair = nacl.sign.keyPair()
  return { address: bs58.encode(pair.publicKey), secret: bs58.encode(pair.secretKey) }
}

// ---- Solana, loaded on demand ---------------------------------------------

interface Adapter { ctx: WalletContextState; connection: Connection }
interface BridgeProps { endpoint: string; onState: (a: Adapter) => void; onError: (e: Error) => void }

const NO_WALLETS: never[] = []

const SolanaBridge = lazy(async () => {
  const s = await import('@solana/wallet-adapter-react')
  function Report({ onState }: Pick<BridgeProps, 'onState'>) {
    const ctx = s.useWallet()
    const { connection } = s.useConnection()
    useEffect(() => onState({ ctx, connection }), [ctx, connection, onState])
    return null
  }
  function Bridge({ endpoint, onState, onError }: BridgeProps) {
    return (
      <s.ConnectionProvider endpoint={endpoint} config={{ commitment: 'confirmed' }}>
        <s.WalletProvider wallets={NO_WALLETS} autoConnect localStorageKey={REAL_KEY} onError={onError}>
          <Report onState={onState} />
        </s.WalletProvider>
      </s.ConnectionProvider>
    )
  }
  return { default: Bridge }
})

// Public RPCs drop transactions when they are busy, so there is no quiet fallback to one.
// Wallets work out which network to use from the RPC address, so a devnet RPC without
// "devnet" in its name would make them prepare a mainnet transaction. A fragment names
// the network without changing where requests go.
function endpointFor(mode: ChainMode, rpcUrl: string | null) {
  if (!rpcUrl) throw new Error('Wallets cannot connect here yet, because this site has no Solana connection for browsers. If you run it, set BROWSER_RPC_URL and restart.')
  return mode === 'devnet' && !/\bdevnet\b/i.test(rpcUrl) ? `${rpcUrl}#devnet` : rpcUrl
}

/** sending: the wallet sends it by itself, so a window that was closed does not say whether that has happened. */
export function walletError(e: unknown, sending = false): Error {
  if (e instanceof WalletCancelled) return e
  const err = e as { name?: string; message?: string; error?: { code?: number; message?: string } }
  const text = `${err?.message ?? ''} ${err?.error?.message ?? ''}`
  if (err?.error?.code === 4001 || /reject|declin|denied/i.test(text)) return new WalletCancelled()
  if (/cancel|closed/i.test(text)) return sending ? new Error('Your wallet was closed before it answered, so we do not know whether you signed. Look into your wallet first.') : new WalletCancelled()
  if (/insufficient|no record of a prior credit|0x1\b/i.test(text)) return new Error('This wallet does not have enough SOL. Add some and try again.')
  if (/blockhash|expired|block height exceeded/i.test(text)) return new Error('That took too long and the transaction expired. Nothing was sent. Try again.')
  if (err?.name === 'WalletNotReadyError') return new Error('That wallet is not ready. Unlock it and try again.')
  const plain = err?.error?.message ?? err?.message
  return new Error(plain ? `Your wallet said: ${plain}` : 'Your wallet did not respond. Unlock it and try again.')
}

// ---- Provider -------------------------------------------------------------

interface Me { wallet: string | null; admin: boolean }
type Waiter = { resolve: (address: string) => void; reject: (e: Error) => void }

export function WalletProvider({ mode, children }: { mode: ChainMode; children: ReactNode }) {
  const isDemo = mode === 'demo'
  const [address, setAddress] = useState<string | null>(null)
  const [ready, setReady] = useState(false)
  const [connecting, setConnecting] = useState(false)
  const [me, setMe] = useState<Me>({ wallet: null, admin: false })
  const [wallets, setWallets] = useState<WalletOption[]>([])
  const [picker, setPicker] = useState(false)
  const [pickerError, setPickerError] = useState<string | null>(null)
  const [endpoint, setEndpoint] = useState<string | null>(null)

  const current = useRef<string | null>(null)
  const adapter = useRef<Adapter | null>(null)
  const wanted = useRef<string | null>(null)
  const waiters = useRef<Waiter[]>([])
  const pickerOpen = useRef(false)
  const signingIn = useRef<Promise<string> | null>(null)

  const settle = useCallback((result: string | Error) => {
    const list = waiters.current
    waiters.current = []
    wanted.current = null
    setConnecting(false)
    for (const w of list) {
      if (typeof result === 'string') w.resolve(result)
      else w.reject(result)
    }
  }, [])

  const change = useCallback((next: string | null) => {
    current.current = next
    setAddress(next)
  }, [])

  const showPicker = useCallback((open: boolean) => {
    pickerOpen.current = open
    setPicker(open)
    setPickerError(null)
  }, [])

  const refreshSession = useCallback(async () => {
    const next = await api<Me>('/api/auth/me')
    setMe(next)
    return next
  }, [])

  const loadSolana = useCallback(async () => {
    const config = await api<PublicConfig>('/api/config')
    setEndpoint(endpointFor(mode, config.rpcUrl))
  }, [mode])

  // Pick up whoever was here last time.
  useEffect(() => {
    if (isDemo) {
      const key = store.get(DEMO_ON) ? savedDemoKey() : null
      if (key) {
        change(key.address)
        refreshSession().catch(() => {})
      }
      setReady(true)
      return
    }
    const saved = store.get(REAL_KEY)
    if (!saved || saved === 'null') {
      setReady(true)
      return
    }
    loadSolana().catch(() => setReady(true))
    refreshSession().catch(() => {})
    const giveUp = setTimeout(() => setReady(true), 4000)
    return () => clearTimeout(giveUp)
  }, [isDemo, change, loadSolana, refreshSession])

  const onState = useCallback((a: Adapter) => {
    adapter.current = a
    // The adapter hands out a new object on every render, so an unchanged list must stay the same one, or this never ends.
    const found = a.ctx.wallets.map((w) => ({ name: w.adapter.name, icon: w.adapter.icon }))
    setWallets((old) => (JSON.stringify(old) === JSON.stringify(found) ? old : found))
    const next = a.ctx.publicKey?.toBase58() ?? null
    if (next !== current.current) change(next)
    if (next) {
      showPicker(false)
      setReady(true)
      settle(next)
      return
    }
    if (!a.ctx.connecting && !a.ctx.wallet) setReady(true)
    if (wanted.current) {
      const target = a.ctx.wallets.find((w) => w.adapter.name === wanted.current)
      if (target) {
        wanted.current = null
        a.ctx.select(target.adapter.name)
      }
    }
  }, [change, settle, showPicker])

  const onError = useCallback((e: Error) => {
    // sendTransaction reports through its own promise. This one is for connecting.
    // With the picker still open the person can choose again, so whoever is waiting keeps waiting.
    if (pickerOpen.current) {
      setConnecting(false)
      setPickerError(e instanceof Error ? walletError(e).message : null)
    } else if (waiters.current.length) settle(walletError(e))
    setReady(true)
  }, [settle])

  const connect = useCallback(async (name?: string): Promise<string> => {
    if (current.current) return current.current
    if (isDemo) {
      setConnecting(true)
      try {
        const key = savedDemoKey() ?? (await createDemoKey())
        store.set(DEMO_KEY, JSON.stringify(key))
        store.set(DEMO_ON, '1')
        change(key.address)
        return key.address
      } finally {
        setConnecting(false)
      }
    }
    const done = new Promise<string>((resolve, reject) => waiters.current.push({ resolve, reject }))
    if (name) {
      wanted.current = name
      setConnecting(true)
      if (adapter.current) onState(adapter.current)
    } else {
      showPicker(true)
    }
    if (!adapter.current) loadSolana().catch((e: unknown) => { showPicker(false); settle(new Error(errorText(e))) })
    return done
  }, [isDemo, change, loadSolana, onState, settle, showPicker])

  const disconnect = useCallback(async () => {
    setMe({ wallet: null, admin: false })
    if (isDemo) store.drop(DEMO_ON)
    else await adapter.current?.ctx.disconnect().catch(() => {})
    change(null)
    await api('/api/auth/logout', { method: 'POST' })
  }, [isDemo, change])

  const signMessage = useCallback(async (message: string): Promise<string> => {
    const bytes = new TextEncoder().encode(message)
    if (isDemo) {
      const key = savedDemoKey()
      if (!key) throw new Error('The demo wallet was cleared from this browser. Disconnect and connect again.')
      const { nacl, bs58 } = await loadCrypto()
      return bs58.encode(nacl.sign.detached(bytes, bs58.decode(key.secret)))
    }
    const sign = adapter.current?.ctx.signMessage
    if (!sign) throw new Error('This wallet cannot sign messages, which Ploot needs to log you in. Try Phantom, Solflare or Backpack.')
    try {
      const signature = await sign(bytes)
      const { default: bs58 } = await import('bs58')
      return bs58.encode(signature)
    } catch (e) {
      throw walletError(e)
    }
  }, [isDemo])

  const signIn = useCallback((): Promise<string> => {
    signingIn.current ??= (async () => {
      const wallet = current.current ?? (await connect())
      if ((await refreshSession()).wallet === wallet) return wallet
      const { message, nonce } = await api<{ message: string; nonce: string }>('/api/auth/nonce', { body: { wallet } })
      const signature = await signMessage(message)
      await api('/api/auth/verify', { body: { wallet, nonce, signature } })
      const now = await refreshSession()
      if (now.wallet !== wallet) throw new Error('Sign-in did not stick. Allow cookies for Ploot and try again.')
      return wallet
    })().finally(() => { signingIn.current = null })
    return signingIn.current
  }, [connect, refreshSession, signMessage])

  /** Demo intents have nothing to sign. Everything else needs a real wallet and comes back as a transaction. */
  const open = useCallback(async (signable: Exclude<Signable, { kind: 'demo' }>) => {
    if (isDemo) throw new Error('This page is in demo mode but the server is not. Reload the page and try again.')
    // Both ways of asking come through here. What each one accepts is checked before.
    await connect()
    const a = adapter.current
    if (!a) throw new Error('Your wallet is not connected. Connect it and try again.')
    const { VersionedTransaction } = await import('@solana/web3.js')
    return { a, tx: VersionedTransaction.deserialize(Uint8Array.from(atob(signable.base64), (c) => c.charCodeAt(0))) }
  }, [isDemo, connect])

  const demoIntent = useCallback((intent: string) => {
    if (!isDemo) throw new Error('Ploot sent a demo action while real wallets are on. Reload the page and try again.')
    return `demo:${intent}`
  }, [isDemo])

  const send = useCallback(async (signable: Signable): Promise<string> => {
    if (signable.kind === 'demo') return demoIntent(signable.intent)
    // Our server sends these itself, after it has checked and stored them. A wallet that sends one would skip that.
    if (signable.kind === 'sign') throw new Error('Ploot asked your wallet the wrong way, so nothing was sent. Reload the page and try again.')
    const { a, tx } = await open(signable)
    try {
      return await a.ctx.sendTransaction(tx, a.connection, { preflightCommitment: 'confirmed', maxRetries: 5 })
    } catch (e) {
      throw walletError(e, true)
    }
  }, [demoIntent, open])

  const sign = useCallback(async (signable: Signable): Promise<string> => {
    if (signable.kind === 'demo') return demoIntent(signable.intent)
    if (signable.kind !== 'sign') throw new Error('Ploot asked your wallet the wrong way, so nothing was signed. Reload the page and try again.')
    const { a, tx } = await open(signable)
    if (!a.ctx.signTransaction) throw new Error('This wallet cannot sign without sending, which is needed here. Try Phantom, Solflare or Backpack.')
    try {
      return btoa(String.fromCharCode(...(await a.ctx.signTransaction(tx)).serialize()))
    } catch (e) {
      throw walletError(e)
    }
  }, [demoIntent, open])

  const session = address !== null && me.wallet === address ? me.wallet : null
  const value = useMemo<WalletState>(
    () => ({ address, connecting, isDemo, wallets, connect, disconnect, signIn, send, sign, signMessage, ready, session, admin: session !== null && me.admin }),
    [address, connecting, isDemo, wallets, connect, disconnect, signIn, send, sign, signMessage, ready, session, me.admin],
  )

  const closePicker = () => {
    showPicker(false)
    if (!current.current) settle(new WalletCancelled('No wallet connected.'))
  }

  return (
    <WalletContext.Provider value={value}>
      {children}
      {endpoint && <Suspense fallback={null}><SolanaBridge endpoint={endpoint} onState={onState} onError={onError} /></Suspense>}
      {!isDemo && (
        <Sheet open={picker} onClose={closePicker} title="Connect a wallet">
          <Picker loading={!endpoint || !adapter.current} wallets={wallets} connecting={connecting} error={pickerError} onPick={(name) => {
            setPickerError(null)
            wanted.current = name
            setConnecting(true)
            if (adapter.current) onState(adapter.current)
          }} />
        </Sheet>
      )}
    </WalletContext.Provider>
  )
}

const rowClass = 'flex h-16 w-full items-center gap-4 rounded-[20px] bg-sunken px-4 text-left text-[17px] font-semibold transition hover:bg-line dark:bg-line/50 dark:hover:bg-line'

const GET_WALLETS = [
  { name: 'Phantom', url: 'https://phantom.com/download', open: (u: string, o: string) => `https://phantom.app/ul/browse/${u}?ref=${o}` },
  { name: 'Solflare', url: 'https://solflare.com/download', open: (u: string, o: string) => `https://solflare.com/ul/v1/browse/${u}?ref=${o}` },
  { name: 'Backpack', url: 'https://backpack.app/download', open: null },
]

function Picker({ loading, wallets, connecting, error, onPick }: { loading: boolean; wallets: WalletOption[]; connecting: boolean; error: string | null; onPick: (name: string) => void }) {
  const [picked, setPicked] = useState<string | null>(null)
  if (loading) {
    return <div className="flex h-32 items-center justify-center gap-3 text-ink-2"><Spinner /> Looking for wallets</div>
  }
  if (wallets.length > 0) {
    return (
      <div className="space-y-2">
        {wallets.map((w) => (
          <button key={w.name} type="button" className={rowClass} disabled={connecting} onClick={() => { setPicked(w.name); onPick(w.name) }}>
            {/* eslint-disable-next-line @next/next/no-img-element -- a data URI supplied by the wallet itself */}
            <img src={w.icon} alt="" width={32} height={32} className="size-8 rounded-lg" />
            <span className="flex-1">{w.name}</span>
            {connecting && picked === w.name && <span className="flex items-center gap-2 text-sm font-medium text-ink-2"><Spinner /> Waiting</span>}
          </button>
        ))}
        {error && <p role="alert" className="pt-2 text-sm font-medium text-down">{error}</p>}
        <p className="pt-2 text-sm text-ink-3">Connecting only shares your address. Ploot can never move anything out of your wallet without a signature from you.</p>
      </div>
    )
  }
  const phone = /android|iphone|ipad|mobile/i.test(navigator.userAgent)
  const here = encodeURIComponent(location.href)
  const origin = encodeURIComponent(location.origin)
  return (
    <div className="space-y-2">
      <p className="pb-2 text-ink-2">{phone ? 'Open Ploot inside your wallet app to connect.' : 'No Solana wallet found in this browser. Install one, then reload this page.'}</p>
      {GET_WALLETS.filter((w) => !phone || w.open).map((w) => (
        <a key={w.name} className={rowClass} href={phone && w.open ? w.open(here, origin) : w.url} target={phone ? undefined : '_blank'} rel="noreferrer">
          <span className="flex-1">{phone ? `Open in ${w.name}` : `Get ${w.name}`}</span>
          <svg viewBox="0 0 16 16" className="size-4 text-ink-3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M5 11 11 5M6 5h5v5" /></svg>
        </a>
      ))}
    </div>
  )
}

// ---- Header button --------------------------------------------------------

export function WalletButton({ className }: { className?: string }) {
  const { address, connecting, isDemo, ready, connect, disconnect } = useWallet()
  const [open, setOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const toast = useToast()

  if (!ready) return <div aria-hidden className={cx('h-11 w-28 rounded-control bg-sunken dark:bg-line/50', className)} />

  if (!address) {
    return (
      <Button tone="quiet" busy={connecting} className={className} onClick={() => connect().catch((e: unknown) => { if (!(e instanceof WalletCancelled)) toast(errorText(e), 'bad') })}>
        Connect
      </Button>
    )
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(address)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      toast('Could not copy. Select the address and copy it by hand.', 'bad')
    }
  }

  return (
    <>
      <Button tone="quiet" className={cx('num px-3.5! sm:px-5!', className)} onClick={() => setOpen(true)} aria-label={`${isDemo ? 'Demo wallet' : 'Wallet'} ${shortAddress(address)}, open wallet details`}>
        {isDemo && <span className="text-ink-2">Demo</span>}
        {shortAddress(address)}
      </Button>
      <Sheet open={open} onClose={() => setOpen(false)} title={isDemo ? 'Demo wallet' : 'Your wallet'}>
        <p className="num select-all break-all rounded-control bg-sunken px-4 py-3 text-[15px] dark:bg-line/50">{address}</p>
        {isDemo && <p className="mt-3 text-[15px] text-ink-2">A throwaway wallet that lives only in this browser. It holds play money, so never send real SOL to it.</p>}
        <ButtonLink href="/earned" tone="ink" className="mt-5 w-full" onClick={() => setOpen(false)}>What you have earned</ButtonLink>
        <ButtonLink href="/me" className="mt-2 w-full" onClick={() => setOpen(false)}>Your player page</ButtonLink>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <Button onClick={copy}>{copied ? 'Copied' : 'Copy address'}</Button>
          <Button onClick={() => { setOpen(false); disconnect().catch((e: unknown) => toast(errorText(e), 'bad')) }}>Disconnect</Button>
        </div>
      </Sheet>
    </>
  )
}
