import { json } from '@/lib/server/http'
import { notReady } from '@/lib/server/ready'

export const dynamic = 'force-dynamic'

/**
 * {ready: true} once the database opens and the site can answer, 503 otherwise and from the moment it was asked to stop.
 * The server that runs us asks every few seconds and always from the same address, so there is no limit here.
 */
export function GET() {
  const why = notReady()
  return json(why ? { ready: false, why } : { ready: true }, { status: why ? 503 : 200 })
}
