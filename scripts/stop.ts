import { go, NEVER_STOPS, STOP_INFO, STOPS, stop, stopFolder, stopStates, type StopId } from '../src/lib/server/stops'

// The owner's hand on the brake. Works while the site is down or the database is broken: it only makes and deletes
// small files. It takes hold with the next thing the site or the worker wants to do, without a restart.
//
//   npm run stop -- all                 payouts, launches, building, card packs and matches
//   npm run stop -- payouts launches    only these
//   npm run stop -- status              what is stopped right now
//   npm run go -- all                   on again, also for single words

const [action, ...words] = process.argv.slice(2).map((w) => w.toLowerCase())
const usage = `Say what: ${STOPS.join(', ')} or all. For example: npm run ${action === 'go' ? 'go' : 'stop'} -- payouts`

function status() {
  for (const { id, since } of stopStates()) {
    const { name, stops, goesOn } = STOP_INFO[id]
    console.log(`\n${name.toUpperCase()}: ${since === null ? 'running' : `STOPPED since ${new Date(since).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}`}`)
    if (since !== null) console.log(`  ${stops}\n  ${goesOn}\n  On again with: npm run go -- ${id}`)
  }
  // Play money moves without that setting.
  if ((process.env.CHAIN_MODE?.trim() || 'demo') !== 'demo' && process.env.PAYOUTS_ENABLED?.trim().toLowerCase() !== 'true') console.log('\nPAYOUTS_ENABLED is not true in .env.local, so no treasury pays anything, whatever the switch says.')
  console.log(`\n${NEVER_STOPS}`)
}

function main(): void {
  if (action !== 'stop' && action !== 'go') throw new Error('Use npm run stop or npm run go.')
  if (words.includes('status') || (action === 'stop' && !words.length)) return void (status(), words.length || console.log(`\n${usage}`))
  const wanted = words.includes('all') ? [...STOPS] : words
  const wrong = wanted.filter((w) => !(STOPS as readonly string[]).includes(w))
  if (wrong.length || !wanted.length) throw new Error(wrong.length ? `"${wrong[0]}" is not one of the switches. Nothing was changed. ${usage}` : usage)
  for (const id of wanted as StopId[]) {
    if (action === 'stop') stop(id, 'the command on this computer')
    else go(id)
  }
  status()
  console.log(`\nThe switches are files in ${stopFolder()}`)
}

try {
  main()
} catch (e) {
  console.error(`\n${e instanceof Error ? e.message : String(e)}`)
  process.exit(1)
}
