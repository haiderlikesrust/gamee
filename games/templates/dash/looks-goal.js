import { LAMP } from './colors.js'
import { EDGE } from './lanes.js'
import { DARK, stripes } from './looks-roof.js'

// The goal of a race: a lit gantry right across the roof. Only made where people play together, and there is never more than one.

export function goalLooks(stock) {
  stock.model('goal', 2, (s) => {
    const steel = { surface: 'steel', color: '#7d858c', metal: 0.7, rough: 0.42 }, wide = EDGE * 2 - 0.7
    s.mirror((k) => {
      const x = k * (EDGE - 0.35)
      s.box([0.9, 0.5, 1.1], { at: [x, 0.25, 0], surface: 'concrete', color: '#8f8b81', round: 0.04 }); stripes(s, 0.86, 0.18, [x, 0.38, -0.565])
      // Four rods and the braces between them.
      for (const a of [-0.24, 0.24]) for (const b of [-0.24, 0.24]) s.cylinder(0.045, 0.045, 6.6, { at: [x + a, 3.6, b], ...steel, seg: 8 })
      for (let i = 0; i < 9; i++) { const y = 0.7 + i * 0.7, d = i % 2 ? 1 : -1; for (const b of [-0.24, 0.24]) s.tube([[x - 0.24 * d, y, b], [x + 0.24 * d, y + 0.7, b]], 0.022, { ...steel, seg: 6, steps: 1 }) }
      s.box([0.06, 5.4, 0.05], { at: [x - k * 0.32, 3.4, -0.3], color: LAMP, glow: 3.2, round: 0.015 })
      s.box([0.5, 0.34, 0.3], { at: [k * 4.2, 7.15, -0.36], rot: [0.5, 0, 0], color: DARK, metal: 0.4, rough: 0.5, round: 0.03 }); s.box([0.4, 0.24, 0.03], { at: [k * 4.2, 7.06, -0.53], rot: [0.5, 0, 0], color: '#fff2dc', glow: 7 })
    })
    for (const y of [5.4, 6.75]) for (const b of [-0.24, 0.24]) s.box([wide, 0.09, 0.09], { at: [0, y, b], ...steel, round: 0.01 })
    // The board: a lit chequer in a dark frame.
    s.box([wide - 0.5, 1.3, 0.12], { at: [0, 6.08, -0.32], color: '#0d1013', rough: 0.35, metal: 0.3, round: 0.02 })
    const n = 26, w = (wide - 0.8) / n
    for (let i = 0; i < n; i++) for (let r = 0; r < 3; r++) if ((i + r) % 2) s.box([w - 0.03, 0.34, 0.02], { at: [-(wide - 0.8) / 2 + (i + 0.5) * w, 5.72 + r * 0.37, -0.39], color: '#f4f8ff', glow: 1.9, round: 0 })
    s.box([wide - 0.5, 0.05, 0.05], { at: [0, 5.4, -0.36], color: LAMP, glow: 3.4, round: 0.01 }); s.box([wide - 0.5, 0.05, 0.05], { at: [0, 6.76, -0.36], color: LAMP, glow: 3.4, round: 0.01 })
    // A chequered line on the floor below it.
    for (let i = 0; i < 24; i++) for (let r = 0; r < 3; r++) s.box([0.44, 0.012, 0.44], { at: [-5.06 + i * 0.44, 0.012, -0.5 + r * 0.44], color: (i + r) % 2 ? '#d9dcdc' : '#202427', rough: 0.7, round: 0, shade: 0 })
  }, { fine: 0.6 })
}
