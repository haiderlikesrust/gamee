import * as THREE from 'three'
import type { Hud } from './hud'
import type { Person, RoomInfo, TogetherMenu, RoomWay } from '../../src/lib/rooms'
import { SIDE_COLORS } from '../../src/lib/match'
import { SEAT_COLORS, WAY_NAMES } from '../../src/lib/rooms'
import type { Player } from './players'
import type { Room, SeatX } from './room'
import type { Table } from './table'

// What a player sees of a room: who is here, the names in the countdown, a mark over every head, whose turn it is, the
// ring, who has beaten whom, and the places at the end. Every line about coins is drawn by the Ploot page over the game,
// never here: a game does not know what a match is worth. Names come from others, so they only ever become text.

const CSS = `.cg-room{position:absolute;inset:0;pointer-events:none;z-index:28}.cg-room .cg-card{pointer-events:auto;display:grid;gap:16px;width:min(420px,100%);padding:26px}
.cg-room>.mid{position:absolute;inset:0;display:none;align-items:center;justify-content:center;padding:max(20px,env(safe-area-inset-top)) 20px max(20px,env(safe-area-inset-bottom))}.cg-room>.mid.on{display:flex}.cg-room>.mid.dim{background:rgba(16,19,27,.38)}
.cg-room h2{font-size:27px}.cg-folk{display:grid;gap:7px;margin:0;padding:0;list-style:none}.cg-folk.many{max-height:min(420px,48vh);overflow:auto;padding:2px}.cg-folk li{display:flex;align-items:center;gap:11px;min-height:40px;padding:5px 13px;border-radius:14px;background:var(--sunk);font-weight:600}.cg-folk li.me{outline:2px solid var(--ink)}
.cg-folk i{flex:none;width:15px;height:15px;border-radius:50%;background:var(--c)}.cg-folk span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.cg-folk b{font-variant-numeric:tabular-nums;min-width:22px}.cg-room:has(>.on){z-index:55}.cg-room:has(>.on) .cg-fell{visibility:hidden}.cg-folk small{color:var(--ink2);font-size:14px;font-weight:600}.cg-folk span em{display:block;font-style:normal;font-weight:500;font-size:14px;line-height:1.3;color:var(--ink2);white-space:normal}.cg-folk li:has(em){padding:8px 13px}.cg-folk.end b{min-width:14px;text-align:center}.cg-folk.end small{flex:none;font-variant-numeric:tabular-nums}
.cg-say{position:absolute;left:50%;top:max(58px,calc(env(safe-area-inset-top) + 58px));transform:translateX(-50%);display:grid;gap:7px;justify-items:center;text-align:center}.cg-say div{background:var(--chip);border-radius:16px;padding:8px 16px;font-weight:650;font-size:15px;max-width:86vw}.cg-say div.bad{background:var(--bad);color:var(--inv)}.cg-say div[hidden]{display:none}
.cg-fell{position:absolute;right:max(16px,env(safe-area-inset-right));top:34%;display:grid;gap:5px;justify-items:end}.cg-fell div{background:var(--chip);border-radius:12px;padding:5px 11px;font-size:14px;font-weight:600}.cg-fell em{font-style:normal;color:var(--ink2);font-weight:500}
/* Eight places and the buttons under them have to be seen at once: a game on its coin page is 540 high, a phone 360. */
@media (max-height:660px){.cg-room>.mid{padding-top:max(8px,env(safe-area-inset-top));padding-bottom:max(8px,env(safe-area-inset-bottom))}.cg-room .cg-card{padding:14px 18px;gap:9px;grid-template-columns:minmax(0,1fr);max-height:100%;overflow:auto}.cg-room h2{font-size:23px}.cg-folk{gap:5px 8px}.cg-folk li{min-height:32px;padding:3px 12px}.cg .cg-room .cg-card button{min-height:46px}}
@media (max-height:660px) and (min-width:560px){.cg-room .cg-card{width:min(560px,100%)}.cg-folk{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}}`

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e }
const time = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
const listed = (l: readonly string[]) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` : l[0] ?? '')
const short = (l: readonly string[]) => (l.length > 3 ? [...l.slice(0, 2), `${l.length - 2} more`] : l)
/** Rounds won so far, the own side first. */
const ROUND = (room: Room) => {
  const of = room.format?.rounds.of ?? 1
  if (of < 2) return ''
  const wins = (side: number) => room.won.filter((w) => w === side).length, best = room.sides.filter((s) => s !== room.me.side).sort((a, b) => wins(b) - wins(a))[0]
  return `Round ${room.round + 1} of ${of}${room.won.length && best !== undefined ? `, ${wins(room.me.side)} to ${wins(best)}` : ''}`
}
/** Where the match stands: who is left, or what the sides have reached. */
const STAND = (room: Room): string | null => {
  const f = room.format!, g = f.goal, me = room.me.side, sided = f.sides.as !== 'each', of = (side: number) => room.seats.filter((s) => s.side === side && !s.out && !s.gone).length
  if (room.as === 'last') {
    const others = room.standing.filter((s) => s !== me), round = ROUND(room)
    const now = !sided ? LEFT(room) : others.length === 1 ? `${of(me)} against ${of(others[0]!)} left` : `${others.length + (of(me) ? 1 : 0)} sides left${of(me) ? `, ${of(me)} of yours` : ''}`
    return round ? `${round}. ${now}` : now
  }
  if (room.as !== 'fight' || room.ownBoard) return null
  const best = room.sides.filter((s) => s !== me).sort((a, b) => room.tally(b) - room.tally(a))[0]
  return `${room.sideName(me)} ${room.tally(me)}${best === undefined ? '' : `, ${room.sideName(best)} ${room.tally(best)}`}${g.is === 'first' ? `. First to ${g.to}` : ''}`
}
/** Computers are never counted as people, and nobody has to guess who is one. */
const LEFT = (room: Room) => { const c = room.machines, some = `${c} ${c === 1 ? 'computer' : 'computers'}`; return room.solo ? `${some} left` : c ? `${room.left} left and ${some}` : `${room.left} left` }
const LOOK = new THREE.Vector3()
const STATE: Partial<Record<Person['state'], string>> = { loading: 'Loading', here: 'Ready', watching: 'Next match', away: 'Away' }

export class RoomUi {
  private root = el('div', 'cg-room'); private card = el('div', 'mid'); private say = el('div', 'cg-say'); private fell = el('div', 'cg-fell')
  private lines: Record<'left' | 'turn' | 'ring' | 'near' | 'wait' | 'with', HTMLElement>; private with: string | null = null
  private mode: 'none' | 'wait' | 'result' | 'menu' = 'none'; private shown = ''; private at = 0; private info: RoomInfo | null = null; private when = 0
  constructor(parent: HTMLElement, private act: { start(): void; leave(): void; menu(open: boolean): void }, private hud: Hud) {
    const style = el('style'); style.textContent = CSS
    const line = () => { const d = el('div'); d.hidden = true; this.say.appendChild(d); return d }
    this.lines = { left: line(), turn: line(), ring: line(), near: line(), wait: line(), with: line() }
    this.root.append(style, this.say, this.fell, this.card); parent.appendChild(this.root)
  }
  private line(k: keyof RoomUi['lines'], text: string | null, bad = false) { const e = this.lines[k], key = text ?? ''; if (e.textContent !== key) e.textContent = key; e.hidden = text === null; e.className = bad ? 'bad' : '' }
  private button(text: string, cls: string, fn: () => void) { const b = el('button', cls, text); b.type = 'button'; b.addEventListener('click', fn); return b }
  private person(name: string, color: string, me: boolean, right: string, place = '') { const li = el('li', me ? 'me' : ''), dot = el('i'); dot.style.setProperty('--c', color); if (place) li.append(el('b', '', place)); li.append(dot, el('span', '', me ? `${name} (you)` : name)); if (right) li.append(el('small', '', right)); return li }
  private put(mode: RoomUi['mode'], key: string, ...inside: HTMLElement[]) {
    if (this.shown === key) return
    this.shown = key; this.mode = mode; this.card.textContent = ''
    this.card.className = mode === 'none' ? 'mid' : `mid on${mode === 'wait' ? '' : ' dim'}`
    if (mode === 'none') return
    const c = el('div', 'cg-card'); c.append(...inside); this.card.append(c)
  }
  hide() { this.put('none', '') }

  /** Nothing about a match on the screen. */
  quiet() { for (const k of Object.keys(this.lines) as (keyof RoomUi['lines'])[]) this.line(k, null); this.fell.textContent = '' }

  /** Who is here, before a match and while one runs without this player. */
  room(info: RoomInfo, playing: boolean) {
    this.info = info; this.when = performance.now() + (info.left ?? 0)
    if (playing || this.mode === 'result' && info.phase === 'result') { if (this.mode === 'result') this.next(); return }
    if (this.mode === 'menu') return
    const list = el('ul', 'cg-folk')
    for (const p of info.people) list.append(this.person(p.name, (p.side === undefined ? SEAT_COLORS[p.seat % SEAT_COLORS.length]! : SIDE_COLORS[p.side % SIDE_COLORS.length]!).hex, p.seat === info.seat, info.phase === 'match' && (p.state === 'playing' || p.state === 'out') ? 'Playing' : STATE[p.state] ?? ''))
    // starts: a public lobby that somebody has opened. It waits for others, and whoever has pressed Start has nothing more to press.
    const { starts } = info, said = starts?.includes(info.seat) ?? false, waits = info.phase === 'waiting' && (info.left === null || starts !== undefined), alone = info.people.length < 2, here = info.people.filter((p) => p.state === 'here').length
    const row = el('div', 'cg-row')
    if (waits && !said && !(alone && (info.as === 'last' || (info.as === 'turns' && !info.bots)))) row.append(this.button(alone ? 'Start alone' : 'Start', 'go', () => this.act.start()))
    row.append(this.button('Leave', '', () => this.act.leave()))
    const head = info.phase === 'match' ? 'A match is running' : info.phase === 'countdown' ? 'Get ready' : 'Who is here'
    const text = el('p', '', info.phase === 'match' ? 'You are in the next one.' : waits ? (alone ? 'Waiting for others to come.' : here < info.people.length ? 'Somebody is still loading.' : said ? 'You are ready. It starts in a moment.' : 'Everybody is ready.') : '')
    text.dataset.wait = info.left === null || info.phase === 'match' ? '' : '1'
    this.put('wait', `w${info.phase}${waits}${said}${info.left === null}${info.people.map((p) => p.seat + p.name + p.state).join()}`, el('h2', '', head), text, list, row)
  }
  go(info: RoomInfo | null) { this.fell.textContent = ''; this.hide(); this.info = info }
  /** The match is on. In the countdown everybody reads whom he plays with. */
  begins(room: Room) {
    this.hide(); this.with = null
    if (room.quiet) return
    if (room.format && room.format.sides.as !== 'each') {
      const mates = room.seats.filter((s) => !s.me && s.side === room.me.side).map((s) => (s.bot ? 'a computer' : s.name)), people = mates.filter((n) => n !== 'a computer'), machines = mates.length - people.length
      const own = short([...people, ...(machines ? [machines === 1 ? 'a computer' : `${machines} computers`] : [])]), others = room.sides.filter((s) => s !== room.me.side), role = room.me.role
      this.with = [ROUND(room), role ? `You are the ${role}` : '', `${own.length ? `With ${listed(own)}, against` : 'Against'} ${others.length > 3 ? `${others.length} other sides` : listed(others.map((s) => room.sideName(s)))}`].filter(Boolean).join('. ')
      return
    }
    const names = room.seats.filter((s) => !s.me && s.there).map((s) => s.name), machines = room.fights ? room.seats.filter((s) => s.bot).length : 0
    const who = names.length > 3 ? [...names.slice(0, 3), `${names.length - 3} more`] : names
    if (machines) who.push(machines === 1 ? 'a computer' : `${machines} computers`)
    if (who.length) this.with = `${room.fights ? 'Against' : 'With'} ${who.length > 1 ? `${who.slice(0, -1).join(', ')} and ${who.at(-1)}` : who[0]}`
  }
  beaten(room: Room, who: SeatX, by: SeatX | null, waits = false) {
    if (room.quiet) return
    if (waits) { this.fallen(...(by ? [by.me ? 'You' : by.name, ' brought down ', who.me ? 'you' : who.name] : [who.me ? 'You' : who.name, who.me ? ' are down' : ' is down', ''])); return }
    const d = el('div'), a = by ? (by.me ? 'You' : by.name) : null
    if (a) d.append(el('span', '', a), el('em', '', room.way === 'team' ? '' : ' beat '), el('span', '', who.me ? 'you' : who.name)); else d.append(el('span', '', who.me ? 'You' : who.name), el('em', '', room.way === 'team' ? (who.me ? ' are down' : ' is down') : room.as === 'fight' ? ' fell' : who.me ? ' are out' : ' is out'))
    if (room.way === 'team' && a) { d.textContent = ''; d.append(el('span', '', who.me ? 'You' : who.name), el('em', '', who.me ? ' are down' : ' is down')) }
    this.news(d)
  }
  private fallen(a = '', does = '', b = '') { const d = el('div'); d.append(el('span', '', a), el('em', '', does), el('span', '', b)); this.news(d) }
  private news(d: HTMLElement) { while (this.fell.children.length > 3) this.fell.firstChild!.remove(); this.fell.append(d); setTimeout(() => d.remove(), 5000) }
  home(room: Room, who: SeatX, seconds: number) { if (!room.quiet && !who.me && seconds >= 0) this.hud.toast(`${who.name} has finished`, { seconds: 3 }) }
  /** On a phone it is enough to stand there and not to hit. */
  near(s: SeatX | null, touch = false) { this.line('near', s ? `Stay with ${s.name}${touch ? '' : ' and hold E'} to help` : null) }

  /** Once an update, while the match runs. */
  step(room: Room) {
    const { hud } = this
    for (const s of room.seats) {
      const p = s.player, mate = room.way === 'team' || (room.format !== null && s.side === room.me.side)
      // Who is watched stands in the line above. unnamed: a computer that steers a whole team stands nowhere himself.
      if (s.me || !p || s.gone || (p as { unnamed?: boolean }).unnamed || s === room.watched || (s.out && room.fights && (room.as === 'last' || room.format)) || (p.dead && room.fights && !(mate && room.mends && s.down >= 0))) continue
      // A friend behind the back is shown only when he needs help or is far away, or the edge of the picture is full of names.
      const lost = mate && (s.down >= 0 || p.position.distanceToSquared(room.ctx.camera.position) > 200)
      const o = (p as { model?: { object: { position: { x: number; y: number; z: number } } } }).model?.object.position ?? p.position, foe = room.fights && s.side !== room.me.side
      // Against each other nobody is shown through a wall.
      if (foe && (!room.ctx.player || (p.safe > 0 && !p.grounded) || (room.look.quietNames && !this.aimed(room, p)) || !room.ctx.physics.sees(room.ctx.camera.position, p.eye))) continue
      if (room.covered(o)) continue
      hud.marker(`seat${s.n}`, { x: o.x, y: o.y + p.height + 0.55, z: o.z }, { label: s.down >= 0 && room.mends ? `${s.name} needs help` : s.name, color: s.color, edge: lost, bar: mate && !(p.maxHealth <= 1) ? p.health / p.maxHealth : undefined })
    }
    const z = room.zone
    this.line('left', room.tellsScore ? null : room.format ? STAND(room) : room.as === 'last' ? LEFT(room) : null)
    if (z) { const at = room.ctx.time.now * 1000, end = this.closes(room, at); this.line('ring', room.outside ? 'Go back into the ring' : z.closing ? 'The ring is closing' : end !== null ? `The ring closes in ${time(end)}` : null, room.outside) } else this.line('ring', null)
    const t = room.whose
    this.line('turn', t && room.turnLine ? `${t.seat.me ? 'Your turn' : `${t.seat.name}'s turn`}${t.left === null ? '' : ` ${Math.ceil(t.left)}`}` : null)
    this.line('wait', room.watched ? `You watch ${room.watched.name}` : room.returns > 0 ? `Back in ${Math.ceil(room.returns)}` : room.me.down >= 0 && room.mends && !room.me.out ? 'You are down. A friend can help you up' : null)
  }
  /** The player looks at him, or stands next to him. A name over every head would show people whom nobody has noticed yet. */
  private aimed(room: Room, p: Player) {
    const cam = room.ctx.camera, l = cam.position.distanceTo(p.eye)
    if (l < 5) return true
    cam.getWorldDirection(LOOK)
    const dx = p.position.x - cam.position.x, dy = p.position.y + p.height * 0.6 - cam.position.y, dz = p.position.z - cam.position.z
    return (dx * LOOK.x + dy * LOOK.y + dz * LOOK.z) / (Math.hypot(dx, dy, dz) || 1) > Math.cos(Math.max(0.028, 1.1 / l))
  }
  private closes(room: Room, at: number) { for (let s = 1; s < 90; s++) if (room.zoneIn(at + s * 1000)?.closing) return s; return null }
  /** Once a picture. */
  frame(room: Room) {
    if (!room.playing && !room.sham) for (const k of Object.keys(this.lines) as (keyof RoomUi['lines'])[]) this.line(k, null)
    else { const soon = room.clock() < 0; if (soon) this.line('wait', `It begins in ${Math.ceil(-room.clock())}`); this.line('with', soon ? this.with : null) }
    const now = performance.now()
    if (now - this.at < 200) return
    this.at = now
    // Below whatever the game itself shows there, like the name of a wave, the health of a boss or, on a phone, the bars.
    const own = this.say.getBoundingClientRect(), over = own.width ? [...(this.root.parentElement?.querySelectorAll('.cg-hud .cg-panel, .cg-stats>*, .cg-tc>*') ?? [])].map((e) => e.getBoundingClientRect()).filter((b) => b.width > 0 && b.top < innerHeight * 0.3 && b.left < own.right + 6 && b.right > own.left - 6) : []
    const above = Math.max(0, ...over.map((b) => b.bottom)), top = above > 40 ? `${Math.round(above + 8)}px` : ''
    if (own.width && this.say.style.top !== top) this.say.style.top = top
    const left = this.info?.left === null || !this.info ? null : Math.max(0, Math.ceil((this.when - now) / 1000)), e = this.card.querySelector<HTMLElement>('[data-wait="1"]')
    if (e && this.info) e.textContent = left === null ? '' : this.info.phase === 'countdown' ? `It begins in ${left}` : `It begins in ${left}, or when everybody ${this.info.starts ? 'has pressed Start' : 'is ready'}`
    if (this.mode === 'result') this.next()
  }
  private next() {
    const e = this.card.querySelector<HTMLElement>('[data-next]'), i = this.info
    if (!e || !i) return
    const left = i.left === null ? null : Math.max(0, Math.ceil((this.when - performance.now()) / 1000))
    e.textContent = i.phase === 'countdown' || (i.phase === 'result' && left !== null) ? `Next match in ${left ?? 0}` : i.people.length < 2 ? 'The others have left.' : ''
    const go = this.card.querySelector<HTMLElement>('.go'); if (go) go.hidden = left !== null || i.phase === 'countdown' || (i.people.length < 2 && i.as === 'last')
  }
  /** Everybody's place, and what counted for it. */
  result(title: string, own: string, { rows, above }: Table, facts: [string, string][], info: RoomInfo | null) {
    this.info = info ?? this.info
    const list = el('ul', `cg-folk end${rows.length > 8 ? ' many' : ''}`), bots = rows.filter((r) => r.bot).length
    for (const r of rows) {
      const li = this.person(r.name, r.color, r.me && !r.who, r.got, r.place ? String(r.place) : '-')
      if (r.me) li.className = 'me'
      if (r.who) li.querySelector('span')!.append(el('em', '', r.who))
      list.append(li)
    }
    const note = bots ? [el('p', '', `${above > bots ? `${above - bots} more ${above - bots === 1 ? 'computer' : 'computers'} had more too. ` : ''}Computers take no place.`)] : []
    const next = el('p'); next.dataset.next = '1'
    const row = el('div', 'cg-row'); row.append(this.button('Play again', 'go', () => this.act.start()), this.button('Leave', '', () => this.act.leave()))
    const more = el('p', '', [own, facts.slice(0, 3).map(([k, v]) => `${k} ${v}`).join(', ')].filter(Boolean).join('. '))
    this.put('result', `r${performance.now()}`, el('h2', '', title), ...(more.textContent ? [more] : []), list, ...note, next, row)
    if (rows.length > 8) list.querySelector('.me')?.scrollIntoView({ block: 'nearest' })
    this.next()
  }
  /** Escape in a match. The others play on. */
  menu(): boolean {
    if (this.mode === 'wait' || this.mode === 'result') return true
    if (this.mode === 'menu') { this.hide(); this.act.menu(false); return false }
    const row = el('div', 'cg-row'); row.append(this.button('Go on', 'go', () => this.menu()), this.button('Leave the match', '', () => this.act.leave()))
    this.put('menu', 'menu', el('h2', '', 'Menu'), el('p', '', 'The others play on.'), row); this.act.menu(true)
    return true
  }
  get open() { return this.mode !== 'none' }
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
const under = (line: string | null) => (line ? `<small>${esc(line)}</small>` : '')
/**
 * The buttons of the title card in a game for one player, when its creator lets people play together. The lines come finished from the page.
 * again: after a run. Then they are only there when somebody else is, because whoever waits for a match waits for exactly this player.
 */
export function playButtons(m: TogetherMenu | null, again = false): string {
  if (!m || !m.ways.length || (again && m.here < 1)) return `<button type="button" class="go" data-a="play">Play${again ? ' again' : ''}</button>`
  const go = m.play === 'together', two = m.ways.length > 1
  const one = (a: string, id: string, text: string, line: string | null) => `<div class="cg-with"><button type="button" data-a="${a}" data-id="${id}">${esc(text)}</button>${under(line)}</div>`
  const others = two ? m.ways.map((w) => one('with', `any ${w.way}${w.format ? ` ${w.format}` : ''}`, w.name ?? WAY_NAMES[w.way], w.line)).join('') : go ? '' : m.here > 0 ? one('with', 'any', 'With others', m.lines.other) : ''
  return `<style>.cg-with{flex:1 1 0;display:grid;align-content:start;gap:5px;text-align:center}.cg-with small{color:var(--ink2);font-size:14px}.cg-row.many{flex-wrap:wrap}.cg-row.many .cg-with{flex:1 1 30%}@media(max-width:640px){.cg-title .cg-card:has(.cg-with){max-height:calc(100% - 72px)}}</style><div class="cg-with"><button type="button" class="go" data-a="${go ? 'with' : 'play'}" data-id="${go ? 'any' : ''}">Play</button>${under(m.lines.play)}</div><div class="cg-row${m.ways.length > 2 || go ? ' many' : ''}">${go ? one('play', '', 'Alone', m.lines.other) : ''}${others}${m.lines.lobbies === undefined ? '' : one('with', 'list', 'Public lobbies', m.lines.lobbies)}${one('with', 'friends', 'Private lobby', m.lines.friends)}</div>`
}
export const ownLine = (m: TogetherMenu | null) => (m?.own ? `<p style="font-size:15px">${esc(m.own)}</p>` : '')
/** What a button of playButtons() asks for. */
export function wantOf(id: string | undefined): { want: 'any' | 'friends' | 'list'; way: RoomWay | null; format?: string } { const [want, way, format] = (id ?? '').split(' '); return { want: want === 'friends' || want === 'list' ? want : 'any', way: way === 'team' || way === 'versus' ? way : null, ...(format && { format }) } }
