'use client'

import { useId, useState } from 'react'
import { cx } from '@/components/ui'
import { TIMES, WEATHERS, type DialView, type Settings, type Without } from '@/lib/types'
import { NumberInput, Slider, TextButton } from './fields'
import { Scene } from './scene'

// Dials and pictures of the light. The Feel chapter and the twist of an event both use them.

const round = (n: number) => Math.round(n * 1000) / 1000
const show = (n: number) => round(n).toLocaleString('en-US')

/** One number of the game. value: what the creator set. base: what counts without it. The mark on the track is where the game itself stands. */
function DialRow({ dial: d, value, base = d.start, error, onChange }: { dial: DialView; value: number | undefined; base?: number; error?: string; onChange: (v: number | undefined) => void }) {
  const id = useId()
  const v = value ?? base
  const turned = value !== undefined && value !== base
  const set = (n: number) => onChange(round(n) === base ? undefined : round(n))
  return (
    <div>
      <div className="flex items-baseline justify-between gap-4">
        <label htmlFor={id} className="font-semibold">{d.label}</label>
        <NumberInput aria-label={`${d.label}, exact number`} decimals value={v} aria-invalid={error ? true : undefined} onChange={(n) => onChange(Number.isFinite(n) ? round(n) : NaN)} onBlur={() => { if (!Number.isFinite(v)) onChange(undefined) }}
          className={cx('h-9 w-20 shrink-0 rounded-xl max-sm:h-11 bg-transparent px-2 text-right text-lg font-semibold outline-none transition hover:bg-sunken focus-visible:bg-sunken focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ink aria-invalid:outline-2 aria-invalid:outline-solid aria-invalid:outline-down dark:hover:bg-line dark:focus-visible:bg-line', !turned && 'text-ink-3')} />
      </div>
      <Slider id={id} value={v} min={d.min} max={d.max} step={d.step} start={base} onChange={set} aria-describedby={`${id}-note`} aria-valuetext={`${show(Number.isFinite(v) ? v : base)}${turned ? '' : ', as the game has it'}`} />
      <p id={`${id}-note`} className={cx('num flex min-h-6 flex-wrap items-baseline justify-between gap-x-4 text-[15px]', error ? 'text-down' : 'text-ink-2')}>
        {error ?? d.hint}
        {turned && <button type="button" onClick={() => onChange(undefined)} className="-my-2 min-h-10 font-semibold underline decoration-line decoration-2 underline-offset-4 hover:text-ink">Back to {show(base)}</button>}
      </p>
    </div>
  )
}

/** What a row of dials shows before somebody asks for all of them. */
const FIRST = 4

/** The dials of a game, the first few and those that were turned. */
export function Dials({ dials, values, base, errors, onChange }: { dials: DialView[]; values: Record<string, number>; /** What counts without a change here. */ base?: Record<string, number>; errors?: (key: string) => string | undefined; onChange: (next: Record<string, number>) => void }) {
  const [all, setAll] = useState(false)
  const turned = dials.filter((d) => values[d.key] !== undefined)
  const first = dials.slice(0, FIRST)
  const shown = all ? dials : [...first, ...turned.filter((d) => !first.includes(d))]
  const turn = (key: string, v: number | undefined) => { const { [key]: _old, ...rest } = values; onChange(v === undefined ? rest : { ...rest, [key]: v }) }
  return (
    <>
      <div className="grid gap-x-12 gap-y-6 lg:grid-cols-2">
        {shown.map((d) => <DialRow key={d.key} dial={d} value={values[d.key]} base={base?.[d.key]} error={errors?.(d.key)} onChange={(v) => turn(d.key, v)} />)}
      </div>
      <div className="mt-4 flex flex-wrap gap-x-6">
        {dials.length > shown.length && <TextButton onClick={() => setAll(true)}>Show all {dials.length} sliders</TextButton>}
        {turned.length > 1 && <TextButton onClick={() => onChange({})}>Put all back</TextButton>}
      </div>
    </>
  )
}

const TIME_NAMES = { dawn: 'Dawn', day: 'Day', dusk: 'Dusk', night: 'Night' } as const
const WEATHER_NAMES = { clear: 'Clear', fog: 'Fog', rain: 'Rain', snow: 'Snow', embers: 'Embers' } as const

/** What a game does not have is not there to pick. Whoever shows this says why, see lookText. */
export function LookPicker({ value, onChange, without }: { value: Settings['look']; onChange: (next: Settings['look']) => void; without: readonly Without[] }) {
  const pick = <K extends 'time' | 'weather'>(k: K, v: Settings['look'][K]) => { const { [k]: _old, ...rest } = value; onChange({ ...rest, ...(v && { [k]: v }) }) }
  return (
    <div className="space-y-6">
      {!without.includes('time') && <Pictures label="Light" value={value.time} onChange={(v) => pick('time', v)} options={TIMES.map((t) => ({ id: t, name: TIME_NAMES[t], picture: <Scene time={t} weather={value.weather} /> }))} />}
      {!without.includes('weather') && <Pictures label="Weather" value={value.weather} onChange={(v) => pick('weather', v)} options={WEATHERS.map((w) => ({ id: w, name: WEATHER_NAMES[w], picture: <Scene time={value.time} weather={w} /> }))} />}
    </div>
  )
}

/** Null when a game has both, a sentence when it has only one or none. */
export function lookText(without: readonly Without[]): { none: boolean; text: string } | null {
  const [time, weather] = [without.includes('time'), without.includes('weather')]
  if (time && weather) return { none: true, text: 'This game has its own light and no weather, so there is nothing to set here.' }
  return time || weather ? { none: false, text: time ? 'This game has its own light. Only the weather can change.' : 'This game has no weather. Only the light can change.' } : null
}

function Pictures<T extends string>({ label, value, options, onChange }: { label: string; value: T | undefined; options: { id: T; name: string; picture: React.ReactNode }[]; onChange: (v: T | undefined) => void }) {
  const name = useId()
  const tile = 'block w-full overflow-hidden rounded-[16px] ring-ink transition duration-200 ease-soft group-has-checked:ring-[3px] group-has-focus-visible:outline-[2.5px] group-has-focus-visible:outline-offset-4 group-hover:opacity-90'
  return (
    <fieldset className="min-w-0">
      <legend className="mb-2 text-sm font-semibold">{label}</legend>
      <div className="grid grid-cols-3 gap-x-2.5 gap-y-3 sm:grid-cols-6">
        {[{ id: undefined, name: 'Up to the game', picture: null }, ...options].map((o) => (
          <label key={o.name} className="group cursor-pointer text-center text-[15px] text-ink-2 has-checked:font-semibold has-checked:text-ink">
            <input type="radio" name={name} className="sr-only" checked={value === o.id} onChange={() => onChange(o.id)} />
            <span className={cx(tile, 'aspect-3/2 [&>svg]:block [&>svg]:size-full')}>
              {o.picture ?? <span className="grid size-full place-items-center bg-sunken text-ink-3 dark:bg-line/60"><svg viewBox="0 0 24 24" className="size-7! m-auto" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M8 7h8a5 5 0 0 1 5 5.5c-.3 2.7-1 4.5-2.7 4.5-1.5 0-2-1.5-3.3-1.5H9c-1.3 0-1.8 1.5-3.3 1.5C4 17 3.3 15.2 3 12.5A5 5 0 0 1 8 7zM8.5 9.8v3.4M6.8 11.5h3.4M15.5 10.5h.01M17.2 12.5h.01" /></svg></span>}
            </span>
            <span className="mt-1.5 block leading-tight">{o.name}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}
