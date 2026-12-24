// SHA-256 without waiting. The one of the browser answers later, and the last proof of a run has to leave the game
// together with its result: a phone may put the page to sleep right after it. 40 KB take less than a millisecond.

const K = /* @__PURE__ */ (() => {
  const out = new Uint32Array(64)
  // The first 32 bits behind the point of the cube roots of the first 64 primes. FIPS 180-4, 4.2.2.
  for (let n = 2, i = 0; i < 64; n++) { let prime = true; for (let d = 2; d * d <= n; d++) if (n % d === 0) { prime = false; break } if (prime) out[i++] = frac(Math.cbrt(n)) }
  return out
})()
function frac(v: number) { return ((v - Math.floor(v)) * 0x1_0000_0000) >>> 0 }
const START = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]

/** 64 signs from 0 to f. */
export function sha256(data: Uint8Array): string {
  const h = new Uint32Array(START), w = new Uint32Array(64), whole = data.length - (data.length % 64)
  const block = (b: Uint8Array, at: number) => {
    for (let i = 0; i < 16; i++, at += 4) w[i] = (b[at]! << 24) | (b[at + 1]! << 16) | (b[at + 2]! << 8) | b[at + 3]!
    for (let i = 16; i < 64; i++) {
      const x = w[i - 15]!, y = w[i - 2]!
      w[i] = (w[i - 16]! + w[i - 7]! + (((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3)) + (((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10))) | 0
    }
    let a = h[0]!, b2 = h[1]!, c = h[2]!, d = h[3]!, e = h[4]!, f = h[5]!, g = h[6]!, k = h[7]!
    for (let i = 0; i < 64; i++) {
      const s = (k + (((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7))) + ((e & f) ^ (~e & g)) + K[i]! + w[i]!) | 0
      const t = ((((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))) + ((a & b2) ^ (a & c) ^ (b2 & c))) | 0
      k = g; g = f; f = e; e = (d + s) | 0; d = c; c = b2; b2 = a; a = (s + t) | 0
    }
    h[0]! += a; h[1]! += b2; h[2]! += c; h[3]! += d; h[4]! += e; h[5]! += f; h[6]! += g; h[7]! += k
  }
  for (let at = 0; at < whole; at += 64) block(data, at)
  const left = data.length - whole, end = new Uint8Array(left < 56 ? 64 : 128), v = new DataView(end.buffer)
  end.set(data.subarray(whole)); end[left] = 0x80
  v.setUint32(end.length - 8, Math.floor(data.length / 0x2000_0000)); v.setUint32(end.length - 4, (data.length * 8) >>> 0)
  for (let at = 0; at < end.length; at += 64) block(end, at)
  return Array.from(h, (x) => x.toString(16).padStart(8, '0')).join('')
}
