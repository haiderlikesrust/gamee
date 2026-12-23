import { execFileSync } from 'node:child_process'
import { closeSync, existsSync, openSync, realpathSync, rmSync, writeSync } from 'node:fs'
import { userInfo } from 'node:os'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { Writable } from 'node:stream'

// What the commands that handle keys need from the person in front of the screen.

export interface Terminal {
  /** A person is reading and typing. False when the output goes into a file, a pipe or a log. */
  real: boolean
  say(line: string): void
  ask(question: string): Promise<string>
  /** Nothing of what is typed shows up. */
  askHidden(question: string): Promise<string>
  /** Takes everything off the screen, also what can be scrolled back to. */
  wipe(): void
}

export function read(question: string, hidden: boolean, input: NodeJS.ReadableStream = process.stdin, screen: NodeJS.WritableStream = process.stdout): Promise<string> {
  return new Promise((resolve, reject) => {
    let quiet = false
    const out = new Writable({ write(chunk, _, done) { if (!quiet) screen.write(chunk as Buffer); done() } })
    const line = createInterface({ input, output: out, terminal: true, historySize: 0 })
    let answered = false
    line.on('close', () => { if (hidden) screen.write('\n'); if (!answered) reject(new Error('Stopped. Nothing was done.')) })
    line.question(question, (answer) => { answered = true; line.close(); resolve(answer) })
    quiet = hidden
  })
}

export const terminal: Terminal = {
  real: Boolean(process.stdin.isTTY && process.stdout.isTTY),
  say: (line) => console.log(line),
  ask: (q) => read(q, false),
  askHidden: (q) => read(q, true),
  wipe: () => { process.stdout.write('\x1b[2J\x1b[3J\x1b[H') },
}

/** Files with keys never lie where a backup, a commit or the web server could pick them up. The keys folder is left out of all three. */
export function safePlace(file: string): string {
  const full = path.resolve(file)
  const inside = (dir: string) => { const r = path.relative(dir, full); return r !== '' && !r.startsWith('..') && !path.isAbsolute(r) }
  const project = realpathSync(process.cwd())
  if (inside(project) && !inside(path.join(project, 'keys'))) throw new Error('Not inside the project folder: from there it could end up in a backup or on GitHub. Use a USB stick or another folder, or the "keys" folder.')
  if (existsSync(full)) throw new Error(`There is already a file at ${full}. Choose another name. Nothing was written.`)
  if (!existsSync(path.dirname(full))) throw new Error(`There is no folder ${path.dirname(full)}.`)
  return full
}

/** Makes a file that only this user may open, and fills it after that is certain. sealed: a password locks it already, so a disk without rights, like most USB sticks, will do. */
export function writeSecret(file: string, text: string, { sealed = false } = {}): string {
  const full = safePlace(file)
  // "wx" fails when the file is there, and 0600 is enough everywhere but on Windows.
  const fd = openSync(full, 'wx', 0o600)
  try {
    if (process.platform === 'win32' && !sealed) execFileSync('icacls', [full, '/inheritance:r', '/grant:r', `${userInfo().username}:F`], { stdio: 'ignore', windowsHide: true })
    writeSync(fd, text)
    closeSync(fd)
  } catch {
    try { closeSync(fd) } catch { /* it is closed */ }
    rmSync(full, { force: true })
    throw new Error(sealed ? `${full} could not be written.` : `${full} could not be locked to your user, so nothing was written. Most USB sticks cannot do that. Use a folder on this computer, or "export", which locks the file with a password.`)
  }
  return full
}
