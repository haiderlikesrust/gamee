import { randomBytes } from 'node:crypto'
import { existsSync, linkSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { dataPath, env } from './env'
import { siteIsLocal } from './http'

const made = new Map<string, string>()

/**
 * What cookies and visitor marks are signed with. With real money it has to be in SESSION_SECRET, or env() does not start.
 * With play money the key in the source code will do on your own machine. On a public address anybody could sign in as
 * anybody with it, so there the site makes its own key once and keeps it in the data folder.
 */
export function sessionSecret(): string {
  const { SESSION_SECRET } = env()
  if (SESSION_SECRET) return SESSION_SECRET
  if (siteIsLocal()) return 'ploot-demo-mode-only-not-a-secret'
  const file = dataPath('session.key')
  let key = made.get(file)
  if (!key) made.set(file, key = ownKey(file))
  return key
}

/** Two servers can start at the same moment. The first one's key counts, and nobody ever reads half of one. */
function ownKey(file: string): string {
  if (!existsSync(/* turbopackIgnore: true */ file)) {
    mkdirSync(/* turbopackIgnore: true */ path.dirname(file), { recursive: true })
    const part = `${file}.${randomBytes(4).toString('hex')}.part`
    writeFileSync(/* turbopackIgnore: true */ part, randomBytes(32).toString('hex'), { mode: 0o600 })
    try { linkSync(part, file) } catch (e) { if (!existsSync(/* turbopackIgnore: true */ file)) throw e } finally { rmSync(part, { force: true }) }
  }
  const key = readFileSync(/* turbopackIgnore: true */ file, 'utf8').trim()
  if (!/^[0-9a-f]{64}$/.test(key)) throw new Error('session.key in the data folder is damaged. Delete it and start again. Everybody has to sign in again then.')
  return key
}
