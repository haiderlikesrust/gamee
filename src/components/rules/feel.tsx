'use client'

import { useState } from 'react'
import { endsItself } from '@/lib/base-limits'
import { RUN_MINUTES } from '@/lib/types'
import { useDesk } from './context'
import { AddButton, Example, Examples, Part } from './entry'
import { Dials, LookPicker, lookText } from './feel-parts'
import { Choice, countOf, TextField } from './fields'
import { CoinSigns } from './signs'

export function Feel() {
  const { book: { settings: s }, set, game, problem } = useDesk()
  const untouched = !game.dials.some((d) => s.dials[d.key] !== undefined)
  const look = lookText(game.without)
  const ideas = game.dials.length ? ideaDials(game.dials) : []
  return (
    <>
      <Part title="How it plays" text="Every slider starts where the game itself stands. The mark shows that place, so you always find the way back.">
        {game.dials.length ? (
          <>
            {untouched && ideas.length > 0 && (
              <div className="mb-8"><Examples title="Try one of these">{ideas.map((i) => <Example key={i.name} name={i.name} text={i.text} onTake={() => set({ dials: { ...s.dials, ...i.dials } })} />)}</Examples></div>
            )}
            <Dials dials={game.dials} values={s.dials} errors={(key) => problem(`dials.${key}`)} onChange={(dials) => set({ dials })} />
          </>
        ) : <p className="text-[17px] text-ink-2">The sliders depend on the game. {game.live ? 'This version has none.' : 'Write your prompt first, then they are here.'}</p>}
      </Part>

      <Part title="Light and weather" text={look?.none ? look.text : `How it looks when somebody starts. A rule can still change it during a run.${look ? ` ${look.text}` : ''}`}>
        {!look?.none && <LookPicker without={game.without} value={s.look} onChange={(next) => set({ look: next })} />}
      </Part>

      {!(endsItself(game.template) && !s.minutes) && <Part title="How long a run lasts" text="With a limit, everybody has the same time for a high score.">
        <Choice label="How long a run lasts" hideLabel value={s.minutes} onChange={(minutes) => set({ minutes })} options={RUN_MINUTES.map((m) => ({ id: m, name: m ? `${m} min` : 'No limit' }))} className="max-w-2xl" />
      </Part>}

      <CoinSigns />

      <Part title="News" text="One line from you, next to the game. For example what changed, or when the next event is.">
        <News />
      </Part>
    </>
  )
}

function News() {
  const { book: { settings: s }, set, problem, checked } = useDesk()
  const [writing, setWriting] = useState(false)
  if (!writing && !s.news) return <AddButton onClick={() => setWriting(true)}>Write a line</AddButton>
  return <div className="max-w-2xl"><TextField label="Your line" max={140} autoFocus={writing} value={s.news} onChange={(news) => set({ news })} error={problem('news')} checked={checked} hint={countOf(s.news, 140)} /></div>
}

/** Two honest one-tap changes, made from the dials this game has. */
function ideaDials(dials: { key: string; label: string; min: number; max: number; step: number; start: number }[]) {
  const pick = (re: RegExp) => dials.find((d) => re.test(d.key))
  const to = (d: (typeof dials)[number], part: number) => {
    const v = d.start + (part > 0 ? d.max - d.start : d.start - d.min) * part
    return Math.round((d.min + Math.round((v - d.min) / d.step) * d.step) * 1000) / 1000
  }
  const health = pick(/health/i)
  const pace = pick(/speed|pace/i)
  const pain = pick(/damage(?!.*player)|danger/i)
  const say = (d: (typeof dials)[number], v: number) => `${d.label} goes from ${d.start} to ${v}.`
  return [
    ...(health ? [{ name: 'Easier for new players', text: say(health, to(health, 0.4)), dials: { [health.key]: to(health, 0.4) } }] : []),
    ...(pace || pain ? [{ name: pace ? 'Faster' : 'Harder', text: say((pace ?? pain)!, to((pace ?? pain)!, 0.4)), dials: { [(pace ?? pain)!.key]: to((pace ?? pain)!, 0.4) } }] : []),
  ]
}
