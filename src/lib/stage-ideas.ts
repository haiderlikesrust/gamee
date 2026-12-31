import type { Held, Idea, IdeaFor, Twist, TwistsFor } from './stage'
import { lookOf } from './stage-words'
import type { TemplateId } from './types'

// Ideas for "Surprise me" and the twist buttons of the create page. Everything here is written by us and costs nothing.
// Every hero of a game goes with every place and every twist of it. tests/stage-ideas.test.ts tries them all: the planner
// has to pick the game they were written for, and nothing in them may be impossible here or belong to somebody else.

interface Game {
  /** One description from a hero, "a fox", and a place, "in a barn". */
  say: (hero: string, place: string) => string
  heroes: string[]
  /** The word that joins a place to the sentence stands before the line: "in|a barn". */
  places: string[]
  /** Whole sentences without the dot. Each has to work for every hero in every place. */
  twists: string[]
}

export const GAMES: Partial<Record<TemplateId, Game>> = {
  // It has one coast road, one evening and one car, see ask/cannot-race.ts. So its places are what stands beside that road.
  motorsport: {
    say: (h, p) => `A realistic car race ${p}. You are ${h}.`,
    heroes: ['a florist who brakes too late', 'a taxi driver on a day off', 'a grandpa with brand new gloves', 'a librarian who loves loud engines', 'a surfer who misses the tide', 'a judge who hates speed limits', 'a chess player who plans every bend', 'a vet with a very calm parrot', 'a piano teacher with perfect timing', 'a lift operator who wants to go sideways', 'a twin who has to beat the other twin', 'a nurse with very steady hands'],
    places: ['past|a lighthouse that winks at you', 'past|a whale that came to watch', 'past|a picnic nobody wants to leave', 'over|a bridge full of sleepy seagulls', 'through|a tunnel that hums along', 'above|a bay full of white sails', 'past|a snack bar with the best view', 'past|a wedding on the cliff', 'above|the calmest sea in years', 'past|a hill of cheering grandmas', 'past|a giant rubber duck in the bay', 'along|the cliffs just before dinner'],
    twists: ['Every rival has a silly name and a serious face', 'Your car wears the colours of a wasp', 'The lighthouse keeper waves when you lead', 'The quietest rival is the most dangerous one', 'Nobody remembers who came second', 'Your grandmother holds the lap record', 'One rival always brakes far too late', 'The last bend decides everything', 'Fans cheer from the roofs of their camper vans', 'The loser washes all eight cars', 'Seagulls cheer for whoever is last', 'Every rival thinks they taught you to drive'],
  },
  // One sea, one evening and one boat, like the race of cars. The places are what lies beside the course.
  boatrace: {
    say: (h, p) => `A realistic power boat race ${p}. You are ${h}.`,
    heroes: ['a ferry captain on a day off', 'a fisherman who is late for dinner', 'a lifeguard who never swims', 'a plumber with a love for water', 'a retired admiral with a new toy', 'a grandma who gets seasick on land', 'a pizza courier for faraway harbours', 'a diver who forgot to come up', 'a lighthouse owner who wants to see the other side', 'a swimming teacher in a hurry', 'a postman with wet letters', 'a windsurfer who ran out of wind'],
    places: ['past|a lighthouse that needs glasses', 'through|an arch of rock with a grumpy echo', 'past|a whale with a front row seat', 'past|a harbour wall full of cheering cousins', 'below|cliffs full of nosy seagulls', 'past|a yacht that is always in the way', 'past|a beach for exactly one person', 'around|buoys that ring when you touch them', 'below|a bridge where everybody waves', 'past|a village that holds its breath', 'past|a rubber duck the size of a church', 'over|the deepest blue in the country'],
    twists: ['Every rival has a silly name and dry socks', 'The rival with the pink towel is the one to fear', 'Second place has to swim home', 'One rival always waves at the camera', 'The loser scrubs every deck', 'The harbour master holds the lap record', 'The gulls have already picked a winner', 'The last buoy decides everything', 'Your boat is striped like a wasp', 'A dolphin swims along with the leader', 'Everybody gets wet and only one gets a towel', 'Your captain only talks in knots'],
  },
  // One wood, one morning and one hunter.
  hunt: {
    say: (h, p) => `A realistic deer hunt ${p}. You are ${h}.`,
    heroes: ['a librarian who is good at being quiet', 'a butler on his morning off', 'a violinist with very soft shoes', 'a postwoman who knows every path', 'a retired mime', 'a watchmaker with a lot of patience', 'a grandpa who hears everything', 'a tea maker who never hurries', 'a night guard who loves mornings', 'a painter looking for the right brown', 'a yoga teacher who can kneel for hours', 'a cook who only wanted mushrooms'],
    places: ['in|a wood that is older than the king', 'between|ferns as tall as a child', 'beside|an oak with a bad temper', 'in|a mist that smells of apples', 'around|a clearing where nobody speaks', 'below|branches full of gossiping birds', 'past|a boulder that looks like an aunt', 'in|a forest that holds its breath', 'along|a path that forgot where it goes', 'in|the first light of the year', 'past|a signpost with no opinion', 'between|trees that have seen it all'],
    twists: ['The oldest stag has never been seen twice', 'The wind always takes the side of the deer', 'One twig can spoil the whole morning', 'The biggest antlers belong to the shyest stag', 'The ranger counts every cartridge', 'The deer have a lookout and he is very good', 'Whoever waits longest wins', 'The birds tell on you', 'Your boots squeak a little', 'The best shot is the one nobody hears coming', 'The sun is up in five minutes', 'A fox is watching you'],
  },
  // One coast, one evening and one plane. The places are what lies under the course.
  planerace: {
    say: (h, p) => `A realistic plane race ${p}. You are ${h}.`,
    heroes: ['a crop duster with big dreams', 'a pilot who is afraid of ladders', 'a grandpa with aviator glasses', 'a flight attendant who finally sits in front', 'a postman with very fast mail', 'a bird watcher who got too close', 'a window cleaner for tall houses', 'a kite champion without a kite', 'a weather reporter who wants to see for herself', 'a mechanic who built it at night', 'a baker who delivers by air', 'a retired stunt double'],
    places: ['along|a coast where the sheep look up', 'over|mountains that duck just in time', 'past|cliffs full of jealous seagulls', 'over|a village that hangs up its washing', 'through|gates that are taller than the church', 'over|a bridge full of waving people', 'low over|a sea as flat as a mirror', 'over|a goat that has seen everything', 'past|a cloud that is always in the way', 'over|a beach with one empty chair', 'along|a road where every car stops to watch', 'over|the last hill before dinner'],
    twists: ['Every rival has a silly name and a clean scarf', 'The rival with the pink smoke is the one to fear', 'Second place washes all the planes', 'One rival flies every lap with a cup of tea', 'The control tower is a very strict aunt', 'The last gate decides everything', 'Your smoke has the colour of your coin', 'A pigeon holds the lap record', 'The loser walks home', 'Your plane is striped like a wasp', 'Everybody waves, nobody lets you pass', 'The winner signs a cloud'],
  },
  // The road of the cars, with one bike. The places are what stands beside it.
  bikerace: {
    say: (h, p) => `A realistic motorbike race ${p}. You are ${h}.`,
    heroes: ['a postman who never uses the brakes', 'a grandma with a leather suit', 'a baker with very warm gloves', 'a violinist who loves loud exhausts', 'a yoga teacher who leans too far', 'a tailor who sewed his own suit', 'a night nurse on the way home', 'a gardener with green handlebars', 'a retired acrobat with one more trick', 'a pizza courier without any pizza', 'a philosopher in a big hurry', 'a dentist with nerves of steel'],
    places: ['past|a lighthouse that never blinks', 'past|a goat with a front row seat', 'over|a bridge that sings in the wind', 'through|a tunnel that loves the noise', 'above|a bay full of sleepy boats', 'past|a cafe that saves you a table', 'along|cliffs with a very good view', 'past|a bus full of cheering aunts', 'above|a sea that holds its breath', 'past|a wall covered in seagulls', 'past|a farmer who times every lap', 'along|a road with no straight bits'],
    twists: ['Every rival has a silly name and a shiny helmet', 'Your knee has to touch the ground twice', 'The rival in pink never brakes', 'Nobody sits up before the last kerb', 'Second place polishes all eight bikes', 'The goat has picked a winner already', 'One rival waves at every photographer', 'Your bike is striped like a wasp', 'The lap record belongs to your aunt', 'The quietest rider is the fastest one', 'Everybody bows to the lighthouse', 'The loser pays for the coffee'],
  },
  gunrace: {
    say: (h, p) => `A realistic race with machine guns on the cars ${p}. You are ${h}.`,
    heroes: ['a retired stunt driver with one more trick', 'a florist with two machine guns', 'a mechanic who fixed the guns first', 'a grandma who never lets anybody pass', 'a debt collector with a very fast car', 'a baker who is late and well armed', 'a tow truck driver who wants revenge', 'a bodyguard without anybody to guard', 'a tailor in a bulletproof suit', 'a lawyer who is tired of talking', 'a beekeeper with a bad temper', 'a bus driver who finally has a sports car'],
    places: ['above|a sea that has seen worse', 'past|a lighthouse with a front row seat', 'over|a bridge that deserves better', 'through|a tunnel full of echoes', 'past|a hotel that closed its shutters', 'past|a beach with very sleepy lifeguards', 'above|a harbour full of nervous fishermen', 'past|a gas station that sells only smoke', 'past|a chapel with new holes in its bell', 'above|the last quiet bay', 'past|a vineyard that hides under blankets', 'past|a row of very brave palm trees'],
    twists: ['Whoever leads has the most enemies', 'The guns run dry just when you need them', 'The slowest rival is the best shot', 'Every rival you knock out comes back angry', 'The gates on the road fill your guns', 'Nobody is safe on the last straight', 'Save some rounds for the last bend', 'Your car is loud and your guns are louder', 'Two rivals always go for the leader', 'Smoke on the road means somebody was too slow', 'A clean shot counts more than a clean bend', 'The prettiest car gets shot at first'],
  },
  racer: {
    say: (h, p) => `You are ${h}. Race karts ${p}.`,
    heroes: ['a cat with a noodle cart', 'a grandma in a turbo armchair', 'a penguin on a rocket sled', 'a postman with nine lost parcels', 'a baker in a bathtub on wheels', 'a farmer on an angry lawn mower', 'a goose that stole the keys', 'a snail with a jet engine', 'a chauffeur who is late for a wedding', 'a dentist in a giant shoe', 'a sleepy bear in a shopping cart', 'two squirrels sharing one helmet'],
    places: ['down|a snowy mountain road at night', 'along|a cliff road at sunset', 'through|a foggy harbour', 'around|a giant breakfast table', 'through|a chocolate factory', 'over|the hills of a very sleepy town', 'around|a volcano that is about to sneeze', 'through|a rainy city at night', 'around|a frozen lake', 'through|a desert with too many cactuses', 'around|the rings of a small planet', 'through|a haunted pumpkin patch'],
    twists: ['There is hot soup in the back, so do not spill it', 'The last one in every lap is out', 'Every crash makes you a little bigger', 'Sheep cross the road and are in no hurry', 'The brakes are only for show', 'Your own ghost from the last lap is faster and quite rude', 'Geese guard all the short cuts', 'The longer you drift, the louder the crowd sings', 'The road gets narrower every lap', 'Every lap somebody turns the gravity down', 'One golden tyre is hidden in every lap', 'The last jump only counts with a backflip'],
  },
  fps: {
    say: (h, p) => `A first person shooter ${p}. You are ${h}.`,
    heroes: ['a night guard in a duck costume', 'a retired spy who lost his glasses', 'a cook who ran out of patience', 'a plumber with a paint rifle', 'a wedding singer on a secret mission', 'a farmer who wants his tractor back', 'a museum guide who finally had enough', 'a pizza baker behind enemy lines', 'an accountant on his first mission', 'a sheriff with a very big hat', 'a hairdresser with a very steady hand', 'a grandpa who only wanted a quiet evening'],
    places: ['in|a flooded shopping mall', 'in|a snowy border town', 'in|a cheese factory at night', 'in|a foggy shipyard', 'in|a hotel with far too many doors', 'in|a toy warehouse after closing time', 'in|a western town at sunset', 'in|a museum full of fake dinosaurs', 'in|a rainy market street', 'in|a castle that nobody ever finished', 'in|an old station in the jungle', 'in|a frozen radio station'],
    twists: ['The enemies are robots that apologise when they miss', 'Loud shots wake up the geese', 'You can only reload when you stand still', 'Every light bulb is about to give up', 'Every enemy drops a sandwich that heals you', 'The enemies remember where you like to hide', 'A robot butler as tall as a house waits at the end', 'Every broken vase costs you points', 'The last room is always full of soap bubbles', 'You carry a golden trophy that glows in the dark', 'Every good shot throws confetti', 'When the alarm rings, you have one minute to get out'],
  },
  runner: {
    say: (h, p) => `A 3D platformer. You are ${h}. Jump ${p}.`,
    heroes: ['a frog with a tiny jetpack', 'a sock looking for the other sock', 'a goat who is afraid of heights', 'a chef who lost a pancake', 'a robot with springs for feet', 'a penguin who wants to fly', 'an astronaut who missed the bus home', 'a mouse with a wizard hat', 'a snowman who dreams of summer', 'a teapot with legs', 'a hamster who left the wheel', 'a pirate without a boat'],
    places: ['across|floating tea cups in the sky', 'between|islands above a sea of lava', 'over|giant mushrooms in the fog', 'across|frozen clouds in the snow', 'over|the walls of a toy castle', 'across|flying books at night', 'over|the backs of sleeping whales', 'between|very small moons', 'across|floating sandwiches at sunset', 'between|treehouses in a rainy jungle', 'across|the pillows of a giant', 'over|broken statues above a desert'],
    twists: ['The clouds below rise, and they are hungry', 'Every platform holds you only once', 'The longer you stay in the air, the more it counts', 'A grumpy bird has your hat, and you want it back', 'Some platforms are asleep and roll over', 'Gravity takes a break every minute', 'Land on a bell and everything jumps with you', 'The springs are strong but have bad aim', 'Your umbrella lets you glide, but the wind hates it', 'Every tenth platform is secretly a turtle', 'A golden key hides on the hardest path', 'The wind changes its mind every few jumps'],
  },
  dash: {
    say: (h, p) => `An endless runner with no finish line. You are ${h}. Run ${p}.`,
    heroes: ['a courier with a birthday cake', 'a raccoon with a stolen sandwich', 'a bride who is late for the wedding', 'a chicken who knows too much', 'a waiter with a very full tray', 'a thief in squeaky shoes', 'a robot who skipped his update', 'a student who forgot his trousers', 'a monkey with the crown of the king', 'a ninja with a noisy backpack', 'a mailman with one last love letter', 'a snowman who is afraid of spring'],
    places: ['over|the rooftops of a rainy city at night', 'along|a freight train in the snow', 'through|a market at rush hour', 'over|the roofs of a foggy harbour', 'through|a museum at night', 'along|a castle wall at sunset', 'through|a factory for rubber ducks', 'under|the neon signs of a future city', 'through|an old jungle temple', 'down|a street full of pianos', 'through|a frozen train yard', 'along|a pier full of hungry seagulls'],
    twists: ['An angry drone follows you and gives bad advice', 'One mistake is forgiven, two are not', 'A cat always knows the better way', 'Every minute left and right change places', 'The faster you go, the louder the band plays', 'Pigeons mark the safe lane, most of the time', 'Slide under a washing line and you wear what you catch', 'A street dog keeps you company for a while', 'The trains come from both sides', 'Somebody left banana peels everywhere', 'The street lamps go out behind you, one by one', 'Your rival is always one step ahead and waves'],
  },
  royale: {
    say: (h, p) => `A battle royale ${p}. You are ${h}. Only one gets out.`,
    heroes: ['a tourist who booked the wrong trip', 'a lumberjack with a soft heart', 'a fisherman who knows every bush', 'a scout with too many badges', 'a weatherman who hates rain', 'a violin player with a loud secret', 'a goose farmer without geese', 'a photographer who wants one good picture', 'a diver who still wears his flippers', 'a lighthouse keeper on his day off', 'a gardener with a grudge', 'a pilot who jumped too early'],
    places: ['on|an island with a sleeping volcano', 'in|a valley deep in snow', 'on|a foggy island full of sheep', 'on|an island with one very good bakery', 'in|an empty holiday park at sunset', 'on|a golf course that nobody mows', 'on|a rainy island with three lighthouses', 'in|a ghost town at night', 'around|a lake under thick ice', 'on|an island made for spoiled dogs', 'in|a forest with a broken roller coaster', 'on|an old film set in the desert'],
    twists: ['The ring is a flock of angry seagulls', 'When five are left, all shoes begin to squeak', 'Every crate from the sky plays loud music', 'The best house is full of treasure and also full of bees', 'You land with a frying pan and nothing else', 'Open doors stay open, so think before you walk in', 'A horn blows, and for one minute fog hides everything', 'The best weapon is also the heaviest', 'There is one secret tunnel, and it moves every match', 'You may hide in a bush, but the bush sneezes', 'An ice cream truck drives around and sells bandages', 'Whoever leads is followed by a small sad cloud'],
  },
  slasher: {
    say: (h, p) => `A hack and slash adventure ${p}. You are ${h}.`,
    heroes: ['a knight whose armour squeaks', 'a viking who hates the cold', 'a samurai with a tiny dog', 'a blacksmith who tests his own work', 'a gravedigger who wants his hat back', 'a princess who skipped the ball', 'a monk with a very heavy spoon', 'a gladiator in slippers', 'a beast hunter who is scared of mice', 'a barbarian with good manners', 'an old king who wants his chair back', 'a witch who prefers an axe'],
    places: ['in|a snowy ruin', 'in|a temple at sunset', 'on|a bridge over lava', 'in|a throne room at night', 'in|a foggy graveyard', 'in|a frozen arena at night', 'in|a garden of stone giants', 'on|the deck of a ghost ship in the rain', 'in|the hall of a sleeping dragon', 'in|a palace in the desert', 'in|a kitchen made for giants', 'on|a mountain top above the clouds'],
    twists: ['The boss gets angrier each time you dodge', 'A perfect block heals you', 'Every beaten giant leaves a better sword', 'Your sword talks and is never impressed', 'Three hits in a row set your blade on fire', 'The last boss copies your favourite move', 'Every enemy bows before the fight', 'You ring a bell when you feel ready for the next giant', 'Broken pillars fall on whoever stands below', 'You get one healing drink, so choose the moment well', 'A wolf fights at your side and wants breaks', 'When the bell rings, your weapon changes'],
  },
  towers: {
    say: (h, p) => `Tower defence. You are ${h}. Build towers to defend ${p}.`,
    heroes: ['a wizard who overslept', 'a gardener with a catapult', 'a king with a very small army', 'an engineer who only trusts springs', 'a cheese maker with a secret', 'a general who is afraid of chickens', 'a dragon who has retired', 'a witch with too many pumpkins', 'a beekeeper with a plan', 'a snowman with a snow cannon', 'a cook who throws hot soup', 'a robot who loves flowers'],
    places: ['|the last bakery in a foggy valley', '|a mountain village in the snow', '|a crooked castle at night', '|a mountain made of cheese', '|a garden of giant carrots', '|a pumpkin farm in the fog', '|a small base on the moon', '|a frozen harbour', '|a library in the desert', '|a royal picnic at sunset', '|a town made of toys', '|a temple in the rainy jungle'],
    twists: ['Every fifth wave is led by a very proud duck', 'The enemies are giant snails, slow but many', 'Towers are jealous and work better alone', 'Once per wave you may ring the big bell', 'The road splits in two, and so do the enemies', 'Beaten enemies leave honey that slows the next ones', 'You can break the bridge, but only once', 'The last boss wears a crown that is too big for him', 'Three towers of the same kind start to sing and hit harder', 'The wind turns and takes your arrows with it', 'You may move one tower between two waves', 'Flying pigs do not care about the road'],
  },
  blocks: {
    say: (h, p) => `A block world. You are ${h}. Dig and build ${p}.`,
    heroes: ['a mole with a lantern', 'a hermit who wants a bigger house', 'a gnome who hates stairs', 'a pirate who buried it too well', 'an astronaut with only a shovel', 'a baker who needs a stone oven', 'a sheep with big plans', 'a princess who wants to live underground', 'a robot who collects rocks', 'a farmer on the wrong planet', 'a ghost who needs a new home', 'a beaver with a building permit'],
    places: ['on|an island full of sheep', 'in|a frozen valley', 'on|a small red planet', 'under|a snowy mountain', 'in|a jungle with old ruins', 'in|a desert full of old bones', 'on|islands that float in the sky', 'in|a foggy swamp', 'on|the back of a sleeping giant', 'by|a lake that glows at night', 'in|a forest where it always rains', 'in|a canyon at sunset'],
    twists: ['At night the rocks wake up', 'Four fires must burn before the beast comes', 'Somebody lives in every deep hole', 'Your pickaxe gets better with every cave', 'Well fed sheep carry your stones', 'On the seventh night a beast comes, and it hates doors', 'Rain fills your cellar, so build a roof first', 'A treasure map lies around in four pieces', 'Lamps keep the monsters polite', 'A trader comes by on a llama and only wants carrots', 'The tallest house attracts lightning', 'Something below is digging towards you'],
  },
  football: {
    say: (h, p) => `A football game ${p}. You are ${h}.`,
    heroes: ['a goalkeeper who wants to score', 'a baker in his first big match', 'a captain who never passes', 'a retired pirate with a wooden leg', 'a referee who finally gets to play', 'a plumber in yellow boots', 'a coach who had to step in', 'a night guard with fast feet', 'a florist with a perfect left foot', 'a cook with a very big hat', 'a grandpa in golden boots', 'a dentist with a very hard shot'],
    places: ['on|a snowy pitch at night', 'in|a stadium in the rain', 'on|a beach at sunset', 'on|the roof of a hotel', 'on|a village pitch next to the cows', 'in|a castle yard', 'on|an old airfield in the fog', 'on|a pitch in the desert', 'in|a harbour between containers', 'on|a frozen pond', 'in|a rainy backstreet at night', 'on|a pitch below a volcano'],
    twists: ['Every goal makes the ball a little bigger', 'The last goal counts double', 'The goals get smaller for whoever leads', 'Goals from far away count double', 'After five minutes the next goal wins', 'The ball is wet, heavy and very slippery', 'Every header makes the crowd sing', 'A goal only counts after three passes', 'The keepers are huge but sleepy', 'A dog runs onto the pitch and is quite good', 'The wind picks a new side every minute', 'Whoever is behind runs a little faster'],
  },
  carball: {
    say: (h, p) => `A car football game ${p}. You are ${h}.`,
    heroes: ['a milkman who never spills a drop', 'a grandma with a rocket engine', 'an ice cream man in a turbo van', 'a driving teacher who lost control', 'a mechanic who never reads the manual', 'a tram conductor on his day off', 'a stunt driver with bad brakes', 'a farmer in a flying pickup', 'a parking guard who wants revenge', 'a firefighter in a very small truck', 'a chef in a rocket kitchen', 'a hotel valet who took the wrong car'],
    places: ['in|an arena on the moon', 'in|a snowy arena', 'in|a giant empty swimming pool', 'in|a rainy arena at night', 'in|a hall under a volcano', 'in|a foggy ship hangar', 'on|the roof of a skyscraper at sunset', 'in|a frozen arena', 'in|an arena in the desert', 'in|a giant shopping mall', 'in|a castle with a glass roof', 'in|a neon arena in the city'],
    twists: ['Every goal turns the gravity down a little', 'A goal off the ceiling counts double', 'The goals change sides every two minutes', 'The ball is a giant orange and bounces like one', 'The boost only works in the air', 'In the last minute the floor turns to ice', 'The goals shrink for whoever leads', 'The smaller the car, the harder the kick', 'In the last minute there are two balls', 'The ball glows hotter until somebody touches it', 'Every save fills up your boost', 'One corner of the arena is a trampoline'],
  },
  puzzle: {
    say: (h, p) => `A match three game ${p}. You are ${h}.`,
    heroes: ['a jeweller with butterfingers', 'a baker who mixed up all orders', 'a witch who needs the right mushrooms', 'a raccoon who loves shiny things', 'a robot who sorts sweets', 'a florist with stubborn flowers', 'a mermaid with too many pearls', 'a tailor who lost his buttons', 'a dragon who tidies up his gold', 'a grandma with a famous jam', 'an alien who collects fruit', 'a burglar with very good taste'],
    places: ['in|a giant box of candy', 'in|a sunken treasure room', 'on|the desk of a wizard', 'in|a jam factory', 'in|a royal tea kitchen', 'in|a museum of buttons', 'in|a frozen palace', 'in|the cellar of a dragon', 'on|a picnic blanket', 'in|the pantry of a space station', 'in|a haunted toy shop', 'in|a flower market'],
    twists: ['Four in a row wake the cat, and the cat clears a row', 'Ice only melts next to a match', 'One tile on every tray is an impostor', 'A long chain makes the table dance', 'Three keys have to reach the bottom', 'Every move you save turns into fireworks', 'One colour is cursed and slowly spreads', 'Rare tiles giggle before they fall', 'A mouse steals a tile every ten moves', 'Big matches bake a cake that explodes', 'The last tray is upside down', 'Every customer wants something else and is in a hurry'],
  },
  cards: {
    say: (h, p) => `A turn based card duel ${p}. You are ${h}.`,
    heroes: ['a wizard who forgot his spells', 'an uncle who cheats badly', 'an old queen with a sharp tongue', 'a frog who wants to be king', 'a detective with cold tea', 'a ghost who hates losing', 'a cook with secret recipes', 'a knight who only brought vegetables', 'a mind reader who is always wrong', 'a fox in a fine suit', 'a robot who just learned to bluff', 'a farmer with an army of chickens'],
    places: ['in|an old inn at night', 'on|a night ferry', 'in|the cellar of a castle', 'in|a haunted library', 'on|a pirate ship', 'in|a tea house at sunset', 'in|a cave of friendly trolls', 'in|the back room of a bakery', 'in|a circus tent', 'on|the moon', 'in|a hut in the swamp', 'in|a royal bathroom'],
    twists: ['Every creature is a guest at a very strange dinner', 'Creatures get grumpy when you call them twice', 'The weakest creature beats the strongest', 'After each win you take one card from the loser', 'Your cards whisper what they think of you', 'One creature in every deck is asleep', 'Candles pay for cards, and they burn down', 'Your rival always blinks before a big move', 'Three animals side by side call a dragon', 'Every rival breaks one rule, and you find out which', 'Beaten creatures come back once as ghosts', 'The last rival plays with your old deck'],
  },
}
const IDS = Object.keys(GAMES) as TemplateId[]

// ---- Surprise me -------------------------------------------------------------

const big = (s: string) => s.charAt(0).toUpperCase() + s.slice(1), small = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)
/** FNV with a last stir, so that names that differ in one letter are far apart. */
function numberOf(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  h = Math.imul(h ^ (h >>> 15), 2246822507)
  return (h ^ (h >>> 13)) >>> 0
}
/** Steps that visit all of twelve before one comes again. */
const STEPS = [1, 5, 7, 11]
const at = <T>(list: readonly T[], name: string, part: string, turn: number) => {
  const n = numberOf(`${part}:${name}`), step = list.length === 12 ? STEPS[(n >>> 8) % 4]! : 1
  return list[(n + turn * step) % list.length]!
}
const placeOf = (line: string) => { const [join, place] = line.split('|') as [string, string]; return { place: big(place), said: join ? `${join} ${place}` : place } }
const PLACES = new Map(IDS.flatMap((id) => GAMES[id]!.places.map((l) => { const p = placeOf(l); return [p.place, p.said] as const })))
/** The game a held part was written for. No part stands in two games. */
const HOME = new Map(IDS.flatMap((id) => { const g = GAMES[id]!; return [...g.heroes.map(big), ...g.places.map((l) => placeOf(l).place), ...g.twists].map((s) => [s, id] as const) }))

/** Works for parts of different games as well: the sentence is the one of `template`. */
export function sentenceOf({ hero, place, twist }: Omit<Idea, 'text'>, template: TemplateId): string {
  const bare = (s: string) => s.trim().replace(/[.!]+$/, '')
  return `${(GAMES[template] ?? GAMES.racer!).say(small(bare(hero)), PLACES.get(place) ?? `in ${small(bare(place))}`)} ${big(bare(twist))}.`
}

/**
 * The same seed always gives the same idea. A number at its end is the turn: from "Noodle 1" to "Noodle 2" everything that
 * is not held changes. The game stays the one of a held part, or the one asked for.
 */
export const ideaFor: IdeaFor = (seed, held: Held = {}, template) => {
  const m = /^(.*?)[\s#:]*(\d{1,6})?$/su.exec(seed.trim())!, name = m[1]!.toLowerCase().replace(/\s+/g, ' '), turn = Number(m[2] ?? 0)
  const kept = [held.hero, held.place, held.twist].map((s) => s && HOME.get(s)).find(Boolean)
  const id = template && GAMES[template] ? template : kept || at(IDS, name, 'game', turn)
  const g = GAMES[id]!
  const parts = { hero: held.hero ?? big(at(g.heroes, name, 'hero', turn)), place: held.place ?? placeOf(at(g.places, name, 'place', turn)).place, twist: held.twist ?? at(g.twists, name, 'twist', turn) }
  return { ...parts, text: sentenceOf(parts, id) }
}

// ---- Twists ------------------------------------------------------------------

/** said: a text with these words has it already, in one way or another. */
type Turn = Twist & { said: RegExp }
const turn = (id: string, label: string, sentence: string, said: RegExp): Turn => ({ id, label, sentence, said })
const LIFE = /\b(?:one|1|single|no extra|only) (?:life|lives|try|chance)\b|permadeath|\bone (?:crash|mistake|hit)\b/i
const BOSS = /\bboss|\bchampion|final (?:enemy|fight)|waits? at the end/i
const NIGHT = turn('night', 'Make it night', 'It is night.', /\b(?:night|midnight|dark|moon|day|noon|sunny|sunset|dusk|dawn|evening|morning)/i)
const SNOW = turn('snow', 'Let it snow', 'It is snowing.', /\b(?:snow|winter|frozen|ic[ey]|rain|storm|fog|mist|sunny|weather|desert|lava)/i)
const FOG = turn('fog', 'Bring fog', 'There is thick fog.', SNOW.said), RAIN = turn('rain', 'Bring rain', 'It is raining.', SNOW.said)

/** The best first. The sky comes behind them, where the game has one. */
const TURNS: Partial<Record<TemplateId, Turn[]>> = {
  motorsport: [
    turn('champion', 'Add a champion', 'The champion starts right beside you.', BOSS), turn('clock', 'Against the clock', 'There are no rivals, only the clock.', /clock|no rivals|alone/i),
    turn('short', 'Just one lap', 'A race has one lap.', /\blaps?\b/i), turn('hard', 'Better rivals', 'The other drivers are very hard to beat.', /(?:hard|easy) to beat/i),
    turn('gold', 'Paint it gold', 'Your car is gold.', /\bgold/i), turn('wasp', 'Black and yellow', 'Your car is black and yellow.', /\b(?:black|yellow|wasp)\b/i),
    turn('fans', 'Add cheering fans', 'Fans stand behind the walls and cheer.', /\bfans?\b|crowd|cheer/i), turn('whale', 'Add a whale', 'A whale jumps out of the sea.', /\bwhales?\b/i),
    turn('balloons', 'Add balloons', 'Hot air balloons float over the sea.', /balloons?/i), turn('names', 'Name the rivals', 'Every rival has a name and a number.', /\bnames?\b/i),
  ],
  boatrace: [
    turn('champion', 'Add a champion', 'The champion starts right beside you.', BOSS), turn('rough', 'Rough sea', 'The sea is rough and the boats jump.', /rough|\bwaves?\b/i),
    turn('calm', 'Flat sea', 'The sea is calm and almost flat.', /\bcalm\b|\bflat\b/i), turn('short', 'Just one lap', 'A race has one lap.', /\blaps?\b/i),
    turn('hard', 'Better rivals', 'The other skippers are very hard to beat.', /(?:hard|easy) to beat/i), turn('clock', 'Against the clock', 'There are no rivals, only the clock.', /clock|no rivals|alone/i),
    turn('wasp', 'Black and yellow', 'Your boat is black and yellow.', /\b(?:black|yellow|wasp)\b/i), turn('whale', 'Add a whale', 'A whale jumps out of the sea.', /\bwhales?\b/i),
    turn('balloons', 'Add balloons', 'Hot air balloons float over the sea.', /balloons?/i), turn('names', 'Name the rivals', 'Every rival has a name and a number.', /\bnames?\b/i),
  ],
  hunt: [
    turn('shy', 'Shyer deer', 'The deer are very hard to surprise.', /hard|easy|shy/i), turn('easy', 'Trusting deer', 'The deer are easy to get close to.', /hard|easy|shy/i),
    turn('one', 'One cartridge', 'There is only one cartridge.', /cartridges?|bullets?/i), turn('long', 'A longer hunt', 'A hunt takes ten minutes.', /\bminutes?\b/i),
    turn('noprints', 'No prints', 'A stag that runs on leaves no prints.', /\bprints?\b/i), turn('quick', 'A quick hunt', 'A hunt takes three minutes.', /\bminutes?\b/i),
    turn('big', 'Bigger herds', 'The herds are bigger.', /\bherds?\b/i), turn('names', 'Name the stags', 'Every stag has a name.', /\bnames?\b/i),
    turn('boars', 'More wild boars', 'More wild boars live in the wood.', /\bboars?\b/i), turn('pack', 'A bigger pack', 'Six wolves hunt in the wood.', /\b(?:wolf|wolves)\b/i), turn('bears', 'Two bears', 'Two brown bears live in the wood.', /\bbears?\b/i),
    turn('noblood', 'No blood', 'There is no blood in this hunt.', /\bblood\b/i), turn('shywolves', 'Shy wolves', 'The wolves never turn on the hunter.', /\b(?:wolf|wolves)\b/i),
    turn('nohides', 'Carry it all', 'The hunter carries the whole deer and cannot take only its hide.', /\b(?:hides?|skin\w*|pelts?)\b/i),
  ],
  planerace: [
    turn('champion', 'Add a champion', 'The champion starts right beside you.', BOSS), turn('rough', 'Rough air', 'The air is rough and the planes shake.', /rough|\bgusts?\b|\bwind/i),
    turn('calm', 'Calm air', 'The air is calm.', /\bcalm\b/i), turn('short', 'Just one lap', 'A race has one lap.', /\blaps?\b/i),
    turn('hard', 'Better rivals', 'The other pilots are very hard to beat.', /(?:hard|easy) to beat/i), turn('clock', 'Against the clock', 'There are no rivals, only the clock.', /clock|no rivals|alone/i),
    turn('wasp', 'Black and yellow', 'Your plane is black and yellow.', /\b(?:black|yellow|wasp)\b/i), turn('smoke', 'Coloured smoke', 'Your plane trails smoke in the colour of the coin.', /\bsmoke\b/i),
    turn('balloons', 'Add balloons', 'Hot air balloons float over the sea.', /balloons?/i), turn('names', 'Name the rivals', 'Every rival has a name and a number.', /\bnames?\b/i),
  ],
  bikerace: [
    turn('champion', 'Add a champion', 'The champion starts right beside you.', BOSS), turn('clock', 'Against the clock', 'There are no rivals, only the clock.', /clock|no rivals|alone/i),
    turn('short', 'Just one lap', 'A race has one lap.', /\blaps?\b/i), turn('hard', 'Better rivals', 'The other riders are very hard to beat.', /(?:hard|easy) to beat/i),
    turn('gold', 'Paint it gold', 'Your bike is gold.', /\bgold/i), turn('wasp', 'Black and yellow', 'Your bike is black and yellow.', /\b(?:black|yellow|wasp)\b/i),
    turn('fans', 'Add cheering fans', 'Fans stand behind the walls and cheer.', /\bfans?\b|crowd|cheer/i), turn('whale', 'Add a whale', 'A whale jumps out of the sea.', /\bwhales?\b/i),
    turn('balloons', 'Add balloons', 'Hot air balloons float over the sea.', /balloons?/i), turn('names', 'Name the rivals', 'Every rival has a name and a number.', /\bnames?\b/i),
  ],
  gunrace: [
    turn('champion', 'Add a champion', 'The champion starts right beside you.', BOSS), turn('short', 'Just one lap', 'A race has one lap.', /\blaps?\b/i),
    turn('calm', 'Nobody shoots back', 'The rivals do not shoot back.', /shoot back/i), turn('hard', 'Better rivals', 'The other drivers are very hard to beat.', /(?:hard|easy) to beat/i),
    turn('few', 'Few bullets', 'The guns are nearly empty most of the time.', /empty|ammo|ammunition|bullets/i), turn('gold', 'Paint it gold', 'Your car is gold.', /\bgold/i),
    turn('wasp', 'Black and yellow', 'Your car is black and yellow.', /\b(?:black|yellow|wasp)\b/i), turn('whale', 'Add a whale', 'A whale jumps out of the sea.', /\bwhales?\b/i),
    turn('balloons', 'Add balloons', 'Hot air balloons float over the sea.', /balloons?/i), turn('names', 'Name the rivals', 'Every rival has a name and a number.', /\bnames?\b/i),
  ],
  racer: [
    turn('chase', 'Somebody follows you', 'Somebody follows you and gets faster.', /follow|chas|behind you/i), turn('narrow', 'Shrink the road', 'The road gets narrower every lap.', /narrow/i),
    turn('cargo', 'Carry something', 'You carry a tall cake that must not fall.', /spill|carr(?:y|ies)|cargo|deliver|parcel|cake/i), turn('jumps', 'Add big jumps', 'There are big jumps over deep gaps.', /\bjump|ramp|backflip/i),
    turn('out', 'Last one is out', 'The last one in every lap is out.', /last one|knock ?out|eliminat/i), turn('cows', 'Put cows on the road', 'Cows stand on the road and will not move.', /\bcows?\b|sheep|animals? on/i),
    turn('short', 'Hide short cuts', 'Secret short cuts save time.', /short ?cut/i), turn('life', 'Only one crash', 'One crash and the race is over.', LIFE), turn('ghost', 'Race your best lap', 'The ghost of your best lap drives with you.', /ghost/i), turn('champion', 'Add a champion', 'The champion waits in the last race.', BOSS),
  ],
  fps: [
    turn('life', 'Only one life', 'You only have one life.', LIFE), turn('boss', 'Add a boss', 'An armoured boss waits at the end.', BOSS),
    turn('zombies', 'Make them zombies', 'The enemies are zombies.', /zombie|undead|enemies are/i), turn('sneak', 'Let me sneak', 'Guards who do not notice you can be passed.', /sneak|stealth|silent|notice/i),
    turn('dark', 'Cut the lights', 'The power fails again and again.', /lights? go|blackout|power fails/i), turn('rescue', 'Save somebody', 'A scientist has to be rescued.', /rescue|save|hostage/i),
    turn('clock', 'Against the clock', 'You have five minutes to get out.', /minutes?|clock|timer?\b/i), turn('ammo', 'Few bullets', 'Bullets are rare.', /bullets|ammo/i),
    turn('gear', 'Hide better gear', 'Better weapons are hidden in side rooms.', /better (?:gear|weapons)|hidden/i), turn('alarm', 'Add an alarm', 'An alarm calls more guards.', /alarm/i),
  ],
  runner: [
    turn('life', 'Only one life', 'You only have one life.', LIFE), turn('rise', 'Let the ground rise', 'Lava rises from below.', /lava|rises?\b/i),
    turn('break', 'Break the platforms', 'Platforms break after one jump.', /break|crumbl|holds you/i), turn('low', 'Low gravity', 'The gravity is low.', /gravity/i),
    turn('glide', 'Let me glide', 'You can glide with an umbrella.', /glid|umbrella|wings|jetpack/i), turn('boss', 'Add a boss', 'A giant bird is the boss at the end.', BOSS),
    turn('keys', 'Hide golden keys', 'Golden keys are hidden on the hard paths.', /\bkeys?\b/i), turn('wind', 'Add wind', 'Strong wind pushes you to the side.', /\bwind/i), turn('spring', 'Add springs', 'Springs throw you very high.', /spring|trampoline/i), turn('chase', 'Somebody follows you', 'A shadow follows every step you take.', /follow|chas/i),
  ],
  dash: [
    turn('chase', 'Somebody follows you', 'An angry dog follows you.', /follow|chas|behind you/i), turn('one', 'Only one mistake', 'One mistake ends the run.', LIFE),
    turn('fast', 'Faster and faster', 'It gets faster every minute.', /faster|speed/i), turn('trains', 'Send more trains', 'Trains come from both sides.', /trains/i),
    turn('swap', 'Swap left and right', 'Every minute left and right change places.', /left and right/i), turn('wall', 'Run on walls', 'You can run along walls.', /\bwalls?\b/i),
    turn('carry', 'Carry something', 'You carry a tall cake that must not fall.', /carr(?:y|ies)|cake|tray|deliver/i), turn('fork', 'Split the way', 'The way splits, and the high road pays more points.', /splits?|high road/i),
    turn('magnet', 'Add a magnet', 'A magnet pulls in everything that shines.', /magnet/i), turn('peel', 'Drop banana peels', 'Banana peels lie everywhere.', /banana/i),
  ],
  royale: [
    turn('crates', 'More crates', 'Many crates fall from the sky.', /crates?/i), turn('ring', 'Faster ring', 'The ring closes twice as fast.', /\bring\b|zone|circle/i),
    turn('pan', 'Start with a pan', 'You land with a frying pan and nothing else.', /pan\b|nothing else/i), turn('knife', 'Only short range', 'There are only weapons for short range.', /short range|only (?:swords|knives|melee)/i),
    turn('volcano', 'Wake the volcano', 'A volcano wakes up in the last minutes.', /volcano/i), turn('tunnel', 'Add tunnels', 'Secret tunnels lead under the island.', /tunnel/i),
    turn('cars', 'Let me drive', 'Old jeeps stand along the roads, and you can use them.', /jeep|driv|vehicle|\bcars?\b/i), turn('bear', 'Wake the bears', 'Bears live in the woods and hate noise.', /\bbears?\b/i),
    turn('gold', 'Hide one golden weapon', 'One golden weapon is hidden in every match.', /golden/i), turn('loud', 'Make steps loud', 'Everybody hears loud steps.', /loud|hears?/i),
  ],
  slasher: [
    turn('life', 'Only one life', 'You only have one life.', LIFE), turn('boss', 'One more boss', 'A dragon is the last boss.', /last boss|dragon/i),
    turn('block', 'Reward good blocks', 'A perfect block heals you.', /\bblocks?\b|parry/i), turn('fire', 'Burning blade', 'Three hits in a row set your blade on fire.', /blade|on fire|burning/i),
    turn('wolf', 'Bring a wolf', 'A wolf fights at your side.', /\bwolf|at your side|companion/i), turn('throw', 'Throw the weapon', 'You can throw your weapon and call it back.', /throw/i),
    turn('grow', 'Take their strength', 'Every beaten boss makes you stronger.', /stronger|beaten/i), turn('drink', 'Only one healing drink', 'You get one healing drink for the whole fight.', /potion|healing drink/i),
    turn('traps', 'Add traps', 'Traps wait in the floor.', /\btraps?\b/i), turn('slow', 'Slow down time', 'A dodge in the last moment slows down time.', /slows?\b|dodge/i),
  ],
  towers: [
    turn('boss', 'Add a boss', 'A giant boss leads every fifth wave.', BOSS), turn('fork', 'Split the road', 'The road splits in two.', /splits?\b|two (?:roads|paths)/i),
    turn('fly', 'Let some fly', 'Some enemies fly over the road.', /\bfl(?:y|ies|ying)\b/i), turn('honey', 'Slow them down', 'Honey on the road slows the enemies.', /honey|slows?\b/i),
    turn('hero', 'Put me in the valley', 'You walk between the towers and help.', /you walk|hero\b/i), turn('bell', 'Add a big bell', 'Once per wave a big bell stops everybody.', /\bbell\b/i),
    turn('move', 'Move the towers', 'Towers can be moved between two waves.', /\bmoved?\b/i), turn('few', 'Only five towers', 'You can only have five towers.', /(?:five|few) towers/i),
    turn('dark', 'Attack at night', 'Every third wave comes at night.', /night|dark/i), turn('fast', 'No breaks', 'The next wave does not wait.', /not wait|no breaks?/i),
  ],
  blocks: [
    turn('beast', 'Add a beast', 'On the seventh night a huge beast comes.', /beast|boss|seventh/i), turn('life', 'Only one life', 'You only have one life.', LIFE),
    turn('map', 'Hide a treasure', 'A treasure map lies around in four pieces.', /treasure/i), turn('monsters', 'Monsters at night', 'Monsters come out at night.', /monster|zombie/i),
    turn('pet', 'Give me a pet', 'A sheep follows you and carries stones.', /\bpet\b|sheep|\bdog\b/i), turn('caves', 'Deeper caves', 'The caves are very deep and full of crystals.', /\bcaves?\b|crystal/i),
    turn('hungry', 'Make me hungry', 'You have to grow your own food.', /hungry|hunger|food|\beat/i), turn('trader', 'Send a trader', 'A trader comes by every morning.', /trader|merchant/i),
    turn('flood', 'Let the water rise', 'The water rises a little every day.', /water|flood/i), turn('calm', 'No fights', 'There are no fights, only building.', /no (?:fights?|monsters?|enemies)|peace/i),
  ],
  football: [
    turn('double', 'Last goal counts double', 'The last goal counts double.', /double/i), turn('ball', 'Bigger ball', 'Every goal makes the ball a little bigger.', /ball (?:a little )?bigger|(?:big|huge|giant|bigger) ball/i),
    turn('small', 'Smaller goals', 'The goals get smaller for whoever leads.', /small(?:er)? goals?|goals? gets? smaller|shrink/i), turn('next', 'Next goal wins', 'After five minutes the next goal wins.', /next goal|sudden death|golden goal/i),
    turn('far', 'Reward long shots', 'Goals from far away count more.', /far away|long shots?/i), turn('pass', 'Three passes first', 'A goal only counts after three passes.', /passes/i),
    turn('power', 'Add a power shot', 'Three good passes charge a power shot.', /power shot|super shot/i), turn('final', 'Add a final', 'The champion waits in the final.', /\bfinal|champion/i),
    turn('dog', 'Let a dog in', 'A dog runs onto the pitch and is quite good.', /\bdogs?\b/i), turn('low', 'Low gravity', 'The gravity is low.', /gravity/i),
  ],
  carball: [
    turn('double', 'Ceiling counts double', 'A goal off the ceiling counts double.', /ceiling|double/i), turn('two', 'Two balls', 'In the last minute there are two balls.', /(?:two|2|second) balls?/i),
    turn('ice', 'Icy floor', 'The floor is very slippery.', /slippery|\bic[ey]\b|frozen/i), turn('low', 'Low gravity', 'The gravity is low.', /gravity|\bmoon\b/i),
    turn('small', 'Smaller goals', 'The goals shrink for whoever leads.', /shrink|small(?:er)? goals?/i), turn('hot', 'Hot ball', 'The ball gets hotter until somebody touches it.', /\bhot(?:ter)?\b/i),
    turn('ball', 'Bigger ball', 'Every goal makes the ball a little bigger.', /bigger|(?:big|huge|giant) ball/i), turn('air', 'Reward air goals', 'Goals from the air count more.', /from the air|in the air/i),
    turn('next', 'Next goal wins', 'After five minutes the next goal wins.', /next goal|sudden death|golden goal/i), turn('champion', 'Add a champion', 'The champion waits in the last match.', BOSS),
  ],
  puzzle: [
    turn('chain', 'Reward long chains', 'Long chains count much more.', /chains?\b/i), turn('few', 'Fewer moves', 'You only have fifteen moves.', /\bmoves\b/i),
    turn('keys', 'Hide keys', 'Three keys have to reach the bottom.', /\bkeys?\b/i), turn('frost', 'Freeze some pieces', 'Some pieces are frozen and need two matches.', /frozen|\bice\b|freez/i),
    turn('curse', 'Add a cursed colour', 'One colour is cursed and slowly spreads.', /curse|spreads?/i), turn('bomb', 'Add a bomb', 'Five in a row make a bomb.', /bomb|explod/i),
    turn('cat', 'Add a cat', 'A cat sits on the table and moves a tile now and then.', /\bcats?\b/i), turn('orders', 'Add customers', 'Every tray is an order of a strange customer.', /customer|orders?\b/i),
    turn('calm', 'Take the time away', 'Take all the time you want.', /no (?:clock|hurry|timer?)|\bcalm|relax|all the time/i), turn('rainbow', 'Add a joker piece', 'A rainbow piece goes with every colour.', /rainbow|wild ?card/i),
  ],
  cards: [
    turn('dragon', 'Call a dragon', 'Three animals side by side call a dragon.', /dragon/i), turn('boss', 'Add a boss', 'The last rival is a boss with two lives.', BOSS),
    turn('short', 'Shorter duels', 'Every duel is over after ten turns.', /ten turns|short(?:er)? duels?/i), turn('ghosts', 'Bring them back', 'Beaten creatures come back once as ghosts.', /ghosts?|come back/i),
    turn('cheat', 'Let me cheat', 'Once per duel you may cheat.', /cheat/i), turn('merge', 'Merge creatures', 'Two creatures of the same kind become a bigger one.', /merge|become/i),
    turn('talk', 'Let the cards talk', 'The creatures talk and have opinions.', /\btalk|whisper/i), turn('rules', 'Odd house rules', 'Every rival breaks one rule.', /\brules?\b/i),
    turn('secret', 'Hide a card', 'Every rival hides one secret card.', /secret|hides?\b/i), turn('traps', 'Add trap cards', 'Some creatures lie in wait and jump out.', /\btraps?\b|in wait/i),
  ],
}
const SKY: Partial<Record<TemplateId, Turn[]>> = { cards: [], puzzle: [], motorsport: [], gunrace: [], boatrace: [], planerace: [], bikerace: [], hunt: [] }
/** Everything a game can offer, for the test and for finding a sentence again. */
export const turnsOf = (template: TemplateId): Turn[] => {
  const own = TURNS[template] ?? [], sky = SKY[template] ?? [NIGHT, SNOW, FOG, RAIN]
  return [...own.slice(0, 2), ...sky.slice(0, 1), ...own.slice(2, 4), ...sky.slice(1, 3), ...own.slice(4), ...sky.slice(3)]
}

/** Twelve at most, the best first. None that the text has already, and none that would leave the stage as it is. */
export const twistsFor: TwistsFor = (template, text) => {
  const { look } = lookOf(text, template)
  return turnsOf(template).filter((t) => !text.includes(t.sentence) && !t.said.test(text) && !(t.id === 'night' && look.time === 'night' && t === NIGHT) && t.id !== look.weather)
    .slice(0, 12).map(({ id, label, sentence }) => ({ id, label, sentence }))
}

/** The text with a sentence at its end, on the line it ends with. */
export function withTwist(text: string, sentence: string): string {
  const bare = text.trimEnd()
  return !bare ? sentence : `${bare}${/[.!?…:;,]["'”’)]?$/.test(bare) ? '' : '.'} ${sentence}`
}
/** Takes exactly that sentence out again and leaves everything else as it was typed. A dot that came with it stays. */
export function withoutTwist(text: string, sentence: string): string {
  const i = text.lastIndexOf(sentence)
  if (i < 0) return text
  const before = text.slice(0, i), after = text.slice(i + sentence.length)
  return before.endsWith(' ') ? before.slice(0, -1) + after : before + after.replace(/^ /, '')
}
