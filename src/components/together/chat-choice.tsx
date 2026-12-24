'use client'

import { Toggle } from '@/components/rules/fields'
import type { Settings } from '@/lib/types'

/** Whether people in a lobby of this game can write to each other. It is on, so there is nothing to answer. Only shown when the game is for more than one. */
export function ChatChoice({ value, onChange }: { value: Pick<Settings, 'chat'>; onChange: (next: Pick<Settings, 'chat'>) => void }) {
  const on = value.chat !== false
  return (
    <Toggle label="People can write to each other" checked={on} onChange={(is) => onChange({ chat: is ? undefined : false })}
      note={on ? 'In a lobby and during a match, to everybody or to their own side. No links and no addresses, and everybody can mute or report a line.' : 'There is no text chat in your game.'} />
  )
}
