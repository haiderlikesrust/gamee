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
    // With thousands of coins the first list takes seconds to work out, and nobody should have to wait for it.
    ;(await import('@/lib/server/explore')).warmUp()
    if (process.env.NODE_ENV === 'production') {
      const { keepFiles } = await import('@/lib/server/old-files')
      const { logError } = await import('@/lib/server/http')
      // Without them the site still runs. Only pages that were open during an update have to be loaded again.
      await keepFiles(process.env.NEXT_DIST_DIR || '.next').catch((e: unknown) => logError('old files', e))
      ;(await import('@/lib/server/ready')).closeGently()
    }
  }
}
