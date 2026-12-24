'use client'

import { useState } from 'react'
import { Choice, Stepper, TextButton } from '@/components/rules/fields'
import { readyFor, type Plays } from '@/lib/match'
import { KIND_NAMES, waysOf, type Together } from '@/lib/rooms'
import { Formats } from './formats'
import { cannotPlay, tilesFor, versusKinds, type Meets } from './words'

// Can people play it together? One question. Nothing is marked before somebody answers, and without an answer a game is
// for one player.

export const TOGETHER_QUESTION = 'Can people play it together?'
/** "Battle royale, duos, squads and more. You choose who plays with whom and what wins." */
const OWN_WORDS = (names: string[]) => `${names.slice(0, 3).map((n, i) => (i ? n.toLowerCase() : n)).join(', ')}${names.length > 3 ? ' and more' : ''}. You choose who plays with whom and what wins.`

const TILE = 'flex min-h-16 cursor-pointer items-center gap-3.5 rounded-[20px] bg-sunken px-5 py-3 outline-ink transition has-checked:outline-[2.5px] has-focus-visible:outline-[2.5px] has-focus-visible:outline-offset-4 dark:bg-line/50'

export function TogetherChoice({ plays, value, onChange: change, error }: { plays: Plays; value: Meets; onChange: (next: Meets) => void; error?: string }) {
  const [more, setMore] = useState(false), { rooms, match } = plays
  // Ways of their own take the place of the four answers. Pressing the tile alone changes nothing in the game.
  const [wanted, setWanted] = useState(false), shaped = !!value.match && value.together?.way !== 'alone', own = !!match && (shaped || wanted)
  const t = shaped ? undefined : value.together, onChange = (together: Together) => { setWanted(false); change({ together, match: undefined }) }
  const kinds = versusKinds(rooms)
  const versus = t?.way === 'versus' || t?.way === 'both'
  const gone = cannotPlay(value, plays)
  const { ways } = waysOf(t, rooms, 'works')
  const as = t?.as && kinds.includes(t.as) ? t.as : kinds[0]
  const limits = rooms.filter((r) => (r.way === 'team' ? t?.way !== 'versus' : versus && (r.as ?? 'race') === as))
  const [least, most] = [Math.max(2, ...limits.map((r) => (r.side ?? 1) * 2)), Math.max(2, ...limits.map((r) => r.most))]
  const pick = (way: Together['way']) => {
    if (way === 'alone') return onChange({ way })
    // The number stays with the creator when he only changes how people meet.
    onChange({ way, ...((way === 'versus' || way === 'both') && t?.as && kinds.includes(t.as) && { as: t.as }), ...(t?.most && { most: t.most }) })
  }
  return (
    <div>
      <div className="grid gap-2 min-[420px]:grid-cols-2">
        {tilesFor(rooms, t).map((o) => (
          <label key={o.id} className={TILE}>
            <input type="radio" name="together" value={o.id} checked={!own && !gone && t?.way === o.id} onChange={() => pick(o.id)} aria-invalid={error ? true : undefined} className="size-5 shrink-0 accent-ink" />
            <span className="min-w-0"><span className="block font-semibold">{o.name}</span><span className="num block text-[15px] leading-snug text-ink-2">{o.text}</span></span>
          </label>
        ))}
        {match && readyFor(match).length > 0 && (
          <label className={`${TILE} min-[420px]:col-span-2`}>
            <input type="radio" name="together" value="own" checked={own} onChange={() => setWanted(true)} aria-invalid={error ? true : undefined} className="size-5 shrink-0 accent-ink" />
            <span className="min-w-0"><span className="block font-semibold">Your own ways to play</span><span className="num block text-[15px] leading-snug text-ink-2">{OWN_WORDS(readyFor(match).map((f) => f.name))}</span></span>
          </label>
        )}
      </div>
      {error && <p className="mt-2 text-[15px] font-medium text-down">{error}</p>}
      {own && match && <Formats has={match} value={value} onChange={change} />}
      {!t && !own && <p className="mt-2.5 text-[15px] text-ink-3">Without an answer the game is for one player. You can change it at any time.</p>}
      {t && !own && !gone && ways.length > 0 && (
        <div className="animate-unfold mt-5 space-y-4">
          {versus && kinds.length > 1 && as && <Choice label="How do they play against each other?" value={as} options={kinds.map((k) => ({ id: k, name: KIND_NAMES[k] }))} onChange={(k) => onChange({ ...t, as: k })} />}
          <p className="num max-w-[64ch] text-pretty text-[15px] leading-relaxed text-ink-2">
            {most === 2 ? 'Two people in one match.' : `Up to ${Math.max(...ways.map((w) => w.most))} people in one match.`}{ways.some((w) => w.bots) && ' The computer plays the empty places.'} Everybody can still play alone.
            {most > least && !more && !t.most && <> <TextButton className="ml-0! mr-0! inline! min-h-0! px-0!" onClick={() => setMore(true)}>Change how many</TextButton></>}
          </p>
          {most > least && (more || !!t.most) && (
            <div className="max-w-[260px]">
              <p className="mb-1.5 text-sm font-semibold">Most people in one match</p>
              <Stepper label="Most people in one match" value={Math.min(t.most ?? most, most)} min={least} max={most} onChange={(n) => { const { most: _old, ...rest } = t; onChange(n === most ? rest : { ...rest, most: n }) }} className="w-full" />
            </div>
          )}
        </div>
      )}
    </div>
  )
}
