// Recipes for the course. A recipe gets the builder b and lays pieces one after
// the other. Every b.* call places the next piece a safe distance from the last
// one, so a recipe can only be hard, never impossible.
//   how   'hop' one jump, 'double' two jumps, or a launch speed after a flower
//   dy    metres up from the last piece, side  turn away from the path in radians
//   b.d   difficulty 0 to 1, b.ease(a, b) goes from a (easy) to b (hard)

export const SECTIONS = {
  steps: {
    from: 0, weight: 3,
    build(b) {
      const n = 3 + Math.round(b.d * 2)
      let s = b.rng.sign()
      for (let i = 0; i < n; i++) { b.pad({ r: b.ease(1.75, 1.15), how: b.rng.chance(0.35 + b.d * 0.4) ? 'double' : 'hop', up: [0.3, 1.5], side: s * b.rng.range(0.1, 0.45) }); b.trail(3); s = -s }
      b.rest()
    },
  },
  rafts: {
    from: 0, weight: 3,
    build(b) {
      const kind = b.rng.pick(['side', 'ferry', 'lift']), r = b.ease(1.9, 1.45), s = b.rng.sign()
      if (kind === 'side') for (let i = 0; i < 2 + Math.round(b.d); i++) { const w = b.ease(3.2, 5) * (i % 2 ? -s : s); b.raft({ r, how: 'hop', up: [0.2, 0.9], move: [0, 0, w], seconds: b.ease(4.6, 3.2), phase: i * 0.37 }); b.trail(2) }
      if (kind === 'ferry') { b.raft({ r, gap: 1.1, move: [b.ease(8, 12), b.rng.range(0.5, 2), 0], seconds: b.ease(6.4, 5) }); b.along(4) }
      if (kind === 'lift') { b.raft({ r, gap: 1.3, move: [0, b.ease(3, 5), 0], seconds: b.ease(5, 4) }); b.along(3); b.raft({ r, gap: 1.6, how: 'hop', move: [0, b.ease(2.5, 4), 0], seconds: b.ease(5, 4), phase: 0.45 }) }
      b.rest(); b.trail(2)
    },
  },
  crumbles: {
    from: 1, weight: 3,
    build(b) {
      const n = 4 + Math.round(b.d * 3)
      for (let i = 0; i < n; i++) { b.crumble({ how: 'hop', up: [-0.1, 0.8], side: b.rng.range(-0.35, 0.35), hold: b.ease(0.95, 0.55) }); b.trail(2) }
      b.rest()
    },
  },
  blooms: {
    from: 1, weight: 3,
    build(b) {
      b.bloom({ how: 'hop', dy: -0.5 }); b.trail(2)
      const n = 1 + Math.round(b.d + b.rng.next() * 0.8)
      for (let i = 0; i < n; i++) { b.bloom({ how: b.last.power, rise: [0.5, 0.62], side: b.rng.sign() * b.rng.range(0.15, 0.5) }); b.trail(5, 2.6) }
      b.rest({ how: b.last.power, rise: [0.5, 0.62] })
    },
  },
  saws: {
    from: 2, weight: 3,
    build(b) { b.bridge({ length: b.ease(11, 17), saws: 1 + Math.round(b.d * 2) }); b.rest({ joined: true }) },
  },
  drafts: {
    from: 2, weight: 2.4,
    build(b) {
      b.draft({ height: b.rng.range(6, 8) })
      if (b.d > 0.35 && b.rng.chance(0.6)) b.draft({ height: b.rng.range(5, 7), far: b.ease(6.4, 8) })
      b.rest({ gap: 1.7 })
    },
  },
  meadow: {
    from: 3, weight: 2,
    build(b) { b.isle({ r: 6.2, how: 'double', up: [0.4, 1.6] }); b.trail(4); b.critters(2 + Math.round(b.d * 2)); b.ring(8, 3.4); b.rest({ how: 'double', up: [0.6, 1.8] }); b.trail(3) },
  },
  wheels: {
    from: 4, weight: 2.4, ok: (b) => b.can('double', 0.4) > 5.2,
    build(b) { const s = b.rng.sign(); b.wheel({ speed: s * b.ease(0.55, 1), up: [0.2, 0.6] }); if (b.d > 0.4) b.wheel({ speed: -s * b.ease(0.55, 1), up: [0.2, 0.6], side: b.rng.range(-0.3, 0.3) }); b.rest({ far: 5.4, up: [0.3, 0.8] }) },
  },
  chimney: {
    from: 5, weight: 2, ok: (b) => b.peak('double') > 3.2,
    build(b) { b.isle({ r: 5.4, how: 'double', up: [0.3, 1.2], deco: 0 }); b.trail(3); b.chimney(); b.rest({ up: [-0.6, 0.5] }); b.trail(2) },
  },
}

/** The first hundred metres are laid by hand and teach one move at a time. */
export function opening(b) {
  b.isle({ r: 7, at: [0, 0, 0], deco: 0 })
  b.coins([[0, 0.9, 3.4], [0, 0.9, 4.8]])
  b.pad({ r: 1.8, gap: 2.2, dy: 0.5 }); b.trail(3)
  b.isle({ r: 3.6, gap: 2.4, dy: 0.7, side: -0.18, deco: 1 }); b.trail(2); b.critters(1)
  b.bloom({ gap: 2.2, dy: -0.3, side: 0.1 }); b.trail(2)
  b.isle({ r: 3.6, how: b.last.power, gap: 3.4, dy: 3.9, side: 0.12, deco: 1 }); b.trail(6, 3)
  b.raft({ r: 1.9, gap: 2, dy: 0.3, move: [0, 0, 3.4], seconds: 4.6 }); b.trail(2)
  b.isle({ r: 4.2, gap: 2.6, dy: 0.8, side: 0.1, deco: 1 }); b.trail(2); b.ring(6, 2.4)
  b.draft({ height: 7 })
  b.camp({ gap: 1.7 })
}
