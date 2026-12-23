/** Base units to plain decimal text (no commas, so it can go back into a text field). Rounds down. */
export function fromUnits(value: bigint, decimals: number, maxFrac = decimals): string {
  const digits = value.toString().padStart(decimals + 1, '0')
  const frac = digits.slice(-decimals).slice(0, maxFrac).replace(/0+$/, '')
  return digits.slice(0, -decimals) + (frac ? `.${frac}` : '')
}

/** Keeps a typed amount to digits and one dot. "1,000" is a thousand, "0,5" is a half. */
export function cleanAmount(raw: string, decimals: number): string {
  let s = raw.replace(/\s/g, '')
  s = /^[1-9]\d{0,2}(,\d{3})+(\.\d*)?$/.test(s) ? s.replace(/,/g, '') : s.replace(/,/g, '.')
  s = s.replace(/[^\d.]/g, '')
  const dot = s.indexOf('.')
  if (dot < 0) return s.slice(0, 16)
  return `${s.slice(0, dot).slice(0, 16)}.${s.slice(dot + 1).replace(/\./g, '').slice(0, decimals)}`
}

/** Time left as "2d 4h", "5h 12m", "12m" or "40s". */
export function span(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h ${m % 60}m`
  return `${Math.floor(h / 24)}d ${h % 24}h`
}

export const ordinal = (n: number) => {
  const t = n % 100
  if (t > 10 && t < 14) return `${n}th`
  return `${n}${['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`
}
