// Loads .env.local. Nothing here may be imported by the program itself, because this knows every secret of the site.
import { writeFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { env, programKey } from '../src/lib/server/env'
import { siteIsLocal } from '../src/lib/server/http'

// The settings of the rooms program, made from those of the site. See docs/ROOMS.md.
//
//   npm run rooms:key              shows them, to copy to another server
//   npm run rooms:key -- --save    writes them into .env.rooms here, when the program runs on the computer of the site

try {
  const { values } = parseArgs({ options: { save: { type: 'boolean' } } })
  const { ROOMS_KEY, SESSION_SECRET, SITE_URL } = env()
  if (!ROOMS_KEY && !SESSION_SECRET && !siteIsLocal()) throw new Error('SESSION_SECRET is not set. The key of the rooms program is made from it, so set it first.')
  if (siteIsLocal()) console.log('SITE_URL of the site is this computer, so this only works for trying it out here. For real players set SITE_URL first.\n')
  const lines = [`ROOMS_KEY=${programKey()}`, `ROOMS_ORIGIN=${new URL(SITE_URL).origin}`, `ROOMS_PORT=${process.env.ROOMS_PORT?.trim() || 3400}`]
  if (values.save) {
    writeFileSync('.env.rooms', `# Made by npm run rooms:key -- --save. Only the rooms program reads it.\n${lines.join('\n')}\n`, { mode: 0o600 })
    console.log('The settings of the rooms program are in .env.rooms')
  } else {
    console.log(`Put these three lines into a file .env.rooms in the project folder on the server of the rooms program.\nWhoever has the key can sit in rooms. It opens no wallet and cannot write a result.\n\n${lines.join('\n')}`)
  }
} catch (e) {
  console.error(`\n${e instanceof Error ? e.message : String(e)}`)
  process.exitCode = 1
}
