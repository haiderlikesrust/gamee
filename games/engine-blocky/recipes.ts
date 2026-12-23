// Things a player can carry and make. A game changes or adds to both lists with
// the items and recipes options of inventory().

export interface ItemInfo {
  name?: string
  /** One short sentence for the bag. */
  text?: string
  /** Most in one place. Default 50, for things with uses 1. */
  stack?: number
  /** How often a tool can be used before it breaks. */
  uses?: number
  /** Health it gives when it is eaten. */
  food?: number
  /** Damage as a weapon. The game reads it: bag.info(bag.held).damage. */
  damage?: number
}
export interface Recipe {
  make: string
  /** How many at once. Default 1. */
  count?: number
  /** What it takes. plank, wood and wool stand for every kind of them. */
  from: Record<string, number>
  /** Block that has to be near: 'workbench' or 'furnace'. */
  at?: string
}

export const labelOf = (id: string) => { const s = id.replace(/_/g, ' '); return s[0]!.toUpperCase() + s.slice(1) }

/** Name, what it is made of, uses, extra damage. Gold is too soft for a tool, it holds the opals. */
const TIERS = [['wood', 'plank', 45, 0], ['stone', 'cobble', 110, 3], ['copper', 'copper', 170, 5], ['iron', 'iron', 280, 8], ['opal', 'opal', 900, 13]] as const
/** Name, pieces, sticks, damage. */
const TOOLS = [['pick', 4, 2, 5], ['axe', 3, 1, 8], ['shovel', 2, 1, 4], ['sword', 4, 1, 9], ['hoe', 1, 3, 3]] as const
const made = (stuff: string, n: number, sticks: number): Record<string, number> => (stuff === 'opal' ? { opal: Math.ceil(n / 2), gold: Math.ceil(n / 2), stick: sticks } : { [stuff]: n, stick: sticks })

export const ITEMS: Record<string, ItemInfo> = {
  plank: { name: 'Planks' }, stick: { name: 'Sticks', text: 'Handles are made of it.' }, coal: { text: 'Burns. Makes torches and feeds a furnace.' },
  torch: { text: 'Gives light. Creatures of the dark stay away.' }, workbench: { text: 'Stand near it to make better tools.' }, furnace: { text: 'Stand near it to melt and to cook.' },
  bread: { food: 30, text: 'Eat it to get well.' }, apple: { food: 15, text: 'Eat it to get well.' }, meat: { food: 8, text: 'Better when it is cooked.' }, roast: { food: 45, text: 'Eat it to get well.' },
  seeds: { text: 'Sow them on farmland.' }, bucket: { stack: 1 }, door: { stack: 16 },
}
for (const [tier, , uses, extra] of TIERS) for (const [tool, , , hit] of TOOLS) ITEMS[`${tier}_${tool}`] = { uses, damage: hit + extra + (tool === 'sword' ? extra * 0.5 : 0) }

const bench = 'workbench', oven = 'furnace'
export const RECIPES: Recipe[] = [
  { make: 'plank', count: 3, from: { wood: 1 } }, { make: 'stick', count: 3, from: { plank: 1 } }, { make: 'workbench', from: { plank: 3, stick: 1 } }, { make: 'torch', count: 5, from: { coal: 1, stick: 2 } },
  { make: 'bread', from: { wheat: 2 } },
  ...TIERS.flatMap(([tier, stuff], t) => TOOLS.map(([tool, n, sticks]): Recipe => ({ make: `${tier}_${tool}`, from: made(stuff, n, sticks), at: t ? bench : undefined }))),
  { make: 'furnace', from: { cobble: 10, coal: 1 }, at: bench }, { make: 'chest', from: { plank: 5, iron: 1 }, at: bench }, { make: 'door', from: { plank: 4, stick: 1 }, at: bench }, { make: 'ladder', count: 4, from: { stick: 5 }, at: bench }, { make: 'fence', count: 4, from: { plank: 2, stick: 3 }, at: bench }, { make: 'bucket', from: { iron: 2, stick: 1 }, at: bench },
  { make: 'roast', count: 2, from: { meat: 2, coal: 1 }, at: oven }, { make: 'stone', count: 4, from: { cobble: 4, coal: 1 }, at: oven }, { make: 'glass', count: 4, from: { sand: 4, coal: 1 }, at: oven }, { make: 'brick', count: 4, from: { clay: 4, coal: 1 }, at: oven },
  { make: 'stone_brick', count: 5, from: { stone: 4 }, at: bench }, { make: 'sandstone', count: 2, from: { sand: 4 }, at: bench }, { make: 'lamp', from: { glass: 2, torch: 2 }, at: bench },
  { make: 'red_wool', count: 2, from: { wool: 2, red_flower: 1 } }, { make: 'yellow_wool', count: 2, from: { wool: 2, yellow_flower: 1 } }, { make: 'blue_wool', count: 2, from: { wool: 2, blue_flower: 1 } },
]
