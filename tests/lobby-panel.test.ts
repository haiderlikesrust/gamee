import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { ChatOver } from '../src/components/together/chat'
import type { Chat } from '../src/components/together/use-chat'
import { READY_LINES } from '../src/lib/chat-wire'

// The window of the chat, as it is drawn: what gives way when many lines are in it and little room is left.

const line = (n: number) => ({ n, seat: 1, who: 2, name: 'Red Zebra', to: 'all' as const, text: `<b>line ${n}</b>`, at: 0, mine: false })
const chat = { there: true, off: false, open: true, lines: Array.from({ length: 30 }, (_, i) => line(i + 1)), fresh: [], muted: [], problem: { text: 'Too fast. Wait a moment.', bad: true }, text: '', to: 'all', sides: true, key: 'Enter', panel: { current: null }, input: { current: null } } as unknown as Chat
const drawn = renderToStaticMarkup(createElement(ChatOver, { chat, playing: true, docked: false, side: false, hint: false }))

it('the ready lines are never squeezed, only the list of lines is', () => {
  // The tag that holds them is the last one before the first of them, apart from its own button.
  const before = drawn.slice(0, drawn.indexOf(`>${READY_LINES[0]}<`)), row = /<div class="([^"]*)">(?:<button[^>]*)$/.exec(before)?.[1]
  expect(row?.split(' ')).toContain('shrink-0'); expect(/<ol [^>]*class="([^"]*)"/.exec(drawn)?.[1]?.split(' ')).toEqual(expect.arrayContaining(['min-h-0', 'flex-1', 'overflow-y-auto']))
})
it('a line is words and never a part of the page', () => { expect(drawn).toContain('&lt;b&gt;line 7&lt;/b&gt;'); expect(drawn).not.toContain('<b>line') })
