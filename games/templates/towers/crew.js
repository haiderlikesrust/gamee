import { THREE } from '@ploot/engine'
import { FOES } from './foes.js'
import { GIFTS } from './gifts.js'
import { campOf } from './posts.js'
import { Powers } from './powers.js'
import { TOWERS, towerOf } from './towers.js'
import { waveOf } from './waves.js'

// Up to four people hold the valley together. Every screen plays the same valley in the same steps (ctx.room.inStep), and
// only what somebody orders goes to the others. An order counts on every screen in the same step, a moment after the
// press. So everything in `orders` and everything it calls has to come out alike everywhere: chance from ctx.rng, no
// clock and nothing about the player here. What is only seen, heard or told may ask `camp.me`.
//
// A camp is what belongs to one person: supplies, gifts, powers, a colour. See campOf in posts.js.

const KINDS = Object.keys(FOES), IDS = TOWERS.map((t) => t.id)
/** Supplies that go to a friend with one press. */
export const GIVE = 50
/** A match may last 30 minutes. Shortly before that the game ends it itself, in the same step for everybody: 29 and a half minutes. */
const NIGHT = 29.5 * 3600
/** Whoever comes late gets this share of what somebody has got who was there from the start. */
const LATE = 0.85
/** Steps without a sign of somebody, a minute and a half. Then the army comes without him, or his friends would fight for him as well. */
const REST = 90 * 60
/** Whoever has not given a sign since he came gets only 25 seconds, or the first waves would be too many for his friends. */
const FIRST = REST - 25 * 60
const within = (v, low, high) => (Number.isFinite(v) ? Math.min(high, Math.max(low, v)) : low)
const parts = (list, n = 200) => { const out = []; for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n)); return out }

export class Crew {
  constructor(g) {
    this.g = g; this.model = g.powers.model; this.asked = []
    const { build, improve, sell } = g, { posts } = g, deny = () => g.ctx.audio.play('deny')
    this.does = { build, improve, sell }
    // The panel presses the same buttons as alone. What they do is only ordered here.
    g.build = (id, cell) => { const price = posts.price(towerOf(id)); if (cell.blocked) return; if (price > g.supplies) return deny(); this.wish({ cell, price }); this.order('build', [id, cell.c, cell.r]) }
    g.improve = (t, branch) => { const price = posts.stepPrice(t, branch); if (price === null) return; if (price > g.supplies) return deny(); this.wish({ price }); this.order('improve', [t.id, branch]) }
    g.sell = (t) => this.order('sell', [t.id])
    g.early = () => { if (g.posts.mine.call !== g.waves.n + 1) this.order('call', g.waves.n) }
  }
  /** Paid already on this screen, until the order has run. */
  wish(w) { this.asked.push({ ...w, until: this.ctx.time.real + 3 }) }
  get owed() { return this.asked.reduce((sum, w) => sum + w.price, 0) }
  order(name, data) { this.world.order(name, data) }

  /** In startRun. */
  begin(ctx) {
    const { g } = this, { room } = ctx
    // paid: what everybody has got who was there from the start, see all() in main.js.
    Object.assign(this, { ctx, room, asked: [], shop: '1,1,0', boost: '1,1', chosen: 0, given: 0, paid: ctx.num('supplies'), hand: null, waved: -99 }); this.world = null
    // What was still falling when the match before ended.
    for (const c of g.posts.camps) c.powers?.reset()
    g.posts.camps = []
    for (const s of room.seats) this.pitch(s)
    // Somebody who comes late has a camp as soon as the others hear of him.
    if (!this.of(room.me.n)) { g.posts.mine = Object.assign(campOf(room.me.n), { name: room.me.name, call: 0, offers: [], stopped: 0, gave: 0 }); g.powers = g.posts.mine.powers = new Powers(ctx, g.army, g.posts, g.posts.mine, this.model) }
    // step, settle, save and load are the methods below.
    Object.assign(this, { paths: Object.values(g.roads), orders: this.actions() })
    this.world = room.inStep(this)
  }
  pitch(seat) {
    const { g, ctx } = this, start = ctx.num('supplies')
    const c = Object.assign(campOf(seat.n), { me: seat.me, seat, name: seat.name, here: true, tint: seat.color, supplies: start, got: start, topped: 0, seen: (this.world?.at ?? 0) - FIRST, rests: false, stopped: 0, gave: 0, wall: 0, call: 0, healed: -9999, offers: [] })
    c.powers = new Powers(ctx, g.army, g.posts, c, this.model)
    g.posts.camps.push(c); g.posts.camps.sort((a, b) => a.n - b.n)
    if (c.me) { g.posts.mine = c; g.powers = c.powers; g.posts.dress(ctx.coin) }
    return c
  }
  of(n) { return this.g.posts.camps.find((c) => c.n === n) ?? null }
  get here() { return this.g.posts.camps.filter((c) => c.here) }
  /** How many people hold the valley, 1 to 4. Somebody who does nothing does not count. */
  get size() { return Math.min(4, Math.max(1, this.here.reduce((n, c) => n + (c.rests ? 0 : 1), 0))) }
  /** The valley has not come yet. */
  get waits() { return this.world.waits || !this.here.includes(this.g.posts.mine) }
  /** More than half of them have to want the next wave. */
  get need() { return Math.floor(this.size / 2) + 1 }
  get calls() { return this.here.filter((c) => c.call === this.g.waves.n + 1).length }
  /** Supplies and everything somebody has built. */
  worth(c) { return c.supplies + this.stands(c) }
  stands(c) { return this.g.posts.list.reduce((sum, t) => sum + (t.owner === c ? t.spent : 0), 0) }

  // ---- What everybody plays ------------------------------------------------------------

  step(dt) {
    const { g } = this; if (g.over) return
    if (this.world?.at >= NIGHT) return g.end('Night falls, and the gate still stands')
    for (const c of g.posts.camps) if (c.here && !c.rests && this.world && this.world.at - c.seen > REST) this.rest(c, true)
    for (const r of Object.values(g.roads)) r.walk(dt)
    if (g.waves.callable && this.calls >= this.need) g.launch()
    g.fight(dt)
  }
  settle() { this.g.shots.settle() }
  rest(c, on) {
    const { hud } = this.ctx; c.rests = on
    if (c.me) hud.toast(on ? 'You are away, so nothing counts for you. Move or press to go on' : 'You are back', { seconds: on ? 6 : 2 }); else hud.toast(on ? `${c.name} is away. The next wave is smaller` : `${c.name} is back`, { seconds: 3 })
  }
  actions() {
    const { g, ctx } = this, { hud } = ctx, post = (id) => g.posts.list.find((t) => t.id === id)
    /** Runs fn with the camp of whoever orders. Somebody who has left orders nothing any more. hand: a person did it, and not the page by itself. */
    const from = (fn, hand = true) => (d, by) => { const c = this.of(by.n); if (g.over || !c?.here) return; if (hand) { c.seen = this.world.at; if (c.rests) this.rest(c, false) } fn(Array.isArray(d) ? d : [d], c) }
    const paid = (c) => { if (c.me) this.asked.shift() }
    return {
      // Nothing but a sign that he is there.
      here: from(() => {}),
      build: from(([id, x, y], c) => {
        const cell = Number.isInteger(x) && Number.isInteger(y) && towerOf(id) ? g.board.get(x, y) : null; paid(c)
        if (!cell) return
        const other = cell.data?.post?.owner
        // Two wanted the same place. It belongs to the first, and the other has paid nothing.
        if (cell.blocked) { if (c.me && other && other !== c) { hud.toast(`${other.name} was faster. You keep your supplies`, { seconds: 2.2 }); ctx.audio.play('deny') } return }
        this.does.build(id, cell, c)
      }),
      improve: from(([id, branch], c) => {
        const t = post(id); paid(c); if (!t || (branch !== 'a' && branch !== 'b') || (t.owner !== c && t.owner.here)) return
        // The tower of somebody who has left belongs to whoever goes on with it.
        const was = t.step, old = t.owner; t.owner = c; this.does.improve(t, branch, c); if (t.step === was) t.owner = old
      }),
      sell: from(([id], c) => { const t = post(id); if (t?.owner === c) this.does.sell(t, c) }),
      rock: from(([x, z], c) => { if (Number.isFinite(x) && Number.isFinite(z)) c.powers.fall(g.panel.onRoad({ x: within(x, -40, 40), z: within(z, -30, 30) })) }),
      horn: from((_, c) => { if (g.army.count) c.powers.blow() }),
      call: from(([n], c) => { if (n === g.waves.n && g.waves.callable) c.call = n + 1 }),
      give: from(([n], c) => {
        const to = this.of(n); if (!to?.here || to === c || c.supplies < GIVE) return
        c.supplies -= GIVE; to.supplies += GIVE; c.gave += GIVE
        if (to.me) { hud.toast(`${c.name} gave you ${GIVE} supplies`, { tone: 'good', seconds: 2.4 }); ctx.audio.play('chest', { volume: 0.5 }) } else if (c.me) ctx.audio.play('chest', { volume: 0.3 })
      }),
      gift: from(([k, i], c) => {
        const o = c.offers[0]; if (!o || o.k !== k || !(i in o.cards)) return
        const card = GIFTS[o.cards[i]]; c.offers.shift(); card.use(this.eyes(c)); g.posts.refresh()
        if (c.me) { ctx.audio.play('levelup'); ctx.moment('gift-taken', card.name) }
      }, false),
      // What the shop and the rules of the creator give to one of them. Nobody gets more than there is.
      shop: from(([damage, speed, wall], c) => {
        c.perks = { damage: within(damage, 0.1, this.most('damage')), speed: within(speed, 0.1, this.most('speed')) }
        const more = within(wall, 0, this.wall) - c.wall; if (more > 0) { c.wall += more; g.gate += more; g.gateMax += more }
        g.posts.refresh()
      }, false),
      boost: from(([damage, speed], c) => { c.boost = { damage: within(damage, 1, 2), speed: within(speed, 1, 2) } }, false),
      heal: from(([share], c) => { if (this.world.at - c.healed < 300) return; c.healed = this.world.at; g.repair(within(share, 0, 1) / this.size) }, false),
      joined: (_, by) => {
        const c = this.of(by.n) ?? this.pitch(by)
        Object.assign(c, { here: true, rests: false, seen: this.world.at - FIRST, me: by.me, seat: by, name: by.name, tint: by.color }); if (c.me) { g.posts.mine = c; g.powers = c.powers }
        // What this seat has got already counts, also when it is spent or given away. So leaving and coming again brings nothing.
        const more = Math.max(0, Math.round(this.paid * LATE) - c.got); c.supplies += more; c.got += more
        // Somebody new in a seat that has nothing left can at least begin. Once.
        const least = ctx.num('supplies') - this.worth(c); if (least > 0 && !c.topped) { c.topped = 1; c.supplies += least }
        g.posts.dress(ctx.coin); if (!c.me) hud.toast(`${c.name} holds the valley with you`, { tone: 'good', seconds: 2.4 })
      },
      left: (_, by) => { const c = this.of(by.n); if (!c?.here) return; c.here = false; c.offers = []; if (!c.me) hud.toast(`${c.name} has left. The towers stay, and whoever improves one takes it over`, { seconds: 3.4 }) },
    }
  }
  /** The most that the whole shop can do to a number. */
  most(key) { return this.ctx.coin.items.reduce((k, i) => (i.effect?.key === key && i.kind !== 'consumable' && i.effect.value > 1 ? k * i.effect.value : k), 1) }
  get wall() { return this.ctx.coin.items.reduce((k, i) => (i.effect?.key === 'health' && i.kind !== 'consumable' && i.effect.value > 0 ? k + i.effect.value : k), 0) }
  /** The game as a gift sees it that somebody has picked: his posts, his powers, his supplies. */
  eyes(c) {
    const { g } = this, own = { posts: new Proxy(g.posts, { get: (p, k) => (k === 'gifts' ? c.gifts : k === 'mine' ? c : p[k]) }), powers: c.powers, earn: (n) => g.earn(n, c) }
    return new Proxy(g, { get: (o, k) => (k === 'supplies' ? c.supplies : Object.hasOwn(own, k) ? own[k] : o[k]), set: (o, k, v) => { if (k === 'supplies') c.supplies = v; else o[k] = v; return true } })
  }
  /** After a wave with gifts everybody picks his own. */
  gifts() { this.given++; for (const c of this.here) c.offers.push({ k: this.given, cards: this.g.offer(this.ctx.rng).map((x) => GIFTS.indexOf(x)) }) }

  // ---- Only here -----------------------------------------------------------------------

  /** Once an update. */
  run() {
    const { g, ctx } = this, { coin, run, time } = ctx
    this.world.run()
    this.asked = this.asked.filter((w) => w.until > time.real)
    for (const c of g.posts.camps) if (c.here && c.seat && !c.seat.gone) c.name = c.seat.name
    if (g.over || this.waits) return
    // Whoever only looks around orders nothing, and is still there. A sign every 20 seconds is enough.
    const { pixel, down } = ctx.pointer, hand = pixel.x + pixel.y * 9000 + ctx.input.move.x + ctx.input.move.y * 7 + (down ? 0.5 : 0)
    if (hand !== this.hand) { const first = this.hand === null; this.hand = hand; if (!first && time.real - this.waved > (g.posts.mine.rests ? 1 : 20)) { this.waved = time.real; this.order('here') } }
    const { mine } = g.posts, shop = [coin.effect('damage'), coin.effect('speed'), coin.bonus('health')], boost = [run.boost('damage'), run.boost('speed')]
    if (shop.join() !== this.shop) { this.shop = shop.join(); this.order('shop', shop) }
    if (boost.join() !== this.boost) { this.boost = boost.join(); this.order('boost', boost) }
    const o = mine.offers[0]
    if (o && o.k !== this.chosen) { this.chosen = o.k; ctx.hud.choose({ title: 'The town sends help', sub: 'Pick one for yourself', cards: o.cards.map((i) => GIFTS[i]), onPick: (_, i) => this.order('gift', [o.k, i]) }) }
  }
  /** Only the host can end a match of a team. He waits until the others have seen it too. */
  end(title) { const { run, room, time } = this.ctx; if (!room.host) run.end({ title }); time.after(1, () => run.end({ title })) }
  facts(held) { const { g } = this, { mine } = g.posts; return { 'Waves held': held, 'Foes stopped': g.fallen, 'By your towers': mine.stopped, ...(mine.gave ? { 'Supplies given': mine.gave } : {}) } }

  // ---- For somebody who comes late -------------------------------------------------------

  save() {
    const { g } = this, { posts, waves, army, shots } = g, { camps } = posts, all = army.all, more = (v) => Math.max(0, v)
    return {
      valley: [g.gate, g.gateMax, g.hitIn, g.fallen, g.called, this.given, posts.last ?? 0, g.over ? 1 : 0, this.paid],
      wave: [waves.n, waves.held, waves.wait, waves.clock, waves.fighting ? 1 : 0, waves.crew, waves.queue.length],
      camps: camps.map((c) => { const p = c.powers, q = c.gifts; return [c.n, c.here ? 1 : 0, c.supplies, c.stopped, c.gave, c.wall, c.call, c.healed, c.perks.damage, c.perks.speed, q.damage, q.speed, q.reach, q.price, c.horn, c.boost.damage, c.boost.speed, c.most, c.grown, p.rock, p.horn, p.rockScale, p.rockWait, p.hornExtra, p.power, c.got, c.topped, c.seen, c.rests ? 1 : 0, c.offers.map((o) => [o.k, ...o.cards])] }),
      posts: parts(posts.list.map((t) => [t.id, IDS.indexOf(t.type.id), t.cell.c, t.cell.r, t.owner.n, t.branch === 'a' ? 1 : t.branch === 'b' ? 2 : 0, t.step, t.spent, t.cool, t.yaw, t.side, t.off, t.heat, t.last ? all.indexOf(t.last) : -1])),
      foes: parts(all.map((w) => { const d = w.data; return [KINDS.indexOf(d.kind), d.lane === 'upper' ? 0 : 1, d.crew, d.melt, more(d.brittle), more(d.mute), d.next, d.quiet, ...w.state] })),
      fires: shots.fires.map((f) => [f.at.x, f.at.y, f.at.z, f.radius, f.damage, f.left, f.mute, f.by.n]),
      stones: camps.flatMap((c) => c.powers.stones.map((s) => [c.n, s.x, s.z, s.y, s.t, s.spin])),
    }
  }
  load(d) {
    const { g, ctx, room } = this, { posts, waves, army, shots } = g
    for (const w of army.all) w.remove()
    army.bosses = []; posts.reset(); shots.reset(); for (const c of posts.camps) c.powers.reset()
    posts.camps = []; this.asked = []; let over, rests
    [g.gate, g.gateMax, g.hitIn, g.fallen, g.called, this.given, posts.last, over, this.paid] = d.valley; g.over = over === 1
    for (const [n, here, ...v] of d.camps) {
      const c = this.pitch(room.seats.find((s) => s.n === n) ?? { n, me: false, gone: true, name: 'Somebody', color: '#8a8f98' }), p = c.powers, q = c.gifts, offers = v.pop(); c.here = here === 1;
      [c.supplies, c.stopped, c.gave, c.wall, c.call, c.healed, c.perks.damage, c.perks.speed, q.damage, q.speed, q.reach, q.price, c.horn, c.boost.damage, c.boost.speed, c.most, c.grown, p.rock, p.horn, p.rockScale, p.rockWait, p.hornExtra, p.power, c.got, c.topped, c.seen, rests] = v
      c.rests = rests === 1
      c.offers = offers.map(([k, ...cards]) => ({ k, cards }))
    }
    let left, fighting;
    [waves.n, waves.held, waves.wait, waves.clock, fighting, waves.crew, left] = d.wave
    waves.fighting = fighting === 1; army.wave = Math.max(1, waves.n); army.crew = waves.crew; waves.queue = []
    if (left) { waves.line(); waves.queue = waves.queue.slice(-left) }
    waves.seen = new Set(); for (let n = 1; n <= waves.n; n++) for (const { kind } of waveOf(n)) waves.seen.add(kind)
    for (const [kind, lane, crew, melt, brittle, mute, next, quiet, ...state] of d.foes.flat()) {
      const w = army.send(KINDS[kind], lane ? 'lower' : 'upper', { side: 0, crew }); w.state = state; Object.assign(w.data, { melt, brittle, mute, next, quiet })
    }
    const all = army.all, last = posts.last
    for (const [id, type, x, y, n, branch, step, spent, cool, yaw, side, off, heat, at] of d.posts.flat()) {
      const t = posts.build(IDS[type], g.board.get(x, y), this.of(n))
      Object.assign(t, { id, branch: branch ? 'ab'[branch - 1] : null, step, spent, cool, yaw, side, off, heat, last: all[at] ?? null, grow: 1 }); posts.model(t)
    }
    posts.last = last; posts.refresh()
    for (const [x, y, z, radius, damage, seconds, mute, n] of d.fires) { army.by = this.of(n); shots.fire(new THREE.Vector3(x, y, z), radius, damage, seconds, mute) }
    for (const [n, x, z, y, t, spin] of d.stones) this.of(n).powers.stones.push({ x, z, y, t, spin, model: null })
    // What the shop gives here has to be said again.
    Object.assign(this, { shop: '1,1,0', boost: '1,1', chosen: 0 }); g.panel.letGo()
  }
}
