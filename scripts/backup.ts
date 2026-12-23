import path from 'node:path'
import { parseArgs } from 'node:util'
import { backupPlaces } from '../src/lib/server/backup-state'
import { makeCopy, mirrorCopy } from '../src/lib/server/backups'

// Copies the database, every game version and all pictures while the site keeps running. The worker does the same by
// itself every hour and every day, see src/lib/server/backups.ts. A copy that is made here is never deleted again.
// Keys are left out on purpose: they belong somewhere else, offline.
//
//   npm run backup                     into BACKUP_DIR, or ./backups, and into BACKUP_MIRROR if there is one
//   npm run backup -- --to D:/coinop   into another folder

const { values } = parseArgs({ options: { to: { type: 'string' } } })
const places = backupPlaces()
const copy = await makeCopy(path.resolve(values.to ?? places?.dir ?? './backups'), 'hand')
const { games } = copy.paper.db!
console.log(`Backed up ${games} ${games === 1 ? 'game' : 'games'} to ${copy.dir}\nNot included: .env.local and the keys folder. Keep those offline, see README.md.`)
if (!values.to && places?.mirror) {
  await mirrorCopy(copy, places.mirror)
  console.log(`The same copy is in ${places.mirror}`)
}
process.exit(0)
