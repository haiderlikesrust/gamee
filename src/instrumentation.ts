/** Next calls this once when the web server starts, before it answers anybody. The worker does not use it. */
export async function register() {
  // Next also builds this file for the edge runtime, where the server code cannot run.
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { env } = await import('@/lib/server/env')
    const { browserRpc } = await import('@/lib/server/chain')
    if (env().CHAIN_MODE !== 'demo' && browserRpc() === null) {
      console.warn(`[chain] ${env().RPC_URL ? 'RPC_URL contains a key, so it is kept from browsers.' : 'RPC_URL is not set.'} Wallets cannot connect until there is an address for browsers. Set BROWSER_RPC_URL to one that is safe to publish and restart.`)
    }
  }
}
