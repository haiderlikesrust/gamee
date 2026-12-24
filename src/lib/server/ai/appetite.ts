import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import type { Browser } from 'playwright-core'
import { childEnv } from '../env'

// How much memory a browser holds, all its processes together. The switch for the
// memory of scripts does not count raw arrays, and Chrome itself only stops a page
// at 4 to 16 GB. A game that a stranger's words have made must not get that far.

const ask = (file: string, args: string[]) => new Promise<string>((done) => execFile(file, args, { env: childEnv() as NodeJS.ProcessEnv, windowsHide: true, timeout: 5000, maxBuffer: 4_000_000 }, (e, out) => done(e ? '' : out)))

/** Lines of `tasklist /FO CSV /NH`, as KB by process id. Every country writes the numbers differently, so only digits count. */
export function readTasks(text: string): Map<number, number> {
  const out = new Map<number, number>()
  for (const line of text.split('\n')) {
    const cells = [...line.matchAll(/"([^"]*)"/g)].map((m) => m[1]!), kb = Number(cells.at(-1)?.replace(/\D/g, ''))
    if (cells.length >= 5 && /^\d+$/.test(cells[1]!) && kb > 0) out.set(Number(cells[1]), kb)
  }
  return out
}

/** MB that these processes hold, or null when this machine does not say. */
export async function heldBy(pids: readonly number[]): Promise<number | null> {
  let kb = 0
  if (process.platform === 'linux') {
    // Only what is its own. Shared files would be counted once for each process.
    for (const p of pids) kb += Number(/^RssAnon:\s*(\d+) kB/m.exec(await readFile(`/proc/${p}/status`, 'utf8').catch(() => ''))?.[1] ?? 0)
  } else if (process.platform === 'win32') {
    const tasks = readTasks(await ask('tasklist', ['/FO', 'CSV', '/NH']))
    for (const p of pids) kb += tasks.get(p) ?? 0
  } else for (const n of (await ask('ps', ['-o', 'rss=', '-p', pids.join(',')])).split('\n')) kb += Number(n) || 0
  return kb ? kb / 1024 : null
}

/** Looks every second until stopped. tooMuch is called once, above that many MB. Returns how to stop, which says the most that was seen. */
export function watchAppetite(browser: Browser, most: number, tooMuch: () => void, ask: (pids: readonly number[]) => Promise<number | null> = heldBy): () => number {
  let on = true, top = 0
  void (async () => {
    const cdp = await browser.newBrowserCDPSession()
    while (on) {
      const { processInfo } = await cdp.send('SystemInfo.getProcessInfo'), held = await ask(processInfo.map((p) => p.id))
      if (held !== null) top = Math.max(top, held)
      if (on && top > most) { on = false; tooMuch() }
      await new Promise((r) => setTimeout(r, 1000))
    }
  })().catch(() => { /* The browser is gone. */ })
  return () => { on = false; return Math.round(top) }
}
