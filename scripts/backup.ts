import { cpSync, existsSync, mkdirSync, renameSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync, backup } from 'node:sqlite'
import { parseArgs } from 'node:util'
import { dataPath } from '../src/lib/server/env'

// Copies the database, every game version and all logos while the site keeps running.
// Keys are left out on purpose: they belong somewhere else, offline.
//
//   npm run backup                     into ./backups/<date and time>
//   npm run backup -- --to D:/coinop   into another folder

const { values } = parseArgs({ options: { to: { type: 'string', default: './backups' } } })
const file = dataPath('coinop.db')
if (!existsSync(file)) throw new Error(`There is no database at ${file} yet, so there is nothing to back up.`)

const target = path.resolve(values.to, new Date().toISOString().slice(0, 19).replace('T', '_').replaceAll(':', '-'))
// Only a finished backup gets its real name, so half a copy is never mistaken for one.
const partial = `${target}.partial`
mkdirSync(partial, { recursive: true })

const db = new DatabaseSync(file, { readOnly: true })
await backup(db, path.join(partial, 'coinop.db'))
db.close()
const copy = new DatabaseSync(path.join(partial, 'coinop.db'))
// One plain file, without the two helper files a running site keeps beside it.
copy.exec('PRAGMA journal_mode = DELETE')
const { integrity_check: state } = copy.prepare('PRAGMA integrity_check').get() as { integrity_check: string }
const { n } = copy.prepare('SELECT COUNT(*) AS n FROM games').get() as { n: number }
copy.close()
if (state !== 'ok') throw new Error(`The copy is damaged: ${state}`)

for (const folder of ['games', 'uploads']) if (existsSync(dataPath(folder))) cpSync(dataPath(folder), path.join(partial, folder), { recursive: true })
renameSync(partial, target)
console.log(`Backed up ${n} games to ${target}\nNot included: .env.local and the keys folder. Keep those offline, see README.md.`)
