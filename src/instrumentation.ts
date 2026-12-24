/** Next calls this once when the web server starts, before it answers anybody. The worker does not use it. */
export async function register() {
  // Next also builds this file for the edge runtime, where the server code cannot run.
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { env } = await import('@/lib/server/env')
    const { browserRpc } = await import('@/lib/server/chain')
    const { platformWarning } = await import('@/lib/server/platform')
    if (env().CHAIN_MODE !== 'demo' && browserRpc() === null) {
      console.warn(`[chain] ${env().RPC_URL ? 'RPC_URL contains a key, so it is kept from browsers.' : 'RPC_URL is not set.'} Wallets cannot connect until there is an address for browsers. Set BROWSER_RPC_URL to one that is safe to publish and restart.`)
    }
    const platform = platformWarning()
    if (platform) console.warn(platform)
    if (env().ROOMS_URL && env().ROOMS_KEY_FILE) {
      const { programKey } = await import('@/lib/server/env'), { keepKey } = await import('../rooms/key')
      // Without it everybody can still play alone.
      try { keepKey(env().ROOMS_KEY_FILE!, programKey()) } catch (e) { console.error('[rooms] could not write ROOMS_KEY_FILE, so the rooms program may not start', e) }
    }
    // Whoever plays while a new version of the site starts loses nothing by it, see fair/proofs.ts. Runs are only taken by the main
    // program, so a reader beside it must not say that somebody is there.
    const { BEAT, stillHere } = await import('@/lib/server/fair/proofs'), { fairOn } = await import('@/lib/server/fair/seeds')
    if (fairOn() && process.env.WEB_BEHIND !== 'reader') { const beat = () => { try { stillHere() } catch (e) { console.error('[fair] could not write down that the site is there', e) } }; beat(); setInterval(beat, BEAT).unref() }
    // With thousands of coins the first list takes seconds to work out, and nobody should have to wait for it.
    ;(await import('@/lib/server/explore')).warmUp()
    if (process.env.NODE_ENV === 'production') {
      const { keepFiles } = await import('@/lib/server/old-files')
      const { logError } = await import('@/lib/server/http')
      // Without them the site still runs. Only pages that were open during an update have to be loaded again.
      // The main program does it for the readers beside it.
      if (process.env.WEB_BEHIND !== 'reader') await keepFiles(process.env.NEXT_DIST_DIR || '.next').catch((e: unknown) => logError('old files', e))
      // Behind the front (web/) nobody but the front asks, and that one stops asking first.
      ;(await import('@/lib/server/ready')).closeGently(process.env.WEB_BEHIND ? { serving: 200, proxyKeeps: 5000 } : {})
    }
  }
}
