import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { economySchema, EFFECTS, manifestSchema, TEMPLATE_IDS, TEMPLATES, UNLOCKS, type GamePlan, type TemplateId } from '../src/lib/types'
import { FakeRouter, MANIFEST, sandbox } from './builder-helpers'

const shooter = manifestSchema.parse(JSON.parse(readFileSync('games/templates/fps/manifest.json', 'utf8')))
// The whole library, also the games that a server only shows when it is told to.
const root = sandbox({ PLOOT_TEST_GAMES: 'gunrace,hunt' })
// The shooter runs on the realistic engine. Nothing is played here, so an empty file is enough.
for (const d of ['public/engine/v1', 'engine-test/v1']) { mkdirSync(path.join(root, d), { recursive: true }); writeFileSync(path.join(root, d, 'engine-real.js'), '') }
const D = await import('../src/lib/server/db')
const O = await import('../src/lib/server/ai/openrouter')
const { effectProblems, planFor, planIsFree, templateFromWords } = await import('../src/lib/server/ai/plan')
const { settingFor, strictFranchisesIn, themeFor } = await import('../src/lib/server/ai/flavor')
const { GENRES } = await import('../src/lib/server/ai/genres')
const { wantsPacks } = await import('../src/lib/server/ai/plan-packs')

const router = new FakeRouter()
beforeAll(async () => { await router.start(); O.useFakeOpenRouter(router.url) })
afterAll(() => router.stop())
beforeEach(() => { router.chats = []; router.replies = []; D.run('DELETE FROM plans'); library(...TEMPLATE_IDS) })
const file = (id: TemplateId, name: string) => path.join(root, 'games/templates', id, name)
/** Makes exactly these templates exist on disk. */
function library(...ids: TemplateId[]) {
  for (const id of TEMPLATE_IDS) {
    rmSync(file(id, ''), { recursive: true, force: true })
    if (!ids.includes(id)) continue
    mkdirSync(file(id, ''), { recursive: true })
    writeFileSync(file(id, 'main.js'), 'export default {}')
    writeFileSync(file(id, 'TEMPLATE.md'), '# Guide')
    writeFileSync(file(id, 'manifest.json'), JSON.stringify({ ...MANIFEST, template: id }))
  }
}
const answer = (text: string) => router.tools([], { text, cost: 0.0004 })
const words = { mayUseModel: false }
const model = { mayUseModel: true }
const plans = () => D.all<{ template: string; fit: string; source: string }>('SELECT template, fit, source FROM plans')

/** What a person would pick. "none" is for ideas the library has nothing for, or that could be several things. */
const PROMPTS: Record<TemplateId | 'none', string[]> = {
  fps: [
    'paintball match in the woods', 'laser tag in a neon maze', 'make me a game call of duty type of game and the game uses the coin as currency', 'doom clone with demons', 'halo ring world shooter', 'an alien race that hides in the walls and you shoot them one by one',
    'Zombies took over the mall. Survive with a shotgun.', 'sniper on a rooftop picking off drones', 'world war 2 trenches, rifles and artillery', 'cowboy gunslinger at high noon', 'a space marine blasting bugs on a derelict ship',
    'i want people to hold my coin and get bigger guns', 'An FPS where bankers defend wall street from bears', 'gorilla with a minigun in the jungle',
    'you play a hitman cleaning out a skyscraper floor by floor with silenced pistols', 'defend the trench, reload fast, survive', 'paint splatter shooter for kids', 'laser rifle duel on an asteroid',
    'SWAT team clears a bank full of robbers', 'space marines hold a bridge against bug swarms, big guns', 'first person wild west duel game', 'john wick simulator with pistols in a nightclub',
    'shoot the bears before they reach the bulls', 'pixel art looter shooter', 'defend the white house from ufos with a rocket launcher', 'duck hunting with a shotgun in vr style first person', 'a shooter in space with jetpacks',
    'headshot only sniper challenge', 'clear a derelict space station with a pulse rifle', 'gun game where every kill gives you the next gun', 'quake style arena with rocket launcher and railgun',
    'paratrooper squad holds a farmhouse with machine guns', 'nerf gun war in an office', 'I want a shooter where the enemies are tax collectors',
  ],
  slasher: [
    'a game called of God of War with a big axe and frozen norse monsters', 'dark souls boss rush', 'zelda like adventure with swords', 'a knight with a flaming sword fights dragons in a dungeon',
    'no guns, just swords and huge bosses', 'swing your axe at waves of trolls', 'viking warrior defends his village from giants', 'ninja melee combat with parries in a bamboo forest',
    'medieval duel simulator, block and strike with a longsword', 'egypt gods brawler with combos', 'soulslike with crabs', 'trump vs biden in a sword fight', 'Conan style barbarian chopping skeletons with a huge axe',
    'a boss fight every level, dodge roll and counter', 'knights jousting tournament', 'pirate captain duels with cutlass sword on deck', 'roman gladiator arena, crowds cheer, katana and spear',
    'hack and slash through hell as an angel', 'swordsman wanders a dead kingdom and kills giant bosses', 'axe throwing viking', 'a monk with a glowing blade against a giant demon boss', 'third person melee combat with combos',
    'elden ring but everyone is a goose', 'a ronin cuts through an army with one katana', 'fight huge bosses with a hammer and dodge their attacks', 'devil hunter combo action with two swords', 'viking raid with axes',
    'spartan with a spear and shield versus giant beasts',
  ],
  racer: [
    'Un juego de carreras con coches rapidos', 'mario kart but in space', 'F1 racing in the desert', 'a war between chefs who race karts', 'samurai racing through neon tokyo on hover bikes', 'drift battles in the rain with tuned japanese cars',
    'dirt bike rally with crazy ramps', 'monster trucks crushing monsters', 'speed through the streets of paris in a tiny red car', 'tuk tuk racing in bangkok', 'kart racing without weapons', 'shopping carts racing down a hill',
    'futuristic antigravity racing league', 'grandpa on a lawnmower grand prix', 'drift king of osaka', 'tiny rc cars racing on a kitchen table', 'rainbow road racing with frogs', 'snail race but dramatic',
    'formula 1 with clown cars', 'hovercraft time trial over the sea', 'kart racing with weapons and boosts', 'speedway with lawn chairs', 'fast cars, neon highways, nitro', 'mario kart but with shopping mascots',
    'street racing at midnight with nitro', 'hover bikes race through a canyon', 'be the fastest lap on a mountain pass, handbrake drifts', 'chocobo style bird racing',
  ],
  gunrace: ['a realistic race with guns', 'armed supercar racing on a coast road'],
  boatrace: ['power boat racing between buoys below cliffs', 'a realistic boat race with friends', 'speedboat racing on a rough sea', 'Motorbootrennen um Bojen'],
  hunt: ['a realistic deer hunting game', 'stalk stags through a misty forest', 'hunting simulator with friends', 'Jagdspiel im Wald'],
  planerace: ['plane race through gates over the sea', 'a realistic air race with friends', 'race planes wing to wing between pylons', 'Flugzeugrennen am Meer'],
  bikerace: ['motorbike racing along the sea', 'a realistic motorcycle race with friends', 'superbike racing, knee down in every bend', 'Motorradrennen an der Kueste', 'motogp for toasters'],
  motorsport: [
    'a realistic racing game with supercars', 'super realistic car racing at sunset', 'racing simulator where the tyres matter', 'realistic racing on a road above the sea', 'supercar racing against 7 others',
    'cliff road racing, brake late and use the slipstream', 'a racing game that looks realistic', 'realistisches Rennspiel an der Steilküste', 'motorsport with real physics',
  ],
  runner: [
    'Mario jumping over lava', 'a cozy game about frogs hopping', 'parkour across rooftops, run from the police and never touch the ground', 'not a shooter. A platformer where you climb a giant tower',
    'race against time to jump across floating islands before they fall', 'penguins sliding, jumping and collecting fish', 'only up but with a hamster climbing a kitchen', 'leap from cloud to cloud as a goat',
    'a frog that hops over traffic', 'speedrun platformer for degens', 'a slime that bounces through a candy world and collects stars', 'Climb Mount Everest as a penguin, avoid avalanches',
    'skeleton jumps from tombstone to tombstone', 'a 3d platformer about a lost sock', 'parkour courier in a cyberpunk city', 'bunny hops through a dream world collecting carrots', 'ninja runs on walls and jumps between skyscrapers',
    'platforming through a giant clock', 'the floor is lava in my school', 'parkour over the roofs of paris as a thief', 'obby in a toy store', 'hop across lily pads and never fall', 'a jump and run about a lost robot',
    'obby with lava and checkpoints', 'climb the endless tower and do not look down', 'a fox that double jumps through autumn trees', 'super mario 64 but underwater', 'bounce from mushroom to mushroom into the sky',
  ],
  survivors: [
    'zombie apocalypse survival', 'vampire survivors but with penguins', 'bullet heaven roguelike with a wizard cat', 'survive the horde for ten minutes, weapons fire by themselves', 'thousands of bats swarm you and you level up',
    'zombies come at night in endless numbers and you pick a new power every level', 'survive as long as you can against a swarm of angry bees', 'last stand against endless hordes of goblins',
    'auto shooter where you only move and collect xp', 'a halloween horde survival game', 'roguelite with crabs and upgrades each level', 'pick one of three upgrades and survive the night of the undead',
    'twin stick arena with waves of slimes', 'horde game where I am a gardener with a leaf blower', 'ten thousand rats attack one cheese knight', 'kill endless zombies and choose upgrades',
    'a roguelike where you fight waves of ghosts with orbiting books', 'survive the swarm of drones as long as possible', 'vampire survivors in space',
  ],
  royale: [
    'fortnite', 'warzone', 'pubg', 'last one standing on an island', 'battle royale on a tropical island', 'pubg but everybody is a banana', '20 players drop from a bus, loot and fight until one is left', 'last man standing on a shrinking map',
    'the storm closes in, find weapons and be the last one alive', 'warzone style drop into a city with loot crates', 'hunger games with frogs', 'parachute onto an island, loot houses, survive the zone',
    'battle royal with wizards and guns', 'last trader standing: 50 enter, one leaves', 'apex legends but with chickens', 'hundred penguins land on an iceberg, last one wins', 'battle royale for traders', 'fortnite without building',
    'drop in, loot up, outlive everyone', 'the zone gets smaller and only one survives', 'free for all on an island with a shrinking storm',
  ],
  skies: [
    'dragon rider burns castles', 'fly a plane and land it in a storm', 'dogfight over the ocean in world war 2 planes', 'top gun but with seagulls', 'space battle between two fleets', 'starfighter trench run against a giant station',
    'fighter jet shooting down drones', 'be a pilot of a crop duster that fights aliens', 'helicopter rescue in the mountains', 'aerial combat with paper planes', 'spaceship shoots asteroids', 'star fox style with owls',
    'biplane aces over the desert', 'fighter pilot in the pacific', 'control a spaceship and shoot enemy cruisers', 'a barnstorming biplane', 'jets with missiles over the desert', 'space battle with huge carriers',
    'fly an owl that delivers dogfights',
  ],
  tanks: [
    'tanks battle on the moon', 'pirate ships firing cannons at each other', 'world of tanks but cute', 'a tank rolls through a village and blows up walls', 'mech battle in a ruined city', 'warship duel in the north sea',
    'tanks shooting each other in a toy box', 'naval battle with ice breakers', 'artillery on a hill shells the enemy base', 'giant robots, mecha versus mecha', 'tank vs tank, angle your armour', 'panzer battle in the snow',
    'world of tanks with cardboard tanks', 'giant mechs smash each other in a city', 'warship battle in the fog', 'tank commander on the eastern front', 'two teams of tanks fight for a flag', 'artillery duel across a valley',
  ],
  fighter: [
    'a robot boxing league', 'mma fighter climbs to champion', 'street fighter with vegetables', 'tekken style one on one fights', 'boxing match between two politicians', 'karate tournament in a dojo', 'mortal kombat but friendly',
    'wrestling with bears', 'a 1v1 fighting game on a rooftop', 'kung fu pandas punch and kick', 'sumo wrestlers push each other out of the ring', 'muay thai champion', 'super smash bros with coins', 'tekken with animals',
    'kung fu tournament on a rooftop', 'boxing game with a rising underdog', 'a one on one fighting game between vegetables', 'luchador wrestling show', 'punch your rival out of the ring',
  ],
  dungeon: [
    'wizard battle arena with spells', 'diablo clone with a necromancer', 'dungeon crawler with loot and a dragon at the bottom', 'action rpg with three classes', 'a wizard explores a deep dungeon',
    'roguelike dungeon with traps and treasure chests', 'dungeons and dragons style adventure', 'clear rooms, find better gear, kill the dragon', 'isometric rpg in a crypt', 'mage learns spells and fights goblins in caves',
    'an archer looting tombs', 'hades but with office workers', 'diablo with cute mice', 'crawl a dungeon, find loot, fight the lich', 'wizard explores catacombs with fire spells', 'an rpg with classes and gear',
    'rogue sneaks through a dungeon full of treasure', 'dungeon master throws traps at you',
  ],
  horror: [
    'hunting ghosts in a haunted hospital with a flashlight', 'a cat burglar sneaks past lasers', 'a jump scare horror game in an abandoned school', 'driving me crazy: escape the office', 'horror game with a doll',
    'escape room in a pyramid', 'a scary game in the backrooms', 'five nights at freddys but in a museum', 'hide from a monster in a dark mansion', 'escape the haunted house with a dying flashlight',
    'stealth game where guards must not see you', 'creepy forest, slender man style', 'first person horror in a submarine', 'ghost hunting with friends', 'survival horror in an old hotel', 'sneak through a museum at night',
    'a scary game in a lighthouse', 'something hunts you in the backrooms', 'haunted dollhouse, find the keys', 'escape the asylum before dawn', 'sneak past sleeping giants', 'creepy hotel with a flashlight that runs out',
  ],
  dash: [
    'subway surfers with cats', 'endless runner where a banker flees from regulators', 'temple run with a llama', 'endless runner over trains', 'three lanes, dodge the buses and grab stars',
    'a dino that runs forever and jumps over cactus', 'infinite runner with a skateboarding dog', 'auto runner through a candy factory', 'jetpack joyride with a cow', 'how far can you run before the bear catches you',
    'runner game with a bride late for her wedding', 'endless running on rooftops', 'geometry dash but in 3d', 'endless runner with a kangaroo courier', 'subway surfers on the moon', 'run forever from an angry bull in three lanes',
    'temple run but in a supermarket', 'an auto runner over trains', 'swipe left and right to dodge buses while running',
  ],
  towers: [
    'tower defence with cute turrets', 'bloons tower defense with monkeys', 'build towers to stop the march of the ants', 'plants vs zombies with sushi', 'defend the base with turrets and walls',
    'td game where goblins attack my candy', 'place turrets along a winding path', 'waves of enemies strategy with upgradeable towers', 'defend your castle against orc waves with cannons', 'kingdom rush in space',
    'tower defence with guns', 'tower defense with vegetables', 'place cannons along the road and stop the orcs', 'bloons but with satellites', 'defend the castle gate with archers and traps', 'build turrets to stop alien waves',
    'td game with mazes',
  ],
  blocks: [
    'mine for gold and craft tools underground', 'minecraft with dinosaurs', 'voxel sandbox where you build anything', 'crafting and survival on an alien planet', 'dig tunnels and build a base before night',
    'survival game on a desert island, craft an axe', 'a sandbox world made of cubes', 'build a house out of blocks', 'terraria in 3d', 'mine diamonds and build a castle', 'open world survival craft', 'building game with physics',
    'minecraft but only at sea', 'voxel world where I can build a lighthouse', 'survival crafting on a frozen planet', 'gather wood, build a shelter, survive the night', 'a sandbox to dig and build', 'dig for diamonds in deep caves',
  ],
  farm: [
    'a farming game where you grow potatoes', 'relaxing fishing on a lake, catch cod and salmon', 'zombie farm: grow crops and feed the undead', 'raise sheep and sell wool at the market', 'stardew valley on mars',
    'a cozy gardening game', 'harvest moon with dragons', 'plant seeds, water them and sell the vegetables', 'animal farm where you feed pigs and cows', 'fishing with grandpa', 'a ranch full of horses to breed',
    'cosy little village with crops and seasons', 'grow a magical garden', 'beekeeper simulator', 'animal crossing with aliens', 'a cosy farm in the clouds', 'grow pumpkins and sell them at a fair', 'stardew but with robots',
    'raise llamas and shear them', 'harvest season with orders from the village', 'a quiet fishing game on a frozen lake',
  ],
  tycoon: [
    'be your own boss and run a bakery', 'be a barista in a busy cafe', 'idle clicker where pepe mines gold', 'bubble tea shop management', 'stock market tycoon', 'hamster hotel management', 'factory tycoon that makes rubber ducks',
    'run a restaurant and hire waiters', 'idle game about a space mine', 'build a business empire from a garage', 'supermarket simulator', 'theme park manager', 'cookie clicker in 3d', 'roller coaster tycoon with sharks',
    'automate a chocolate factory with conveyor belts', 'own a car wash and upgrade it', 'crypto mining tycoon', 'run a pizzeria and hire staff', 'a lemonade stand that becomes an empire', 'idle mining company',
    'factory with conveyor belts making teddy bears', 'manage a football club', 'open a coffee shop for ghosts',
  ],
  tactics: [
    'chess but the pieces are memes', 'command armies on a hex map, turn based', 'auto battler with goblins', 'xcom with squirrels', 'fire emblem style battles', 'a turn based strategy game with knights',
    'war strategy on a small map', 'squad tactics with cover and hit chances', 'checkers with monsters', 'advance wars with toy soldiers', 'grid based combat, move four heroes', 'real time strategy with ants',
    'tactical game about a bank heist crew', 'xcom with cats', 'turn based battles with four heroes', 'a strategy game about two kingdoms', 'chess with special powers', 'move squads on a grid and use cover',
    'fire emblem but everybody is a frog',
  ],
  football: [
    'fifa', 'a football game', 'soccer', 'futsal', 'penalty', 'football game with real people on a small pitch', 'five a side football cup', 'football penalty shootout', 'penalty kicks', 'soccer with giant heads', 'fifa street in a cage', 'world cup with animals',
    'four against four football', 'score a goal against a bear keeper', 'indoor soccer with robots', 'be the striker of a small football team', 'penalty shootout in the rain', 'futbol callejero con amigos', 'strassenfussball im regen', 'rocket powered football players', 'futsal in the favela', 'street soccer with trick shots', 'world cup of aliens',
    'football manager style match but you play', 'fifa with robots',
  ],
  carball: [
    'a game like rocket league', 'rocket league but the ball is an egg', 'car soccer', 'football with cars', 'cars play football with a giant ball', 'play football with cars in a closed arena, 3 vs 3, flying and boosting',
    'cars hit a big ball into a goal', 'ice hockey with cars', 'basketball with monster trucks', 'futbol con coches', 'fussball mit autos', 'football avec des voitures', 'futebol de carros', 'taxis playing football in the rain',
    'toy cars push a football into a goal on a kitchen table', 'fifa but with cars', 'monster trucks play soccer on ice',
  ],
  golf: [
    'golf on the moon', 'mini golf through a castle', 'bowling with penguins', 'crazy golf in space', 'pool table game with trick shots', 'billiards in a saloon', 'marble run with loops', 'putt a ball through a windmill',
    'golf but the ball is a sheep', 'hole in one challenge', 'marble rolling down a mountain', 'mini golf in a haunted house', 'bowling with planets', 'golf across the rooftops of new york', 'a marble rolling through a maze',
    'pool but the table is a volcano', 'crazy golf on pirate ships',
  ],
  puzzle: [
    'climb the leaderboard by matching candies', 'sudoku tournament', 'tetris with physics', 'candy crush with crystals', 'match three with coins', 'a brain teaser with rotating rooms', 'puzzle game with mirrors and light',
    'match 3 jewels under the sea', 'falling blocks puzzle', 'bejeweled with fruits', 'swap gems and chain combos', 'a relaxing jigsaw', 'connect matching tiles, mahjong style', 'match three with crypto logos',
    'candy crush with sushi', 'a brain game about gears', 'swap jewels to make rows', 'tetris where blocks melt', 'relaxing puzzle with tiles',
  ],
  party: [
    'fall guys with ducks', 'party game for eight friends', 'obstacle course with thirty bean people', 'squid game but silly', 'mario party with crypto bros', 'wobbly ragdolls race through spinning hammers',
    'battle of friends in silly mini games', 'gang beasts with cats', 'game show where contestants get knocked out each round', 'knockout obstacle race', 'fall guys with sumo wrestlers', 'silly party game for friends',
    'thirty jellies on an obstacle course', 'mini games where the loser gets a pie', 'wobbly people push each other off a platform', 'elimination show with giant hammers',
  ],
  rhythm: [
    'karaoke battle', 'a rhythm game about whales', 'guitar hero with whales', 'dj game in a nightclub', 'dance battle with robots', 'hit the notes to the beat', 'beat saber with fish',
    'music game where the road moves with the song', 'drumming in the jungle', 'piano tiles with cats', 'tap the arrows, just dance style', 'a disco dancing game', 'guitar hero for accordion', 'dance off against a robot dj',
    'tap to the beat of techno', 'drum battle in a volcano', 'a music game with neon lanes', 'keep the beat or the crowd leaves',
  ],
  city: [
    'GTA style driving through a neon city at night', 'drive a taxi through a flooded city and deliver passengers fast', 'police chase in a stolen truck', 'elon drives a cybertruck on mars', 'outrun the cops on a motorbike',
    'truck driver simulator across europe', 'gta but with pigeons', 'open world city with cars and missions', 'taxi driver in new york', 'pizza delivery on a scooter', 'steal cars and run from the cops',
    'bank robbery getaway in a van', 'crazy taxi in venice', 'free roam driving game', 'bus driver simulator', 'gangster life in the eighties', 'gta in ancient rome', 'taxi driver in tokyo', 'open world with cars and jobs',
    'be a delivery driver in the rain', 'getaway driver after a heist', 'escape the police through a big city',
  ],
  cards: [
    'train a pokemon team', 'hearthstone with cats', 'a trading card game about sea monsters', 'deck builder where you climb a tower', 'magic the gathering with robots', 'yu gi oh style duels', 'card battler with summoned creatures',
    'slay the spire but in space', 'collect cards and build a deck', 'card game with gods', 'roguelike deckbuilder with frogs', 'hearthstone with gods', 'a deck builder about cooking', 'collect cards and duel wizards',
    'trading card battles between memes', 'magic the gathering in a tavern', 'slay the spire with cats',
  ],
  none: [
    'build a city on mars and manage oxygen', 'a poker night with dogs', 'dating sim with ghosts', 'a trivia quiz about crypto', 'snowboard down a mountain doing tricks', 'cars with guns', 'something fun with pirates',
    'the ultimate meme game for holders', 'clash of clans but with frogs', 'guide the last of the human race to a new planet', 'a dog delivers pizza on a skateboard', 'pong with explosions',
    'grandma goes to war with her knitting needles', 'hot dog eating contest', 'rooftop chase, sprint and vault over walls',
    'shooting stars collecting game', 'blade runner style detective story', 'a trading platform simulator', 'greek hero kills titans one by one', 'a submarine explores the deep sea', 'make my coin go to the moon',
    'a love story told in text messages', 'a snake eats apples and grows', 'air traffic control', 'rocket jumping with a bazooka between platforms', 'bonk everyone with a baseball bat',
    'a chicken crosses endless roads', 'jetpack guy flies past lasers and coins', 'solve murders in victorian london', 'make money and flex on everybody', 'dress up your cat', 'dodgeball with trolls', 'a game about my grandma',
    'samurai honor duel in cherry blossom rain', 'cat ninja vs dog samurai', 'run run run! dodge the falling blocks and grab coins', 'baseball in the clouds', 'sailing around the world', 'a tennis tournament',
    'visual novel in high school', 'poker in the wild west', 'a therapist for robots', 'solve a mystery on a train', 'virtual pet that grows with the coin', 'city builder on an island', 'a train conductor',
    'horse racing and betting', 'be a lawyer', 'who wants to be a millionaire quiz', 'something for my community', 'i like turtles', 'surfing with sharks', 'something with whales', 'a game that makes people hold',
    'dating at the end of the world', 'visual novel about a barista', 'ski jumping championship', 'a tennis match with ghosts', 'horses on a beach', 'surf the biggest wave', 'a detective in the rain', 'solitaire with friends',
    'poker against robots', 'pac man in 3d', 'my cat is the president', 'help a turtle find home', 'sports: basketball where you shoot hoops', 'nba jam with aliens', 'ice hockey on a frozen lake', 'basketball with dunks from the moon', 'three on three basketball', 'ice hockey with bears', 'a quiz show about history', 'paint the town', 'the moon is made of cheese', 'moon mission',
  ],
}
/** Two or three sentences that describe a game without naming its kind. */
const LONG: [TemplateId | 'none', string][] = [
  ['racer', 'I want something like the karting games I played as a kid. Eight animals on a colourful track, items you throw at each other, shortcuts, and a jump over a waterfall.'],
  ['racer', 'Vintage motorcycles on winding coastal roads. You lean into corners, hold a slide, and try to beat your own best lap.'],
  ['racer', 'Hovercars race above a sunken city. Boost pads, sharp turns, eight opponents.'],
  ['fps', 'The office printers have become sentient. You walk the corridors with a nail gun and a shotgun and shoot every machine you see. Final boss is the server room.'],
  ['fps', 'A lone soldier against drones on a snowy mountain. Sniper rifle, pistol, grenades. You have to hold the radio tower for ten waves.'],
  ['slasher', 'A samurai returns to his burned village and takes revenge. Precise sword fights, deflecting blows, each boss guards a temple.'],
  ['slasher', 'Greek myth. You are a minotaur who fights back. Big axe, brutal swings, giant statues as bosses.'],
  ['runner', 'A little astronaut hops between tiny planets. Low gravity, moving platforms, coins to collect, falling means starting again from the last flag.'],
  ['runner', 'You are a drop of water climbing up a giant tree. Jump on leaves, bounce on mushrooms, do not touch the sun.'],
  ['survivors', 'My character stands in the middle of a field and monsters come from everywhere. Weapons shoot on their own. After each level you choose between three upgrades.'],
  ['survivors', 'Skeletons, hundreds of them, crawling out of the ground. You run around, your axes spin around you, and you get stronger until you cannot see the floor.'],
  ['royale', 'A big map, forty bots, everybody starts with nothing and has to find weapons in houses. A poison cloud closes in. The last one alive wins.'],
  ['skies', 'Old wooden planes over the sea. You shoot balloons and enemy fighters, do loops, and land on a ship at the end.'],
  ['skies', 'A smuggler with a fast spaceship. Dodge asteroids, fight pirates with lasers, dock at space stations.'],
  ['tanks', 'Toy tanks on a kitchen floor. Shells bounce off cereal boxes, you blow holes in walls made of sugar cubes, three against three.'],
  ['tanks', 'Pilot a huge walking mech and fight other mechs in the city. Buildings collapse. Missiles overheat your reactor.'],
  ['fighter', 'Chefs settle their differences in the ring. Each has a special move. Block, throw, uppercut. First to win two rounds.'],
  ['dungeon', 'Procedural floors, a torch in your hand, chests, skeletons and a shopkeeper between floors. When you die you start again. Choose a mage, a rogue or a knight.'],
  ['horror', 'The lights in the museum go out and the statues start to move when you do not look at them. You have to find three fuses and get out.'],
  ['horror', 'A babysitter alone in a big house. Strange noises, doors that open by themselves, a creature in the basement that hears your steps.'],
  ['dash', 'A thief runs across the rooftops of Marrakesh with the guards behind him. Jump, slide, switch lanes, grab coins. The longer you last the faster it gets.'],
  ['towers', 'Ants attack my picnic. Along the path I can place spray cans, magnifying glasses and frogs that catch them. Between waves I upgrade them.'],
  ['blocks', 'Stranded on an island of cubes. Chop, dig, craft a workbench, plant wheat, build walls before the creatures of the night arrive.'],
  ['farm', 'A tiny island where you plant strawberries, talk to neighbours, fish in the evening and decorate your cottage. Four seasons.'],
  ['tycoon', 'You own a small bakery. Customers line up, you hire staff, buy ovens and unlock new recipes until you have shops all over the world.'],
  ['tycoon', 'A game about running a space hotel. Aliens check in, you clean rooms, build new floors and earn more every minute.'],
  ['tactics', 'Four heroes on a square grid. Every turn each hero can move and use one ability. Think ahead, the enemy shows what it will do next.'],
  ['football', 'Street football at night in a cage. Tricks, hard tackles, curved shots in the top corner. Three minutes per match.'],
  ['none', 'Two against two basketball with crazy dunks, power shots and an announcer who screams.'],
  ['golf', 'Hit a ball through a giant pinball machine, over ramps and past windmills, in as few shots as possible.'],
  ['puzzle', 'Coloured crystals on a board. Swap neighbours to make three in a row, make bombs with four, clear the ice to finish the level.'],
  ['party', 'Twenty clumsy penguins try to cross a course full of swinging hammers, spinning floors and slides. The slowest ones are out.'],
  ['rhythm', 'Press the right arrow when the light reaches the line. Songs get faster. Perfect hits make the crowd go wild.'],
  ['city', 'Small seaside town, open streets, you can get into any car. Do deliveries, drive tourists around, or get chased by the police.'],
  ['cards', 'Two wizards sit at a table and play cards. Creatures come alive on the table and fight each other. Win a duel and add a new card to your deck.'],
  ['none', 'It should be about our community. We are holders of a coin with a sleepy bear. Make it funny and let the bear do something.'],
  ['none', 'A journey through the four elements. In the fire world you race, in the water world you swim, in the air world you fly and in the earth world you dig.'],
  ['none', 'You are a detective in the rain. Talk to witnesses, look for clues and decide who did it.'],
  ['none', 'Swim as a dolphin through the reef, find your family and avoid fishing nets.'],
  ['none', 'You take care of a small creature. It gets hungry, it sleeps, it grows when the coin goes up.'],
]
const TABLE = Object.entries(PROMPTS).flatMap(([want, list]) => list.map((prompt) => ({ want, prompt })))

test('words alone settle nearly every prompt, and are almost never certain about the wrong base', () => {
  const missed: string[] = []
  let wrong = 0
  for (const { want, prompt } of TABLE) {
    const r = templateFromWords(prompt)
    const got = r.clear ? r.template : 'none'
    if (got === want) continue
    missed.push(`${prompt} (wanted ${want}, got ${got})`)
    if (r.clear) wrong++
  }
  const hits = TABLE.length - missed.length
  console.log(`[plan] ${hits} of ${TABLE.length} prompts right (${((hits / TABLE.length) * 100).toFixed(1)}%), ${wrong} certain and wrong${missed.map((m) => `\n  missed: ${m}`).join('')}`)
  expect(hits / TABLE.length).toBeGreaterThan(0.95)
  // Being unsure costs a fraction of a cent. Being sure and wrong costs the game its budget.
  expect(wrong).toBeLessThanOrEqual(3)
})

test('a longer description never gets a wrong base with certainty', () => {
  const answers = LONG.map(([want, prompt]) => ({ want, prompt, ...templateFromWords(prompt) }))
  expect(answers.filter((a) => a.clear && a.template !== a.want).map((a) => `${a.prompt} (got ${a.template})`)).toEqual([])
  expect(answers.filter((a) => a.want === 'none' ? !a.clear : a.clear).length / LONG.length).toBeGreaterThan(0.6)
})

/** Each of these once went to the wrong base because one stray word outweighed the rest. */
const STRAY: [TemplateId, string][] = [
  ['racer', 'Six ponies gallop round a track, hop the fences, and the first one past the post gets a ribbon.'],
  ['racer', 'Boats with jet motor on river, three rounds, there are secret short ways, seven computers against me'],
  ['runner', 'Little frog on stones that fly in the clouds. Long jump, short jump. If he drops he begins from the last flag'],
  ['skies', 'People sit on dragons and shoot fire to each other high above the mountains. You make loop to come behind him'],
  ['skies', 'My ship must guard the slow cargo ship from pirates, all around is asteroids and no air'],
  ['horror', 'Thief in museum in night. Guards walk with lamps and he hides behind statues, takes the painting and goes out quiet'],
  ['dash', 'The one where the explorer flees the giant monkeys and you keep turning and jumping until you trip.'],
  ['dash', 'snowboarder bombing down a mountain that never stops, dodge trees, duck branches, score = distance'],
  ['towers', 'Ants are heading for the picnic blanket. You set up fans, water sprayers and toasters along their route and watch.'],
  ['blocks', 'All world is from cubes and you can take every cube and put it other place. Me just want to make castle'],
  ['tactics', 'heist crew, 4 ppl w different skills, u plan every single step n the guards only go after ur done'],
  ['puzzle', 'you aim a coloured ball at the ones hanging from the ceiling and they burst in bunches.'],
  ['dungeon', 'zelda temple. locked doors, small keys, hearts, boss key, hookshot if u can'],
  // The same words where they mean something else.
  ['tycoon', 'a cat with a ribbon on his tail bakes cakes in a small bakery'],
  ['city', 'walk past the post office and deliver letters'],
  ['farm', 'it never stops raining in this fishing village'],
  ['tycoon', 'you start at the bottom as a cleaner and become the ceo of the company'],
  ['tycoon', 'buy fans and gpus and upgrade the rig'],
  ['football', 'fans cheer when you score a goal'],
  ['horror', 'find the small key behind the locked door in the haunted house'],
  ['tactics', '5 dudes vs aliens, cover, overwatch, 95% shot misses'],
  ['city', 'save the city from doom with your cat'],
]
test('one stray word does not outweigh what the rest of the prompt describes', () => {
  expect(STRAY.map(([, prompt]) => templateFromWords(prompt).template)).toEqual(STRAY.map(([want]) => want))
})

test('words a prompt says no to do not count, and taking away what makes a genre leaves it open', () => {
  const said = (prompt: string) => { const r = templateFromWords(prompt); return r.clear ? r.template : `${r.template}?` }
  expect(said('rocket league but no cars just ppl lol')).toBe('carball?')
  expect(said('a shooter but without guns')).toBe('fps?')
  // A famous name that is also an ordinary word needs the place of a title.
  for (const prompt of ['save the city from doom with your cat', 'an angel with a halo helps people', 'a satisfactory cup of tea']) expect(said(prompt)).toContain('?')
  expect(['doom but christmas', 'a halo clone', 'quake arena but frogs'].map(said)).toEqual(['fps', 'fps', 'fps'])
  // Something else of the same kind is still there.
  expect(said('a racing game with no cars, just bikes')).toBe('racer')
  expect(said('x wings vs tie fighters but legally not star wars')).toBe('skies')
  expect(said('nothing scary, just a fishing lake')).toBe('farm')
  // This one is still a haunted house.
  expect(said('not too scary haunted house for kids')).toBe('horror?')
})

test('the look and the shop leave out what a prompt says no to', async () => {
  const kids = ['mini golf for toddlers, not scary, no ghosts', 'A cosy farm for my kids with no zombies, no vampires and nothing dark or scary', 'Football without snow or ice', 'peaceful gardening without war or battles']
  for (const prompt of kids) {
    expect(settingFor(prompt).id, prompt).toBe('plain')
    expect(themeFor(prompt, 'x'), prompt).toMatchObject({ time: 'day', weather: 'clear' })
    expect((await planFor(prompt, words)).economy.items.map((i) => i.name).join(), prompt).not.toMatch(/Dusk|Raven|Midnight|Shadow|Moonlit|Frost|Icicle|Iron/)
  }
  const settings = (...prompts: string[]) => prompts.map((p) => settingFor(p).id)
  expect(settings('no snow, only desert', "it isn't scary, it is a jungle", 'nothing like resident evil, a calm game', 'something like resident evil', 'a haunted house, not too scary')).toEqual(['desert', 'jungle', 'plain', 'dark', 'dark'])
  // Firing is not burning.
  expect(settings('drive one and fire at the others', 'you fire rockets', 'a fire truck driver')).toEqual(['plain', 'plain', 'plain'])
  expect(settings('dragons shoot fire at each other', 'a world on fire', 'fire and lava')).toEqual(['fire', 'fire', 'fire'])
})

test('a launched game keeps strong colours', () => {
  const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  const strength = (hex: string) => Math.max(...rgb(hex)) - Math.min(...rgb(hex))
  const own = { primary: '#ef5b4c', secondary: '#fff1dc', accent: '#22b8b0', sky: '#46aef0', ground: '#83cf55', fog: '#a9d8fb', time: 'day', weather: 'clear' } as const
  const plain = 'A game about jumping very high'
  // Nothing about a place in the words: the template's own palette stays, a little turned.
  expect(themeFor(plain, 'a', own)).toMatchObject({ sky: own.sky, fog: own.fog, secondary: own.secondary, time: 'day', weather: 'clear' })
  expect(themeFor('lava and volcanoes', 'a', own)).toMatchObject({ time: 'dusk', weather: 'embers' })
  expect(themeFor('lava and volcanoes', 'a', own, ['time', 'weather'])).toMatchObject({ time: own.time, weather: own.weather })
  expect(themeFor(plain, 'a', own)).toEqual(themeFor(plain, 'a', own))
  expect(new Set(['a', 'b', 'c', 'd'].map((seed) => themeFor(plain, seed, own).primary)).size).toBe(4)
  for (const words of [plain, 'frozen winter', 'lava', 'neon', 'space', 'jungle', 'desert', 'beach', 'haunted', 'candy', 'soldiers']) for (let i = 0; i < 30; i++) {
    const before = settingFor(words).id === 'plain' ? own : settingFor(words).theme, t = themeFor(words, `s${i}`, own)
    for (const k of ['primary', 'accent', 'ground'] as const) {
      expect(t[k], words).toMatch(/^#[0-9a-f]{6}$/)
      expect(Math.abs(strength(t[k]) - strength(before[k])), `${words} ${k} ${before[k]} ${t[k]}`).toBeLessThanOrEqual(2)
    }
  }
})

test('capitals, accents and punctuation do not change the answer', () => {
  for (const prompt of ['DRIFT   racing!!! at night', 'Drift-Racing at night', 'drïft racing, at night']) expect(templateFromWords(prompt)).toEqual({ template: 'racer', clear: true })
  for (const nothing of ['🚀🚀🚀🚀🚀🚀🚀🚀', '!!!!!!!!', ', , , , ,', 'a'.repeat(2000)]) expect(templateFromWords(nothing)).toEqual({ template: 'runner', clear: false })
})

test('every plan from words has an economy every template understands and names nobody owns', async () => {
  for (const { prompt } of TABLE) {
    const { economy } = await planFor(prompt.padEnd(8, '!'), words)
    expect(economySchema.safeParse(economy).error?.issues, prompt).toBeUndefined()
    expect(effectProblems(economy.items), prompt).toEqual([])
    expect(strictFranchisesIn(JSON.stringify(economy)), prompt).toEqual([])
    for (const i of economy.items) {
      expect(i.kind).toBe(EFFECTS[i.effect.key as keyof typeof EFFECTS].kind)
      expect(i.price * 0.000002).toBeGreaterThanOrEqual(0.02)
      expect(i.price * 0.000002).toBeLessThanOrEqual(5)
    }
    for (const t of economy.tiers) for (const u of t.perks.unlocks) expect(Object.keys(UNLOCKS)).toContain(u)
  }
  expect(router.chats).toHaveLength(0)
})

test('problems with shop items use the names a creator sees', () => {
  const item = (key: string, value: number, kind: 'unlock' | 'consumable') => ({ id: 'x', name: 'Second wind', description: '', price: 1, kind, effect: { key, value } })
  expect(effectProblems([item('lives', 99, 'consumable')])).toEqual(['"Second wind" has "Extra lives" set to 99. It must be from 1 to 3.'])
  expect(effectProblems([item('speed', 1.1, 'consumable')])).toEqual(['"Second wind" has the effect "Faster movement", which players keep. It must be bought once and kept.'])
})

test('a clear prompt is stored and never reaches a model', async () => {
  const p = await planFor('Mario kart, but in space', model)
  expect(p).toMatchObject({ template: 'racer', fit: 'good' })
  expect(plans()).toEqual([{ template: 'racer', fit: 'good', source: 'words' }])
  expect(await planFor('mario kart but in SPACE!', model)).toEqual(p)
  expect(plans()).toHaveLength(1)
  expect(router.chats).toHaveLength(0)
})

test('an unclear prompt is loose and not stored until a model may settle it', async () => {
  const unclear = 'dating sim with ghosts'
  expect(planIsFree(unclear)).toBe(false)
  expect(await planFor(unclear, words)).toMatchObject({ template: 'farm', fit: 'loose' })
  expect(plans()).toEqual([])
  expect(router.chats).toHaveLength(0)

  const chosen: GamePlan = { ...(await planFor('a snowy shooter with wolves', words)), template: 'slasher', fit: 'loose' }
  D.run('DELETE FROM plans')
  router.replies = [answer(modelSays(chosen))]
  // Two clicks at once pay once.
  const [a, b] = await Promise.all([planFor(unclear, model), planFor(unclear, model)])
  expect(a).toEqual(b)
  expect(a).toMatchObject({ template: 'slasher', fit: 'loose' })
  expect(plans()).toEqual([{ template: 'slasher', fit: 'loose', source: 'model' }])
  expect(router.chats).toHaveLength(1)
  expect(planIsFree(unclear)).toBe(true)
  // From here on everybody gets the stored answer, also without a model.
  expect(await planFor(unclear, words)).toEqual(a)
  expect(router.chats).toHaveLength(1)
  expect(D.get<{ value: string }>(`SELECT value FROM kv WHERE key LIKE 'ai.plans.%'`)!.value).toBe('{"count":1,"usd":0.0004}')
})

const modelSays = (p: GamePlan) => JSON.stringify({ template: p.template, fit: p.fit, items: p.economy.items, tiers: p.economy.tiers })
const usable = async () => planFor('a snowy shooter with wolves', words)

test('repairs once: a franchise name, an unknown effect, a wrong kind, a random pack and a silly price are all sent back', async () => {
  const good = await usable()
  const broken = structuredClone(good)
  broken.economy.items[0] = { ...broken.economy.items[0]!, name: 'God of War axe', price: 900_000_000, effect: { key: 'godmode', value: 1 } }
  broken.economy.items[2] = { ...broken.economy.items[2]!, kind: 'consumable' }
  broken.economy.items[4] = { ...broken.economy.items[4]!, name: 'Booster pack', description: 'Five random cards.' }
  broken.economy.tiers[3]!.perks.unlocks = ['flying-car']
  router.replies = [answer(modelSays(broken)), (seen) => {
    const said = String(seen.body.messages.at(-1)!.content)
    for (const part of ['god of war', 'godmode', 'must be bought once and kept', 'anything random cannot be sold', 'price must be', 'flying-car']) expect(said).toContain(part)
    return answer(modelSays(good))
  }]
  expect(await planFor('a trivia quiz about crypto', model)).toEqual(good)
  expect(router.chats).toHaveLength(2)
})

test('uses words after two bad answers or when the model is unavailable, and stores nothing', async () => {
  router.replies = [answer('not json'), answer('{"template":"chess"}')]
  const p = await planFor('a poker night with dogs', model)
  expect(p).toMatchObject({ template: 'cards', fit: 'loose' })
  expect(router.chats).toHaveLength(2)
  router.replies = [{ status: 400, body: { error: { code: 400, message: 'No' } } }]
  expect(await planFor('a poker night with dogs', model)).toEqual(p)
  expect(plans()).toEqual([])
})

test('stops asking the model when the day is used up', async () => {
  const key = `ai.plans.${new Date().toISOString().slice(0, 10)}`
  const before = D.kvGet(key)
  D.kvSet(key, { count: 900, usd: 4.99 })
  expect(await planFor('snowboard down a mountain doing tricks', model)).toMatchObject({ template: 'racer', fit: 'loose' })
  expect(router.chats).toHaveLength(0)
  D.kvSet(key, before ?? { count: 0, usd: 0 })
})

// ---- Only what exists on disk ------------------------------------------------------

const ready4 = ['fps', 'slasher', 'racer', 'runner'] as const

test('a base that is not built yet is never handed out, and a neighbour is always called loose', async () => {
  library(...ready4)
  for (const { prompt } of TABLE) {
    const p = await planFor(prompt.padEnd(8, '!'), words)
    const asked = templateFromWords(prompt)
    expect(ready4, prompt).toContain(p.template)
    expect(p.fit, prompt).toBe(asked.clear && asked.template === p.template ? 'good' : 'loose')
  }
  expect(router.chats).toHaveLength(0)
})

test('a base that is still being written is not used, so nobody launches a coin without a game', async () => {
  library(...ready4, 'golf')
  rmSync(file('golf', 'main.js'))
  expect(await planFor('golf on the moon', model)).toMatchObject({ template: 'runner', fit: 'loose' })
  library(...ready4, 'golf')
  expect(await planFor('golf on the moon', model)).toMatchObject({ template: 'golf', fit: 'good' })
})

test('the shop fits the game that was asked for, also when it starts from a neighbour', async () => {
  library(...ready4)
  const p = await planFor('golf on the moon', model)
  expect(p).toMatchObject({ template: 'runner', fit: 'loose' })
  expect(p.economy.items.map((i) => i.name)).toContain('Mulligan')
  expect(p.economy.tiers.at(-1)!.name).toBe(GENRES.golf.ranks[2])
})

test('a new template counts without a restart: a neighbour gets replaced, a good match stays', async () => {
  library(...ready4)
  const golf = 'golf on the moon', race = 'drift racing at night'
  const raced = await planFor(race, model)
  expect(await planFor(golf, model)).toMatchObject({ template: 'runner', fit: 'loose' })
  // The same library gives the same plan from the table.
  expect(planIsFree(golf)).toBe(true)
  await planFor(golf, model)
  expect(plans()).toHaveLength(2)

  library(...ready4, 'golf')
  expect(await planFor(golf, model)).toMatchObject({ template: 'golf', fit: 'good' })
  library(...ready4, 'golf', 'city', 'farm')
  expect(await planFor(golf, model)).toMatchObject({ template: 'golf', fit: 'good' })
  expect(await planFor(race, model)).toEqual(raced)
  expect(plans().filter((p) => p.fit === 'good')).toHaveLength(2)
  expect(router.chats).toHaveLength(0)
})

test('what a model called loose is asked again when the library grows, what it called good is not', async () => {
  library(...ready4)
  const loose = 'dating sim with ghosts', good = 'a trivia quiz about crypto'
  const base = await usable()
  router.replies = [answer(modelSays({ ...base, template: 'fps', fit: 'loose' })), answer(modelSays({ ...base, template: 'runner', fit: 'good' }))]
  expect(await planFor(loose, model)).toMatchObject({ template: 'fps', fit: 'loose' })
  expect(await planFor(good, model)).toMatchObject({ template: 'runner', fit: 'good' })
  expect([planIsFree(loose), planIsFree(good)]).toEqual([true, true])

  library(...ready4, 'farm')
  expect([planIsFree(loose), planIsFree(good)]).toEqual([false, true])
  router.replies = [answer(modelSays({ ...base, template: 'farm', fit: 'loose' }))]
  expect(await planFor(loose, model)).toMatchObject({ template: 'farm', fit: 'loose' })
  expect(await planFor(good, model)).toMatchObject({ template: 'runner', fit: 'good' })
  expect(router.chats).toHaveLength(3)
})

test('a stored plan for a base that is gone is not used', async () => {
  expect(await planFor('golf on the moon', words)).toMatchObject({ template: 'golf', fit: 'good' })
  library(...ready4)
  expect(await planFor('golf on the moon', words)).toMatchObject({ template: 'runner', fit: 'loose' })
  library()
  await expect(planFor('golf on the moon', words)).rejects.toThrow('None of our games runs right now')
})

test('the model hears only about bases that exist, and cannot pick another one', async () => {
  library(...ready4)
  const base = await usable()
  router.replies = [answer(modelSays({ ...base, template: 'golf' })), (seen) => {
    expect(String(seen.body.messages.at(-1)!.content)).toContain('template')
    return answer(modelSays({ ...base, template: 'racer', fit: 'loose' }))
  }]
  expect(await planFor('ping pong with explosions', model)).toMatchObject({ template: 'racer', fit: 'loose' })
  const sent = router.chats[0]!.body as unknown as { messages: { content: string }[]; response_format: { json_schema: { schema: { properties: { template: { enum: string[] } } } } } }
  expect(sent.response_format.json_schema.schema.properties.template.enum).toEqual([...ready4])
  for (const id of TEMPLATE_IDS) expect(sent.messages[0]!.content.includes(`- ${id}: ${TEMPLATES[id].name}.`), id).toBe((ready4 as readonly string[]).includes(id))

  // Every plan pays for this text, so it has to stay short with the whole library too: about 390 characters for each game.
  library(...TEMPLATE_IDS)
  router.replies = [answer(modelSays(base))]
  await planFor('ping pong with explosions', model)
  expect(String(router.chats[2]!.body.messages[0]!.content).length).toBeLessThan(390 * TEMPLATE_IDS.length)
})

describe('card packs come from words', () => {
  test.each([
    'After every gym leader you rip a pack', 'open packs when you beat a boss', 'a shop where people pull boosters', 'use Collector Crypt', 'collectorcrypt packs after each level', 'win graded cards', 'I want booster packs in the shop',
    'a farm game with a card pack stand', 'you can open a pack of pokemon cards at the inn', 'rip and ship stand', 'pack opening after every race', 'PSA 10 cards', 'a racing game with trading cards as prizes', 'card duel game where you rip real packs between duels',
    'abre un sobre al ganar', 'sobres de cartas en la tienda', 'después de cada jefe puedes abrir un sobre de cartas', 'ouvrir des boosters après chaque boss', 'tu peux ouvrir un paquet de cartes', 'nach jedem Boss ein Kartenpack öffnen', 'man kann Booster öffnen', 'abrir pacotes de cartas depois do chefe',
    'when u kill the boss u get a pokemon pack', 'they get 1 pokemon pack', 'pokemon cards', 'pull a pokemon card after winning', 'every winner gets a pokemon tcg booster',
  ])('asks for them: %s', (p) => expect(wantsPacks(p)).toBe(true))
  test.each([
    'a card duel game', 'a trading card game with elves', 'a deck builder roguelike', 'solitaire', 'collectible card game with dragons', 'a card battle with goblins', 'jeu de cartes', 'un juego de cartas', 'ein Kartenspiel',
    'a wolf pack hunts you', 'open world with packs of wolves', 'pick up health packs', 'jetpack game', 'a game with power packs and ammo packs', 'open battery packs to get power', 'backpack full of loot', 'open the door and find boosters for your ship', 'speed boosters on the track',
    'yellow cards in a football game', 'no card packs please, just racing', 'a racing game without packs', 'a pokemon card game', 'monsters like pokemon in a forest', 'nunca abrir un sobre, solo carreras', 'a shooter in the snow',
  ])('does not: %s', (p) => expect(wantsPacks(p)).toBe(false))
})

test.each([
  ['make me a shooting game where toast fights butter and when u kill the boss u get a pokemon pack', 'fps'], ['a racing game, use jupiter and collector crypt after every race', 'racer'],
  ['a hack and slash game with dragons where you rip card packs', 'slasher'], ['open packs of pokemon cards', 'cards'], ['use collector crypt', 'runner'],
])('card packs do not decide what kind of game it is: %s', (prompt, template) => expect(templateFromWords(prompt).template).toBe(template))

test('a plan brings the dials and moments of its template, says whether packs were asked for, and suggests a rulebook that fits', async () => {
  writeFileSync(file('fps', 'manifest.json'), JSON.stringify(shooter))
  for (const [prompt, packs] of [['Doom like shooter in a canyon, after every boss you rip a pack', true], ['a wave shooter in the snow', false]] as const) {
    const p = await planFor(prompt, { mayUseModel: false })
    expect(p.packs).toBe(packs)
    expect(p.dials).toEqual(shooter.dials.map((d) => ({ ...d, start: shooter.params[d.key] })))
    expect(p.moments).toEqual(shooter.moments)
    const e = economySchema.parse(p.economy)
    expect(e.items.length).toBeGreaterThan(0)
    expect(e.tiers.length).toBeGreaterThan(1)
    expect(e.rules.length).toBeGreaterThanOrEqual(2)
    // Nobody may get a rule that waits for something this game does not have.
    for (const r of e.rules) if (r.when.on === 'moment') expect(p.moments.map((m) => m.key)).toContain(r.when.key)
    expect(Object.values(e.treasury.fees).reduce((a, b) => a + b, 0)).toBe(100)
  }
})

test('the last noun says what a game is, and a kind in front of it that we do not have is only its look', () => {
  library('fps', 'racer', 'towers', 'cards', 'runner', 'puzzle', 'blocks', 'slasher', 'dash')
  for (const [idea, kind] of [['a cozy farming tower defense where chickens defend the barn', 'towers'], ['farm themed tower defence', 'towers'], ['a fishing card game', 'cards'], ['a golf racer with tiny cars', 'racer']] as const)
    expect(templateFromWords(idea).template, idea).toBe(kind)
  // The kind alone is still the kind.
  for (const [idea, kind] of [['a cozy farming game', 'towers'], ['a farming simulator', 'towers']] as const) expect(templateFromWords(idea).clear && templateFromWords(idea).template === kind, idea).toBe(false)
})
