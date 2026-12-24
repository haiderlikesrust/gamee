import { cpSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { listFiles } from './policy'

/** Puts the files that a stopped job had changed into the new folder. What the version below has changed too stays as it is there, and is named. */
export function carryOver(stopped: string, began: string, work: string): string[] {
  const read = (dir: string, file: string) => { const at = path.join(dir, file); return existsSync(at) ? readFileSync(at) : null }
  const same = (a: Buffer | null, b: Buffer | null) => (a === null || b === null ? a === b : a.equals(b))
  const left: string[] = []
  for (const { path: file } of listFiles(stopped)) {
    const was = read(began, file)
    if (same(was, read(stopped, file))) continue
    if (!same(was, read(work, file))) { left.push(file); continue }
    mkdirSync(path.dirname(path.join(work, file)), { recursive: true })
    cpSync(path.join(stopped, file), path.join(work, file))
  }
  return left
}
