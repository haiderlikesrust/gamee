import { existsSync } from 'node:fs'
import { isAddress } from '../src/lib/server/chain/keys'
import { closeSaves, forgetWallet, savesFile } from '../src/lib/server/saves'

// Deletes everything that games have saved for one wallet, because its owner asked for it. The site can keep running.
//
//   npm run forget -- <wallet>
//
// Coins, items, scores and payments stay: they are the books. Older copies made by "npm run backup" and the worker still
// have what was saved, until they are deleted.

const [wallet] = process.argv.slice(2)
if (!wallet || !isAddress(wallet)) { console.error('Which wallet? Type: npm run forget -- <address of the wallet>'); process.exit(1) }
if (!existsSync(savesFile())) { console.log(`Nothing has been saved yet, there is no ${savesFile()}.`); process.exit(0) }
const n = forgetWallet(wallet)
closeSaves()
console.log(n ? `Deleted what ${n === 1 ? 'one game has' : `${n} games have`} saved for ${wallet}. A page that is open right now can save once more.` : `No game has saved anything for ${wallet}.`)
