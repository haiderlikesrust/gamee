import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

// Whether a worker is at work. Only one may be, and it renews its lease in the database every five seconds. A second one
// waits for that lease to end, so it is fine as long as somebody holds it. See worker/index.ts.
// Leaves with 0 or 1, and one line that "docker inspect" shows.

try {
  const db = new DatabaseSync(path.resolve(process.env.DATA_DIR || './data', 'ploot.db'), { readOnly: true })
  db.exec('PRAGMA busy_timeout = 2000')
  const lease = JSON.parse(db.prepare(`SELECT value FROM kv WHERE key = 'worker.lease'`).get()?.value ?? 'null')
  db.close()
  if (!lease) throw new Error('no worker is running')
  const late = Math.round((Date.now() - lease.until) / 1000)
  if (late > 0) throw new Error(`the worker has not been heard of for ${late + 20} seconds`)
  console.log('a worker is at work')
  process.exit(0)
} catch (e) {
  console.log(`not at work: ${e.message}`)
  process.exit(1)
}
