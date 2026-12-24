import { spawnSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { openBrowser } from '../src/lib/server/ai/stage'

// Says in one line whether the browser that tests games opens here, and whether its own sandbox is on. Games are written by
// a model, so the browser never runs without it. In the container of the worker: npx tsx deploy/check-browser.ts

const read = (file: string) => { try { return readFileSync(file, 'utf8').replaceAll('\0', ' ').trim() } catch { return '' } }
const field = (status: string, name: string) => new RegExp(`^${name}:\\s*(.*)$`, 'm').exec(status)?.[1]?.split(/\s+/) ?? []

/** Looks at the processes that hold web pages. Each has to be in a process space of its own and with more filters than we have. */
function sandbox(): string | null {
  const pages = readdirSync('/proc').filter((p) => /^\d+$/.test(p) && read(`/proc/${p}/cmdline`).includes('--type=renderer')).map((p) => read(`/proc/${p}/status`)).filter(Boolean)
  const filters = (s: string) => Number(field(s, 'Seccomp_filters')[0] ?? 0), own = filters(read('/proc/self/status'))
  if (!pages.length) return 'no page process was found, so nobody can tell'
  if (pages.some((s) => field(s, 'NSpid').length < 2)) return 'pages can see the other processes of the container'
  return pages.some((s) => filters(s) <= own) ? 'pages may ask the kernel for everything that the container may' : null
}

/** What on this machine stands in the way. */
function hint(): string {
  if (process.platform !== 'linux') return ''
  if (process.getuid?.() === 0) return 'It runs as root here. Start it as the user "node".'
  const own = spawnSync('unshare', ['--user', 'true'], { encoding: 'utf8' })
  if (own.status === 0) return 'The sandbox itself is allowed here, so it is something else, for example memory.'
  if (read('/proc/sys/user/max_user_namespaces') === '0' || read('/proc/sys/kernel/unprivileged_userns_clone') === '0') return 'This server allows no user namespaces at all, see "The browser" in docs/SERVER.md.'
  if (read('/proc/sys/kernel/apparmor_restrict_unprivileged_userns') === '1' && /^(unconfined)?$/.test(read('/proc/self/attr/current'))) return 'This container has no AppArmor profile, and Ubuntu then forbids the sandbox. Take "apparmor=unconfined" out of its settings.'
  return 'The container is not allowed to make a sandbox. It has to run with deploy/chrome-seccomp.json, as compose.worker.yml says.'
}

const say = (works: boolean, text: string) => { console.log(`${works ? 'YES' : 'NO'}: ${text}`); process.exit(works ? 0 : 1) }
try {
  const { browser, name } = await openBrowser()
  const page = await browser.newPage()
  const draws = await page.evaluate(() => document.createElement('canvas').getContext('webgl2') !== null)
  const problem = process.platform === 'linux' ? sandbox() : null
  await browser.close()
  if (problem) say(false, `${name} opens, but its sandbox is not on: ${problem}.`)
  if (!draws) say(false, `${name} opens with its sandbox on, but it cannot draw 3D.`)
  say(true, `${name} opens with its sandbox on, and it can draw 3D.`)
} catch (e) {
  say(false, `no browser opens here. ${hint()} ${(e as Error).message.split('\n')[0]}`)
}
