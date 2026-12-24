import { isIPv6 } from 'node:net'

/**
 * Who asks, out of x-forwarded-for: the address that the nearest proxy saw. Earlier entries are whatever the client typed.
 * The front of the site and the site itself both count people by this, so it has to be the same for both.
 */
export function addressIn(forwarded: string): string {
  const ip = forwarded.split(',').at(-1)?.trim().replace(/^::ffff:/i, '') ?? ''
  if (!isIPv6(ip)) return ip.slice(0, 45) || 'unknown'
  // One home connection owns a whole /64, so count it as one address.
  const [head = '', tail] = ip.split('::')
  const left = head ? head.split(':') : []
  const right = tail ? tail.split(':') : []
  const full = tail === undefined ? left : [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right]
  return `${full.slice(0, 4).join(':')}::/64`
}
