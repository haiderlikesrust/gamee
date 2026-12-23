// Round numbers for the small bar charts of the stats page. The chart of a coin has its own in components/chart/scale.ts.

/** Two to four round numbers inside the range. */
export function ticks(lo: number, hi: number): number[] {
  const raw = (hi - lo) / 3
  if (!(raw > 0)) return []
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw
  const out: number[] = []
  for (let i = Math.ceil(lo / step); i * step <= hi; i++) out.push(i * step)
  return out
}
