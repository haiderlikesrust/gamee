import type { TemplateId } from '../types'

// Games in one sentence, for the home page of a site where little has happened yet. All of them are our own: no names,
// brands or characters of anybody else. Every sentence says what the player does, so the planner finds its kind from the
// words alone and no model is asked. tests/home.test.ts holds every one of them to that.
//
// A new kind of game needs its sentences here too. Only those of kinds that are ready are shown.

const IDEAS: Record<TemplateId, readonly string[]> = {
  fps: [
    'Shoot your way through a snowed-in harbour, house by house',
    'A lighthouse keeper shoots smugglers in the fog with a flare gun',
    'Cowboys defend the last train west with revolvers',
    'Hold the old fort in a sandstorm with rifles and sandbags',
    'A paintball match in an abandoned factory',
    'A shotgun, a lonely farmhouse and an outlaw at every window',
  ],
  slasher: [
    'A samurai cat fights seven storm demons with two swords',
    'A viking grandmother takes her axe to the frost giants',
    'A paper knight draws his sword against a dragon made of ink',
    'Two swords, one bridge and a boss the size of a hill',
    'A blind swordsman hunts the demon that stole his song',
    'A gladiator with a sword and a frying pan against a giant octopus',
    'Four friends with axes bring down a giant made of ice',
    'Eight gladiators with swords on a frozen lake, and the last one standing wins',
  ],
  racer: [
    'Shopping cart races down a snowy mountain',
    'Hover bikes race through a sleeping city',
    'Snails with rocket engines race three laps around a pond',
    'A grand prix of milk vans, five laps, no brakes',
    'Swamp pirates race mud karts through the reeds',
    'Drift around every corner in the rain and beat your best lap',
  ],
  motorsport: [
    'Realistic car racing above the sea at dusk, two laps',
    'Supercar racing past a lighthouse, side by side into every bend',
    'A realistic racing game with eight fast cars and one narrow bridge',
    'Racing supercars through a tunnel and out above the sea',
    'A racing simulator on a coast road where late braking wins',
    'Realistic race at sunset, start lights, slipstream and one last bend',
  ],
  boatrace: [
    'Realistic power boat racing between buoys below high cliffs',
    'Boat race at dusk, eight fast boats and three laps around the bay',
    'Speedboat racing through an arch of rock, spray on every wave',
    'Offshore boat race on a rough sea where the brave one wins',
    'Power boat race past a lighthouse, side by side around every buoy',
    'A boat racing game with loud engines and a very calm captain',
  ],
  hunt: [
    'Realistic deer hunting in a misty forest at sunrise',
    'Stalk one old stag through the woods, with the wind as your worst enemy',
    'A quiet hunting game where patience is worth more than aim',
    'Deer hunting with three tags and ten cartridges, every clean shot counts',
    'Deer hunt in an autumn forest with a very sleepy ranger',
    'Follow hoof prints through the ferns to the biggest antlers in the wood',
  ],
  planerace: [
    'Realistic plane race through striped gates along a mountain coast',
    'Air race at dusk, eight propeller planes and three laps low over the sea',
    'Race planes wing to wing, and the one with the cleanest line wins',
    'Pylon racing with smoke trails in my own colours',
    'A plane race over cliffs and mountains with a very relaxed captain',
    'Air racing game with free flight for people who just want to look around',
  ],
  bikerace: [
    'Realistic motorbike racing on a road above the sea',
    'Superbike race at dusk, eight riders and two laps along the cliffs',
    'Motorcycle racing past a lighthouse, knee on the ground in every bend',
    'A motorbike race where the last one to brake wins',
    'Fast motorbikes race over a bridge and through a tunnel, side by side',
    'A motorbike racing game with seven rude rivals and one polite one',
  ],
  gunrace: [
    'A realistic race with machine guns on the bonnets, high above the sea',
    'Armed car racing at dusk, two laps, and nobody drives in peace',
    'Realistic racing with guns, where the leader is everybody\'s target',
    'Armed supercars race through a tunnel with their last bullets',
    'A realistic race with guns, armour and one narrow bridge',
    'Armed sports car race at sunset, shoot the way free and brake late',
  ],
  runner: [
    'A frog jumps across floating teacups to reach the moon',
    'Climb a giant beanstalk, and never fall',
    'A robot chicken leaps over lava to save its eggs',
    'Parkour over the roofs of an old desert city',
    'A snowman hops across melting platforms to reach the north pole',
    'A little ghost climbs a clock tower and jumps from gear to gear',
  ],
  survivors: [
    'One gardener survives a horde of ten thousand hungry weeds',
    'Survive endless hordes of bats and pick a new power every level',
  ],
  royale: [
    'Thirty wizards land on an island, and the last one standing wins',
    'A battle royale on an iceberg that keeps shrinking',
    'Lighthouse keepers parachute onto a foggy island, and only one goes home',
    'Squads of four search an abandoned harbour, the last squad standing wins',
    'Parachute into a flooded valley, search the farms and be the last one alive',
    'Beekeepers drop on an island, smoke closes in, the last one standing wins',
  ],
  skies: [
    'Dogfights between old biplanes above a flying circus',
    'Fly a starfighter through a comet field full of space pirates',
  ],
  tanks: [
    'Two tank teams fight over a snowed-in railway yard',
    'Toy tanks battle across a messy kitchen table',
  ],
  fighter: [
    'Two chefs fight one on one on a restaurant roof',
    'A boxing match between a crab and a kangaroo',
  ],
  dungeon: [
    'A brave mole loots a dungeon full of skeletons',
    'Go down a cursed dungeon with a torch, a rogue and too few potions',
  ],
  horror: [
    'Alone in a haunted school with a dying flashlight',
    'Hide from the thing in the old hospital until morning',
  ],
  dash: [
    'An endless run down a mountain, with an avalanche behind a llama',
    'Three lanes, a night market and a very angry cook behind you',
    'An endless runner over the wagons of a train that never stops',
    'Swipe left, swipe right: a fox outruns the storm',
  ],
  towers: [
    'Tower defence on the back of a giant turtle',
    'Tower defence for bakers, with mice marching on the cake',
    'Place catapults along the road before the goblin army marches in',
    'Tower defence with flowers against an army of slugs',
  ],
  blocks: [
    'Dig and build by day, last the night among swamp creatures',
    'Mine blue crystals and build a castle, block by block',
    'A block world at the bottom of the sea, with sharks at night',
    'Light four beacons on a block island, and every night the monsters come back',
    'Two teams wall in their hearts with blocks, then the wall between them falls',
    'Craft a pickaxe, dig for dinosaur bones and build a museum',
  ],
  farm: [
    'Grow pumpkins on a small farm on the moon',
    'Plant, harvest and fish on an island before winter comes',
  ],
  tycoon: [
    'Run a noodle stand and grow it into a galactic company',
    'An ice cream factory tycoon with very strange machines',
  ],
  tactics: [
    'Four thieves rob a museum, turn by turn',
    'Turn-based battles between two very polite armies of mice',
  ],
  football: [
    'Football under floodlights, five against five, in the rain',
    'A football cup on a small pitch, knights against pirates',
    'Cage football, penguins against polar bears',
    'Street football on the deck of a ship in a storm',
  ],
  carball: [
    'Football with rocket cars in a stadium at night',
    'Old taxis play football on the ice, and the ball is as big as a bus',
    'Car football two against two, on the roof of a skyscraper',
    'Monster trucks play football on a dry lake in the desert',
  ],
  golf: [
    'Mini golf in a dinosaur park',
    'Nine holes of golf on nine small planets',
  ],
  puzzle: [
    'Match three shells before the tide comes in',
    'Match glowing gems without waking the dragon',
    'A match three bakery where the cakes fall from the sky',
    'Match the stars by colour before the lighthouse goes dark',
  ],
  party: [
    'Thirty jelly beans stumble through an obstacle course',
    'A wobbly obstacle race for penguins, and only ten qualify',
  ],
  rhythm: [
    'Hit the notes to keep a skeleton band dancing',
    'A rhythm game for a drummer on a night train',
  ],
  city: [
    'An open city with a stolen ice cream van and a lot of police',
    'Drive, walk and deliver parcels in an open town by the sea',
  ],
  cards: [
    'A pirate card duel for a chest of rum',
    'Two witches cast spells from a deck of tarot cards',
    'A card battle where every card is an insect',
    'Collect ghosts on cards, build a deck and beat the undertaker',
  ],
}

export interface Idea { kind: TemplateId; text: string }

/** One of every kind, then the second one of every kind, and so on. So a few that stand next to each other are always different games. */
export function ideas(kinds: readonly TemplateId[]): Idea[] {
  const most = Math.max(0, ...kinds.map((k) => IDEAS[k].length))
  return Array.from({ length: most }, (_, i) => kinds.flatMap((kind) => (IDEAS[kind][i] ? [{ kind, text: IDEAS[kind][i] }] : []))).flat()
}
