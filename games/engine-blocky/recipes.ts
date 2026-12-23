// Things a player can carry and make. A game changes or adds to both lists with
// the items and recipes options of inventory().

export interface ItemInfo {
  name?: string
  /** One short sentence for the bag. */
  text?: string
  /** Most in one place. Default 64, for things with uses 1. */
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

const TIERS = [['wood', 'plank', 45, 0], ['stone', 'cobble', 100, 3], ['copper', 'copper', 150, 5], ['iron', 'iron', 260, 8], ['gold', 'gold', 70, 9], ['azure', 'azure', 1200, 13]] as const
const TOOLS = [['pick', 3, 2, 5], ['axe', 3, 2, 8], ['shovel', 1, 2, 4], ['sword', 2, 1, 9], ['hoe', 2, 2, 3]] as const

export const ITEMS: Record<string, ItemInfo> = {
  plank: { name: 'Planks' }, stick: { name: 'Sticks', text: 'Handles are made of it.' }, coal: { text: 'Burns. Makes torches and feeds a furnace.' },
  torch: { text: 'Gives light. Creatures of the dark stay away.' }, workbench: { text: 'Stand near it to make better tools.' }, furnace: { text: 'Stand near it to melt and to cook.' },
  bread: { food: 30, text: 'Eat it to get well.' }, apple: { food: 15, text: 'Eat it to get well.' }, meat: { food: 8, text: 'Better when it is cooked.' }, roast: { food: 45, text: 'Eat it to get well.' },
  seeds: { text: 'Sow them on farmland.' }, bucket: { stack: 1 }, door: { stack: 16 },
}
for (const [tier, , uses, extra] of TIERS) for (const [tool, , , hit] of TOOLS) ITEMS[`${tier}_${tool}`] = { uses, damage: hit + extra + (tool === 'sword' ? extra * 0.5 : 0) }

const bench = 'workbench', oven = 'furnace'
export const RECIPES: Recipe[] = [
  { make: 'plank', count: 4, from: { wood: 1 } }, { make: 'stick', count: 4, from: { plank: 2 } }, { make: 'workbench', from: { plank: 4 } }, { make: 'torch', count: 4, from: { coal: 1, stick: 1 } },
  { make: 'bread', from: { wheat: 3 } },
  ...TIERS.flatMap(([tier, stuff], t) => TOOLS.map(([tool, n, sticks]): Recipe => ({ make: `${tier}_${tool}`, from: { [stuff]: n, stick: sticks }, at: t ? bench : undefined }))),
  { make: 'furnace', from: { cobble: 8 }, at: bench }, { make: 'chest', from: { plank: 8 }, at: bench }, { make: 'door', from: { plank: 6 }, at: bench }, { make: 'ladder', count: 3, from: { stick: 7 }, at: bench }, { make: 'fence', count: 3, from: { plank: 4, stick: 2 }, at: bench }, { make: 'bucket', from: { iron: 3 }, at: bench },
  { make: 'roast', count: 2, from: { meat: 2, coal: 1 }, at: oven }, { make: 'stone', count: 4, from: { cobble: 4, coal: 1 }, at: oven }, { make: 'glass', count: 4, from: { sand: 4, coal: 1 }, at: oven }, { make: 'brick', count: 4, from: { clay: 4, coal: 1 }, at: oven },
  { make: 'stone_brick', count: 4, from: { stone: 4 }, at: bench }, { make: 'sandstone', count: 2, from: { sand: 4 }, at: bench }, { make: 'lamp', from: { glass: 2, torch: 2 }, at: bench },
  { make: 'red_wool', from: { wool: 1, red_flower: 1 } }, { make: 'yellow_wool', from: { wool: 1, yellow_flower: 1 } }, { make: 'blue_wool', from: { wool: 1, blue_flower: 1 } },
]
