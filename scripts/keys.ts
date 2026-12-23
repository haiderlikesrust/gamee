// Loads .env.local. Nothing in this command asks for the rest of the settings, because it has to work when they are broken.
import '../src/lib/server/env'
import { keysCommand } from './keys/command'
import { terminal } from './keys/terminal'

// The owner's way to every key of this site: npm run keys. See docs/EMERGENCY.md and scripts/keys/command.ts.

keysCommand(process.argv.slice(2), {
  t: terminal,
  chain: async () => {
    const { finder, treasuryNow } = await import('../src/lib/server/chain/find')
    return { finder: await finder(), treasuryNow }
  },
}).then(() => process.exit(0), (e: unknown) => {
  // The sentence only. A stack or an object could show more than it should.
  console.error(`\n${e instanceof Error ? e.message : 'Something went wrong. Nothing was done.'}`)
  process.exit(1)
})
