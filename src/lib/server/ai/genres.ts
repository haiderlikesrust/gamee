import type { EffectKey, TemplateId } from '../../types'

// Everything the planner knows about each kind of game, one entry per template.
// A new genre is one entry here and one in TEMPLATES in types.ts.
//
// Words are pieces of regular expressions, matched as whole words on text
// without capitals and accents. A comma or full stop ends a phrase. Where two
// overlap, the one with more words wins, so "god of war" is never read as "war".

export type Mood = 'ice' | 'fire' | 'neon' | 'space' | 'jungle' | 'desert' | 'sea' | 'dark' | 'sweet' | 'war' | 'plain'
/** {a} in a name becomes a word from the game's setting. */
type ShopItem = [name: string, description: string, effect: EffectKey, value: number, price: number]

export interface Genre {
  /** Templates that need the least change to become this one, best first. Used while this one does not exist yet. */
  near: TemplateId[]
  /** Kinds of play this template already contains, so their words count half next to its own. */
  has?: TemplateId[]
  /** This decides. The first line is what people call this kind of game, the others are things the player does. Each line is one idea, so five ways to say "gun" still count once. */
  does: string[][]
  /** The same in other languages. */
  abroad: string[]
  /** Who and where. 2: enough on its own, like "viking". 1: needs company. */
  about: [points: 1 | 2, ...words: string[]][]
  /** Famous names people use to describe this kind of game, by the mood they stand for. Never used in a game. */
  famous: [mood: Mood, ...names: string[]][]
  /** Games named after ordinary words. They count only where a title stands, as in "rust but with cats", and nobody has to avoid them. */
  titles?: string[]
  /** Words this kind of game is nothing without. "No cars" leaves it open what is meant. */
  needs?: string[]
  shop: ShopItem[]
  /** Holder tiers above "Everyone", lowest first. */
  ranks: [string, string, string]
}

const THE = '(?:(?:a|an|the|my|your|his|her|its|our|their|own|some|any|all|more|few|new|big|small|little|tiny|old|giant|huge) )*'
const PLACE = '(?:shops?|stores?|stands?|restaurants?|cafes?|baker(?:y|ies)|bars?|pubs?|hotels?|motels?|pizzerias?|business(?:es)?|compan(?:y|ies)|factor(?:y|ies)|museums?|zoos?|car ?wash(?:es)?|super ?markets?|malls?|gyms?|salons?|cinemas?|garages?|brewer(?:y|ies)|gas stations?|food trucks?|(?:theme|amusement|water) parks?|(?:burger|kebab|taco|pizza|ice cream|hot dog) (?:places?|joints?|trucks?|shops?|stands?))'
const BLADES = '(?:swords?|axes?|blades?|katanas?|spears?|hammers?|melee)'
const CLASS = '(?:knights?|warriors?|mages?|wizards?|archers?|rogues?|clerics?|paladins?|healers?|barbarians?|necromancers?)'

const VACUUM = '(?:asteroids?|no air|outer space|zero gravity|nebulas?|galax(?:y|ies))'

/** What people drive when they play ball with it. */
const CARS = '(?:(?:rc |race |rocket |racing |battle |toy |sports? |fast |flying )?cars|cars? (?:instead of|not) (?:people|players|legs)|(?:rc |race |rocket |racing |battle |toy )cars?|(?:go )?karts?|(?:monster )?trucks?|vehicles?|buggies|(?:motor)?bikes?|vans|tax(?:i|is)|buses|tractors|lawn ?mowers|forklifts)', BALL_GAME = '(?:football|soccer|basket ?ball|(?:ice )?hockey|hand ?ball|volley ?ball|futsal|ball game)(?! (?:stadiums?|fields?|pitch|fans?|players?|manager|cards?))'
const CUBES = '(?:blocks?|voxels?|cubes?|blocky)'

/** A realistic race with guns in it. SO is a word that may stand between, and none that turns it into something else. */
const ARMS = '(?<!start(?:ing|er)? )(?:(?:machine |mini|gatling |mounted |big |real )?guns?|weapons?|bullets)', RACE = 'rac(?:e|es|ing|ers?)', FAST = '(?:super|hyper|sports?|gt|race|racing) ?cars?', COAST = '(?:coast|coastal|cliff|ocean|seaside) roads?'
const SO = '(?:(?!(?:no|not|without|never|nobody|instead|than|go|karts?|boats?|bikes?|motor\\w*|horses?|(?:air|aero|race|racing)?planes?|air|aerial|pylons?|trucks?|drones?|toys?) )\\w+ )', SHOOT = '(?:shoot(?:s|ing)?(?! (?:stars?|past|off|out) )|gun(?:s|ning)? down)'

/** Fast motorbikes for the road. Dirt bikes, hover bikes and bicycles stay with the racer. */
const MOTO = '(?:(?:motor|super|sports?|race|racing) ?bikes?|motor ?cycles?|motos)'

const LIFE = 'One extra life for your next run.'
const TRY = 'One extra try in your next run.'
const SCORE = 'Score 20% more in your next run.'

export const GENRES: Record<TemplateId, Genre> = {
  fps: {
    near: ['royale', 'survivors', 'slasher'],
    has: ['survivors'],
    does: [
      ['aim (?:trainer|training)', 'death ?match(?:es)?', '(?:first|third) person shooters?', '(?:arena|boomer|looter|tactical|hero|wave|zombie|military) shooters?', 'shooters?', 'shooting (?:games?|gallery|range)', 'gun games?', '(?:war|military|army|soldier) games?', 'fps', 'tps', 'paint ?ball', 'laser tag', 'air ?soft'],
      ['(?:from|through) (?:my|the|his|her|your) (?:own )?(?:eyes|point of view|pov)', 'plants? (?:a |the )?bombs?(?: the other)?', 'defus(?:e|es|ing)(?: (?:it|the bomb|bombs))?', 'target practice', 'clay pigeons', 'bullet time', 'kill(?:s|ing)? everything that moves', 'through the eyes of', 'run and gun', 'shoot(?:s|ing)?', 'shoot ?outs?', 'blast(?:s|ing)?', '(?:gun|mow)(?:s|ned|ning|ing)? down', 'open fire', 'spray bullets'],
      ['silenced (?:\\w+ )?(?:pistols?|rifles?|guns?|weapons?)', 'silencers?', 'cross ?bows?', 'nerf', 'machine gun nests?', 'hands? holding a (?:gun|rifle|pistol)', 'gun in (?:my|your|his|her) hands?', '(?:machine|big|laser|ray|nail|plasma|gatling) ?guns?', '(?:mini|hand)?guns?', 'gun(?:fights?|fire|ners?|slingers?)', '(?:laser|sniper|assault|plasma|pulse) rifles?', 'rifles?', 'pistols?', 'revolvers?', 'shotguns?', 'uzis?', 'ak ?47s?', 'bullets?', 'ammo', 'blasters?', 'grenades?', 'bazookas?', 'rocket launchers?', 'railguns?', 'flame ?throwers?'],
      ['(?:ammo|magazines?|clips?)', 'gun ?fights?', 'head ?shots?', 'snip(?:e|es|ers?|ing)', '(?:no|quick) ?scopes?', 'scopes?', 'cross ?hairs?', 'aim(?:s|ing)? down (?:the |your )?sights?', 'one (?:bullet|shot) one \\w+'],
      ['zombies? games?'],
      ['reload(?:s|ing)?', 'swap(?:s|ping)? (?:to )?(?:\\w+ ){0,2}weapons?'],
      ['flash ?bangs?', 'kill ?streaks?', 're ?spawn(?:s|ing)?', 'hostages?', 'recoil', 'clear(?:s|ing)? (?:out )?(?:a|the) (?:building|warehouse|compound|skyscraper|bank)', 'board(?:s|ing)? up (?:the |your |all )*(?:windows?|doors?)', 'plant(?:s|ing)? (?:the|a) bomb', 'defus(?:e|es|ing) (?:\\w+ )?bombs?', 'bomb sites?', 'counter terrorists?', 'house to house', 'street by street', '(?:clear|storm|breach|raid|take)(?:s|ing|es)? (?:\\w+ ){0,3}(?:buildings?|houses?|compounds?|warehouses?|streets?)(?: \\w+ by \\w+)?', 'fire ?fights?'],
      ['(?:stealth|covert|secret|combat|rescue|recon) (?:missions?|operations?|ops|raids?)', 'silent (?:take ?downs?|kills?)', '(?:past|around) (?:the |two |armed )*guards(?: with guns)?', 'take(?:s|ing)? (?:the |all )?(?:them|guards|enemies) out (?:silently|quietly|one by one)'],
    ],
    abroad: [
      'juego de (?:tiros|disparos|guerra)', 'disparos', 'a tiros', 'tiroteos?', 'francotirador(?:es|a|as)?', 'rifles? de asalto', '(?:calle|casa) por (?:calle|casa)', 'rue par rue', 'maison par maison', '(?:raum|haus|strasse) fur (?:raum|haus|strasse)', '(?:strada|casa) per (?:strada|casa)',
      'jeu(?:x)? de (?:tir(?! au)|guerre)', 'fusils?', '(?:tireurs?|snipers?) d elite', 'fusillades?', 'a la premiere personne',
      'ego ?shooter', 'schie(?:ss?s?|ß)(?:en|spiel)', 'ballerspiel(?:e|en)?', 'ballern', 'kriegsspiel(?:e|en)?', 'scharfschutzen?', 'ich perspektive',
      'jogo de (?:tiros?|atirar|guerra)', 'tiroteios?', 'atirador(?:es|a)?(?: de elite)?', 'fuzis?', 'fuzil', 'em primeira pessoa',
      'sparatutto', 'gioco di guerra', 'cecchin[oi]', 'in prima persona', 'sparatoria',
      'стрелял[^ ]*', 'шутер[^ ]*', 'снайпер[^ ]*', 'перестрелк[^ ]*', 'спецназ[^ ]*', 'игра про войну',
      'savas oyunu', 'nisanc[iı][^ ]*', 'silahl[iı][^ ]*', 'strzelank[^ ]*', 'gra wojenna', 'snajper[^ ]*',
      '[^ ]*(?:射击|射擊|枪战|槍戰|巷战|巷戰|狙击|狙擊|吃鸡枪)[^ ]*', '[^ a-z]+fps[^ a-z]*', '[^ ]*(?:銃撃|一人称|シューティング|シューター|スナイパー)[^ ]*', '[^ ]*(?:총게임|총싸움|슈팅|저격)[^ ]*', '총 게임',
      'لعبة حرب', '(?:لعبة )?(?:إ|ا)طلاق (?:ال)?نار', 'قناص[^ ]*', 'tembak(?: |-)?tembakan', 'game perang', 'penembak(?: jitu)?', 'ban (?:sung|tia)', 'goc nhin thu nhat',
    ],
    about: [
      [2, 'first person(?: view)?'], [2, 'soldados', 'soldats', 'soldaten', 'soldati', 'солдат[^ ]*', 'asker(?:ler)?', 'zo[lł]nierz[^ ]*', '[^ ]*(?:兵士|兵隊|士兵|特种兵)[^ ]*', '군인[^ ]*', '병사[^ ]*', 'جنود', 'tentara', 'linh'], [1, 'guerra', 'guerre', 'krieg(?:e|s)?', 'войн[^ ]*', 'savas', 'wojn[^ ]*', 'perang', 'armas?', 'armes?', 'waffen', 'armi', 'silahlar', 'оружи[^ ]*'],
      [1, 'aim(?:s|ing)?', 'slow motion', 'wave after wave'], [1, 'sandbags?', 'targets?', 'cover'], [2, 'sheriffs?', 'saloon', 'bandits?', 'high noon', 'quick ?draw', 'show ?downs?', 'gangs of bandits'], [1, 'wars?', 'warfare'], [1, 'aliens?'], [1, 'weapons?'], [1, 'waves?', 'rounds?'], [1, 'bunkers?', 'barricades?'], [2, 'hit ?m[ae]n', 'cartels?', 'narcos?', 'drug lords?'], [2, 'cowboys?', 'wild west', 'outlaws?', 'bounty hunters?'],
      [2, 'world war(?: \\w+)?', 'ww[12i]+', 'special forces', 'spec ops', 'soldiers?', 'arm(?:y|ies)', 'military', 'marines?', 'commandos?', 'troops', 'trench(?:es)?', 'mercenar(?:y|ies)', 'paratroopers?', 'swat', 'terrorists?'],
    ],
    famous: [
      ['war', 'metal gear(?: solid)?', 'splinter cell', 'delta force', 'arc raiders', 'mini militia', 'james bond', '007', 'time crisis', 'call of duty', 'cod', 'cod (?:zombies|mobile|warfare)', 'codm', 'battlefield(?: \\d+)?', 'counter\\W?strike(?: \\d)?', 'cs ?go', 'cs ?2', 'modern warfare', 'black ops', 'nuketown', 'rainbow six(?: siege)?', 'r6(?: siege)?', 'far cry', 'wolfenstein', 'gears of war', 'killzone', 'medal of honou?r', 'escape from tarkov', 'tarkov', 'hell let loose', 'battlebit', 'sniper elite', 'max payne', 'golden ?eye', 'rambo', 'john wick'],
      ['fire', 'doom ?slayer', 'doomguy', 'doom', 'doom (?:eternal|\\d)', 'quake', 'quake (?:arena|live|champions|\\d)', 'duke nukem', 'serious sam', 'ultrakill'], ['space', 'halo', 'halo (?:infinite|reach|\\d)', 'master chief', 'titanfall', 'destiny(?: 2)?', 'helldivers(?: 2)?', 'deep rock galactic', 'metroid prime', 'starship troopers'],
      ['dark', 'left 4 dead', 'l4d2?', 'walking dead', 'house of the dead', 'back 4 blood', 'killing floor', 'world war z', 'metro (?:2033|exodus)'],
      ['neon', 'marvel rivals', 'counter blox', 'valorant', 'half\\W?life', 'bioshock', 'crysis', 'unreal tournament', 'superhot', 'splatoon'], ['plain', 'far cry(?: \\d)?', 'pavlov', 'turok', 'phantom forces', 'standoff 2', 'critical ops', 'shell shockers', 'time ?splitters', 'sniper ghost warrior', 'xdefiant', 'hyper scape', 'postal 2', 'amid evil', 'atomic heart', 'robocop', 'turbo overkill', 'neon white', 'black ops \\d', 'team fortress', 'tf2', 'borderlands', 'krunker'],
    ],
    titles: ['overwatch(?: \\d)?', 'insurgency', 'the division', 'payday(?: \\d)?', 'squad(?: 44)?', 'frontlines', 'resistance', 'paladins', 'dusk', 'high on life', 'red dead', 'insurgency sandstorm', 'ready or not', 'perfect dark', 'boltgun', 'call of (?!the )\\w+', 'arsenal', 'rivals', 'duck hunt', 'siege', 'fear', 'prey', 'stalker', 'fallout', 'arma', 'the finals'],
    shop: [
      ['Field kit', LIFE, 'lives', 1, 25_000], ['Double pay', SCORE, 'score', 1.2, 40_000],
      ['{a} rounds', 'Every shot does 20% more damage.', 'damage', 1.2, 400_000], ['Plated vest', 'Start each run with 25 more health.', 'health', 25, 300_000], ['{a} finish', 'A new look for your gear.', 'skin', 1, 750_000],
    ],
    ranks: ['Regular', 'Veteran', 'Commander'],
  },
  slasher: {
    near: ['dungeon', 'fighter', 'survivors', 'fps'],
    // The last one standing with swords is this game, as it has matches of its own.
    has: ['royale'],
    does: [
      // The first two are longer than the words of a battle royale in them, so those do not count.
      [`${BLADES},? (?:[\\w,]+ ){0,9}last (?:\\w+ ){1,3}standing`, `last (?:\\w+ ){1,3}standing,? (?:[\\w,]+ ){0,6}${BLADES}`, 'hack (?:and |n )?slash', 'slashers?', 'beat (?:em|them) ups?', 'souls ?likes?', 'boss rush', 'sword ?(?:fights?|fighting|play|games?|duels?)', '(?:samurai|katana|knights?|blade) duels?', 'fencing', 'jousting', '(?:third person|melee) (?:action|combat|sword \\w+)'],
      ['melee', 'slash(?:es|ing)?', 'brawl(?:s|ers?|ing)?', 'joust(?:s|ing)?', 'dodge ?rolls?'],
      ['attack patterns?', 'counter ?attacks?', 'dodge and (?:roll|strike|parry|punish|counter)', 'parry(?:ing)?', 'parries', 'deflect(?:s|ing)? (?:\\w+ )?(?:blows?|attacks?|swords?)', 'roll(?:s|ing)? (?:out of the way|away|under)'],
      ['(?:long|broad|great) ?swords?', 'swords?', 'swordsm[ae]n', '(?:battle|big|giant|huge) ?axes?', 'axes?', '(?:two|2|twin|dual|double) (?:blades?|swords?|axes|katanas?)', 'katanas?', 'blades?', 'daggers?', 'spears?', 'sab(?:er|re)s?', 'light ?sab(?:er|re)s?', 'scythes?', 'machetes?', '(?:war|battle|giant|big|huge) ?hammers?', '(?:big|giant|two|2|huge) (?:giant |big |huge )?(?:knife|knives|cleavers?)', `swing(?:s|ing)? ${THE}(?:swords?|axes?|hammers?|katanas?|scythes?|clubs?)`],
      ['(?:rip|tear|slice|cut|hack)(?:s|ping|ing|ting)? (?:\\w+ )?(?:apart|in half|in two|to pieces|open)', 'cut(?:s|ting)? (?:up|down|through) (?:an? )?(?:army|enemies|hordes?|everyone|monsters|\\w+)', 'behead(?:s|ing)?', 'chop(?:s|ping)? (?:off )?heads?'],
      ['(?:kill|fight|slay|defeat|beat)(?:s|ing|ting)? (?:the )?(?:\\w+ )?gods?', '(?:one )?(?:huge|giant|massive|enormous|colossal) (?:\\w+ )?(?:boss(?:es)?|beasts?|gods?|titans?|monsters?|demons?|trolls?|ogres?|wol(?:f|ves)|serpents?|statues?|guardians?)', 'boss(?:es)? (?:after|with|has|have) \\w+', '(?:two|three|\\d) phases'],
    ],
    abroad: ['juego de espadas', 'espadas?', 'epees?', 'schwert(?:er|kampf)?', 'spadaccin[oi]', 'слэшер'],
    about: [
      [2, 'limbs?', 'dismember(?:s|ed|ing)?', 'behead(?:s|ed|ing)?', 'chop chop'], [1, 'claws?', 'staffs?', 'temples?'], [1, 'blood', 'gor(?:e|y)', 'revenge', 'smash(?:es|ing)?', 'stamina'], [2, 'jedi', 'berserkers?', 'valkyries?', 'minotaurs?', 'medusa', 'cyclops', 'zeus', 'thor', 'odin', 'anubis', 'chain ?saws?'], [2, 'vikings?', 'samurais?', 'ninjas?', 'ronin', 'knights?', 'warriors?', 'gladiators?', 'barbarians?', 'spartans?'], [2, 'boss(?:es)?', 'boss (?:fights?|battles?)', 'final boss(?:es)?'], [2, 'slay(?:s|ing|ers?)?'],
      [1, 'demons?', 'monsters?', 'beasts?', 'trolls?', 'ogres?', 'giants?', 'titans?'], [1, 'medieval', 'norse', 'mytholog(?:y|ical)', 'myths?', 'gods?', 'castles?'], [1, 'souls'], [1, 'hack(?:ing)?'], [1, 'combos?'],
      [1, 'camera (?:is )?behind(?: \\w+)?', 'third person', 'over the shoulder'], [1, 'size of a \\w+', 'phases'], [1, 'knife', 'knives'], [1, 'dodg(?:e|es|ing)'],
    ],
    famous: [
      ['ice', 'god of war', 'gow', 'kratos', 'skyrim', 'elder scrolls', 'witcher(?: 3)?', 'geralt', 'assassin\\W?s creed valhalla'], ['dark', 'nightreign', 'zenless zone zero', 'dark souls(?: \\d)?', 'demon\\W?s souls', 'blood ?borne', 'elden(?: ring)?', 'castlevania', 'hollow knight', 'silksong', 'lies of p', 'nioh', 'blasphemous'],
      ['fire', 'devil may cry', 'dmc', 'bayonetta', 'darksiders'], ['jungle', 'zelda', 'hyrule', 'breath of the wild', 'botw', 'tears of the kingdom', 'totk', 'genshin(?: impact)?', 'wuthering waves', 'monster hunter', 'shadow of the colossus', 'black myth(?: wukong)?', 'wukong'],
      ['neon', 'nier(?: automata)?', 'stellar blade', 'metal gear rising', 'revengeance'],
      ['plain', 'thymesia', 'mortal shell', 'salt and sanctuary', 'remnant 2', 'code vein', 'onimusha', 'kingdom come deliverance', 'rise of the ronin', 'wo long', 'first berserker', 'punishing gray raven', 'god eater', 'horizon (?:zero dawn|forbidden west)', 'monster hunter(?: \\w+)?', 'xena', 'kill bill', 'blox fruits', 'afro samurai', 'zoro', 'sekiro', 'ghost of (?:tsushima|yotei)', 'for honor', 'assass?in\\W?s? creed', 'demon slayer', 'naruto', 'attack on titan', 'solo leveling', '(?<!in |as )one piece', 'lord of the rings', 'lotr', 'game of thrones', 'ninja gaiden', 'prince of persia', 'dynasty warriors', 'kingdom hearts', 'shadow of mordor', 'dragon\\W?s dogma', 'mordhau', 'bannerlord', 'mount and blade', 'batman arkham', 'arkham (?:city|knight|asylum)', 'star wars jedi', 'jedi survivor'],
    ],
    titles: ['shadow warrior', 'no more heroes', 'god hand', 'berserk', 'chivalry', 'bleach', 'conan', '300', 'okami', 'gladiator'],
    shop: [
      ['Second wind', LIFE, 'lives', 1, 25_000], ['Bard on call', SCORE, 'score', 1.2, 40_000],
      ['{a} edge', 'Your strikes do 25% more damage.', 'damage', 1.25, 450_000], ['Heartstone', 'Start each run with 30 more health.', 'health', 30, 300_000], ['{a} armour', 'A new look for your fighter.', 'skin', 1, 750_000],
    ],
    ranks: ['Sworn', 'Champion', 'Legend'],
  },
  racer: {
    near: ['city', 'skies', 'dash', 'runner'],
    does: [
      ['(?:taxi|cab|bus|truck|lorry|van|tractor|bumper ?cars?|chariot|scooter|shopping ?(?:cart|trolley)|soap ?box|snow ?mobile) rac(?:es?|ing)', 'races? between', 'time trials?', 'grand prix', 'formula (?:1|one)', '(?:street|kart|drag|car|bike|hover|pod|drone|night|rally) ?rac(?:es?|ing|ers?)', 'racing', 'racers?', 'race games?', 'rally(?:ing)?', 'speedway', 'motocross', 'go ?[ck]arts?', 'karting', '(?:demolition|destruction) derby'],
      ['(?:first|who is first|be first) (?:to|at|across|over) (?:the )?(?:finish|line|bottom|end)', '(?:first|one|who|whoever) (?:\\w+ )?past the (?:winning |finishing )?post(?! office)', 'gallop(?:s|ing)? (?:a?round|along|down) (?:a |the )?(?:\\w+ )?(?:track|course)', 'who is first', 'checkered flag', 'photo finish', 'rac(?:es?|ed)', 'laps?', 'lap times?', 'race ?tracks?', 'finish line', 'pole position'],
      ['ferraris?', 'porsches?', 'bugattis?', 'lamborghinis?', 'teslas?', 'bmws?', 'mustangs?', 'corvettes?', 'carriages?', 'rocket cars?', 'bicycles?', 'bmx', 'soap ?box(?:es)?', 'tour de france', 'karts?', '(?:race|racing|fast|sports?|super|muscle) ?cars?', 'monster trucks?', '(?:motor|super|dirt|quad) ?(?:bikes?|cycles?)', 'hover ?(?:cars?|bikes?|crafts?)', 'cars?', 'bikes?', 'bikers?', 'tuk tuks?', 'lambos?', 'supras?', 'buggy', 'buggies', 'scooters?', 'mopeds?', 'chariots?', 'jet ?(?:skis?|boats?)', '(?:speed|motor|power) ?boats?', 'boats? with (?:a |an )?(?:\\w+ )?(?:motors?|engines?)', 'snow ?mobiles?', 'hot ?rods?', 'shopping (?:carts?|trolleys?)'],
      ['drift(?:s|ing|ers?|ed)?', 'sideways', 'hand ?brakes?', 'burn ?outs', 'skid(?:s|ding)?', 'power ?slid(?:es?|ing)', 'hair ?pins?', '(?:round|around|into|through|take|every|sharp|tight) (?:the |every |each |sharp |tight )*(?:corners?|bends?|curves?|turns)'],
      ['(?:who|whoever) (?:is|s) (?:the )?fastest', 'steering wheels?', 'hot laps?', 'full throttle', '(?:tune|upgrade|build)(?:s|ing)? (?:your|my|the|a) (?:own )?cars?', '(?:beat|against)(?:s|ing)? the other (?:drivers|riders|racers|cars)', 'weav(?:e|es|ing) (?:through|between|in and out of) (?:\\w+ )?(?:traffic|cars|trucks)', 'circuits?', '(?:my|your|the|own|their)(?: own)? best (?:lap|time)', 'best laps?', 'fastest (?:laps?|times?|drivers?|holders?)', '(?:beat|chase|race)(?:s|ing)? (?:\\w+ ){0,2}ghosts?(?: of)?', 'overtak(?:e|es|ing)', 'pit ?stops?', 'slip ?streams?', 'nitro', 'nos', 'boost pads?'],
    ],
    abroad: ['juegos? de (?:carros|autos|coches|motos)', 'jogos? de (?:carros?|motos?)', 'carreras?', 'carreras de (?:coches|autos|carros|motos)', 'coches', 'corridas?', 'corrida de (?:carros|motos)', '(?:jeu|course) de (?:course|voitures?|motos?)', 'voitures?', 'autorennen', 'rennspiel', 'rennen', 'gar[ae] (?:di|automobilistica)\\w*', 'corse', 'гонки', 'гонок', 'yarıs', '[^ ]*(?:赛车|賽車|レースゲーム)[^ ]*'],
    about: [[2, 'riders?', '\\d+ (?:drivers|racers|riders|cars)'], [1, 'fastest', 'trophies', 'vroom', 'canyon'], [1, 'downhill', 'garages?', 'podium', 'tractors?', 'fast', 'traffic'], [2, 'kmh', 'km h', 'mph', 'throttle', 'horse ?power'], [1, 'speed(?:ing)?'], [1, 'turbo', 'boost(?:s|ing|ers?)?'], [1, 'highways?', 'streets?', 'roads?'], [2, 'vehicles?'], [1, 'tracks?', 'corners?', 'short ?cuts?', '(?:secret|short) (?:\\w+ )?ways?', 'gallop(?:s|ing)?'], [1, 'engines?', 'wheels?', 'tyres?', 'tires?'], [1, 'motors?']],
    famous: [
      ['sweet', 'mario ?[ck]arts?(?: \\d+)?', 'crash team racing', 'diddy kong racing', 'sonic racing', 'kart ?rider', 'micro machines', 'excite ?bike', 'lightning mcqueen', 'mcqueen'], ['neon', 'need for speed', 'nfs', 'initial d', 'tokyo drift', 'fast (?:and|&) furious', 'wipeout', 'f\\W?zero', 'burnout(?: paradise)?', 'midnight club', 'ridge racer', 'out ?run', 'asphalt \\d+'],
      ['plain', 'grid legends', 'car ?x', 'trials (?:fusion|rising|evolution)', 'test drive unlimited', 'wreckfest', 'crew motorfest', 'csr racing', 'art of rally', 'absolute drift', 'gravel king', 'f1', 'forza(?: horizon)?', 'gran turismo', 'gt7', 'trackmania', 'nascar', 'hot wheels', 'assetto corsa', 'dirt rally', 'hill climb racing', 'indy ?(?:car|500)', 'le mans', 'beam ?ng(?: drive)?', 'verstappen', 'wacky races'], ['desert', 'mad max', 'twisted metal', 'carmageddon', 'pod ?racer', 'excite ?truck', 'road rash'],
    ],
    titles: ['the crew', 'pako', 'ride \\d', 'smash hit', 'split second', 'hill climb', 'real racing \\d', 'project cars', 'most wanted', 'blur', 'asphalt', 'redout', 'grid', 'dirt', 'speed racer', 'flatout'],
    shop: [
      ['Spare wheels', TRY, 'lives', 1, 25_000], ['Crowd favourite', SCORE, 'score', 1.2, 40_000],
      ['{a} engine', 'A top speed that is 8% higher.', 'speed', 1.08, 450_000], ['Featherweight kit', 'Another 5% speed from a lighter car.', 'speed', 1.05, 300_000], ['{a} paint', 'A new look for your car.', 'skin', 1, 750_000],
    ],
    ranks: ['Club driver', 'Works driver', 'Team owner'],
  },
  runner: {
    near: ['party', 'dash', 'slasher'],
    does: [
      ['rage games?', 'climbing games?', 'collect ?a ?thons?', 'puzzle platformers?', 'side ?scrollers?', 'side ?scrolling', '(?:the )?floor is lava', 'jump (?:and|n) runs?', '(?:precision |2d |3d )?platform(?:ers?|ing)', 'platform games?', 'parkour', 'obb(?:y|ies)', 'free ?running', 'jumping (?:games?|puzzles?)', 'metroidvanias?'],
      ['stick(?:s|ing)? to (?:the )?walls?', 'trampolines?', 'bounce pads?', '(?:reach|get to|touch|find) the (?:exit(?: door)?|flag|gate|goal|door|top)', 'bottomless pits?', '(?:moving |floating )?platforms?', '(?:stones?|platforms?|rocks?|tiles?) (?:that |which )?(?:are )?(?:fl(?:y|ying)|float(?:ing)?|hang|hover)', '(?:flying|floating) (?:stones?|rocks?|tiles?)', 'ledges?'],
      ['(?:double|triple|wall|long) ?jumps?', 'jump(?:s|ed|ing|ers?)?', 'leap(?:s|ing)?', 'hop(?:s|ping)?', 'bounc(?:e|es|ing)', 'jump(?:s|ing)? (?:from|between|over|on|across) (?:\\w+ ){0,2}(?:platforms?|islands?|roofs?|roof ?tops?|clouds?|planets?|mushrooms?|heads?|ledges?|trees?)', 'stomp(?:s|ing)? on(?: \\w+)?', 'jump(?:s|ing)? the gaps?', 'back ?flips?'],
      ['grappling hooks?', 'swing(?:s|ing)? (?:between|from|across|through)', 'climb(?:s|ing|ers?)?', 'climb(?:s|ing)? (?:up )?(?:a|the|up|to the top of) (?:\\w+ )?(?:mountain|tower|tree|wall|cliff|building|volcano|skyscraper|beanstalk)', 'glid(?:e|es|ing|ers?)', 'wall ?run(?:s|ning)?'],
      ['(?:if|when|once) (?:\\w+ )?(?:you|he|she|they|it|i|\\w+) (?:miss|misses|falls?|slips?)', '(?:miss|slip|fall)(?:s|es)? once', 'one (?:slip|wrong (?:step|jump|move)|bad jump|mistake)', '(?:do not|don t|never|without|try not to) fall(?:ing)?(?: (?:off|down|in|into))?(?: the)?(?: \\w+)?', '(?:back|go back|start again|again|restarts?) (?:at|to|from) the (?:bottom|last (?:flag|checkpoint|save))', '(?:starts?|begins?) (?:at|from) the last (?:flag|checkpoint|save)', '(?:no )?check ?points?', 'fall(?:s|ing)? (?:off|down|into) (?:\\w+ ){0,2}(?:lava|water|void|abyss|space|hole|pit)'],
    ],
    abroad: ['juego de plataformas', 'plataformas?', 'plateformes?', 'plattform(?:er|spiele?)', 'saltar', 'saltos', 'sauter', 'pular', 'springen', 'hupfen', 'saltare', 'платформер', 'паркур'],
    about: [
      [1, 'gaps?', 'lava', 'ladders?', 'stomps?', 'bouncy', 'worlds', 'tight ?ropes?', 'acrobats?', 'balance'], [1, 'gravity', 'exit', 'springs?', 'vines?', 'speed ?runs?', 'blob', 'secret levels?', 'stars', 'rings'], [1, 'runs?', 'running'], [1, 'collect(?:s|ing)?', 'grab(?:s|bing)?', 'picks? up'], [1, 'adventures?', 'explor(?:e|es|ers?|ing|ation)'], [1, 'dodg(?:e|es|ing)', 'obstacles?', 'traps?', 'spikes?', 'dash(?:es|ing)?'], [1, 'islands?', 'clouds?', 'sky', 'floating'], [1, 'roblox'], [1, 'levels?', '(?:short|hard|small|\\d+) levels?'], [1, 'princess(?:es)?'], [1, 'slides?', 'slips?', 'falls?', 'falling'],
    ],
    famous: [
      ['sweet', 'mario', 'super mario', 'mario (?:odyssey|galaxy|64|bros|world|sunshine|maker|wonder)', 'luigi', 'yoshi', 'sonic', 'sonic the hedgehog', 'kirby', 'rayman', 'crash bandicoot', 'donkey kong', 'spyro', 'astro ?bot', 'banjo kazooie', 'a hat in time', 'little ?big ?planet', 'sackboy', 'ratchet(?: and clank)?', 'psychonauts', 'it takes two', 'doodle jump', 'cat mario', 'ducktales', 'pizza tower'], ['jungle', 'uncharted', 'tomb raider', 'lara croft', 'indiana jones', 'jak and daxter', 'sly cooper'],
      ['neon', 'mirror\\W?s edge', 'spider ?man', 'ghostrunner', 'mega ?man', 'cuphead', 'metal slug'], ['ice', 'celeste', 'ice climbers?'], ['dark', 'super meat boy', 'meat boy', 'shovel knight', 'metroid'], ['plain', 'neon abyss', 'pogostuck', 'altf4', 'bread and fred', 'yooka laylee', 'tinykin', 'penny\\W?s big breakaway', 'n plus plus', 'ori and the \\w+', 'billy hatcher', 'croc legend', 'earthworm jim', 'bubsy', 'tower of hell', 'getting over it', 'jump king', 'chained together', 'icy tower'],
    ],
    titles: ['fez', 'braid', 'croc', 'a short hike', 'demon tower', 'peak', 'dying light', 'limbo', 'only up', 'inside', 'ori', 'contra', 'pitfall', 'gris'],
    shop: [
      ['Safety feather', LIFE, 'lives', 1, 25_000], ['Lucky pocket', SCORE, 'score', 1.2, 40_000],
      ['{a} shoes', 'Move 10% faster.', 'speed', 1.1, 350_000], ['Trail legs', 'Another 5% speed for long runs.', 'speed', 1.05, 250_000], ['{a} outfit', 'A new look for your runner.', 'skin', 1, 750_000],
    ],
    ranks: ['Pathfinder', 'Trailblazer', 'Cloudwalker'],
  },
  survivors: {
    near: ['dungeon', 'fps', 'slasher'],
    does: [
      ['swarm survival', 'horde games?', 'bullet (?:heavens?|hells?)', 'auto ?shooters?', 'twin ?stick(?: shooters?)?', 'top down (?:shooters?|survival|zombies?|zombie \\w+)', 'horde (?:survival|mode|shooters?)', '(?:zombie|undead) (?:apocalypse|survival|outbreak|survivors?)', 'survivors ?likes?', 'arena survival'],
      ['rogue ?lites?(?: with(?: \\w+)?)?', 'hordes?', 'swarm(?:s|ed|ing)?', 'endless (?:\\w+ )?(?:waves|enemies|monsters|zombies)', 'last stand'],
      ['(?:new|pick|choose|pick a|choose a|one of three|of three) (?:new )?(?:powers?|upgrades?)', '(?:pick|choose|select|get|offered)(?:s|ing)? (?:\\w+ ){0,3}(?:upgrades?|perks?|power ?ups?|powers|skills?|abilities)', '(?:1|one|a) (?:of|out of) (?:3|three)(?: \\w+)?'],
      ['from (?:everywhere|all (?:sides|edges|around|directions|corners|angles|four sides)|every(?: single)? (?:side|direction|corner|where|edge|angle))', 'surround(?:s|ed|ing)?(?: you| me)?'],
      ['automatic(?:ally)? (?:attack|shoot|fir|explod)\\w*', '(?:explodes?|attacks?|shoots?|fires?) (?:\\w+ )?automatically', '(?:weapons?|spells?) evolve', 'no aiming', 'orbit(?:s|ing)? \\w+', '(?:xp|exp|experience) (?:gems?|orbs?|points|bar)', '(?:my|the|your) (?:drones?|weapons?|pets?|guns?) (?:shoots?|attacks?|fires?)(?: them)?', '(?:weapons?|attacks?|guns?|swords?|axes) (?:shoots?|fires?|swings?|attacks?|spin) (?:automatically|(?:by|on) (?:their|its) own|by (?:themselves|itself)|around (?:you|me|him|her))', '(?:attacks?|shoots?|fires?|fights?|shooting|attacking|swings?) (?:automatically|by (?:itself|himself|herself|themselves)|(?:all )?(?:on|by) (?:his|her|its|their|my|your) own|for (?:you|me))', 'auto(?:matic)? ?(?:attack|aim|fire)(?:s|ing)?', '(?:just|only) (?:have to |need to )?(?:walk|move)(?: around)?'],
      ['(?:last|survive|live|stay alive|hold out) (?:for )?as long as (?:possible|you can|i can)', 'how (?:many minutes|long) (?:can |do |will )?(?:you|i|he|she|it|they|we)?(?: can)? ?(?:last|survive|hold out|stay alive)', 'surviv(?:e|ing) (?:for |as long|until |\\d+|ten|five|twenty|thirty)(?: ?\\w+)?(?: minutes)?', 'see how (?:many|long) (?:\\w+ )?(?:you|i) (?:last|survive)'],
      ['\\d{3,} (?:enemies|monsters|zombies|skeletons|bugs|bats|rats|spiders|insects|demons|orcs|bears|creatures|ghosts|goblins|slimes)', 'mobs of \\w+', '(?:hundreds|thousands|tons|loads|millions|armies|1000s|100s|1000|10000) of (?:\\w+ )?(?:enemies|monsters|zombies|skeletons|bugs|bats|rats|spiders|insects|demons|them|bears|creatures|ghosts|goblins|slimes)'],
    ],
    abroad: ['hordas? de \\w+', 'hordas?', 'zombis?', 'uberlebe\\w*', 'sobreviv\\w+', 'survivre', 'зомби'],
    about: [[2, '(?:vs|versus|against) (?:infinite|endless|unlimited|thousands of|hundreds of) \\w+', 'gets? (?:\\w+ )?(?:strong|stronger|overpowered|op)', '(?:orbit|circle|spin|fly)(?:s|ing)? around (?:me|him|her|you)'], [2, '(?:by (?:himself|herself|itself|themselves)|automatically)', '(?:one|1) (?:finger|thumb)', '(?:vs|against|versus) (?:a )?(?:hordes?|swarms?|crowds?|thousands|hundreds|armies)', '(?:hordes?|swarms?|crowds?|thousands|hundreds) (?:of \\w+ )?(?:vs|against)'], [1, 'crowds? of', 'wave after wave', 'overpowered'], [2, 'fend(?:s|ing)? off', 'hold(?:s|ing)? out'], [1, 'garlic', 'aura', 'mobs?', 'stay(?:s|ing)? alive', '\\d+ ?min(?:ute)? (?:runs?|games?|rounds?)'], [2, 'zombies?', 'undead'], [2, 'rogue ?(?:likes?|lites?)'], [2, 'waves of \\w+'], [1, 'surviv(?:e|es|ing|ors?|al)'], [1, 'upgrades?', 'powers?', 'xp', 'experience'], [2, 'level(?:s|ing|ed)? up'], [1, '(?:get|gets|getting|grow|become)(?:s)? stronger'], [1, 'vampires?', 'bats'], [2, 'top down', '(?:view|seen|camera|looking) (?:from|is from)? ?(?:above|the top)', 'bird s? ?eye(?: view)?'], [1, 'last (?:longer|minutes)', 'minutes'], [1, 'waves?']],
    famous: [['dark', 'vampire survivors?', 'halls of torment', 'risk of rain', '(?:20|twenty) minutes till dawn', 'death must die', 'soulstone survivors', 'enter the gungeon', 'gungeon', 'crimsonland'], ['neon', 'hotline miami', 'geometry wars', 'nuclear throne', 'brawl stars'], ['plain', 'deep rock (?:galactic )?survivor', 'boneraiser(?: minions)?', 'nova drift', 'rogue tower', 'pickle pete', 'noobs are coming', 'survivor ?io', 'risk of rain(?: \\d)?', 'mega ?bonk', 'brotato', 'archero', 'survivor io', 'holocure', 'magic survival', 'army of ruin']],
    shop: [
      ['Spare lantern', LIFE, 'lives', 1, 25_000], ['Full moon', SCORE, 'score', 1.2, 40_000],
      ['{a} whetstone', 'Every weapon does 20% more damage.', 'damage', 1.2, 400_000], ['Padded coat', 'Start each run with 25 more health.', 'health', 25, 300_000], ['{a} cloak', 'A new look for your survivor.', 'skin', 1, 750_000],
    ],
    ranks: ['Night walker', 'Horde breaker', 'Dawn bringer'],
  },
  royale: {
    near: ['fps', 'survivors', 'tanks'],
    has: ['fps', 'survivors'],
    does: [
      ['battle ?royale?s?', 'royales?', 'last (?:one|man|woman|person|player|team|squad)(?: left)? standing'],
      ['last (?:\\w+ ){1,3}standing', 'last (?:\\w+ ){0,3}(?:alive|surviving|breathing|remaining)', 'last (?:one|man|player|person|team|squad) (?:left|wins|there|out|in)?', '(?:until|till) (?:only )?(?:one|1) (?:\\w+ )?(?:is left|is|remains|survives|left)', '(?:only|just) (?:one|1) (?:\\w+ )?(?:survives|is left|leaves|goes home|gets out|gets to leave|makes it|walks away|wins|comes back|remains|lives|can (?:win|live|survive|leave)|will survive)(?: \\w+)?', 'be the last', 'outlive everyone', '(?:every(?:one|body)|every \\w+) for (?:themselves|himself|herself|themself|itself)', '(?:whoever|who|whoever s) (?:is )?(?:\\w+ )?(?:still |left |last )?(?:alive|breathing|standing|left)(?: at the end| last)?', 'still (?:alive|breathing|standing) at the end', 'chicken dinner'],
      ['circles? (?:shrinks?|closes in|closing in|gets? smaller)', 'shrinking (?:\\w+ )?(?:map|zone|circle|island|ring|storm|arena)', 'safe zones?', '(?:storm|zone|ring|gas|fog|map|island|cloud|arena|poison) (?:that )?(?:is |keeps? |gets? |slowly |always |starts? )*(?:closes|closing|shrinks?|shrinking|smaller(?: and smaller)?|closer|close)(?: in)?', '(?:poison|toxic|deadly) (?:clouds?|gas|storm|fog)'],
      ['loot(?:s|ing)? (?:\\w+ )?(?:crates?|houses?|buildings?)', 'weapons? (?:are |hidden |lie |lying )?(?:in|from) (?:\\w+ )?(?:chests?|crates?|houses?|boxes)', '(?:find|grab|search|look|scavenge|hunt)(?:s|ing)? (?:for )?(?:\\w+ ){0,2}(?:weapons?|guns?)(?: in)?(?: \\w+)?', '(?:start|starts|starting|land|lands|begin|begins) (?:\\w+ ){0,3}with (?:nothing|no weapons|empty hands|bare hands)', 'grab(?:s|bing)? (?:whatever|any|every) (?:gun|weapon)(?: \\w+)?'],
      ['(?:land|drop)(?:s|ing)? (?:in |on )(?:to )?(?:the |a |an )?(?:\\w+ )?(?:map|island)', 'parachut(?:e|es|ing)(?: \\w+)?', 'sky ?div(?:e|es|ing)', '(?:jump|drop|leap|fall|skydive)(?:s|ped|ing|ping)? (?:out of|from|off) (?:a |the |an )?(?:\\w+ )?(?:planes?|bus|helicopter|jet|airship|blimp)', 'battle bus'],
      ['(?:solo|1|one|you|me) (?:vs|v|against) (?:[2-9]\\d|\\d\\d\\d|everyone|everybody)', 'no respawns?', 'drop zones?', '(?:50|60|64|99|100|fifty|sixty|hundred|ninety nine|a hundred) (?:players|people|bots|fighters|men|strangers|contestants)(?: \\w+)?', '(?:top (?:ten|10|5)|number (?:one|1)) (?:gets?|wins?|of|out of)(?: \\w+)?', '(?:one|a single|only one) (?:winner|survivor|champion)'],
    ],
    abroad: ['[^ ]*(?:大逃杀|大逃殺|バトルロイヤル|バトロワ|배틀로얄)[^ ]*', 'королевская битва', 'ultimo (?:en pie|sobreviviente|vivo)', 'dernier (?:survivant|debout)', '(?:der|die) letzte uberlebende'],
    about: [[2, 'scaveng(?:e|es|ers?|ing)'], [2, '(?:[3-9]\\d|1\\d\\d) (?:players|people|bots|\\w+ with guns)'], [1, 'crown', 'lobby', 'chests?', 'shields?'], [1, 'free for all'], [2, 'loot(?:s|ing)?'], [2, 'air ?drops?', 'drop(?:s|ping)? (?:in|into|onto|on|from) (?:(?:a|an|the) )?(?:island|map|bus|plane|city|sky)'], [1, 'weapons?'], [1, 'islands?'], [2, '(?:99|100|hundred) \\w+'], [1, 'storms?', 'zones?'], [1, 'squads?', 'duos?', 'solos?']],
    famous: [['plain', 'spellbreak', 'ring of elysium', 'darwins? project', 'fortnite', 'pubg', 'player ?unknown', 'apex legends', 'hunger games', 'free ?fire', 'super animal royale', 'surviv io', 'zooba', 'realm royale', 'h1z1'], ['war', 'rebirth island', 'warzone', 'cod warzone', 'blackout mode', 'blood strike', 'naraka']],
    titles: ['the culling', 'off the grid', 'apex'],
    shop: [
      ['Second drop', LIFE, 'lives', 1, 25_000], ['Prime time', SCORE, 'score', 1.2, 40_000],
      ['{a} sights', 'Every weapon does 15% more damage.', 'damage', 1.15, 400_000], ['Field shield', 'Start each run with 25 more health.', 'health', 25, 300_000], ['{a} jumpsuit', 'A new look for the drop.', 'skin', 1, 750_000],
    ],
    ranks: ['Drifter', 'Islander', 'Storm chaser'],
  },
  skies: {
    near: ['planerace', 'racer', 'tanks', 'fps'],
    has: ['fps'],
    does: [
      ['(?:helicopter|plane|jet|space) shooting(?: games?)?', 'dog ?fights?', 'dog ?fighting', '(?:aerial|air|space) ?(?:combat|battles?(?! royale)|fights?|wars?)', 'space ?(?:shooters?|sims?|flight)', 'flight (?:sim(?:ulator)?s?|combat|games?)', '(?:flying|plane|airplane|pilot) (?:games?|sim(?:ulator)?s?)', 'shoot em ups?', 'shmups?'],
      ['helicopter (?:rescues?|pilots?|missions?|games?|combat|battles?|fights?|flying)', 'fly(?:ing)? (?:a |the |my )?(?:helicopter|plane|jet|spaceship|chopper)', 'drop(?:s|ping)? bombs?', 'bombing(?! (?:down|along|through|around) )(?: \\w+)?', 'bombers?', 'kamikazes?', 'take(?:s)? off', 'bombing runs?', 'barrel rolls?', 'loop the loops?', 'air ?force', 'air ?strikes?', 'dive ?bomb(?:s|ing|ers?)?(?: \\w+)?'],
      ['(?:fighter )?jets?', 'jet ?fighters?', '(?:air|bi|war|sea|paper)? ?planes?', 'aircrafts?', 'crop dusters?', '(?:attack|combat|fly|pilot) (?:a )?(?:helicopters?|choppers?)', 'helicopter (?:games?|pilots?|sim)', 'star ?(?:fighters?|ships?)', 'space ?(?:ships?|crafts?|fighters?)', 'air ?ships?', 'zeppelins?', 'broom(?:s|sticks?)?', 'mother ?ships?', `ships?(?= .*${VACUUM})`, `ships?(?<=${VACUUM} .*)`, 'spitfires?', 'hot air balloons?', 'hang ?gliders?', 'wing ?suits?'],
      ['fl(?:y|ies|ying)', '(?:sit|sits|sitting) on (?:\\w+ )?(?:dragons?|eagles?|griffins?|giant birds?)', '(?:fighter )?pilot(?:s|ing)?', 'aviat(?:ors?|ion)', 'soar(?:s|ing)?', '(?:steer|fly|ride|control)(?:s|ing)? (?:a |an |the |my |your |on )*(?:\\w+ )?(?:rocket|dragons?|eagles?|spaceship|plane|jet|phoenix|griffins?|pterodactyls?|giant birds?|ufo)', 'dragon ?riders?', 'up in the (?:clouds?|sky|air|skies)', 'cock ?pits?'],
      ['homing missiles?', 'lock(?:s|ing)? on(?:to)?(?: \\w+)?', 'asteroid (?:fields?|belts?)', '(?:dodg|avoid|shoot|blast)(?:e|es|s|ing)? (?:\\w+ )?asteroids?', 'shoot(?:s|ing)? down(?: \\w+)?', 'shot down', 'loops? to (?:come|get|be) behind(?: \\w+)?'],
    ],
    abroad: ['juego de aviones', 'aviones', 'avioneta', 'avions?', 'aviao', 'avioes', 'flugzeuge?', 'raumschiffe?', 'naves? espacial(?:es)?', 'vaisseaux?(?: spatia(?:l|ux))?', 'volar', 'voler', 'aerei', 'самолет[^ ]*'],
    about: [[1, 'eagles?', 'falcons?', 'warp', 'intergalactic', 'space station'], [2, 'flak'], [2, 'helicopters?', 'choppers?', 'above the (?:clouds?|city|sea|ocean|desert)', 'from above', 'quidditch'], [1, 'space', 'galax(?:y|ies)'], [1, 'asteroids?', 'comets?', 'meteors?'], [2, '(?:guard|escort|protect|defend)(?:s|ing)? (?:\\w+ ){0,3}(?:cargo|supply|transport|merchant|rescue) ?(?:ships?|planes?|freighters?)', 'escort missions?'], [1, 'sky', 'skies', 'clouds?'], [1, 'aces?'], [2, 'squadrons?', 'wing ?m[ae]n'], [1, 'missiles?', 'fleets?', 'cruisers?'], [2, 'ufos?', 'flying saucers?'], [1, 'rockets?'], [1, 'drones?', 'lasers?'], [1, 'wings?']],
    famous: [['sea', 'war thunder planes', 'starfield', 'ikaruga', 'rogue squadron', 'project wingman', 'strikers 1945', 'house of the dragon', 'top gun', 'ace combat', '(?:microsoft )?flight simulator', 'msfs', 'crimson skies', 'red baron', 'how to train your dragon', 'panzer dragoon'], ['space', 'star wars', 'star ?fox', 'x\\W?wings?', 'x\\W?wing (?:vs|versus|against|and) tie fighters?', 'tie fighters?', 'death star', 'millennium falcon', 'elite dangerous', 'star citizen', 'no man\\W?s sky', 'space invaders', 'galaga', 'galaxian', 'battlestar galactica', 'everspace', 'wing commander', 'star trek', 'kerbal(?: space program)?', 'r type', 'gradius', 'touhou', 'guardians of the galaxy']],
    titles: ['chorus', 'x wing', 'after ?burner', 'sky force', 'maverick', 'asteroids', 'descent', 'raiden', '1942', 'freelancer'],
    shop: [
      ['Ejector seat', LIFE, 'lives', 1, 25_000], ['Air show', SCORE, 'score', 1.2, 40_000],
      ['{a} cannons', 'Your guns do 20% more damage.', 'damage', 1.2, 400_000], ['Tuned engine', 'Fly 8% faster.', 'speed', 1.08, 350_000], ['{a} livery', 'A new paint job for what you fly.', 'skin', 1, 750_000],
    ],
    ranks: ['Wingman', 'Squadron leader', 'Sky marshal'],
  },
  tanks: {
    near: ['skies', 'fps', 'racer'],
    has: ['fps'],
    does: [
      ['tanks?', 'tank (?:battles?|commanders?|combat|games?|wars?)', 'panzers?', '(?:war|battle|cruiser) ?ships?', 'naval (?:battles?|combat|warfare)', '(?:sea|ship|boat|mech|robot) battles?', 'armou?red (?:combat|warfare)', 'mechs?', 'mechas?', 'artillery (?:duels?|battles?|games?)'],
      ['(?:giant|huge|titan|big|war|battle|massive) robots?', 'robots? (?:smash|stomp|crush|destroy)(?:es|ing)?(?: \\w+)?', 'artillery (?:on|duels?|battles?|fire|game|shells?|strikes?)', 'torpedo(?:e?s)?', 'giant (?:mech|walker|robot)s?', '(?:metal|mechanical|steel) (?:walkers?|giants?|beasts?)', 'siege (?:weapons?|engines?)', 'armou?red \\w+', 'destroyers?', 'u boats?'],
      ['(?:giant|huge|big|massive|fighting|battle|walking) (?:(?:fighting|battle|war|metal|killer) )?robots?', 'exo ?suits?'],
      ['(?:set |choose )?(?:the )?angle and power', 'war machines?', 'cannon ?balls?', 'lob(?:s|bing)? (?:\\w+ )?(?:shells?|bombs?|grenades?|rocks?)', 'howitzers?', 'mortars?', 'broadsides?', 'cannons? (?:out|on|at) (?:\\w+ )?(?:the )?(?:sides?|deck|roof|front|top)', '(?:with|has|have) (?:a |one |giant |big |huge |massive )+cannons?'],
      ['(?:wreck|destroy|level|demolish|flatten|trample)(?:s|ed|ing)? (?:the |a |whole |entire |my )*(?:city|cities|towns?|villages?|buildings?|houses?)', '(?:city|town|houses|buildings) (?:gets?|is|are) (?:wrecked|destroyed|flattened)', 'sink(?:s|ing)? (?:\\w+ ){0,3}(?:ships?|boats?|crews?|fleets?)', 'pirate (?:ships?|battles?|boats?|fleets?)', '(?:houses|buildings|walls|the town|cities|city) (?:fall(?:s|ing)?|collaps(?:e|es|ing)|crumbl(?:e|es|ing)|break(?:s|ing)?)(?: over| down| apart)?', '(?:break|smash|crush|stomp)(?:s|es|ing)? (?:through|over|down|on) (?:\\w+ )?(?:towns?|houses?|buildings?|walls?|city|cities)'],
    ],
    abroad: ['juego de tanques', 'tanques', 'chars? d assaut', 'panzerspiel', 'carri armati', 'танк[^ ]*', 'tank savasi'],
    about: [[2, 'platoons?'], [1, 'convoys?', 'ricochet(?:s|ing)?', 'heavy', 'rail ?guns?', 'walkers?'], [2, 'shermans?', 'tiger (?:vs|tank)', 't ?34s?', 'abrams', 'leopard 2'], [2, 'cannons?'], [2, 'artillery'], [1, 'armou?r'], [1, 'wars?', 'battles?'], [1, 'shells?'], [1, 'pirates?'], [1, '(?:hold|capture|take|defend|control) (?:the |a )?(?:points?|zones?|hill|flag)'], [1, '\\d ?v ?\\d', 'teams?'], [1, 'big booms?', 'explosions?', 'explod\\w+']],
    famous: [['war', 'girls und panzer', 'world of tanks(?: blitz)?', 'wot(?: blitz)?', 'war thunder', 'panzer general', 'tanki online', 'wii tanks'], ['sea', 'world of warships', 'sea of thieves', 'black flag', 'skull and bones', 'pirates of the caribbean'], ['neon', 'mecha break', 'gundam', 'armou?red core', 'mech ?warrior', 'battle ?tech', 'pacific rim', 'transformers', 'optimus prime', 'evangelion', 'diep io'], ['plain', 'gunbound', 'shell ?shock', 'assault android', 'armou?red core(?: \\w+)?', 'worms armageddon', 'shellshock live', 'pocket tanks']],
    titles: ['battlezone', 'scorched earth', 'worms', 'battle city'],
    shop: [
      ['Reserve crew', LIFE, 'lives', 1, 25_000], ['Newsreel crew', SCORE, 'score', 1.2, 40_000],
      ['{a} shells', 'Every shell does 20% more damage.', 'damage', 1.2, 450_000], ['Extra plating', 'Start each run with 30 more health.', 'health', 30, 300_000], ['{a} camouflage', 'A new look for your vehicle.', 'skin', 1, 750_000],
    ],
    ranks: ['Gunner', 'Commander', 'General'],
  },
  fighter: {
    near: ['slasher', 'party'],
    does: [
      ['sumo wrestl(?:ers?|ing)', '(?:2d |3d |arena |platform )?fight(?:ing|er) (?:games?|tournaments?|sim(?:ulator)?s?)', 'platform fighters?', 'one on one', '1 ?(?:v|vs|on) ?1', 'martial arts?', 'kung ?fu', 'karate', 'judo', 'taekwondo', 'muay thai', 'capoeira', 'ji?u jitsu', 'mma', 'sumo', '(?:kick ?)?boxing(?: (?:games?|match(?:es)?))?', '(?:arm )?wrestling(?: match(?:es)?)?', '(?:anime|arena|stick(?:man)?) fight(?:s|ers?|ing)?', 'mortal combat', 'cock ?fights?', '(?:street|cage|prize|fist|slap|bar|bare knuckle|pillow) ?(?:fights?|fighters?|fighting)', 'fight ?clubs?', 'cage match(?:es)?'],
      ['knock(?:s|ing)? (?:him|her|them|you|\\w+) out', 'title fights?', 'wrestl(?:e|es|ers?)', 'boxers?', 'jabs?', '(?:bare )?fists?', 'spar(?:s|ring)', 'beat(?:s|ing)? (?:each other|\\w+) (?:up|down)', '(?:until|till) one (?:drops|falls|gives up|is out|taps out)', 'punch(?:es|ing)?', 'uppercuts?', 'punch(?:es)? and kick(?:s|ing)?', '(?:round ?house|high) ?kicks?', 'slap(?:s|ped|ping)? (?:each other|\\w+)?', 'head ?butts?', '(?:body|choke) ?slams?', 'ko', 'tko', 'dojos?'],
      ['(?:special|super|finishing|signature|ultimate) (?:moves?|attacks?)', 'finishers?', 'fatalit(?:y|ies)', '(?:button|input) combos?', 'health bars? (?:at|on) (?:the )?top', 'meter special'],
      ['(?:best of|win|first to(?: win)?|out of) (?:two|three|2|3)(?: rounds?)?', 'next opponents?', '(?:\\w+ )?opponents? (?:one )?after (?:the other|another)', 'round (?:one|two|1|2|3)', 'climb the ladder of fighters'],
      ['(?:in|into|around|enters?) (?:the|a) (?:\\w+ )?(?:ring|cage|octagon)', '(?:out of|outside|off) the ring', 'ring ?outs?', '(?:boxing|wrestling) rings?'],
      ['seen from the side', '(?:two|2) (?:\\w+ )?(?:guys|fighters|men|dudes|players|cats|frogs|animals|people|wizards|robots|grannies|chefs) (?:fight|fighting|face|duel|battle|punch|slap|beat)(?:ing)?(?: \\w+)?', '(?:fight|fighting|punch|kick|beat)(?:s|ing)? each other'],
    ],
    abroad: ['juego de (?:peleas?|lucha)', 'peleas?', 'jeu de combat', 'kampfspiel', 'boxeo', 'boxe', 'boxen', 'lucha(?:dor|dores| libre)?', 'jogo de lutas?', 'файтинг', 'бокс'],
    about: [[2, '(?:one|1|the) ring', 'in the ring', '(?:two|2) (?:dudes|guys|men|fighters|people)'], [2, 'blocks? (?:and )?(?:grab|punch|kick|hit)', 'hit (?:and )?block', 'round timer', 'grab(?:s|bing)?(?: and)? throw'], [2, 'knock ?outs?'], [1, 'monks?', 'cage', 'counter', 'fight the \\w+'], [1, 'stamina', 'arenas?', 'gloves', 'trash talk', 'ultimates?', 'block(?:s|ing)?', 'one after another'], [2, 'heavy ?weights?', '(?:title|championship) belts?', 'challengers?'], [2, 'fighters?'], [1, 'duels?'], [1, 'vs', 'versus'], [1, 'fights?', 'fighting'], [1, 'combos?'], [1, 'champions?', 'rivals?'], [1, 'opponents?'], [1, 'side view', 'from the side'], [1, 'kick(?:s|ing)?'], [1, 'health bars?']],
    famous: [['plain', 'blazblue', 'skullgirls', 'rivals of aether', 'absolver', 'def jam(?: vendetta)?', 'celebrity death ?match', 'guilty gear(?: strive)?', 'naruto (?:storm|ninja storm)', 'fatal fury', 'samurai shodown', 'darkstalkers', 'street fighter', 'tekken(?: \\d)?', '(?:super )?smash bros?', 'ssbu', 'soul ?calibur', 'virtua fighter', 'guilty gear', '(?:mike )?tyson(?: ?s)?(?: punch out)?', 'punch out', 'muhammad ali', 'rocky balboa', 'mcgregor', 'khabib', 'bruce lee', 'jackie chan', 'karate kid', 'cobra kai', 'dragon ?ball(?: (?:z|fighterz))?', 'dbz', 'jujutsu kaisen', 'jojo s bizarre adventure', 'wwe', 'ufc', 'john cena', 'wrestle ?mania', 'king of fighters', 'killer instinct', 'brawlhalla', 'multiversus', 'marvel vs capcom', 'injustice 2', 'chun li', 'nidhogg'], ['fire', 'mortal kombat', 'scorpion and sub zero']],
    titles: ['undisputed', 'dead or alive', 'fight night', 'rocky', 'sifu', 'injustice', 'creed', 'smash', 'baki'],
    shop: [
      ['Smelling salts', TRY, 'lives', 1, 25_000], ['Roaring crowd', SCORE, 'score', 1.2, 40_000],
      ['{a} gloves', 'Your strikes do 15% more damage.', 'damage', 1.15, 400_000], ['Iron stomach', 'Start each run with 20 more health.', 'health', 20, 300_000], ['{a} robe', 'A new look for your fighter.', 'skin', 1, 750_000],
    ],
    ranks: ['Contender', 'Black belt', 'Grand master'],
  },
  dungeon: {
    near: ['slasher', 'survivors', 'tactics'],
    has: ['slasher', 'survivors'],
    does: [
      ['dungeon ?crawlers?', 'dungeon (?:crawl(?:s|ers?|ing)?|runs?|explorers?|games?)', '(?:rogue ?(?:likes?|lites?)) dungeons?', '(?:explor|crawl|delv|raid)(?:es?|s|ing)? (?:(?:into|through|in|a|an|the|deep|dark|old|ancient|cursed|endless) )*(?:dungeons?|catacombs?|crypts?|tombs?)', '(?:action |isometric |loot |fantasy )?rpgs? (?:games?|adventures?)', '(?:action|loot|isometric|fantasy) rpgs?', 'arpgs?', 'mmo ?rpgs?', 'dungeons? with (?:loot|bosses|traps|rooms)'],
      ['rpgs? with \\w+', '(?:wizard|mage|warlock|sorcerer) (?:battles?|academy|school|adventure|game)', 'learn(?:s|ing)? (?:new )?spells?', 'mana potions?', 'skill trees?', 'loot(?:s|ing)? (?:\\w+ )?(?:tombs?|dungeons?|chests?|caves?)', 'treasure chests?', 'potions?', '(?:find|better|collect|get|upgrade|legendary|rare|epic|new) (?:better |new |a |your |my )?(?:gear|armou?r|swords?|loot|items?)', '(?:better|new) weapons? (?:and|from) (?:armou?r|chests?)', 'health potions?'],
      ['boss(?:es)? (?:at|on|every) (?:the )?(?:\\w+ )?(?:floors?|bottom|end of (?:each|every|the) (?:floor|dungeon))', '(?:on|through) every floor', '(?:goblin|troll|spider|dark|deep) caves?', 'clear(?:s|ing)? (?:the |all |every |each |out )*(?:\\w+ )?rooms?', 'room (?:by|after|to) room', '(?:every|each|next) (?:room|floor)(?: \\w+)?', 'floors? (?:by|after) floors?', '(?:go|goes|going|climb|dive|descend|further|deeper)(?:s|ing)? (?:down|deeper)(?: \\w+)? (?:floors?|into|in)', 'deeper and deeper', '(?:hidden|secret) (?:\\w+ )?(?:doors?|rooms?|walls?|passages?)', '(?:spike|floor|poison) traps?', 'procedural (?:floors?|dungeons?|rooms?)'],
      ['(?:small|boss|dungeon) keys?', 'locked doors and (?:\\w+ )?keys?', 'hook ?shots?'],
      ['(?:pick|choose|select)(?:s|ing)? (?:a |your |one |between )?(?:\\w+ )?(?:heroes|hero|character)', 'party of (?:\\w+ )?(?:heroes|adventurers)', '(?:heroes|adventurers) with (?:gear|classes|stats)', `${CLASS}(?: \\w+){0,2} ${CLASS}`, `(?:pick|choose|play|select)(?:ing)? (?:a |your |as a |between |as )?(?:\\w+ )?(?:class(?:es)?|${CLASS})`, '(?:three|3|four|4|different|character) classes'],
      ['isometric (?:rooms?|dungeons?|adventures?|loot|view)', '(?:from|seen from) above at an angle', '(?:angled|diagonal) (?:view|camera|top down)'],
      ['labyrinths?', 'enchant\\w*', '(?:magic|wizard) (?:staffs?|wands?)', 'throws? fire ?balls?'],
    ],
    abroad: ['mazmorras?', 'calabozos?', 'donjons?', 'masmorras?', 'verlies', 'kerker', 'подземел[^ ]*', 'рпг', 'jeu de role', 'juego de rol', 'rollenspiel'],
    about: [
      [1, 'locked doors?', 'torches', 'floor \\d+'], [1, 'bags?', 'down', 'get out alive'], [1, 'pyramids?', 'mumm(?:y|ies)', 'guilds?', 'ancient', 'temples?', 'curses?'], [1, 'heroes', 'hero', 'staircases?', 'stairs', 'taverns?', 'relics?', 'amulets?', 'bows?'], [2, 'raid(?:s|ing)?', 'fire ?balls?', 'perma ?death', 'adventurers?'], [2, 'dungeons?', 'catacombs?', 'crypts?', 'tombs?'], [2, 'rpgs?', 'role ?playing', 'mmos?'], [2, 'loot(?:s|ing)?'], [2, 'wizards?', 'witch(?:es)?', 'mages?', 'sorcerers?', 'warlocks?', 'necromancers?', 'paladins?', 'clerics?', 'spells?'], [1, 'dragons?'],
      [1, 'quests?'], [1, 'goblins?', 'orcs?', 'skeletons?', 'lich', 'slimes?'], [1, 'treasures?', 'caves?', 'gear', 'traps?', 'chests?'], [1, 'rooms?', 'floors?', 'mazes?'], [1, 'level(?:s|ing|ed)? up'], [1, 'fantasy', 'elf', 'elves', 'dwar(?:f|ves)'], [1, 'archers?', 'rogues?'], [1, 'merchants?', 'inventory', 'stats'], [1, 'when you die'],
    ],
    famous: [
      ['jungle', 'zelda (?:temples?|dungeons?|shrines?)'], ['fire', 'diablo', 'hades(?: 2)?', 'path of exile(?: 2)?', 'poe ?2?'], ['dark', 'elder scrolls online', 'children of morta', 'grimrock', 'legend of grimrock', 'barony', 'divinity original sin', 'pok[eé]mon mystery dungeon', 'torchlight(?: \\d)?', 'nox', 'warframe', 'darkest dungeon', 'torchlight', '(?:the )?binding of isaac', 'baldur\\W?s gate(?: 3)?', 'bg3', 'dungeon keeper', 'dead cells', 'cult of the lamb', 'last epoch', 'grim dawn', 'dark and darker', 'rogue legacy'],
      ['plain', 'dungeons (?:and|&|n) dragons', 'dnd', 'd and d', 'world of warcraft', 'wow classic', 'final fantasy(?: (?:\\d+|[ivx]+))?', 'dragon quest', '(?:old school )?runescape', 'osrs', 'lost ark', 'maple ?story', 'minecraft dungeons', 'ever ?quest', 'guild wars', 'lineage 2', 'undertale', 'deltarune', 'titan quest', 'harry potter', 'hogwarts(?: legacy)?', 'gandalf'],
    ],
    titles: ['wow', 'tibia', 'gauntlet', 'moonlighter', 'divinity', 'isaac', 'nethack'],
    shop: [
      ['Spare candle', LIFE, 'lives', 1, 25_000], ['Bard in the party', SCORE, 'score', 1.2, 40_000],
      ['{a} runes', 'Your attacks do 25% more damage.', 'damage', 1.25, 450_000], ['Old chainmail', 'Start each run with 30 more health.', 'health', 30, 300_000], ['{a} hood', 'A new look for your hero.', 'skin', 1, 750_000],
    ],
    ranks: ['Delver', 'Rune keeper', 'Dungeon lord'],
  },
  horror: {
    near: ['fps', 'dungeon'],
    does: [
      ['(?:survival |psychological |first person )?horror(?: (?:games?|house))?', 'scar(?:y|iest|ier)(?: (?!haunted|ghosts?)\\w+)?', 'creepy', 'jump ?scares?', 'backrooms', 'ghost ?hunt(?:s|ers?|ing)', 'haunted house games?', 'stealth(?: games?)?', 'hide and seek'],
      ['nightmares?', 'asylums?', 'psych wards?', 'hunt(?:s|ing)? ghosts?', 'scar(?:e|es|ed|ing) (?:the )?(?:\\w+ )?(?:shit out of \\w+|hell out of \\w+|\\w+)', 'scream(?:s|ing)?', 'terrif(?:y|ying|ied)', 'paranormal', 'exorcis(?:t|ts|m)', '(?:shit|poop|pee|wet|piss)(?:s|ing)? (?:your|their|my) pants'],
      ['sneak(?:s|ing)? (?:past|by|around|out|through)', 'hid(?:e|es|ing) from(?: \\w+)?', 'hid(?:e|es|ing) (?:in|under|behind|inside) (?:\\w+ ){0,2}(?:closets?|lockers?|beds?|wardrobes?|cupboards?|tables?)', '(?:must|do|can|may|should) not (?:be seen|see you|be heard|hear you|make (?:a |any )?(?:sound|noise))', '(?:don t|dont|never) (?:look at (?:him|her|it|them)|make a sound|let (?:it|him|her|them) (?:see|catch|hear) you)', 'hid(?:e|es|ing) behind (?:\\w+ )?(?:statues?|pillars?|columns?|curtains?|furniture|shelves)', 'guards? (?:\\w+ )?(?:walk|patrol|look|search)(?:s|ing)?(?: \\w+)? with (?:\\w+ )?(?:lamps?|lanterns?|torch(?:es)?|flash ?lights?|dogs?)', 'patrolling guards?', 'without being (?:seen|caught|spotted|heard)', 'without (?:getting caught|making (?:a |any )?(?:noise|sound))', 'escape rooms?', '(?:stay|be|keep) (?:very )?(?:quiet|silent|hidden)', 'hears? (?:you|me|your \\w+|every \\w+)', 'if (?:it|he|she|they) catch(?:es)? you'],
      ['(?:only )?moves? (?:only )?when(?:ever)? (?:you|nobody|no one) (?:blinks?|don t look|look away|looks? away|turns?|are not looking|is looking)', '(?:when|whenever|if|every time) you (?:blink|look away|turn around)', '(?:watch|check)(?:s|ing)? the (?:security )?cameras?', '(?:power|electricity|lights?) (?:is |are )?(?:goes|go|fails?|failing|goes out|cuts out|cut)', 'flash ?lights?', '(?:weak|dying|only a|small|dim) (?:torch|light|lamp|candle|lantern)', 'find (?:the |a |three |all |\\d )?(?:\\w+ )?(?:keys?|fuses?)', 'keys and fuses', 'lights? (?:go|goes|going|went|are|turn|keep)s? (?:out|off|flickering)', 'pitch (?:black|dark)', '(?:collect|find)(?:s|ing)? (?:the |all |\\d |eight )*pages'],
      ['(?:locked|trapped|stuck) (?:in|inside) (?:a |an |the |my )?(?:\\w+ )?(?:house|hospital|school|mansion|asylum|basement|prison|hotel|room|lab|mall|museum|cabin|elevator|coffin)', '(?:chases|chasing|haunts|hunts) (?:you|me) through', '(?:knock|knocks|knocking|scratching) (?:on|at) the (?:door|window|wall)', '(?:calls?|voice|noise|footsteps) (?:comes?|coming|is coming|are coming) from (?:inside|upstairs|the \\w+)', 'survive (?:until|till|to) (?:morning|dawn|sunrise|six|\\d ?am)', 'hunts? by \\w+', '(?:someone|something|somebody|it|he|she|monster|creature|thing|killer) (?:is |s )?(?:always |slowly )?(?:looking for|hunting|hunts|stalking|stalks|following|follows|behind|watching|after) (?:you|me|us|him|her)', 'looking for (?:you|me|us)', 'something (?:is |that is )?(?:\\w+ )?(?:walking|moving|breathing|crawling|living|wrong|lurking|there|down there|in the (?:dark|walls|house|basement|attic|woods|vents))', '(?:hunt|stalk)(?:s|ing|ed)? (?:you|me|by \\w+)', 'find (?:a |the |your |my )?way out', 'escape (?:the |a |an |from the |from a |from an )(?:\\w+ )?(?:house|hospital|school|mansion|asylum|killer|basement|prison|monster|hotel|lab|facility|cabin)', '(?:strange|weird) (?:noises?|sounds?)', 'get out before'],
    ],
    abroad: ['juego de (?:terror|miedo)', 'terror', 'miedo', 'horreur', 'gruselig(?:e|es|er)?', 'gruselspiel', 'fantasmas?', 'fantomes?', 'paura', 'casa embrujada', 'хоррор', 'ужаст?\\w*', 'страшн[^ ]+', 'korku oyunu'],
    about: [[2, 'heart attacks?', '(?:shit|piss|wet) (?:my|your|their) pants', 'can t sleep', 'blood ?curdling'], [2, '(?:get|gets|getting) caught', 'baby ?sit(?:s|ting|ters?)?', '(?:is|are) in the house'], [2, '(?:don t|never|not) get caught'], [2, 'under (?:the|my|your) bed', '(?:don t|do not|never) (?:open|look|turn|answer|make a sound)', 'someone (?:knocks|is there|is watching)', '(?:some)?thing (?:in|under|behind) (?:the|my|your)'], [1, 'fog(?:gy)?', 'fear', 'panic', 'vents?', 'survive the night', 'hiding'], [2, 'manne ?quins?', 'sanity', 'afraid', 'urban legends?', 'serial killers?', 'spook(?:s|ed)?'], [1, 'lanterns?', 'whispers?', 'trapped', 'forest', 'heart ?beats?', 'blink'], [2, 'foot ?steps', 'demonic', 'ouija', 'cults?', 'rituals?', 'wendigos?', 'skin ?walkers?', 'babysitters?', 'dark (?:forest|woods|house|corridors?|hallways?)', 'alone in (?:a|an|the)'], [2, 'sneak(?:s|ing|y)?', 'sp(?:y|ies)', 'burglars?', '(?:steal|take)(?:s|ing)? (?:the |a )?(?:\\w+ )?(?:paintings?|diamonds?|jewels)'], [1, 'thief', 'thieves', '(?:goes|go|get|gets) (?:out|away|past) (?:quiet|quietly|silently|unseen)'], [2, 'ghosts?', 'haunt(?:ed|s|ing)?(?: (?:house|mansion|hospital|school|hotel|ship|castle|village|doll))?', 'spooky', 'poltergeists?', 'seances?', 'cursed', 'possessed'], [2, 'escap(?:e|es|ed|ing)'], [1, 'dark(?:ness)?', 'night shift', 'midnight'], [1, 'monsters?', 'creatures?'], [1, 'dolls?', 'clowns?'], [1, 'mansions?', 'woods', 'corridors?', 'hall ?ways?', 'basements?', 'attics?', 'hospitals?', 'morgue', 'cellars?'], [2, '(?:abandoned|empty) (?:hospital|school|house|mall|hotel|office|factory|asylum|building|ship|station|park|village|mansion|subway|church)'], [1, 'abandoned'], [1, 'quiet', 'silen(?:t|ce)', 'alone'], [1, 'torch(?:es)?', 'candles', 'batter(?:y|ies)'], [2, '(?:night|security) guards?'], [1, 'killers?', 'psycho', 'murderers?']],
    famous: [
      ['dark', 'evil nun', 'signalis', 'baldi\\W?s?(?: basics)?', 'bendy', 'forewarned', 'buckshot roulette', 'silent hill(?: \\d)?', 'white day', 'stranger things', 'ghostbusters', 'murder mystery 2', 'flee the facility', 'conjuring', 'the exorcist', 'resident evil(?: \\d)?', 'silent hill', '(?:the )?last of us', 'phasmophobia', 'five nights(?: at (?:\\w+|freddy ?\\W?s))?', 'fnaf', 'freddy fazbear', 'slender ?m[ae]n', 'poppy playtime', 'huggy wuggy', 'lethal company', 'dead by daylight', 'dbd', 'alien isolation', 'blair witch', 'dead space', 'alan wake', 'hello neighbou?r', 'little nightmares', 'bendy and the ink machine', 'siren head', 'scp', 'the conjuring', 'annabelle', 'chucky', 'pennywise', 'friday the 13th', 'freddy krueger', 'jason voorhees', 'project zero', 'fatal frame', 'layers of fear'],
    ],
    titles: ['devour', 'baldi', 'the nun', 'the evil within', 'ice scream \\d', 'the mimic', 'clock tower', 'repo', 'mimesis', 'pressure', 'until dawn', 'content warning', 'granny', 'slender', 'doors', 'outlast', 'amnesia', 'saw', 'dishonored', 'piggy', 'the ring', 'scream', 'pt', 'visage'],
    shop: [
      ['Night light', TRY, 'lives', 1, 25_000], ['Witness report', SCORE, 'score', 1.2, 40_000],
      ['Soft soles', 'Move 8% faster.', 'speed', 1.08, 350_000], ['Steady nerves', 'Start each run with 25 more health.', 'health', 25, 300_000], ['{a} flashlight', 'A new look for your light.', 'skin', 1, 750_000],
    ],
    ranks: ['Night guard', 'Ghost hunter', 'Keeper of the keys'],
  },
  dash: {
    near: ['runner', 'party', 'racer'],
    has: ['runner'],
    does: [
      ['(?:endless|infinite) (?:\\w+ )?(?:slopes?|hills?|tunnels?|stairs|descent)', '(?:endless|infinite|auto|lane) ?runners?', '(?:auto|endless|infinite) ?runs?', 'runners?', 'runner games?', '(?:endless|infinite|never ending|non ?stop) (?:running|runs?|slope|slide|road|jumper|driving|flying|skiing)'],
      ['(?:run|runs|running|slides?|sliding|rolls?|goes|sprints?) (?:\\w+ ){0,4}forever', 'run(?:s|ning)? (?:forward )?(?:forever|endlessly|non ?stop|and never stops?)', '(?:never|not|can t|cannot|won t|doesn t|without) (?:ever )?(?:stops?|stopping) (?:running|moving)(?: forward)?', '(?:keeps?|always) (?:on )?running', 'keeps? (?:on )?(?:turning|jumping|swiping) (?:and|or) (?:turning|jumping|sliding|running)', '(?:mountain|hill|slope|road|tunnel|street|path|track|he|she|it) (?:that |which )?never (?:stops?|ends?)(?! \\w+ing)', '(?:goes|go|going|runs?|running) on forever', 'runs? (?:forward )?(?:automatically|by itself|on its own|on his own)', 'no finish line'],
      ['how (?:far|long) (?:can |do |will |does )?(?:the |my |your )?(?:\\w+)?(?: can)? ?(?:run|go|get|make it|come|slide|fly|roll|fall)(?: before)?(?: \\w+)?', '(?:score|points) (?:is |are |equals? |by |for )?(?:the |your )?distance', '(?:distance|met(?:er|re)s) (?:is|are) (?:the |your )?(?:score|points)'],
      ['avoid(?:s|ing)? (?:the |all |\\w+ )?(?:rocks|trees|obstacles|barriers|cars|trains|spikes|walls|cact(?:us|i)|traffic|stuff)', '(?:dodg(?:e|es|ing)|duck(?:s|ing)?) (?:the |\\w+ )?(?:cars|trains|traffic|barriers|obstacles|cact(?:us|i)|trees|rocks|branches|logs)', '(?:jump|slide|duck|roll|run) (?:and |or )?(?:slide|jump|duck|roll)', 'jet ?packs?', 'swip(?:e|es|ing) (?:left|right|up|down)(?: (?:and |or )?(?:left|right|up|down))*', 'tap to (?:jump|flap|fly)', '(?:duck|slide|slides|roll)(?:s|ing)? under(?: \\w+)?', 'jump(?:s|ing)? over (?:\\w+ ){0,2}(?:obstacles?|barriers?|cars|trains?|fences?|traps?|gaps?|logs?|hurdles?|pipes?|cact(?:us|i))'],
      ['(?:avoid|dodge)(?:s|ing)? \\w+ on the (?:way|road|tracks?)', '(?:three|3|two|2|five|5) lanes', '(?:chang(?:e|es|ing)|switch(?:es|ing)?|swap(?:s|ping)?|dodg(?:e|es|ing)|between) (?:\\w+ )?lanes?', 'left (?:and|or) right to dodge'],
      ['(?:run|runs|running|sprints?|sprinting|flees?|fleeing|escapes?|escaping) (?:\\w+ ){0,4}(?:over|across|along|on) (?:\\w+ ){0,2}(?:roofs?|roof ?tops?|train tracks?|trains?|rails|wagons)', '(?:never|don t|doesn t|can t|must not) (?:ever )?stops?(?= (?:,|$))'],
      ['(?:gets?|getting|goes|going|always|run|runs|and|becomes?) (?:faster and faster|quicker and quicker|faster|quicker)', 'faster and faster', 'speed(?:s|ing)? (?:up|keeps rising|increases)', 'speeds? up (?:over time|every \\w+)'],
    ],
    abroad: [
      'corr(?:e|er|es|iendo|edor|endo) (?:\\w+ ){0,3}(?:sin (?:parar|fin|descanso)|infinit[oa]|sem (?:parar|fim))', '(?:juego de )?carreras? (?:infinitas?|sin fin)', '(?:jogo de )?corrida (?:infinita|sem fim)', 'corre(?:r)? lo mas lejos(?: \\w+){0,2}', '(?:tres|3) (?:carriles|faixas)', 'esquiv(?:a|ar|as|ando) (?:los |las )?(?:trenes|obstaculos|vagones)', 'desvi(?:a|ar|e|ando) (?:dos|das|de) (?:trens|obstaculos|comboios)',
      '(?:jeux? de )?cours(?:e|es) (?:infini(?:es?|te)|sans (?:fin|arret))', 'cour(?:ir|t|s|eur) (?:\\w+ ){0,4}(?:sans (?:fin|arret|s arreter)|(?:ne )?s arrete jamais)', '(?:trois|3) (?:voies|couloirs)', '(?:esquiver?|evite[rz]?) (?:les |des )?(?:trains|obstacles)',
      'endlos(?:es|er|e|en)? (?:laufen|rennen|laufer|lauf|rutschen)', 'endlos ?(?:laufer|spiel|lauf)', '(?:drei|3) (?:spuren|bahnen)', '(?:zugen|hindernissen) (?:aus|ausweichen)', '(?:renn|lauf)(?:t|en|st)? (?:\\w+ ){0,3}(?:immer weiter|ohne (?:pause|ende))',
      'cors(?:a|e) (?:infinit[ae]|senza (?:fine|sosta))', 'corr(?:e|i|ere) (?:\\w+ ){0,3}(?:all infinito|senza (?:fine|sosta|fermarsi))', '(?:tre|3) corsie', '(?:schiv|evit)(?:a|are|ando) (?:i |gli )?(?:treni|ostacoli)',
      'раннер[^ ]*', 'бесконечн[^ ]+ (?:бег[^ ]*|раннер[^ ]*)', 'беж[^ ]+ (?:[^ ]+ ){0,5}по (?:рельсам|крышам)', 'бег[^ ]* (?:[^ ]+ ){0,2}(?:без остановки|по (?:рельсам|крышам))', '(?:уворачива|уклоня)[^ ]+ от (?:поезд|препятстви)[^ ]*',
      'sonsuz kos[^ ]*', '(?:tren|engel)lerden kac[^ ]*', 'niekonczac[^ ]+ (?:sie )?bieg[^ ]*', 'bieg[^ ]* po dachach', 'omija[^ ]* (?:przeszkod|pociag)[^ ]*',
      'lari (?:tanpa (?:henti|akhir)|terus)(?: menerus)?', 'hindari (?:kereta|rintangan)', 'chay (?:khong ngung|khong nghi|vo tan)', 'ne (?:tau hoa|chuong ngai vat)', 'الجري (?:بلا نهاية|بدون توقف|اللانهائي)',
      '[^ ]*(?:跑酷|酷跑|无尽奔跑|無盡奔跑)[^ ]*', '[^ ]*(?:エンドレスラン|走り続け|無限に走)[^ ]*', '끝없이 (?:달리|뛰)[^ ]*', '(?:러너|러닝) (?:게임|액션)', '[^ ]*무한 ?질주[^ ]*',
    ],
    about: [[1, 'tejados', 'azoteas', 'telhados', 'toits', 'dacher', 'tetti', 'крыш[^ ]*', 'dachach', 'trenes', 'trens', 'treni', 'zuge', 'поезд[^ ]*'], [2, 'avalanches?', '(?:1|one) hit (?:and )?(?:dead|you re dead|game over)'], [2, 'dino(?:saur)? (?:run|runner|game)'], [2, 'swip(?:e|es|ing)', 'train tracks?'], [2, 'run(?:s|ning)? (?:away )?from (?:a |an |the |my )?\\w+', '(?:run|runs|running|sprints?|sprinting) (?:through|across|along) (?:a |the |\\w+ )?\\w+', 'don t stop'], [1, '(?:behind|chasing|after) (?:you|me|him|her)', 'personal best', 'last longer', 'sprint(?:s|ing)?', 'mobile game'], [2, 'endless', 'infinite', 'never ends?'], [1, 'forever'], [1, 'runs?', 'running'], [1, 'dodg(?:e|es|ing)', 'obstacles?', 'dash(?:es|ing)?', 'duck(?:s|ing)?'], [1, 'roof ?tops?', 'trains?', 'subways?'], [1, 'chas(?:e|es|ed|ing)', 'flee(?:s|ing)?'], [1, 'lanes?'], [1, 'one more try', 'high ?scores?', 'distance'], [1, 'trip(?:s|ping)?']],
    famous: [['sweet', 'blades of brim', 'sonic forces', 'ski safari', 'tiny wings', 'bit trip runner', 'color switch', 'snowboard kids', 'alto\\W?s (?:adventure|odyssey)', '(?:google|chrome) dino(?:saur)?(?: (?:game|run|runner))?', 'crossy road', 'frogger', 'subway surf(?:ers?)?', 'jetpack joyride', 'minion rush', 'sonic dash', 'cookie run', 'talking tom gold run', 'robot unicorn attack', 'helix jump'], ['jungle', 'temple run(?: \\d)?', 'alto s (?:adventure|odyssey)'], ['neon', 'geometry dash', 'canabalt', 'tomb of the mask', 'slope io']],
    titles: ['stack', 'zigzag', 'run 3', 'slope', 'vector', 'tunnel rush'],
    shop: [
      ['Second chance', LIFE, 'lives', 1, 25_000], ['Golden hour', SCORE, 'score', 1.2, 40_000],
      ['{a} sneakers', 'Run 8% faster.', 'speed', 1.08, 350_000], ['Fresh batteries', 'Power-ups work 20% better.', 'damage', 1.2, 300_000], ['{a} jacket', 'A new look for your runner.', 'skin', 1, 750_000],
    ],
    ranks: ['Commuter', 'Rooftop regular', 'Night express'],
  },
  towers: {
    near: ['survivors', 'tactics', 'blocks', 'fps'],
    has: ['tactics', 'survivors', 'fps'],
    does: [
      ['(?:tower|turret|lane|base|castle|wave) ?defen[cs]es?', 'defen[cs]e games?', 'td(?: games?)?', 'waves of enemies strategy', 'upgrade?able towers?'],
      ['(?:protect|defend|guard|save)(?:s|ing)? (?!(?:\\w+ ){1,4}with (?:\\w+ )?(?:guns?|rifles?|pistols?|shotguns?|swords?) )(?:\\w+ ){1,5}(?:from|against) (?:the |many |endless |big )?(?:waves?|hordes?|invaders?|raiders?|attackers?|thieves|enemies)(?: of(?: \\w+)?)?', '(?:plants?|flowers?|trees?|mushrooms?|statues?|towers?|turrets?|cannons?|traps?|units?|archers?|buildings?|things?|ones|monkeys?|defen[cs]es) that (?:shoots?|spits?|throws?|fires?|attacks?)(?: (?:at )?(?:them|enemies|\\w+))?', '(?:build|place|put|set|lay)(?:s|ing)? (?:\\w+ ){0,2}(?:(?:mouse ?|booby ?)?traps?|barricades?|mages|snipers|units|walls|guards?|shooters?)(?: \\w+){0,2}', '(?:place|put)(?:s|ing)? (?:\\w+ ){1,2}(?:on|along|next to) (?:the |a )?\\w+', 'towers? (?:shoots?|attacks?|fires?)', '(?:build|place|upgrade|put|set up|drop|plant|buy)(?:s|ing)? (?:up |down )?(?:\\w+ ){0,2}(?:towers?|turrets?|cannons?|defen[cs]es|archers|catapults?)(?: \\w+)?', '(?:guns?|cannons?|shooters?|archers?|traps?|towers?|turrets?|\\w+) (?:next to|along|beside|by|around|near) (?:the |a )?(?:road|path|track|route|lane)', '(?:next to|along|beside|on the side of|near) (?:(?:the|a|their|my|your) )?(?:road|path|route|lane)'],
      ['(?:don t|do not|never) let (?:them|any|the \\w+|anyone|\\w+) (?:reach|get|pass|through|past|in|cross|enter)(?: \\w+){0,2}', 'hold (?:the|my) (?:gate|castle|fort|wall|bridge)', '(?:walk|march|come|head|run|crawl|try to get|trying to get)(?:s|ing)? (?:to|towards?|into|at|for) (?:my|your|our|the) (?:house|base|castle|bank|village|cake|picnic|vault|gate|cheese|treasure|front door)', '(?:try|tries|trying|want|wants) to (?:steal|eat|reach|destroy|get|break) (?:into )?(?:my|your|our|the) \\w+', 'defend(?:s|ing)? (?:(?:the|your|my|our|a|an|his|her|their) )?(?:\\w+ )?(?:base|gates?|castles?|core|crystal|vault|treasury|treasure|kingdom|bank|nest|cake|picnic|garden|hive)', 'base defen[cs]e', 'protect(?:s|ing)? (?:(?:the|your|my|our|a|an|his|her|their) )?(?:\\w+ )?(?:base|gates?|castles?|core|crystal|vault|treasury|village|kingdom|bank|nest|cake|hive)', 'stop(?:s|ping)? (?:them|the \\w+|\\w+) (?:before|from (?:reaching|getting|entering|crossing))(?: they)?(?: \\w+)?', 'before (?:they|it|the \\w+|any|anyone) (?:reach(?:es)?|gets?|make it|arrives?|enters?)(?: \\w+){0,2}', '(?:so|that) (?:none|nobody|no one|nothing) (?:gets?|comes?) (?:in|through|past|inside)', '(?:get|slip|let) (?:them |any )?(?:past|through) (?:my|your|the) (?:towers?|gates?|defen[cs]es?|walls?)'],
      ['\\d+ waves', '(?:walk|march|follow|take)(?:s|ing)? (?:a|the|one) (?:\\w+ )?(?:path|route|road)(?: to(?: \\w+){1,2})?', '(?:walk|march|come|move|run|crawl|marching|walking)(?:s|es|ing)? (?:down|along|on|over|up) (?:a |the |one |my |your )?(?:\\w+ )?(?:road|path|lane|route)', '(?:money|gold|coins|points) (?:for|per|from) (?:each|every) (?:kill|one|enemy)', '(?:upgrade|sell) (?:or|and) (?:sell|upgrade)(?: (?:them|towers?))?', 'between (?:the )?waves'],
    ],
    abroad: [
      'defensa de (?:la )?torres?', 'torres de defensa', '(?:burg|turm|festung|mauer)s?(?:verteidigung|verteidiger)', 'verteidig(?:t|en|st|e)? (?:man )?(?:die|deine|eine|seine|unsere|meine) (?:burg|festung|mauer|stadt|dorf)', '(?:construy[eo]|construir|coloc(?:a|o|ar)|pon|poner|pongo) (?:\\w+ ){0,2}(?:torres|torretas|canones)(?: (?:\\w+ ){1,3}(?:camino|carretera))?', 'defiend[^ ]+ (?:el|la|tu|mi) (?:castillo|puerta|muralla|aldea)',
      'defesa de torres?', '(?:construa|coloque|colocar|ponha) (?:\\w+ ){0,2}(?:torres|torretas|canhoes)(?: (?:\\w+ ){1,3}(?:estrada|caminho))?', 'proteja (?:o|a|seu|sua) (?:portao|castelo|aldeia|vila)',
      'defense de (?:la |votre |ta )?tours?', '(?:construi[st]|construisez|construire|place[rz]?|pose[rz]?) (?:\\w+ ){0,2}(?:tours|tourelles|canons)(?: le long (?:du|de la) \\w+)?', 'defend(?:s|re|ez) (?:le|la|ton|mon|votre) (?:chateau|porte|portail|village)',
      'turm ?verteidigung(?:s ?spiel)?', '(?:bau|stell|setz)(?:e|en|t|st)? (?:\\w+ ){0,2}(?:turme|geschutze|kanonen)(?: (?:am|an den|entlang der|entlang des) \\w+)?', '(?:turme|geschutze|kanonen) (?:bauen|aufstellen|am (?:weg|wegrand|strassenrand))', 'verteidig(?:e|t|en|st) (?:das|die|den|dein|deine|mein|meine) (?:tor|stadttor|burg|schloss|dorf)',
      'difesa (?:della|delle|di) torr[ei]', '(?:costrui(?:re|sci)|piazza(?:re)?|metti|mettere) (?:\\w+ ){0,2}(?:torri|torrette|cannoni)(?: lungo (?:la|il) \\w+)?', 'difend(?:i|ere) (?:il|la|lo|il tuo|la tua) (?:castello|porta|cancello|villaggio)',
      'защит[^ ]+ баш[^ ]+', 'башенн[^ ]+ (?:защит|оборон)[^ ]+', 'тауэр ?дефенс', '(?:стро|постро|став|расстав)[^ ]* (?:[^ ]+ ){0,2}(?:башни|турел[^ ]*|пушки)(?: вдоль дорог[^ ]*)?', '(?:защищ|оборон)[^ ]+ (?:замок|ворота|крепост[^ ]*|деревн[^ ]*)',
      'kule savun[^ ]*', 'kule(?:ler)? (?:dik|kur|insa)[^ ]*', 'kaleyi (?:savun|koru)[^ ]*', 'obron[^ ]* (?:wiez|zamk|bram)[^ ]*', '(?:bud|staw)[^ ]* (?:[^ ]+ )?wiez[^ ]*',
      'pertahanan menara', '(?:bangun|pasang) (?:menara|meriam)', 'thu thanh', '(?:xay|dat) (?:thap|tru)', '(?:دفاع|الدفاع) عن (?:الأبراج|الابراج|البرج|القلعة)',
      '[^ ]*(?:塔防|防御塔|守塔)[^ ]*', '[^ ]*タワー ?ディフェンス[^ ]*', '타워 ?디펜스[^ ]*',
    ],
    about: [[1, 'oleadas?', 'vagues', 'ondate', 'wellen', 'torri', 'turme', 'башни', 'башен'], [1, 'wave after wave', 'gates?', 'walls?', 'invaders?', 'siege'], [2, 'hold the line', 'mazing', 'protect(?:s|ing)?'], [2, 'turrets?'], [2, 'defen[cs]es?', 'defenders?', 'defend(?:s|ing)?'], [1, 'towers'], [1, 'waves?'], [1, 'archers?', 'cannons?', 'catapults?'], [1, 'paths?', 'march(?:es|ing)?', 'roads?'], [1, 'upgrades?']],
    famous: [['sweet', 'bloons(?: td)?(?: tower defen[cs]e)?(?: \\d)?', 'btd(?: ?\\d)?', 'plants (?:vs|versus|v) zombies', 'pvz', 'toilet tower defen[cs]e'], ['plain', 'infinitode', 'field ?runners', 'anime (?:defenders|vanguards)', 'sanctum 2', 'all star tower defen[cs]e', 'orcs must die(?: \\d)?', 'warcraft 3 td', 'age of war', 'kingdom rush', 'orcs must die', 'defen[cs]e grid', 'dungeon defenders', 'gemcraft', 'arknights', 'they are billions', 'thronefall', 'legion td', 'mindustry', 'rush royale']],
    titles: ['cursed treasure'],
    shop: [
      ['Emergency gate', LIFE, 'lives', 1, 25_000], ['Town crier', SCORE, 'score', 1.2, 40_000],
      ['{a} bolts', 'Every tower does 20% more damage.', 'damage', 1.2, 400_000], ['Thicker walls', 'The gate starts with 25 more health.', 'health', 25, 300_000], ['{a} banners', 'A new look for your towers.', 'skin', 1, 750_000],
    ],
    ranks: ['Watch captain', 'Warden', 'Lord of the valley'],
  },
  blocks: {
    near: ['farm', 'survivors', 'runner'],
    // Two sides that build around something and break that of the others, and the last one standing on blocks: this game has matches of its own.
    has: ['royale'],
    does: [
      [`last (?:\\w+ ){1,3}standing,? (?:[\\w,]+ ){0,8}${CUBES}`, `${CUBES},? (?:[\\w,]+ ){0,9}last (?:\\w+ ){1,3}standing`, `(?:pvp|duels?|1v1) (?:\\w+ ){0,4}${CUBES}`, 'build(?:ing)? (?:battles?|fights?|duels?|wars?)', `(?:protect|defend|guard|break|destroy|smash)(?:s|ing)? (?:\\w+ ){0,3}(?:beds?|cores?|hearts?|eggs?)(?= (?:\\w+ ){0,12}(?:build|dig|bridge|blocks?|walls?)\\w*)`, '(?:cores?|hearts?|beds?|eggs?),? (?:[\\w,]+ ){0,6}walls? (?:\\w+ ){0,3}(?:falls?|drops?|opens?|comes? down)(?: \\w+)?', 'blocks (?:\\w+ ){0,2}around (?:\\w+ ){0,2}(?:beds?|cores?|hearts?|eggs?)','voxels?(?: (?:worlds?|games?|sandbox))?', 'sand ?box(?:es)?(?: (?:games?|worlds?|survival))?', 'block(?:y|s)? (?:worlds?|building|games?|islands?|sandbox|survival)', 'building games?', 'open world survival', 'survival craft(?:ing)?(?: games?)?', 'crafting(?: games?)?'],
      ['dig(?:s|ging)? for (?:\\w+ )?(?:diamonds|gold|treasure|gems|ores?|iron|coal)(?: in(?: \\w+){1,2})?', '(?:survive|last|live)(?:s|ing)? (?:for )?(?:\\d+|a hundred|hundred|many) days', 'creative mode', '(?:out|made) of (?:\\w+ )?(?:cubes|blocks|legos?|bricks)', '(?:made|built|world|island|everything) (?:is |are )?(?:made |built )?(?:out )?(?:of|from) (?:\\w+ )?(?:cubes|blocks|bricks)', 'cube worlds?', '(?:place|break|dig|destroy|stack|remove)(?:s|ing)? (?:and (?:break|place|destroy|remove|dig) )?(?:\\w+ )?(?:blocks?|cubes?|bricks?)', '(?:take|pick up)(?:s|ing)? (?:every|any) (?:block|cube|brick)', 'lego (?:worlds?|game|bricks?|city)'],
      [`build(?:s|ing)? (?:up )?${THE}(?:\\w+ )?(?:houses?|shelters?|huts?|homes?|bases?|forts?|castles?|walls|lighthouses?|cabins?|camps?|rafts?|tree ?houses?|underground bases?)`, 'build(?:s|ing)? (?:whatever|anything|everything|stuff)(?: \\w+)?', 'base ?build(?:ers?|ing)', `(?:make|get|put)(?:s|ting)? ${THE}(?:base|shelter|hut|camp|fire|house|castle)(?: up)?`, '(?:cabin|house|hut|base|shelter|fort|walls) (?:that )?(?:you|i|we|he|she|they) (?:\\w+ )?(?:built|made|build)'],
      ['craft(?:s|ing|ed)?(?: \\w+)?', 'work ?bench', `make ${THE}(?:pick ?axes?|tools?)`, 'pick ?axes?'],
      ['dig(?:s|ging)? (?:\\w+ )?(?:down|deep|underground)(?: \\w+)?', 'find diamonds', 'gather(?:s|ing)?(?: \\w+){0,2} (?:wood|stones?|resources|materials|sticks|food|berries|scrap|supplies|leaves)', 'collect(?:s|ing)? (?:wood|stones?|resources|materials|sticks|scrap|supplies|leaves|metal)', `(?:chop|cut|punch)(?:s|ping|ting|ing)? (?:down )?${THE}(?:trees?|wood|logs?)`, 'wood and stones?', 'min(?:e|es|ing) (?:for )?(?:ores?|stones?|iron|coal|diamonds|gold|crystals)', 'dig(?:s|ging)?(?: (?:tunnels?|holes?|deep|down|up|for \\w+))?'],
      ['survive (?:the |a )?(?:\\w+ )?winter', '(?:before|when|until|once) (?:it (?:gets|is) |it s |the )?(?:dark|night(?: ?(?:falls?|comes))?|sunset|sun ?(?:sets|goes down))', '(?:survive|last)(?:s|ing)? (?:the |\\w+ )?(?:first |cold |long |seven |\\d )nights?', '(?:day and night|night and day|days and nights)', 'when the (?:monsters|zombies|creatures) come'],
      ['crash(?:ed)? ?land(?:s|ed|ing)?(?: on)?(?: \\w+){0,2}', 'wake up on (?:a|the|an) (?:\\w+ )?(?:beach|island|planet)', 'stranded(?: on (?:a|an) \\w+)?', 'ship ?wreck(?:ed)?', 'castaways?', 'marooned', '(?:desert|deserted|lonely) islands?', 'on a raft', 'surviv(?:e|al|ing) on (?:a|an|the) (?:\\w+ )?(?:islands?|raft|planet|wilderness)', 'survive in the (?:\\w+ )?(?:wild|wilderness|forest|woods|desert|arctic)'],
    ],
    abroad: ['bloques', 'blocos', 'klotzchen', 'bauspiel', 'майнкрафт', 'выжива[^ ]*',
      '(?:construir|hacer) (?:una |tu |su |mi )?(?:casa|cabana|refugio|base)', 'construir uma (?:casa|base|cabana)', 'construire (?:une |sa |ta )?(?:maison|cabane|base)', '(?:hauser|haus|hutten|hutte) bauen', 'costruire (?:una |la )?(?:casa|base|capanna)', '(?:строить|построить) (?:дом[^ ]*|баз[^ ]*|убежищ[^ ]*)', 'buduj dom[^ ]*', 'ev yap[^ ]*',
      '(?:mundo|juego) de (?:bloques|cubos)', '(?:juego de )?supervivencia', 'mineria', 'cavar(?: (?:minas|tuneles|hoyos))?', '(?:cortar|talar) (?:madera|lena|arboles)', 'sobreviv\\w+ (?:en|a) (?:una isla|la noche|las noches)',
      'mundo de blocos', 'sobrevivencia', 'mineracao', '(?:cortar|juntar) (?:madeira|lenha)', 'sobreviv\\w+ (?:numa|em uma|na|a) (?:ilha|noite)',
      'monde (?:en|de) (?:blocs|cubes)', 'jeu de survie', 'creuser(?: des (?:mines|tunnels|trous))?', 'couper du bois', 'survivre (?:sur une ile|(?:a )?la nuit)',
      'mondo di (?:blocchi|cubi)', 'scavare', 'sopravvivenza', 'tagli(?:a|are) (?:la )?(?:legna|alberi)',
      'welt aus (?:blocken|klotzen|wurfeln)', '(?:holz|baume) (?:hacken|fallen|sammeln)', 'uberleben (?:auf|in) (?:einer|der) (?:insel|wildnis)', 'abbauen',
      'блок(?:и|ов|ами|ах)', 'кубик[^ ]*', 'копать', 'песочниц[^ ]*', 'крафт[^ ]*',
      'blok(?:lar|lardan|larla|lu)?', 'maden(?:ci|cilik)?(?: kaz[^ ]*)?', 'hayatta kal[^ ]*', 'swiat z klockow', 'klocki', 'kopanie', 'przetrwa[^ ]*',
      'dunia balok', 'bangun rumah', 'bertahan hidup', 'sinh ton', 'xay nha', 'dao (?:mo|ham)',
      '[^ ]*(?:我的世界|方块世界|沙盒|挖矿)[^ ]*', '[^ ]*(?:マインクラフト|マイクラ|サンドボックス|家を建て)[^ ]*', '[^ ]*(?:마인크래프트|샌드박스)[^ ]*', '(?:집을|기지를) (?:짓|지어|지을)[^ ]*', '블록으로'],
    about: [[2, 'construir', 'construccion', 'construire', 'bauen', 'costrui(?:re|sci)', 'строи[^ ]*', 'построить', 'insa et[^ ]*', 'budowanie', 'budowac'], [1, 'islands?', 'lonely', 'stranded'], [2, '(?:monsters|zombies|creatures|things|mobs|they) (?:come|spawn|attack|appear)(?: \\w+)? at night', 'at night (?:the |\\w+ )?(?:zombies|monsters|creatures|mobs|things|they) (?:come|attack|spawn|appear)'], [1, 'oxygen', 'hunt(?:s|ing)?', 'hungry', 'base', 'fire', 'home'], [2, 'surviv(?:e|es|ing) (?:the |at |every )?nights?'], [2, 'camp ?fires?', 'stone age', 'cave ?m[ae]n', 'wilderness', 'builders?'], [2, 'survival', 'survival games?'], [1, 'buildings?', 'build(?:s|ers?)?'], [2, 'min(?:e|es|ing|ers?)'], [1, 'blocks?', 'cubes?', 'bricks?'], [2, 'legos?'], [1, 'underground', 'caves?', 'tunnels?'], [1, 'wood', 'stones?', 'tools?'], [1, 'hunger', 'thirst'], [1, 'nights?']],
    famous: [['jungle', 'core keeper', 'lego fortnite', 'enshrouded', 'craftopia', 'hytale', 'creativerse', 'v rising', 'don\\W?t starve(?: together)?', 'booga booga', 'garry\\W?s mod', 'gmod', 'dune awakening', '99 nights in the forest', 'once human', 'mine ?craft', 'terraria', 'valheim', 'don\\W?t starve', 'ark survival(?: evolved)?', 'sons of the forest', 'green hell', '7 days to die', 'palworld', 'bed ?wars?', 'egg ?wars?', 'sky ?wars?', 'sky ?block', 'dragon quest builders', 'conan exiles', 'cube world', 'project zomboid', 'zomboid', 'day ?z'], ['space', 'astroneer'], ['sea', 'subnautica', 'stranded deep'], ['ice', 'the long dark', 'frostpunk']],
    titles: ['vintage story', 'teardown', 'rust', 'ark', 'raft', 'grounded', 'trove', 'the forest', 'lego'],
    shop: [
      ['Spare bedroll', LIFE, 'lives', 1, 25_000], ['Explorer log', SCORE, 'score', 1.2, 40_000],
      ['{a} pickaxe', 'Dig and hit 20% harder.', 'damage', 1.2, 400_000], ['Sturdy boots', 'Move 8% faster.', 'speed', 1.08, 300_000], ['{a} overalls', 'A new look for your builder.', 'skin', 1, 750_000],
    ],
    ranks: ['Settler', 'Master builder', 'Founder'],
  },
  farm: {
    near: ['tycoon', 'blocks', 'runner'],
    does: [
      ['farm(?:s|ing)?', 'allotments?', 'farm(?:ing)? (?:games?|sim(?:ulator)?s?|life)', 'ranch(?:es|ing)?', 'garden(?:s|ing)?', 'gardening games?', 'garden sim(?:ulator)?s?', '(?:fly |ice |bass |deep sea |lake |river )?fishing(?: (?:games?|sim(?:ulator)?|trips?))?', 'bee ?keep(?:ers?|ing)', 'life of a (?:farmer|gardener|shepherd|fisherm[ae]n)'],
      ['harvest(?:s|ing|ed)?', 'crops?', 'orchards?', 'vineyards?', 'green ?houses?', 'bee ?hives?'],
      ['(?:grow|plant|water|sow|pick|harvest)(?:s|ing)? (?!(?:vs|versus|v) )(?:\\w+ ){0,3}(?:crops|seeds?|flowers?|vegetables|veggies|potatoes|pumpkins?|carrots?|trees?|tomato(?:e?s)?|weed|corn|wheat|rice|berries|strawberries|mushrooms?|plants?|fruits?|cabbages?|tulips|roses|sunflowers|cactus|cacti|herbs|tobacco|grapes|apples)', 'water(?:s|ing)? (?:it|them|the plants|every \\w+)', 'watering cans?', '(?:till|plough|plow)(?:s|ing)? (?:the )?(?:soil|land|fields?)', '(?:buy|more|new|plant|sell)(?:s|ing)? (?:more |new |some |the )?seeds'],
      ['fishing (?:rods?|village|boats?)', 'fisherm[ae]n', 'angl(?:ers?|ing)', 'catch(?:es|ing)? (?:\\w+ ){0,2}(?:fish(?:es)?|trout|salmon|bass|tuna|carp)', '(?:better|new|fishing|longer) rods?', '(?:different|rare|big|bigger|weird|legendary) (?:kinds of )?fish(?:es)?', 'reel(?:s|ing)? (?:in|it in|them in)'],
      ['(?:raise|raising|breed|breeding|feed|feeding|herd|herding|shear|shearing|milk|milking|pet|petting|look after|looking after|care for)(?:s)? (?:\\w+ ){0,2}(?:animals?|sheep|cows?|pigs?|chickens?|llamas?|goats?|horses?|alpacas?|ducks?|bunnies|rabbits)', 'take care of (?:\\w+ ){0,2}(?:animals|cows|chickens|horses|sheep|goats|garden|farm)', 'collect(?:s|ing)? eggs'],
      ['(?:talk|chat|speak|be nice|be friends|make friends|gift|gifts|help)(?:s|ing)? (?:to |with |out )?(?:the |your |my |all the |other )?(?:neighbou?rs|villagers|townsfolk|locals)', '(?:grandma|grandmother|grandpa|grandfather|granny|uncle|aunt)s? (?:s )?(?:old )?(?:land|farm|cottage|plot|field|garden)', '(?:take|bring|sell)(?:s|ing)? (?:\\w+ ){0,3}(?:to|at) (?:the |a )?(?:\\w+ )?market', '(?:village|country|island|cottage|slow|farm|cosy|cozy) life', 'co[sz]e?y (?:village|island|town|valley)', 'cottage ?core', 'four seasons'],
    ],
    abroad: ['granjas?', 'granjeros?', 'fazendas?', 'fermes?', 'bauernhof', 'fattoria', 'pesca', 'pescar', 'angelspiel', 'angeln', 'jardin(?:es)?', 'cosechar?', 'ферм[^ ]+', 'рыбалк[^ ]+', 'ciftlik'],
    about: [[1, 'wool', 'meadows?'], [2, 'country ?side', 'watch it (?:grow|get bigger)'], [1, 'no (?:timer|stress|rush|hurry|pressure|enemies|fighting|dying|combat|violence|fail state)', 'grand(?:ma|pa|mother|father)s?'], [1, 'wine', 'honey', 'bees?', 'eggs?', 'hens?', 'pumpkins?', 'wheat', 'mushrooms?', 'tomatoes'], [2, 'farmers?', 'gardeners?', 'ranchers?', 'shepherds?', 'coops?', 'county fair', 'zen', 'meditat\\w+'], [2, 'co[sz](?:e?y|ier|iest)', 'relax(?:ing|ed)?', 'wholesome'], [1, 'chill(?:ed)?', 'calm(?:ing)?', 'peaceful', 'laid back'], [1, 'animals?'], [1, 'sheep', 'cows?', 'chickens?', 'pigs?', 'llamas?', 'horses?', 'goats?', 'ducks?'], [1, 'markets?', 'fairs?', 'sell(?:s|ing)?'], [1, 'seasons?', 'rain(?:s|y)?', 'autumn', 'spring', 'summer', 'winter'], [2, 'seeds?', 'soil', 'barns?', 'tractors?', 'scarecrows?'], [1, 'fish(?:es)?', 'lakes?', 'ponds?', 'rivers?'], [1, 'villages?', 'villagers?', 'cottages?', 'neighbou?rs?'], [1, 'grow(?:s|ing)?', 'plant(?:s|ing)?', 'flowers?'], [1, 'islands?'], [1, 'decorat\\w+'], [2, 'nobody (?:dies|fights)']],
    famous: [['sweet', 'ooblets', 'fields of mistria', 'palia', 'untitled goose(?: game)?', 'slime rancher(?: \\d)?', 'neopets', 'webkinz', 'fisch', 'stardew(?: valley)?', 'harvest moon', 'animal crossing', 'hay ?day', 'farmville', 'farmtown', 'slime rancher', 'farming simulator(?: \\d+)?', 'farm sim(?: \\d+)?', 'story of seasons', 'rune factory', 'my time at (?:portia|sandrock)', 'graveyard keeper', 'dreamlight valley', 'grow a garden', 'viva pinata', 'spiritfarer', 'coral island', 'sun haven'], ['sea', 'dave the diver', 'webfishing', 'cat goes fishing', 'ridiculous fishing', 'fishing planet']],
    titles: ['spore', 'adopt me', 'dredge', 'township', 'acnh'],
    shop: [
      ['Rainy day jar', TRY, 'lives', 1, 25_000], ['Village fair', SCORE, 'score', 1.2, 40_000],
      ['{a} watering can', 'Your tools get 20% more done.', 'damage', 1.2, 350_000], ['Garden boots', 'Walk 10% faster.', 'speed', 1.1, 300_000], ['{a} straw hat', 'A new look for your farmer.', 'skin', 1, 750_000],
    ],
    ranks: ['Good neighbour', 'Green thumb', 'Valley elder'],
  },
  tycoon: {
    near: ['farm', 'blocks', 'runner'],
    does: [
      ['(?:(?!(?:with|plus|and|mixed|x|shooters?|games?) )\\w+ ){1,2}tycoon', '(?:sports|club|team|farm|zoo) manager', '(?:football|soccer|futsal|basket ?ball|hockey) manag(?:er|ement)(?! style)(?: games?| sims?)?', 'fu(?:ss|ß)ball ?manager', 'management (?:sims?|simulat\\w+|games?)', 'manag(?:e|es|ing) (?:a |an |your |my |the )(?:\\w+ ){0,2}(?:club|team|label|agency)', 'tycoons?', 'idle(?: clickers?| games?| tycoons?)?', '(?:auto ?)?clickers?(?: games?)?', 'incremental(?: games?)?', 'house flipp(?:er|ing)', '(?:business|shop|store|management|restaurant|job|supermarket|cooking|gas station) (?:sim(?:ulator)?s?|games?)`, `${${PLACE}} (?:sim(?:ulator)?s?|manager)`, `business empires?'],
      ['\\w+ manager', 'manag(?:e|es|ing|er|ement)', '(?:crypto|bitcoin|coin|btc|eth) ?min(?:ing|ers?)(?: \\w+)?', 'mining (?:farms?|rigs?|business|empire|company)', 'tap to earn'],
      ['(?:shop|store|restaurant|\\w+) owner', '(?:my|your|a) (?:own )?(?:\\w+ )?(?:business|shop|restaurant|\\w+ empire)', 'market stalls?', 'buy(?:ing)? and sell(?:ing)?', 'sell(?:s|ing)? (?:it|them) (?:for|at) (?:a |more )?(?:profit|money|cash|higher)', `(?:run(?:s|ning)?|(?:own|open|start|build|manage|upgrade|expand)(?:s|ing)?) (?:up )?${THE}(?:own )?(?:\\w+ )?${PLACE}`, `(?:be|become|am|is|i m|you re|play) (?:a |an |the )?(?:boss|owner|manager|ceo|king) of (?:a |an |the |my |your |own )*(?:\\w+ )?(?:${PLACE}|\\w+)`, '(?:shop|store|restaurant|cafe|bar|hotel|bakery|casino|club|factory) owners?', '(?:open|buy|start)(?:s|ing)? (?:a |the |another |more )*(?:second|third|another|new|more) (?:one|location|branch|\\w+)'],
      ['hir(?:e|es|ing)(?: (?:more |a |an |some |your |my |new )*(?:\\w+))?', 'staff', 'employees?', 'pay(?:s|ing)? (?:the )?(?:salaries|wages|workers)'],
      ['sign up members', '(?:good|bad|five star|5 star) reviews?', 'open (?:for|the) (?:business|doors)', '(?:serv(?:e|es|ing)|feed(?:s|ing)?) (?:\\w+ ){0,3}(?:customers?|guests?|people|clients?|drinks?|food|tables|burgers|pizza|coffee)', '(?:customers?|guests|clients|cars|people|aliens) (?:\\w+ )?(?:line up|lines? up|queue(?: up)?|wait(?:ing)?|come in|check in|pay|order)', 'flip(?:s|ping)? (?:\\w+ )?burgers?', 'drive (?:in|thru|through) (?:restaurants?|burgers?|windows?|orders?|menus?|theat\\w+|cinemas?|food|diners?|cafes?|coffee|customers?)', '(?:a|my|own|burger|food|coffee) drive (?:in|thru|through)', 'drive thru', '(?:sell(?:s|ing)?|making and selling|make and sell) (?:\\w+ ){1,3}(?:to|for) (?:customers|people|tourists|money|cash|everyone|aliens)'],
      ['(?:from )?(?:zero|nothing|rags) to (?:riches|millions|billions|\\w+)', 'become(?:s)? (?:the |a )?(?:richest|billionaire|millionaire|ceo|tycoon)(?: \\w+)?', 'automat(?:e|es|ion|ing|ed)', 'conveyor belts?', 'assembly lines?', 'production lines?', '(?:runs?|works?|earns?|working|running) (?:by|on|all by) (?:itself|its own|themselves)', 'numbers? (?:go|goes|going|get|gets) (?:up|bigger|higher)(?: while i \\w+)?', 'while (?:i|you|we)(?: am| m| are| re)? (?:sleep|asleep|away|offline|afk)', 'passive income', 'money printers?', 'print(?:s|ing)? money', 'prestige', '(?:buy|add|build|upgrade|unlock)(?:s|ing)? (?:a |an |the |more |another |better |second |new |bigger |your |my )+(?:machines?|rigs?|grills?|ovens?|floors?|stands?|shelves|equipment|branch(?:es)?|robots|factories|shops?)', 'get(?:s|ting)? rich'],
      ['(?:theme|amusement|water|fun|animal|roller ?coaster|coaster) ?parks?', '(?:car|boat|house|art) dealer(?:ship)?s?', '\\w+ (?:boss|owner|manager) (?:simulator|sim|game)'],
      ['baristas?', 'lemonade stands?', '(?:busy|small|coffee|cat|my|own) cafes?', '(?:food|coffee|hot ?dog|ice cream|taco) (?:trucks?|stands?|carts?)'],
      ['pawn ?(?:shops?|brokers?|stores?)', 'haggl(?:e|es|ing)', 're ?sell(?:s|ing)?', 'price tags?', '(?:sell|serve)(?:s|ing)? (?:it |them )?to (?:customers|guests|clients|tourists)'],
    ],
    abroad: ['negocios?', 'tienda', 'dueno de', 'mon entreprise', 'geschaft', 'eigene(?:n|r|s)? (?:firma|laden|restaurant)', 'loja', 'empresas?', 'fabrik', 'usine', 'fabrica', 'магазин', 'бизнес[^ ]*', 'тайкун'],
    about: [
      [2, '(?:make|earn|making|earning) (?:more |a lot of |lots of )?(?:money|cash)', 'customers?'], [2, '(?:scrap|junk) ?yards?', 'vending machines?', 'for (?:a )?profit', 'dealers?(?:hips?)?'], [1, 'investors?', 'exchange', 'members', 'recipes?', 'more and more'], [2, 'guests?', 'richest', 'reviews?', 'sushi', 'billionaires?', 'millionaires?'], [1, 'shops?', 'stores?', 'shop ?keepers?', 'kitchens?', 'hotels?', 'museums?', 'zoos?'], [2, 'super ?markets?', 'restaurants?', 'cafes?', 'coffee shops?', 'baker(?:y|ies)', 'pizzerias?', 'theme parks?', 'amusement parks?', 'cook(?:s|ing)?', 'chefs?', 'bak(?:es?|ing|ers?)', 'bartend(?:ers?|ing)', 'car ?wash(?:es)?', '(?:lemonade|burger|hot dog|taco) (?:stands?|places?|joints?|trucks?|shops?)', 'food trucks?', 'gas stations?'],
      [2, 'factor(?:y|ies)'], [2, 'business(?:es)?', 'compan(?:y|ies)', 'startups?', 'entrepreneurs?', 'ceos?'], [2, 'clients'], [1, 'empires?', 'boss of'], [1, 'sell(?:s|ing)?', 'money', 'profits?', 'rich(?:er)?', 'cash', 'earn(?:s|ing)?'], [1, 'workers?', 'machines?', 'rigs?', 'cooling'], [1, 'burgers?', 'pizzas?', 'coffee', 'grills?', 'ovens?'], [1, 'floors?', 'upgrades?'], [1, 'queues?', 'orders?', 'tips'],
    ],
    famous: [['plain', 'jurassic world evolution', '(?:tcg )?card shop simulator', 'bloxburg', 'car mechanic simulator', 'recettear', 'transport tycoon', 'pawn stars', 'steal a brain ?rot', 'work at a pizza place', 'roller ?coaster tycoon', 'zoo tycoon', 'planet (?:coaster|zoo)', 'cookie clicker', 'adventure capitalist', 'factorio', 'satisfactory', 'shapez', 'dyson sphere program', 'game dev tycoon', 'theme hospital', 'two point (?:hospital|campus)', 'supermarket simulator', 'gas station simulator', 'power ?wash(?:ing)? sim(?:ulator)?', 'schedule (?:1|i)', 'prison architect', 'universal paperclips', 'idle miner', 'egg inc', 'breaking bad', 'big ambitions', 'game dev story', 'capitalism lab', 'startup company'], ['sweet', 'mc ?donald\\W?s?', 'burger king', 'kfc', 'starbucks', 'overcooked', 'diner dash', 'papa\\W?s (?:pizzeria|freezeria|burgeria|\\w+eria)', 'plate ?up', 'cooking (?:fever|mama|madness)', 'good pizza great pizza', 'bee swarm simulator', 'pet simulator (?:x|99)']],
    titles: ['overcooked(?: \\d)?', 'moonlighter shop'],
    shop: [
      ['Emergency fund', TRY, 'lives', 1, 25_000], ['Front page story', SCORE, 'score', 1.2, 40_000],
      ['{a} toolbox', 'Your machines get 20% more done.', 'damage', 1.2, 400_000], ['Quick shoes', 'Walk 10% faster.', 'speed', 1.1, 300_000], ['{a} uniforms', 'A new look for you and your staff.', 'skin', 1, 750_000],
    ],
    ranks: ['Shift leader', 'Partner', 'Chair of the board'],
  },
  tactics: {
    near: ['dungeon', 'towers', 'puzzle', 'runner'],
    has: ['fps', 'slasher'],
    does: [
      ['shogi', 'turn by turn', 'turn(?:s|ed)? based(?: \\w+)?', '(?:war |real time |turn based )?strateg(?:y|ic)(?: games?)?', 'tactic(?:s|al)(?: games?| rpgs?)?', 'squad tactics', 'rts', '4x', 'wargam(?:es?|ing)', '(?:hex|grid|tabletop|board|miniature) war games?', 'auto ?(?:battlers?|chess)', 'grid based(?: combat)?', 'jrpgs?', 'chess(?: (?:games?|match(?:es)?))?', 'checkers', 'draughts', 'backgammon'],
      ['chess ?(?:pieces?|boards?)', 'check ?mates?', 'pawns?', 'hex (?:maps?|grids?|tiles?)', '(?:on|over|across) (?:a |the )(?:\\w+ )?(?:grid|squares|board|chess ?board)', 'on (?:\\w+ )?(?:tiles|squares)', '(?:square|small) grids?'],
      ['send(?:s|ing)? (?:tanks|units|troops|soldiers|armies)', 'battle plans?', 'giv(?:e|es|ing) (?:\\w+ )?orders', 'plac(?:e|es|ing) (?:my |your |the )?(?:troops|soldiers|armies|army)', '(?:two|2|small|big) (?:\\w+ )?armies', 'conquer (?:the )?(?:map|world|\\w+ territor(?:y|ies))', 'against (?:the |a )?(?:computer|ai) (?:army|general)', 'tak(?:e|es|ing) (?:\\w+ )?turns', 'your turn', '(?:every|each|per|one|my|their) turns?', '(?:the )?enem(?:y|ies) (?:moves?|turn|goes|has (?:its|his|their) turn)', '(?:you|i|we|he|player|side) (?:\\w+ )?(?:moves?|goes?) (?:\\w+ )?(?:and |first )?then (?:the )?(?:\\w+ )?(?:moves?|goes?|enemy|enemies|they|other|opponent|computer|bot|ai|he|turn)(?: (?:moves?|side|one|team))?', '(?:each|one|every) (?:side|team|player|army) (?:goes|moves|acts|plays)(?: \\w+)? (?:after|then|turn|one)', 'one after (?:the other|another) (?:move|act)', '(?:then|after that) (?:the )?(?:enem(?:y|ies)|computer|opponent|other side) (?:moves?|goes?|does|plays?)', '(?:only|just) (?:go|goes|moves?|acts?) (?:after|once|when) (?:you|your|i|we) (?:\\w+ )?(?:done|finished|moved)', 'move (?:each|every|one|your|my|the) (?:units?|pieces?|troops|soldiers|squad|army)'],
      ['\\d+ percent (?:chance )?(?:to hit|of hitting|shots?)', 'chances? to hit', 'hit chances?', 'high ground', '(?:behind|take|half|full) cover', 'hide behind (?:walls?|cover|rocks)', 'flank(?:s|ing)?', 'think (?:ahead|before (?:you|i) \\w+|carefully|first)', '(?:no|without|zero) (?:reflexes|fast reflexes|quick reactions|hurry|time pressure|rush)', 'plan(?:s|ning)? (?:every|each|your|my|the) (?:single )?(?:moves?|steps?|attacks?|turns?)', 'out(?:think|smart)(?:s|ing)?'],
      ['(?:build|make)(?:s|ing)? (?:barracks|an army|armies|units|bases?)', 'barracks', '(?:train|recruit|produce)(?:s|ing)? (?:units|troops|soldiers|an army|knights)', 'take (?:over )?(?:their|the enemy|enemy) (?:base|castle|land)', 'action points?', 'conquer(?:s|ing)?'],
    ],
    abroad: ['estrategia(?: por turnos)?', 'por turnos', 'strategie(?:spiel)?', 'jeu de strategie', 'tour par tour', 'rundenbasiert\\w*', 'ajedrez', 'echecs', 'schach', 'scacchi', 'xadrez', 'шахмат[^ ]+', 'стратег[^ ]+', 'satranc', 'strateji'],
    about: [[1, 'alliances?', 'warlords?', 'resources', 'ore'], [2, 'hexagons?', 'clan wars?'], [1, 'troops', 'range', 'orders', 'overwatch', 'archers?', 'battlefields?'], [2, 'formations?', 'cavalry', 'territor(?:y|ies)', 'diplomacy'], [2, 'command(?:s|ing)? (?:\\w+ )?(?:arm(?:y|ies)|troops|units|squads?)'], [1, 'units?', 'squads?', 'generals?', 'arm(?:y|ies)', 'mercs?', 'mercenar(?:y|ies)'], [1, 'kingdoms?', 'empires?'], [1, 'wars?', 'battles?'], [1, 'grids?', 'tiles?', 'squares?', 'board'], [1, 'moves?', 'turns?'], [1, 'think(?:ing)?', 'brains?', 'plan(?:s|ning)?', 'smart'], [1, 'different (?:jobs|classes|skills|roles)']],
    famous: [
      ['war', 'x ?com(?: \\d)?', 'advance wars', 'star ?craft', 'command (?:and|&) conquer', 'warhammer', 'hearts of iron', 'hoi4', 'company of heroes', 'jagged alliance', 'battle brothers'],
      ['plain', 'bad north', 'northgard', 'halo wars', 'stronghold crusader', 'clair obscur', 'expedition 33', 'raid shadow legends', 'plague inc', 'fire emblem', 'final fantasy tactics', 'fft', 'tactics ogre', 'age of empires', 'aoe ?\\d', 'civ ?\\d', 'civilization', 'sid meier\\W?s?', 'warcraft(?: (?:3|iii|\\d))?', 'into the breach', 'heroes of might and magic', 'triangle strategy', 'crusader kings', 'europa universalis', 'stellaris', 'polytopia', 'wargroove', 'disgaea', 'banner saga', 'team ?fight tactics', 'tft', 'auto chess', 'super auto pets', 'mario (?:and |\\+ )?rabbids', 'octopath(?: traveler)?', 'chrono trigger', 'honkai star rail', 'battle chess', 'stratego', 'clash of kings'],
    ],
    titles: ['stronghold', 'total war', 'red alert', 'risk', 'dune', 'persona', 'civ', 'the settlers'],
    shop: [
      ['Reserve squad', TRY, 'lives', 1, 25_000], ['War diary', SCORE, 'score', 1.2, 40_000],
      ['{a} training', 'Your units do 15% more damage.', 'damage', 1.15, 400_000], ['Field medic', 'Your units start with 20 more health.', 'health', 20, 300_000], ['{a} banner', 'A new look for your squad.', 'skin', 1, 750_000],
    ],
    ranks: ['Sergeant', 'Strategist', 'Grand marshal'],
  },
  football: {
    near: ['carball', 'party', 'golf', 'runner'],
    does: [
      ['foos ?ball', 'volta(?: football)?', 'soccer team', '(?<!american )(?:street |cage |indoor |table |beach |5 a side |five a side )?(?:football|soccer)(?: games?)?', 'futsal', '(?:5|five) a side(?: games?)?', 'foot(?:y|ie)', 'world cup', 'penalty (?:kicks?|shoot ?outs?)'],
      ['cup finals?', 'nutmegs?', 'panna', 'tekkers', 'half ?time', 'penalt(?:y|ies)(?: (?:kicks?|shoot ?outs?))?', '(?:free|corner|bicycle|overhead) ?kicks?', 'goal ?keepers?', 'goalies?', 'scor(?:e|es|ing) (?:a |the |more |most |\\d |some )*goals?', 'dribbl(?:e|es|ing)', '(?:\\w+ )?goals wins?', 'most goals', 'shoot(?:s|ing)? (?:the |a |some |more |most |many )*goals?', 'shoot(?:s|ing)? (?:(?:the|a|my|your) )?balls? (?:in|into|at|past) (?:(?:the|a|my|your) )?(?:\\w+ )?(?:goals?|nets?|(?:goal ?)?keepers?)', 'hat ?tricks?', 'top corner', 'offsides?'],
      ['tackl(?:e|es|ing)', 'keepers?', 'pass(?:es|ing)? (?:and|or|the ball) (?:shoot(?:s|ing)?|\\w+)', 'pass(?:es|ing)? the ball', 'kick(?:s|ing)? (?:the |a )?balls?(?: \\w+)? (?:goals?|nets?)', 'kick(?:s|ing)? (?:the |a )?balls?', '(?:into|in|past|at) the (?:\\w+ )?(?:nets?|goal|keeper)', '(?:street|sports?) (?:court|pitch)'],
    ],
    abroad: ['f[uo]tbol(?: \\w+)?', 'futebol(?: de rua)?', 'fu(?:ss|ß)ball(?:spiel)?', 'voetbal', 'calcio', 'jeu de foot(?:ball)?', 'match de foot', 'foot de rue', 'balon', 'футбол[^ ]*', 'pilka nozna', 'goles', 'halisaha', '[^ ]*(?:足球|サッカー|축구)[^ ]*'],
    about: [[1, 'fans', 'goal ?line', 'the ball'], [2, 'kick ?off'], [1, 'cup', 'jerseys?'], [2, 'sports?(?: games?)?', 'team sports?'], [1, 'goals?', 'scor(?:e|es|ing)'], [1, 'stadiums?', 'referees?', 'leagues?', 'pitch'], [1, 'balls?'], [1, '(?:two|three|four|five|\\d) (?:on|against|vs|v|contra|gegen|contre) (?:two|three|four|five|\\d)', '\\dv\\d'], [1, 'teams?', 'match(?:es)?', 'periods?'], [2, 'strikers?', 'midfielders?']],
    famous: [['plain', 'score hero', 'mario strikers', 'efootball', 'fifa(?: street)?(?: \\d+)?', 'ea ?fc(?: \\d+)?', 'fc ?2[4-9]', 'e ?football', 'pes(?: ?\\d+)', 'pro evo(?:lution soccer)?', 'messi', '(?:cristiano )?ronaldo', 'cr7', 'neymar', 'mbappe', 'haaland', 'maradona', 'ronaldinho', 'zidane', 'beckham', 'champions league', 'premier league', 'la liga', 'bundesliga', 'inazuma eleven', 'captain tsubasa', 'blue lock', 'shaolin soccer', '(?:super )?mario strikers', 'head ?soccer', 'sensible soccer', 'subbuteo', 'ted lasso']],
    shop: [
      ['Fresh substitute', TRY, 'lives', 1, 25_000], ['Singing stands', SCORE, 'score', 1.2, 40_000],
      ['{a} shoes', 'Your shots are 15% harder.', 'damage', 1.15, 400_000], ['Interval training', 'You run 8% faster.', 'speed', 1.08, 350_000], ['{a} kit', 'New shirts for your side.', 'skin', 1, 750_000],
    ],
    ranks: ['Starter', 'Captain', 'Club legend'],
  },
  // Only whole phrases about real driving. A bare "racing" stays with the racer, and every phrase here is longer than the one of the racer in it.
  motorsport: {
    near: ['racer', 'carball', 'city'],
    has: ['racer'],
    does: [
      ['(?:super |very |highly |ultra |really )?realistic (?:(?!(?:go|karts?|boats?|bikes?|motor\\w*|horses?|(?:air|aero|race|racing)?planes?|air|aerial|pylons?|trucks?|drones?|toys?) )\\w+ )?rac(?:e|es|ing|ers?)(?: games?| sims?)?', 'realistic (?:car |driving )+(?:games?|sims?)', 'rac(?:e|es|ing) games? (?:\\w+ ){0,3}(?:realistic|photo ?realistic)', 'rac(?:e|es|ing) (?:games? )?(?:with |in |of )?real(?:istic)? cars', 'rac(?:e|ing) sim(?:ulator|ulation)?s?', 'motor ?sports?', '(?:super|hyper) ?cars? rac(?:e|es|ing)', 'rac(?:e|es|ing) (?:super|hyper) ?cars?', 'gt3? rac(?:e|es|ing)', 'touring car rac(?:e|es|ing)'],
      ['(?:cliff|coast|coastal|ocean|seaside) roads? rac(?:e|es|ing)', 'rac(?:e|es|ing) (?:(?!(?:go|karts?|boats?|bikes?|motor\\w*|horses?|(?:air|aero|race|racing)?planes?|air|aerial|pylons?|trucks?|drones?|toys?) )\\w+ ){0,3}(?:cliff|coast|coastal) roads?', 'real racing lines?', 'braking points?'],
    ],
    abroad: ['carreras? realistas?', 'realistisches? (?:autorennen|rennspiel)', 'corridas? realistas?', 'course de voitures realiste'],
    about: [[1, 'realistic tyres?', 'grip of the tyres'], [1, 'start lights']],
    famous: [],
    // Every car drives the same, and looks to buy come later. See sellsNothing() in base-limits.ts.
    shop: [],
    ranks: ['Test driver', 'Race driver', 'Team principal'],
  },
  gunrace: {
    near: ['motorsport', 'racer', 'carball'],
    has: ['motorsport', 'racer', 'fps'],
    // Real or fast cars, or the coast road, and always a gun. Every phrase is longer than the one of the race or the shooter in it.
    // Guns in another sentence than the race are found in readyIn() of plan.ts. Karts with guns stay with the racer.
    does: [
      [`realistic ${SO}{0,3}${RACE} ${SO}{0,8}(?:${ARMS}|${SHOOT})`, `${ARMS} ${SO}{0,6}realistic ${SO}{0,3}${RACE}`, `(?:armed|weaponi[sz]ed|gun mounted) (?:(?:${FAST}|cars?) ${SO}{0,3})?${RACE}(?: games?)?`, `${RACE} ${SO}{0,3}(?:armed|weaponi[sz]ed) (?:${FAST}|cars?)`,
        `(?:super|hyper|sports) ?cars? ${SO}{0,6}(?:${ARMS}|${SHOOT}) ${SO}{0,8}${RACE}`, `(?:super|hyper|sports) ?cars? ${SO}{0,4}${RACE} ${SO}{0,8}(?:${ARMS}|${SHOOT})`, `${RACE} ${SO}{0,3}(?:super|hyper|sports) ?cars? ${SO}{0,6}(?:${ARMS}|${SHOOT})`,
        `${RACE} ${SO}{0,6}(?:${ARMS}|${SHOOT}) ${SO}{0,8}${COAST}`, `${COAST} ${SO}{0,3}${RACE} ${SO}{0,8}(?:${ARMS}|${SHOOT})`, `${RACE} ${SO}{0,4}real(?:istic)? cars ${SO}{0,5}(?:${ARMS}|${SHOOT})`],
    ],
    abroad: ['carreras? realistas? (?:de \\w+ )?con (?:armas|ametralladoras?|pistolas)', 'realistisches? (?:autorennen|rennspiel|rennen) mit (?:waffen|maschinengewehren|pistolen|schusswaffen)', 'corridas? realistas? (?:de \\w+ )?com armas', 'course de voitures realistes? avec (?:des )?armes'],
    about: [[1, 'guns? on the (?:bonnet|hood)', 'armou?red (?:super |sports )?cars?']],
    famous: [],
    // Like the race it is made from. See sellsNothing() in base-limits.ts.
    shop: [],
    ranks: ['Test gunner', 'Road hunter', 'Coast champion'],
  },
  // A race of boats, and nothing that only has a boat in it: fishing and sea battles have games of their own.
  boatrace: {
    near: ['racer', 'motorsport', 'skies'],
    has: ['racer', 'motorsport'],
    does: [
      [`(?:realistic |real |fast |offshore |big )*(?:(?:power|speed|motor|jet|race|racing) ?)?boats? (?:\\w+ )?${RACE}(?: (?:games?|sims?|simulators?))?`, `${RACE} (?:game )?(?:(?:with|in|of|on|between|against|the|your|my|fast|big|other|real|realistic|eight|offshore) ){0,4}(?:power|speed|motor|jet|race|racing)? ?boats`, '(?:power|speed) ?boat(?:s|ing)?(?: games?)?', `(?:offshore|harbou?r|sea|ocean|water) ${RACE}(?: games?)?`, 'regattas?'],
      [`${RACE} (?:\\w+ ){0,5}(?:buoys?|across the (?:sea|ocean|water|bay)|on (?:the )?(?:water|sea|ocean|waves))`, '(?:around|between|through|past) (?:the |red |yellow |all )*buoys?', 'driv(?:e|es|ing) (?:(?:a|an|the|your|fast|big|power|speed|motor) ?)*boats?', '(?:speed|power|race|racing|motor) ?boats?'],
    ],
    abroad: ['carreras? de (?:barcos|lanchas|botes)', '(?:motor|schnell)?boot(?:s)?rennen', 'corridas? de (?:barcos|lanchas)', 'courses? de (?:bateaux|hors bord)', 'gara di motoscafi', 'гонк[^ ]+ на (?:катер|лодк)[^ ]+'],
    about: [[1, 'buoys?'], [1, 'wakes?', 'propellers?', 'hulls?'], [1, 'waves', 'sea', 'ocean', 'water', 'harbou?rs?', 'marinas?']],
    famous: [['plain', 'wave race(?: 64)?', 'hydro thunder(?: hurricane)?', 'riptide gp\\d?', 'driver speedboat paradise']],
    // Like the race of cars: every boat drives the same. See sellsNothing() in base-limits.ts.
    shop: [],
    ranks: ['Deckhand', 'Skipper', 'Harbour master'],
  },
  planerace: {
    near: ['skies', 'boatrace', 'motorsport'],
    has: ['skies', 'racer'],
    does: [
      [`(?:realistic |real |fast |low )*(?:(?:race|racing|stunt|propeller|sport) ?)?(?:air ?)?planes? (?:\\w+ )?${RACE}(?: (?:games?|sims?|simulators?))?`, `${RACE} (?:game )?(?:(?:with|in|of|between|against|the|your|my|fast|other|real|realistic|eight) ){0,4}(?:race|racing|stunt|propeller)? ?(?:air ?)?planes`, `(?:air|sky|pylon|aerial|aeroplane|aircraft) ?${RACE}(?: games?)?`],
      [`${RACE} (?:\\w+ ){0,5}(?:pylons?|in the (?:sky|air))`, '(?:around|between|through|past) (?:the |red |yellow |all )*(?:air gates?|pylons?)', '(?:race|racing|stunt) (?:air ?)?planes?', 'free flight', 'fly(?:ing)? (?:freely|wherever (?:you|they|i) wants?)', 'aerobatics?'],
    ],
    abroad: ['carreras? de (?:aviones|avionetas)', 'flugzeug(?:renn(?:en|spiel))', 'corridas? de avioes', 'courses? d ?avions', 'гонк[^ ]+ на самолет[^ ]+'],
    about: [[1, 'pylons?'], [1, 'propellers?', 'wing ?tips?', 'smoke trails?'], [1, 'sky', 'air']],
    famous: [['plain', 'red bull air race', 'reno air races?', 'air race world championship']],
    // Like the race of cars: every plane flies the same. See sellsNothing() in base-limits.ts.
    shop: [],
    ranks: ['Cadet', 'Race pilot', 'Air master'],
  },
  // Stalking animals in a forest. Hunting people, monsters or treasure stays with the others.
  hunt: {
    near: ['fps', 'royale', 'slasher'],
    has: ['fps'],
    does: [
      ['(?:realistic |real |quiet )*(?:deer|stag|elk|moose|boar|wolf|fox|bear|game|animal|wildlife|forest|big game) ?(?:hunt|hunts|hunting|hunter|hunters|stalking)(?: (?:games?|sims?|simulators?))?', '(?:hunt|hunts|hunting|stalk|stalks|stalking|track|tracking) (?:\\w+ ){0,3}(?:deers?|stags?|elks?|moose|boars?|bears|wild animals?|wildlife|animals)', 'hunting (?:games?|sims?|simulators?|trips?)', '(?<!(?:treasure|egg|ghost|zombie|monster|witch|scavenger|vampire|demon|bounty|man) )hunt(?:s|ing)? in (?:the|a|an) (?:\\w+ ){0,2}(?:woods?|forests?)'],
      ['(?:read|follow|find)(?:s|ing)? (?:\\w+ ){0,2}(?:hoof ?prints?|animal tracks?)', '(?:down|up|against the) wind', 'hunting rifles?', 'antlers?', 'deer calls?'],
    ],
    abroad: ['juegos? de (?:caza|caceria)', 'caza de (?:ciervos?|venados?)', 'jagd(?:spiel|simulator)', 'hirsch ?jagd', 'jeux? de chasse', 'chasse au cerf', 'jogos? de caca', 'gioco di caccia', 'охот[^ ]+ на олен[^ ]+'],
    about: [[1, 'deers?', 'stags?', 'elks?'], [1, 'antlers?', 'herds?'], [1, 'forests?', 'woods', 'wilderness']],
    famous: [['plain', 'thehunter(?: call of the wild)?', 'the hunter call of the wild', 'deer hunter(?: \\d+)?', 'hunting simulator(?: \\d)?', 'way of the hunter', 'big buck hunter']],
    // Every hunter has the same rifle and the same coat. See sellsNothing() in base-limits.ts.
    shop: [],
    ranks: ['Beater', 'Stalker', 'Head ranger'],
  },
  // A race of motorbikes on a road. Tricks, dirt and traffic are the business of the racer.
  bikerace: {
    near: ['racer', 'motorsport', 'boatrace'],
    has: ['racer', 'motorsport'],
    does: [
      [`(?:realistic |real |fast |eight |heavy )*${MOTO} (?:road )?${RACE}(?: (?:games?|sims?|simulators?))?`, `${RACE} (?:game )?(?:(?:with|in|of|on|between|against|the|your|my|fast|big|heavy|other|real|realistic|eight) ){0,4}${MOTO}`, `(?:realistic|real) (?:\\w+ )?bikes? ${RACE}(?: games?)?`, `realistic ${RACE} (?:game )?(?:with |on |of )?(?:fast )?bikes`, 'knees? (?:down|on the (?:ground|road|asphalt|tarmac))', 'road rac(?:e|ing) on (?:two wheels|bikes)'],
      [`${MOTO} (?:\\w+ ){0,3}(?:cliff|coast|coastal|ocean|seaside) roads?`, 'lean(?:s|ing)? (?:in ?to|through|into) (?:the |every |each )*(?:corners?|bends?|curves?|turns)', 'tuck(?:s|ed|ing)? (?:in |down )?behind the (?:screen|windshield|windscreen)', `rid(?:e|es|ing) (?:(?:a|an|the|your|fast|big|powerful) )*${MOTO}`],
    ],
    abroad: ['carreras? de (?:super ?)?motos', '(?:realistisches? )?motorradrennen', 'corridas? de motos?', 'courses? de motos?', 'gar[ae] di moto', 'гонк[^ ]+ на мотоцикл[^ ]+'],
    about: [[1, 'riders?', 'leathers?'], [1, 'bikes?'], [1, 'wheelies?', 'handlebars?'], [1, 'slip ?streams?']],
    famous: [['plain', 'moto\\W?gp(?: \\d+)?', 'world superbikes?', '(?:tt )?isle of man(?: tt)?', 'tourist trophy']],
    // Like the race of cars: every bike rides the same. See sellsNothing() in base-limits.ts.
    shop: [],
    ranks: ['Test rider', 'Works rider', 'Road champion'],
  },
  carball: {
    near: ['racer', 'football', 'runner'],
    has: ['racer', 'football'],
    does: [
      ['soc ?car', 'car ?(?:ball|soccer|football|foot|hockey)', '(?:car|vehicle|vehicular|kart|truck|auto|motor) ?(?:ball|soccer|football|hockey|basket ?ball)(?: games?)?', `${BALL_GAME} (?:game |match |games )?(?:\\w+ ){0,6}${CARS}`, `${CARS} (?:\\w+ ){0,5}${BALL_GAME}(?: games?)?`, 'fifa (?:\\w+ ){0,3}(?:in|with|but) (?:\\w+ ){0,2}cars'],
      [`(?:hit|push|knock|shoot|smash|slam|bump|ram|kick|hitting|pushing|knocking|ramming|smashing) (?:a|the|one) (?:\\w+ ){0,2}balls? (?:\\w+ ){0,4}${CARS}`, `${CARS} (?:\\w+ ){0,5}(?:a |the |one )(?:(?:big|giant|huge|heavy|single|oversized) )*balls?(?: (?:into|in|at) (?:\\w+ ){0,3}goals?)?`, `${CARS} (?:\\w+ ){0,5}scor(?:e|es|ing) (?:\\w+ ){0,2}goals?`, `scor(?:e|es|ing) (?:\\w+ ){0,2}goals? (?:\\w+ ){0,2}(?:with|in|using|driving) (?:\\w+ ){0,3}${CARS}`, 'driv(?:e|es|ing) (?:\\w+ ){0,3}into (?:a |the )(?:\\w+ ){0,2}ball(?: (?:\\w+ ){0,3}(?:score|goals?)(?: \\w+ goals?)?)?'],
      ['aerials?(?: (?:goals?|shots?|hits?))', 'flip ?resets?', 'fly(?:s|ing)? (?:the |your |my )?cars? (?:into|at|to) the ball', 'boost(?:s|ing)? (?:\\w+ ){0,3}into the ball'],
    ],
    abroad: ['f[uo]tbol (?:\\w+ ){0,2}(?:coches|autos|carros)', 'futebol (?:\\w+ ){0,2}carros?', 'carros? (?:\\w+ ){0,3}futebol', 'coches (?:\\w+ ){0,3}f[uo]tbol', '(?:foot|football) (?:\\w+ ){0,2}voitures?', 'voitures? (?:\\w+ ){0,3}(?:foot|football|ballon)', 'auto ?(?:fu(?:ss|ß)ball|ball)', 'fu(?:ss|ß)ball (?:\\w+ ){0,2}autos?', 'autos? (?:\\w+ ){0,3}fu(?:ss|ß)ball', 'calcio (?:\\w+ ){0,2}(?:auto|macchine)', 'voetbal(?:len)? (?:\\w+ ){0,2}auto s', 'футбол (?:на|с) (?:машинах|машинами|авто)', 'araba (?:ile |ki )?futbol[^ ]*', 'pilka nozna (?:\\w+ ){0,2}(?:autami|samochodami)'],
    about: [[2, 'battle cars?'], [1, 'big ball', 'giant ball', 'huge ball'], [1, 'hit(?:s|ting)? (?:the |a )ball(?: in| into)?(?: the| a)? goals?', 'boost']],
    famous: [['neon', 'rocket league', 'rocket league side ?swipe', 'supersonic acrobatic(?: \\w+)*? battle cars']],
    titles: ['turbo league'],
    needs: ['cars?', 'vehicles?', 'trucks?', 'driving'],
    shop: [
      ['Spare car', TRY, 'lives', 1, 25_000], ['Full house', SCORE, 'score', 1.2, 40_000],
      ['{a} bumper', 'You hit the ball 15% harder.', 'damage', 1.15, 400_000], ['Bigger tank', 'Room for 25 more boost.', 'health', 25, 300_000], ['{a} wing', 'A new look for your car.', 'skin', 1, 750_000],
    ],
    ranks: ['Challenger', 'Cup driver', 'Champion'],
  },
  golf: {
    near: ['puzzle', 'runner', 'football'],
    does: [
      ['(?:putting|putt) (?:\\w+ )?(?:courses?|greens?|games?)', '(?:mini|crazy|disc|frisbee|space|street|tiny) ?golf(?: games?)?', 'golf(?:s|ing|ers?)?(?: games?)?', 'putt ?putt', 'bowling(?: games?)?', 'billiards?', 'snooker', '(?:8|eight|9|nine) ball(?: pool)?', 'pool (?:tables?|games?|halls?|balls?|cues?|sharks?|with)', '(?:shoot(?:s|ing)?|play(?:s|ing)?) pool', 'marble (?:runs?|races?|rac(?:ing|ers?))', 'skittles', 'shuffle ?board', 'croquet', 'bocce', 'boules', 'petanque', '(?:ten|10) ?pin(?: bowling)?'],
      ['marbles? (?:roll(?:s|ing)?|down|through)(?: (?:through|down|in|into|across))?(?: (?:a |the )?maze)?', 'putt(?:s|ing|ers?)?(?: (?:a|the) ball)?', '(?:driving|golf) range', 'hole in one', 'tee(?:s|ing)? off', 'birdies?', 'bogeys?', 'under par', 'par (?:\\d|three|four|five)', 'caddies?', 'golf ?balls?'],
      ['bowling (?:alley|balls?|pins?)', 'bowl(?:s|ing)? (?:down|over|a|the|with)', '(?:nine|9) ?pins?', 'cue (?:balls?|sticks?)'],
      ['sling ?shots?(?: \\w+)?', 'marbles?', '(?!shoot(?:s|ing)? (?:\\w+ ){2,5}(?:goals?|nets?|keepers?) )(?:roll|flick|putt|knock|push|guide|tilt|shoot|hit|drag)(?:s|ing)? (?:a |an |the |your |my )?(?:\\w+ ){0,2}(?:ball|marbles?|pucks?)(?: (?:through|over|across|down|into|around|along|past)(?: \\w+){0,2})?', 'balls? (?:through|over|across|along|down) (?:\\w+ ){0,3}(?:course|ramps?|loops?|tunnels?|maze)'],
      ['(?:few|fewest|fewer|least|less|under|\\d+) (?:\\w+ )?(?:strokes|shots|hits|kicks|putts|swings|throws|tries)(?: (?:as|you|i) \\w+)?', 'strokes', '(?:balls?|it|them) (?:\\w+ )?(?:into|in|to) (?:the |a |each |every )?(?:\\w+ )?(?:holes?|cups?)', 'in(?:to)? the (?:cup|hole)', 'pull(?:s|ing)? back(?: and (?:shoot|release|let go))?', '(?:choose|set|pick|hold for) (?:the |your |more )?power'],
    ],
    abroad: ['minigolf', 'bolos', 'boliche', 'kegeln', 'billar', 'billard', 'bilhar', 'biliardo', 'гольф', 'бильярд', 'боулинг'],
    about: [[1, 'spares?', 'flick(?:s|ing)?'], [1, 'holes?', 'fairways?'], [1, 'balls?'], [2, 'windmills?'], [1, 'trick shots?'], [1, 'ramps?', 'loops?', 'tunnels?'], [1, 'courses?'], [1, 'pins?', 'cups?', 'clubs?'], [1, 'aim(?:s|ing)?']],
    famous: [['sweet', 'mario golf', '(?:super )?monkey ball', 'wii sports(?: (?:bowling|golf|resort))?', 'golf with (?:your )?friends', 'what the golf', 'golf clash', 'everybody\\W?s golf', 'happy gilmore', 'big lebowski'], ['plain', 'rolling sky', 'hamsterball', 'switchball', 'cursed to golf', 'marble (?:blast|madness)', 'pga(?: tour)?', 'tiger woods', 'marble madness', 'marble blast', 'marble it up', 'marbles on stream', 'desert golfing']],
    titles: ['golf it', 'going balls', 'pool'],
    shop: [
      ['Mulligan', TRY, 'lives', 1, 25_000], ['Polite applause', SCORE, 'score', 1.2, 40_000],
      ['{a} grip', 'Hit the ball 15% harder.', 'damage', 1.15, 350_000], ['Polished ball', 'Your ball rolls 8% faster.', 'speed', 1.08, 300_000], ['{a} ball', 'A new look for your ball.', 'skin', 1, 750_000],
    ],
    ranks: ['Caddie', 'Club member', 'Course owner'],
  },
  puzzle: {
    near: ['cards', 'tactics', 'runner'],
    does: [
      ['(?:\\w+ )?match(?:ing)? games?', 'unblock(?: \\w+)?', 'parking jam', 'gem swap', 'tile match(?:ing)?', 'match(?:es|ing)? (?:3|three|4|four)(?: games?)?', 'puzzles?(?: games?)?', 'puzzlers?', 'sudoku', 'jigsaws?', 'mah ?jongg?', 'mine ?sweeper', '2048', 'sokoban', 'nonograms?', 'bubble (?:shooters?|pop)', 'block puzzles?', 'falling blocks? puzzles?', 'brain (?:teasers?|games?|training)', 'logic (?:games?|puzzles?)', '(?:sliding|slide) (?:tiles?|blocks?)(?: puzzles?)?', '(?:colou?r|water|ball) sort(?:ing)?', 'connect the dots', 'memory (?:games?|cards?|match)', 'tangrams?', 'rubik\\W?s? ?(?:cubes?)?', 'merge games?'],
      ['find (?:the )?(?:matching )?pairs?', '(?:match|swap|connect|crush|pop|burst|line up)(?:es|s|ing|ping|ping up)? (?:\\w+ ){0,4}(?:gems?|jewels?|cand(?:y|ies)|tiles?|colou?rs?|fruits?|shapes|bubbles|sweets|crystals|diamonds|icons|dots)'],
      ['(?:three|3|four|4|five|same) (?:in|of) a (?:row|line|kind|colou?r)', '(?:line|lining|lines|lined) up (?:three|3|four|4)', '(?:three|3|four|two|2) (?:or more )?(?:of the )?(?:same|identical|matching)(?: \\w+)?', '(?:same|matching) (?:colou?rs?|shapes?|symbols?|ones)', 'swap(?:s|ping)? (?:them|two|2|neighbou?rs|places)(?: \\w+)?', 'by swapping(?: them)?', '(?:bubbles?|balls?|ones) (?:that )?(?:are )?hang(?:ing)? (?:from|on) the (?:ceiling|top)', '(?:burst|pop)(?:s|ing)? in (?:bunches|groups|clusters)', 'chain reactions?', 'cascad(?:e|es|ing)'],
      ['(?:shapes?|blocks?|pieces|bricks|squares) (?:\\w+ )?(?:fall(?:s|ing)?|drop(?:s|ping)?|come|coming|stack)(?: down| from)?', 'falling (?:shapes?|blocks?|pieces|bricks|squares)', '(?:fill|clear|complete|finish|make)(?:s|ing)? (?:the |a |up |up the |full |whole |entire )*(?:rows?|lines?|board|trays?)', '(?:rows?|lines?) (?:\\w+ )?(?:disappears?|vanish(?:es)?|clears?|explodes?|dissapp?ears?)', 'rotat(?:e|es|ing) (?:the )?(?:shapes?|blocks?|pieces|tiles)'],
      ['merg(?:e|es|ing)(?: \\w+)?', 'combin(?:e|es|ing) (?:two |2 |the |same )*(?:\\w+ )?(?:numbers|tiles|items|fruits?|blocks|same|equal)', 'number (?:tiles?|games?|blocks)', 'board (?:with|of|full of) (?:\\w+ )?(?:colou?rs|gems|tiles|cand(?:y|ies)|jewels|crystals|symbols|numbers|fruits?)', '(?:gems?|jewels?|crystals?|cand(?:y|ies)|sweets|fruits?|diamonds) (?:\\w+ )?on (?:a|an|the|my) (?:\\w+ )?(?:grid|board|trays?)', '(?:gem|jewel|diamond|candy|crystal) (?:puzzles?|trays?)', 'think outside the box'],
      ['push(?:es|ing)? (?:the )?(?:boxes|crates)', 'solv(?:e|es|ing) (?:\\w+ )?puzzles?'],
      ['pull(?:s|ing)? (?:the |out )?pins?', 'connect(?:s|ing)? (?:the )?(?:\\w+ )?(?:pipes?|dots|wires|colou?rs|tiles)', 'sort(?:s|ing)? (?:the )?(?:\\w+ )?(?:colou?rs|balls|marbles|beads|water|tubes|screws|bottles)', 'in the (?:right|correct) order', 'unblock', 'sliding (?:blocks?|tiles?|puzzle)', 'merge(?:s|ing)? (?:the |two |same )?\\w+', 'mirrors? and lasers?|lasers? and mirrors?', 'slide (?:the )?(?:blocks?|tiles?)'],
    ],
    abroad: ['drei in einer reihe', 'tres en raya', 'trois en ligne', 'rompecabezas', 'quebra ?cabecas?', 'casse tete', 'ratsel(?:spiel)?', 'puzle', 'juego de (?:caramelos|gemas)', 'головоломк[^ ]+', 'три в ряд', 'bulmaca',
      'drei gewinnt', '(?:drei|vier|3|4) (?:gleiche|edelsteine|juwelen|steine|bonbons)(?: \\w+){0,3} (?:reihe|linie)', '(?:edelsteine|juwelen|steine|bonbons|kristalle) (?:tauschen|vertauschen|verbinden)', '(?:tausche|vertausche|verbinde)n? (?:\\w+ )?(?:edelsteine|juwelen|steine|bonbons|kristalle)', 'knobelspiel', 'denkspiel',
      '(?:unir|juntar|alinear|combinar|conectar) (?:\\w+ )?(?:tres|3|cuatro|gemas|joyas|caramelos|fichas)(?: \\w+)?', '(?:intercambi[ao]r?|cambiar) (?:\\w+ )?(?:gemas|joyas|caramelos|fichas)', '(?:tres|3) (?:gemas|joyas|caramelos|fichas) iguales', '(?:tres|3) en linea',
      '(?:juntar|combinar|alinhar|combine) (?:\\w+ )?(?:tres|3|joias|doces|pecas)(?: \\w+)?', '(?:troque|trocar) (?:\\w+ )?(?:joias|gemas|doces|pecas)', '(?:tres|3) (?:joias|gemas|doces|pecas) iguais',
      'aligner? (?:\\w+ )?(?:trois|3|quatre|bijoux|gemmes|bonbons|pierres)(?: \\w+)?', '(?:echanger|echange) (?:\\w+ )?(?:bijoux|gemmes|bonbons|pierres)(?: precieuses)?', 'jeu de (?:reflexion|bonbons|bijoux)',
      'rompicapo', '(?:allinea(?:re)?|allinei|abbina(?:re)?|unisci|unire) (?:\\w+ )?(?:tre|3|gemme|gioielli|caramelle)(?: \\w+)?', '(?:scambia(?:re)?) (?:\\w+ )?(?:gemme|gioielli|caramelle)', '(?:tre|3) (?:gemme|gioielli|caramelle) uguali',
      '(?:собира|собер|состав)[^ ]* (?:\\S+ )?(?:три|3) (?:одинаков|камн|кристал|конфет)[^ ]*', '(?:меня|переставля)[^ ]* (?:\\S+ )?(?:камн|кристал|конфет|самоцвет)[^ ]*(?: местами)?', '(?:три|3) одинаков[^ ]*',
      '(?:uc|3) (?:tas|sekeri?|mucevheri?|elmas|ayni)[^ ]*(?: eslestirme[^ ]*)?', '[^ ]*eslestirme (?:oyun[^ ]*|bulmaca[^ ]*)', 'zeka oyunu',
      'gra logiczna', 'uk[lł]adank[^ ]*', 'lamiglowk[^ ]*', '(?:polacz|połącz|łącz|dopasuj) (?:trzy|3|klejnoty|cukierki)(?: [^ ]+)?',
      'teka ?teki', 'mencocokkan (?:\\w+ )?(?:tiga|3|permata|permen)(?: \\w+)?', '(?:tiga|3) permata', 'xep (?:kim cuong|hinh|keo|ngoc)', 'xep (?:ba|3) vien[^ ]*(?: \\w+)?', 'giai do',
      '[^ ]*(?:三消|消消乐|消除游戏|益智)[^ ]*', '[^ ]*(?:パズル|三つ揃え|3つ揃え|マッチ3)[^ ]*', '[^ ]*宝石を(?:入れ替え|揃え|消)[^ ]*', '[^ ]*(?:퍼즐|캔디 ?크러쉬|애니팡|3매치)[^ ]*', '보석(?:을)? (?:\\S+ )?(?:개를 )?맞추[^ ]*'],
    about: [[2, 'mazes?', 'colou?rful (?:stones|gems|blocks|tiles)'], [1, 'solv(?:e|es|ing)', 'mirrors?'], [2, 'brains?', 'brainy', 'logic'], [2, 'gems?', 'jewels?'], [1, 'blocks?', 'tiles?', 'shapes?'], [1, 'cand(?:y|ies)', 'crystals?', 'bubbles?'], [1, 'riddles?'], [1, 'rows?', 'lines?', 'board', 'numbers?'], [1, 'colou?rs?'], [1, 'match(?:es|ing)?', 'swap(?:s|ping)?']],
    famous: [['sweet', 'jewel quest', 'candy crush(?: saga)?', 'bejewell?ed', 'puyo puyo', 'dr mario', 'royal match', 'gardenscapes', 'homescapes', 'toon blast', 'toy blast', 'suika(?: game)?', 'watermelon game', 'merge mansion', 'puzzle (?:bobble|quest|and dragons)', 'bust a move', 'cut the rope', 'two dots', 'triple town'], ['neon', 'tetris(?: effect)?', 'lumines', 'block ?blast'], ['plain', 'where\\W?s my water', 'screw jam', 'bubble bobble', 'monument valley', 'baba is you', 'woodoku', 'talos principle', 'zuma', 'peggle', 'world of goo', 'professor layton']],
    titles: ['the room', 'water sort', 'flow free', 'lemmings', 'the witness', 'threes', 'portal', 'columns', '1010', 'dots'],
    shop: [
      ['Spare tray', TRY, 'lives', 1, 25_000], ['Polishing cloth', SCORE, 'score', 1.2, 40_000],
      ['{a} chisel', 'Special gems pay 20% more and break two layers.', 'damage', 1.2, 350_000], ['Quick hands', 'Everything on the tray moves 10% faster.', 'speed', 1.1, 250_000], ['{a} cut', 'A new look for your gems.', 'skin', 1, 750_000],
    ],
    ranks: ['Collector', 'Gem cutter', 'Master jeweller'],
  },
  party: {
    near: ['runner', 'dash'],
    has: ['runner', 'racer'],
    does: [
      ['micro ?games?', 'party games?', 'mini ?games?', 'obstacle (?:courses?|rac(?:es?|ing)|runs?)', 'assault courses?', 'ninja warrior', 'battle of (?:(?:my|your|the|best) )?friends', 'game ?shows?', '(?:silly|funny|crazy|dumb|stupid) (?:games?|challenges|races?|competitions?|olympics)', 'elimination (?:rounds?|games?|shows?|races?)', 'knock ?out (?:\\w+ )?(?:races?|rounds?|games?|shows?)', 'wipeout (?:tv|show|course|style)'],
      ['(?:play|freeze|laser) tag', 'tag games?', 'sack races?', 'bumper cars?', 'simon says', '(?:lots|loads|bunch|series|collection|rounds) of (?:\\w+ )?(?:mini|small|tiny|short|silly|little|quick|dumb|stupid) ?(?:games?|challenges?|races)', 'short games', 'different (?:mini|small|silly) ?games', 'bouncy castles?', 'inflatables?', '(?:silly|crazy|wobbly) (?:\\w+ )?courses?'],
      ['(?:fail|lose|slow|last|fall|miss)(?:s|est)?(?: \\w+){0,2} (?:and )?(?:you are|you re|are|is|get|gets|your) (?:out|eliminated|kicked|knocked out)', '(?:kicked|knocked|thrown|eliminated|out|kicks? out|dropped)(?: out)? (?:every|each|after each|after every|per|the next) rounds?', '(?:get|gets|are|is) (?:eliminated|disqualified|kicked)', '(?:slowest|last|slow) (?:\\w+ ){0,2}(?:is|are|get|gets) (?:out|kicked|eliminated|knocked)(?: \\w+)?', 'half of (?:them|us|you|the \\w+) (?:go|goes|gets?|moves?) (?:on |through )?to (?:the )?next (?:level|round)', 'red light green light', 'musical chairs', 'tug of war', 'hot potato', 'hide and seek with \\w+'],
      ['wobbl(?:y|es?|ing)', 'rag ?dolls?', '(?:push|shove|knock|bump|throw|kick)(?:es|s|ing)? (?:\\w+ )?(?:each other|everyone|others|people|players|friends|opponents)(?: off| into| over| out| down| in| from)?(?: \\w+){0,2}', '(?:knock|push|hit|throw)(?:s|es|ing)? (?:you|them|people|players) (?:off|into|in|over|down)(?: \\w+){0,2}', '(?:knocked|pushed|bumped|shoved|thrown) (?:off|into|over)(?: \\w+){0,2}', '(?:clumsy|drunk|floppy|wobbly|silly) (?:\\w+ )?(?:people|beans|penguins|characters|guys|animals|racers|physics)'],
      ['shrinking (?:\\w+ )?(?:floors?|platforms?|tiles?)', '(?:funny|goofy|silly|rag ?doll|wobbly) physics', '(?:disappearing|vanishing|falling|collapsing|breaking) (?:floors?|tiles?|platforms?)', '(?:floors?|tiles?|platforms?) (?:that )?(?:disappears?|vanish(?:es)?|falls? away|drops?|breaks?)(?: under \\w+ \\w+)?', '(?:swinging|spinning|rotating|giant|rolling) (?:hammers?|bars?|logs?|floors?|balls?|boulders?|axes)', 'big (?:\\w+ )?(?:balls?|hammers?) (?:that )?(?:knock|hit|push|swing)(?:s|ing)?(?: \\w+)?'],
      ['(?:silly|funny|dumb|goofy) (?:costumes?|outfits?|hats)', 'jump(?:s|ing)? over the (?:\\w+ )?(?:bar|rope|log)', 'last (?:one|man|player) (?:still )?on (?:the |top )?(?:\\w+ )?(?:platform|floor|ice|hill|tiles?)?'],
      ['pass(?:es|ing)? the (?:bomb|potato)', 'last one (?:with|holding) (?:it|the \\w+)', 'king of the hill', 'capture the flag', 'dodge ?balls?'],
    ],
    abroad: ['juego de fiesta', 'minijuegos?', 'mini ?jeux', 'party ?spiel(?:e)?', 'minispiele', 'carrera de obstaculos', 'parcours? d obstacles?', 'hindernislauf', 'мини ?игр[^ ]*'],
    about: [[1, 'slippery', 'slides?', 'foam', 'teams?'], [1, 'knock ?outs?'], [2, '(?:[2-6]0|thirty|forty|twenty) (?:players|people|racers|contestants)', 'costumes?'], [2, 'part(?:y|ies)'], [2, 'contestants?'], [1, 'friends?', 'loads of people', '(?:lots of|many|30|thirty|40|forty|50|60|twenty) (?:players|people|racers)'], [1, 'silly', 'chaos', 'chaotic', 'funny', 'clumsy', 'drunk', 'hilarious'], [2, 'jelly beans?'], [1, 'jell(?:y|ies)', 'beans?'], [1, 'qualify', 'eliminat(?:ed|ion)', 'out'], [1, 'rounds?', 'challenges?']],
    famous: [['sweet', 'ultimate knockout', 'epic minigames', 'happy wheels', 'fall ?guys', 'stumble ?guys', 'mario party', 'gang beasts', 'human fall flat', 'party animals', 'pummel party', 'wario ?ware', 'eggy party', 'crash bash', 'raving rabbids', 'ultimate chicken horse', 'bomberman', 'crab game'], ['plain', 'boomerang fu', 'rubber bandits', 'octodad', 'heave ho', 'squid games?', 'takeshi\\W?s castle', 'takeshis?', 'total wipeout', 'mr ?beast', 'american gladiators', 'american ninja warrior', 'it s a knockout']],
    titles: ['move or die', 'duck game', 'moving out'],
    shop: [
      ['Second invitation', TRY, 'lives', 1, 25_000], ['Confetti cannon', SCORE, 'score', 1.2, 40_000],
      ['Grippy socks', 'Run 8% faster.', 'speed', 1.08, 350_000], ['Big mittens', 'Shove 20% harder.', 'damage', 1.2, 300_000], ['{a} costume', 'A new look for your racer.', 'skin', 1, 750_000],
    ],
    ranks: ['Regular guest', 'Life of the party', 'Host'],
  },
  rhythm: {
    near: ['dash', 'puzzle', 'runner'],
    does: [
      ['rhythm(?: games?)?', 'music(?:al)? games?', 'danc(?:e|es|ing) (?:battles?|games?|offs?|fights?|competitions?|contests?)', 'karaoke', 'djs?(?: (?:games?|sim(?:ulator)?s?))?', 'rap battles?'],
      ['note highways?', 'behind the (?:decks?|turntables?|dj booth)', 'turn ?tables?', 'lip ?sync(?: \\w+)?', 'dance ?floors?'],
      ['(?:hit|press|follow)(?:s|ing)? (?:the |right )?arrows?', '(?:hit|catch|play|tap|press) (?:the |falling )?(?:right )?notes', '(?:to|on|with|match|follow|feel|keep|hit|of|off) the (?:beat|music|rhythm)', '(?:in|on) (?:the )?(?:time|beat|rhythm|sync) (?:with|to|and)(?: (?:the|my|your|a))?(?: \\w+){0,2}', 'on (?:the )?beat', '(?:beat|bass) drops?', '(?:wait for|drop|before) the (?:beat|drop|bass)', '(?:to|on) the (?:rhythm|tune) of'],
      ['when (?:the |two )?(?:circles?|rings?|lines?) (?:close|closes|meet|meets|overlap|overlaps|line up|cross)', 'note charts?', '(?:notes|arrows|beats) (?:\\w+ )?(?:fall|come|slide|fly|scroll|move|drop|rain)(?:s|ing)?(?: (?:down|towards?|at|to|in|from|past|closer))?(?: \\w+)?', 'press(?:es|ing)? (?:\\w+ ){0,3}(?:in time|on time|at the right (?:time|moment)|exactly(?: when)?|when (?:it|they|the)(?: \\w+){0,2})', 'tap(?:s|ping)? (?:\\w+ ){0,3}(?:in time|on time|to the \\w+|on (?:the )?beat|at the right (?:time|moment)|when (?:it|they|the))', '(?:right|exact|perfect) (?:timing|moment)', 'exactly when (?:it|they|the)(?: \\w+)?'],
      ['beat ?box(?:es|ing|ers?)?', 'conduct(?:s|ing|ors?)?', 'drum(?:s|ming|mers?)?(?: (?:battles?|solos?|kits?))?', 'guitars?(?: solos?)?', 'pianos?', 'violins?', 'orchestras?', 'conductor of an orchestra', '(?:my|your|our|the|a|phonk|techno|house|trap|rap|dance|music|edm|same) (?:\\w+ )?(?:songs?|playlists?|mixtapes?)', '(?:phonk|techno|house|trap|rap|dance|music|edm|hardstyle|lofi) tracks?', '(?:rock|metal|boy|garage) ?bands?', 'play(?:s|ing)? (?:\\w+ )?concerts?'],
    ],
    abroad: ['juego de (?:ritmo|musica|baile)', 'ritmo', 'rythme', 'jeu (?:musical|de danse|de rythme)', 'rhythmusspiel', 'musikspiel', 'tanz(?:en|spiel)?', 'bailar', 'baile', 'danser', 'canciones?', 'ритм[^ ]*', 'музык[^ ]+', 'танц[^ ]+'],
    about: [[1, 'sync', 'jam(?:ming)?', 'mic', 'microphone'], [2, 'choirs?', 'anthems?', 'instruments?', '(?:rock|pop) ?stars?'], [1, 'clap(?:s|ping)?', 'headbang\\w*', 'lyrics', 'combo counter'], [2, 'bpm', 'tempo', 'break ?danc\\w+', 'choreograph\\w+', 'moon ?walk'], [2, 'music(?:al)?', 'songs?', 'techno', 'phonk', 'edm', 'dubstep', 'k ?pop', 'hip ?hop', 'melod(?:y|ies)', 'tunes?'], [2, 'danc(?:e|es|ing|ers?)'], [1, 'beats?', 'rap(?:s|pers?|ping)?'], [1, 'disco', 'night ?clubs?', 'concerts?', 'bands?', 'raves?', 'festivals?'], [1, 'sing(?:s|ing|ers?)?'], [2, 'crowds? (?:goes|go|cheers?|dances?|dancing|screams?|jumps?|jumping|happy|wild)(?: \\w+)?', '(?:everybody|everyone|people|the club) (?:goes|go|dances?|dancing) ?(?:nuts|wild|crazy)?'], [1, 'club', 'crowds?', 'stages?'], [1, 'arrows?', 'notes?', 'timing', 'press(?:es|ing)?', 'tap(?:s|ping)?']],
    famous: [['neon', 'cytus', 'deemo', 'arcaea', 'project sekai', 'fortnite festival', 'elite beat agents', 'donkey konga', 'clone hero', 'bpm bullets per minute', 'djmax', 'tap tap revenge', 'guitar hero', 'beat ?saber', 'dance dance revolution', 'ddr', 'just dance', 'friday night funk(?:in|ing|y)?', 'fnf', 'piano tiles', 'magic tiles(?: 3)?', 'osu', 'audiosurf', '(?:crypt of the )?necrodancer', 'muse dash', 'taiko(?: no tatsujin)?', 'rhythm heaven', 'parappa(?: the rapper)?', 'hatsune miku', 'project diva', 'beat ?mania', 'dj hero', 'sing ?star', 'incredibox', 'sprunki', 'a dance of fire and ice', 'patapon', 'metal hellsinger', 'hi fi rush', 'trombone champ']],
    titles: ['love live', 'rock band', 'thumper'],
    shop: [
      ['Encore', TRY, 'lives', 1, 25_000], ['Front row crowd', SCORE, 'score', 1.2, 40_000],
      ['{a} amplifier', 'Good hits fire up the crowd 20% more.', 'damage', 1.2, 350_000], ['Steady hands', 'Start each song with 25 more health.', 'health', 25, 300_000], ['{a} lights', 'A new look for your stage.', 'skin', 1, 750_000],
    ],
    ranks: ['Opening act', 'Resident', 'Headliner'],
  },
  city: {
    near: ['racer', 'fps'],
    has: ['fps'],
    does: [
      ['heist games?', 'gang wars?', 'turf wars?', 'road ?trips?', '(?:pizza|food|parcel|package|drug|newspaper) deliver(?:y|ies)', '(?:police|cop|car|high speed) chases?', 'outrun(?:s|ning)? (?:the )?(?:cops|police)', 'open worlds?(?: (?:city|cities|town|driving|crime|games?))?', 'open (?:map|city|town)', '(?:whole|entire) (?:map|city|town) (?:is )?open', 'free ?roam(?:ing)?', '(?:sandbox|crime|gangster) (?:city|sandbox|games?)', '(?:taxi|cab|bus|truck|getaway|delivery|uber|van) ?(?:drivers?|driving|sim(?:ulator)?s?|games?)', 'driving (?:games?|sim(?:ulator)?s?)', 'cops and robbers'],
      ['gangster (?:life|simulator|game|story)', 'life (?:as|of) a (?:gangster|criminal|cop|taxi driver)', 'roam(?:s|ing)? (?:a?round |freely |through |in |the )*(?:a |the |my )?(?:city|town|streets|world|map|neighbou?rhood|freely)', '(?:walk|drive|cruise|cruising|wander)(?:s|ing)? (?:a?round|through) (?:a |the |my |your )?(?:\\w+ )?(?:city|town|streets|neighbou?rhood|world|map)', 'go (?:anywhere|wherever)', 'do (?:whatever|anything) (?:i|you) want', 'life in the (?:big )?city'],
      ['throw(?:s|ing)? (?:the )?(?:news)?papers', '(?:be|play|life of|i am|i m) (?:as )?(?:a |the )?(?:\\w+ )?(?:cop|police officer|taxi driver|gangster|courier)', 'haul(?:s|ing)? (?:\\w+ )?(?:cargo|goods|freight)', 'news ?paper boy', 'taxis?', 'cabs?', 'cabb(?:y|ies)', '(?:pick(?:s|ing)? up|drop(?:s|ping)? off|drive|driving) (?:\\w+ )?(?:passengers?|customers?|tourists?|people|clients?)', 'deliver(?:y|ies|s|ing)?(?: (?:\\w+ )?(?:pizzas?|food|parcels?|packages?|boxes|newspapers?|mail))?', 'tow(?:s|ing)? (?:\\w+ )?(?:cars?|trucks?)', 'uber(?: eats)?', 'door ?dash', 'post ?m[ae]n', 'paper ?boy', '(?:small|odd|little|random|shady|side|weird) (?:jobs|missions|gigs|errands)', 'do(?:es|ing)? (?:\\w+ )?(?:jobs|missions|errands)(?: for)?(?: \\w+)?', 'rac(?:e|ing) the clock to deliver'],
      ['getaways?', '(?:cops?|police) (?:chas(?:e|es|ing)|come|comes|coming|after|behind|show up|catch|hunt|are|follow)(?: \\w+)?', '(?:bank |train |casino |jewel(?:ry)? )?(?:heists?|robber(?:y|ies))', 'rob(?:s|bing)? (?:a |the |some )?(?:banks?|shops?|stores?|casinos?|trains?|people)', '(?:escape|evade|lose|dodge|shake|avoid|flee)(?:s|ning|ing)? (?:from )?(?:the |all the )?(?:cops|police|feds|heat|helicopters?)', '(?:run|running|get|gets|go|goes) (?:away )?from (?:the )?(?:cops|police|feds)', '(?:chased|hunted|followed) by (?:the )?(?:cops?|police|feds)', 'wanted (?:levels?|stars?)', '(?:five|5) stars? wanted'],
      ['(?:switch|swap|chang)(?:es?|s|ing)? (?:the )?(?:cars|vehicles)', '(?:steal|hijack|jack)(?:s|ing)? (?:a |any |the |some |every |people s )?(?:\\w+ )?(?:cars?|trucks?|bus(?:es)?|vehicles?|bikes?)', 'car ?(?:jack(?:s|ing|ers?)?|thief|thieves|theft)', '(?:jump|get|hop|climb)(?:s|ing)? (?:in|into|out of|off|on)(?:to)? (?:any |every |a |the |your |my |all )*(?:\\w+ )?(?:cars?|vehicles?|bikes?|trucks?)(?: (?:i|you) (?:want|see|like))?', 'any (?:car|vehicle) (?:i|you) (?:want|see|like)', 'drive (?:any|every|all) (?:the )?(?:cars?|vehicles?)'],
      ['(?:pizza|food|paper|newspaper|parcel|mail|package) (?:boys?|guys?|deliver(?:y|ies)|drivers?|couriers?|riders?)', 'in a busy (?:town|city)', 'or (?:it s|its) free'],
    ],
    abroad: ['mundo abierto', 'mundo aberto', 'monde ouvert', 'offene welt', 'taxista', 'repartidor(?:a)?(?: de \\w+)?', 'entregador', 'livreur', 'livraisons?', 'lieferant', 'pizzabote', 'policia', 'polizei', 'открыт[^ ]+ мир[^ ]*', 'такси'],
    about: [[1, 'tourists?', 'steal(?:s|ing)?'], [2, '(?:around|round|across) (?:the )?(?:town|city)', '(?:big|coastal|living|whole) city', 'limos?', 'undercover', 'protection money'], [2, 'driv(?:e|es|ing|ers?)', 'truckers?', 'chauffeurs?', 'cargo', 'smuggl(?:e|es|ers?|ing)', 'ambulances?', 'fire ?trucks?', 'police officers?'], [2, 'passengers?', 'fares?', 'couriers?'], [2, 'trucks?', 'lorr(?:y|ies)'], [1, 'bus(?:es)?', 'vans?'], [2, 'gangsters?', 'gangs?', 'mafia', 'mobsters?', 'crimes?', 'criminals?', 'drug (?:dealers?|lords?)', 'thugs?'], [1, 'cit(?:y|ies)', 'towns?', 'traffic', 'downtown', 'streets?'], [1, 'cops?', 'police'], [1, 'missions?', 'jobs?', 'tips'], [1, 'riders?']],
    famous: [['neon', 'gta(?: (?:\\d|v|iv|vi|sa|online|rp|san andreas|vice city))?', 'grand theft auto', 'san andreas', 'vice city', 'cyberpunk 2077', 'watch dogs', 'saints row', 'sleeping dogs', 'yakuza', 'driver san francisco', 'scarface', 'payday 2'], ['plain', 'emergency hamburg', 'police simulator', 'gangstar(?: vegas)?', 'payback 2', 'taxi life', 'true crime streets', 'peaky blinders', 'the godfather', 'roblox jailbreak', 'crazy taxi', 'simpsons (?:hit and run|game)', '(?:euro|american) truck(?: simulator)?', 'ets2', 'bus simulator', 'snow ?runner', 'lego city undercover', 'goat simulator', 'death stranding', 'la noire'], ['desert', 'red dead(?: redemption)?', 'rdr ?2?']],
    titles: ['the getaway', 'jailbreak', 'prototype', 'infamous', 'cyberpunk', 'hit and run', 'just cause', 'brookhaven', 'bully', 'driver', 'postal', 'mafia', 'paperboy'],
    shop: [
      ['Roadside help', TRY, 'lives', 1, 25_000], ['Local hero', SCORE, 'score', 1.2, 40_000],
      ['{a} engine', 'Everything you drive is 8% faster.', 'speed', 1.08, 400_000], ['Strong bumper', 'Start each run with 25 more health.', 'health', 25, 300_000], ['{a} bomber jacket', 'A new look for your driver.', 'skin', 1, 750_000],
    ],
    ranks: ['Local', 'Dispatcher', 'Harbour boss'],
  },
  cards: {
    near: ['tactics', 'puzzle', 'runner'],
    has: ['tactics', 'survivors'],
    does: [
      ['(?:trading |collectible |playing |battle )?cards? (?:games?|battles?|duels?|battlers?|fights?|rpgs?)', '(?:trading|collectible|playing) cards?', '(?:rogue ?(?:like|lite) )?deck ?build(?:s|ers?|ing)?(?: games?)?', '(?:t|c)cgs?', 'turn based (?:strategy )?card (?:games?|battles?|battlers?|duels?|combat|rpgs?)'],
      ['cards?', 'build(?:s|ing)? (?:a |your |the |my )?(?:\\w+ )?decks?', 'decks?(?: of (?:\\w+ )?cards?)?', '(?:strategy|duels?|battles?|fight(?:s|ing)?) with (?:\\w+ )?cards'],
      ['hand of (?:\\d|three|four|five|six|seven)(?: cards)?', 'play(?:s|ing)? (?:minions|creatures|spells)(?: (?:and|or) (?:minions|creatures|spells))?', 'pick one of (?:three|3) cards', 'cards? after (?:each|every) \\w+', '(?:in|from) (?:your|my|the) hand', 'cards? costs? \\w+', 'draw(?:s|ing)? (?:\\w+ ){0,2}cards?', 'draw(?:s|ing)? (?:one|1|a new one|two|2) (?:every|each|per) turn', '(?:play|collect|win|get|earn|trade|unlock)(?:s|ing)? (?:\\w+ ){0,2}cards?', 'for your deck', 'mana(?: (?:crystals?|cost|points))?', 'card packs?', '(?:creature|spell|monster) cards?'],
    ],
    abroad: [
      '(?:juego|jogo|duelo|batalla|batalha) de cartas', 'cartas', 'baraja', 'naipes', 'baralho', 'jeu de cartes', 'cartes', '(?:gioco|duello) di carte', 'carte (?:da gioco|collezionabili)', 'mazzo di carte',
      '(?:sammel)?karten(?:spiele?|duelle?|kampf|schlacht)?', 'deck bauen', 'карточ[^ ]+', 'карты', 'колод[^ ]*', 'kart (?:oyun|savas|duello|deste)[^ ]*', 'karcian[^ ]*', 'tali[^ ]+ kart',
      '(?:game|permainan|duel|pertarungan) kartu', 'the bai', '(?:لعبة|العاب|ألعاب) (?:ورق|بطاقات|كروت)', '[^ ]*(?:卡牌|集换式|组牌)[^ ]*', '[^ ]*(?:カードゲーム|カードバトル|デッキ構築|デッキを組)[^ ]*', '카드 ?(?:게임|배틀|대전|배틀러)[^ ]*', '덱 ?(?:빌딩|빌더|구성)[^ ]*',
    ],
    about: [[2, 'jokers?'], [1, 'energy', 'your opponent'], [1, 'magic', 'spells?'], [2, 'summon(?:s|ed|ing)?'], [1, 'creatures?', 'minions?'], [1, 'duels?'], [1, '\\d+ (?:life|hp|health)(?: points)?'], [1, 'gym (?:leaders?|boss(?:es)?)']],
    famous: [['jungle', 'magic the gathering', 'mtg', 'pok[eé]mon(?: (?:tcg|cards?|pocket|trading cards?|trading card game))?', 'pikachu', 'charizard', 'legends of runeterra', 'lorcana'], ['dark', 'yu\\W?gi\\W?oh', 'blue eyes white dragon', 'exodia', 'slay the spire(?: \\d)?', 'inscryption', 'gwent', 'monster train', 'griftlands', 'shadowverse'], ['plain', 'star wars unlimited', 'one piece (?:tcg|card game)', 'duel masters', 'faeria', 'sorare', 'gods unchained', 'mtga?', 'digimon(?: tcg)?', 'hearth ?stone', 'clash royale', 'balatro', 'marvel snap', 'triple triad', 'wildfrost', 'exploding kittens', 'cards against humanity', 'top trumps']],
    titles: ['uno', 'artifact', 'sts'],
    // Never random packs or boosters for the coin: that would be gambling.
    shop: [
      ['Fresh start', TRY, 'lives', 1, 25_000], ['Curious audience', SCORE, 'score', 1.2, 40_000],
      ['{a} ink', 'Your creatures do 25% more damage.', 'damage', 1.25, 400_000], ['Oak table', 'Start each duel with 25 more health.', 'health', 25, 300_000], ['{a} card backs', 'A new look for your cards.', 'skin', 1, 750_000],
    ],
    ranks: ['Apprentice', 'Duellist', 'Archivist'],
  },
}

/** Kinds of games the library has nothing for, with the template that is the least work to change. */
export const ELSEWHERE: [near: TemplateId, points: 2 | 4, ...words: string[]][] = [
  ['cards', 4, 'slot ?machines?', 'slots', 'poker', 'solitaire', 'blackjack', 'casinos?', 'roulette', 'gambl(?:e|es|ing)', 'bett?ing', 'bets?', 'bingo', 'lottery', 'scratch cards?', 'coin ?flip(?:s|ping)?', 'dice', 'plinko', 'spin the wheel', 'wheel of fortune', 'jackpots?', 'coin master', 'clover ?pit'],
  ['tactics', 4, 'board games?', 'domino(?:es)?', 'league of legends', 'dota(?: 2)?', 'mobas?', 'monopoly', 'catan', 'ludo', 'connect four', 'tic ?tac ?toe', 'rock paper scissors'],
  ['puzzle', 4, 'word games?', 'words? (?:puzzles?|search)', 'crosswords?', 'wordle', 'scrabble', 'hangman', 'spelling', 'trivia', 'quiz(?:zes)?', '(?:multiple choice|answer) questions?', 'hidden objects?', 'spot the difference', 'typing', 'math(?:s)? (?:games?|quiz|problems)', 'fruit ninja', 'whack a mole', 'akinator', 'answer(?:s|ing)? (?:\\w+ )?(?:questions?|riddles?)', '(?:only|just|answer|about|the|\\d+) questions', '(?:personality|iq) tests?', '(?:meme|name|image|logo|nft|\\w+ card) (?:generator|maker|contest|creator)s?', 'chat ?bots?', 'ai girlfriend', 'virtual girlfriend'],
  ['puzzle', 4, 'draw(?:s|ing)? (?:and|the others|something|a picture|pictures|it)(?: guess)?', 'pictionary', 'skribbl(?: ?io)?', 'painting', 'drawing', 'colou?ring', '(?:others|people|players|everyone|you|friends) (?:have to |must |try to )?guess(?:es|ing)?', 'guess(?:es|ing)? (?:the|what|if|which|where|who|how|whether)', 'geo ?guess(?:e?r|ing)?', 'charades', 'predict(?:s|ion|ions|ing)?', 'tarot(?: cards?| \\w+)?', 'horoscopes?', 'fortune tellers?', '(?:goes|go|going) up or down', 'art galler(?:y|ies)', '(?:rate|judge)s? (?:it|them|my \\w+|each other)'],
  ['farm', 4, 'virtual pets?', 'pet sim(?:ulator)?s?', 'catch (?:monsters|creatures|em all)', '(?:monster|creature) (?:tam|catch|collect)(?:ers?|ing)', 'tamagotchi', '(?:rais|hatch|tam)(?:es?|s|ing)? (?:(?:a|an|your|my|baby|little|cute) )*(?:dragons?|pets?|dinosaurs?|creatures?|monsters?)'],
  ['farm', 4, 'dat(?:e|es|ing)(?: sims?)?', 'romanc(?:e|es|ing)', 'flirt(?:s|ing)?', 'love story'],
  ['party', 4, 'dress(?:ing)? ?up', 'outfits?', 'make ?up', 'make ?overs?', 'fashion(?: show)?', 'dress to impress', 'infinity nikki', 'hair ?(?:styles?|dress\\w+|cuts?)', 'catwalk'],
  ['tycoon', 4, 'life sim(?:ulator)?s?', '(?:the )?sims(?: \\d)?', '(?:city|colony) ?(?:build(?:ers?|ing)|sims?)', 'sim ?city', 'cities skylines', 'build(?:s|ing)? (?:(?:a|an|your|my|the|up|own) )*(?:\\w+ )?(?:city|cities|towns?|colony|kingdom)', 'colony', '(?:stock|crypto|day|stock market) ?trad(?:ing|ers?)(?: \\w+)?', 'trading sim(?:ulator)?s?', '(?:simulate )?(?:the )?stock market', 'buy low(?: \\w+){0,2}', 'god games?'],
  ['horror', 4, 'visual novels?', 'text (?:based|adventures?|messages)', 'interactive (?:story|fiction|movie|novel)', 'murders?(?: mystery)?', 'myster(?:y|ies)', 'detectives?', 'walking simulators?', 'who ?dun+ ?it', 'who (?:did it|the killer is|is the killer)', '(?:question|interrogate|accuse)(?:s|ing)? (?:\\w+ )?(?:suspects?|witness(?:es)?)', 'suspects?', '(?:lots of |only |just )?dialogues?', 'choose your own adventure', 'choices matter'],
  ['party', 4, 'social deduction', 'among us', 'imp[oa]st[eo]rs?', 'town of salem', 'werewolf game', 'dodge ?ball', '(?:people|everyone|players|ppl|we|community|holders) votes?', 'vot(?:es|ing)', 'jack ?box', 'kahoot', 'chat ?rooms?', 'meta ?verse', 'mafia (?:\\w+ )?game', 'who is lying', 'club penguin', 'olympics?(?: games)?', 'triathlon'],
  ['survivors', 4, 'pac ?man', 'snake game', 'classic snake', '(?:agar|slither|hole|snake) ?io'],
  ['towers', 4, 'clash of clans'],
  ['football', 4, 'tennis', 'baseball', 'volley ?ball', 'cricket', 'ping pong', 'rugby', 'water polo', 'badminton', 'dodge ?ball', '(?:street |beach )?basket ?ball(?: games?)?', 'b ?ball', '(?:street )?hoops', '(?:three|3) point contest', '(?:ice |field |street |air |roller )?hockey(?: games?)?', 'hand ?ball', 'lacrosse', 'american football(?: games?)?', 'baloncesto', 'basquete?', 'eis ?hockey', 'баскетбол[^ ]*', 'хоккеи',
    'nba(?: (?:jam|street|2k ?\\d*))?', '2k2\\d', 'nhl(?: \\d+)?', 'super bowl', 'nfl', 'madden(?: \\d+)?', 'retro bowl', 'blitz the league', 'haikyuu', 'dunkers', 'slam dunk anime', 'space jam', 'mighty ducks', 'lebron(?: james)?', 'michael jordan', 'kobe bryant', 'steph(?:en)? curry', 'shaq', 'gretzky'],
  ['football', 4, 'touch ?downs?', 'quarter ?backs?', 'free ?throws?', 'slam ?dunks?', 'dunk(?:s|ing|ed)?', 'shoot(?:s|ing)? hoops?', 'three pointers?', 'alley ?oops?', 'power ?plays?', '(?:shoulder|body) checks?', '(?:ice )?rinks?', 'pucks?'],
  ['golf', 4, 'angry birds', 'pinball', 'pong', 'arkanoid', 'brick ?breakers?', 'break(?:s|ing)? (?:the |all (?:the )?)?bricks? with (?:a |the |your )?(?:ball|paddle)', 'break ?out', 'darts', 'archery', 'curling'],
  ['dash', 4, 'flappy(?: \\w+)?'],
  ['skies', 4, 'submarines?', 'air traffic control'],
  ['tanks', 4, 'godzilla', 'king kong', 'kaijus?', 'sail(?:s|ing|ors?)?'],
  ['racer', 4, 'skateboard(?:s|ing|ers?)?', 'skat(?:e|es|ing|ers?)', 'tony hawk\\W?s?', 'snowboard(?:s|ing|ers?)?', 'ski(?:s|ing|ers?)?', 'ski jump(?:s|ing)?', 'surf(?:s|ing|ers?)?', 'sled(?:s|ding)?'],
  ['racer', 4, 'horse ?rac(?:es?|ing)', 'trains? (?:drivers?|conductors?|simulators?)'],
  ['boatrace', 2, 'boats?'],
  ['racer', 2, `ships?(?! .*${VACUUM})(?<!${VACUUM} .*)`, 'trains?', 'railways?', 'horses?'],
]

/** Famous names that are also ordinary words. Like titles, they count only where a title stands. */
export const ORDINARY = new Set(['doom', 'quake', 'halo', 'destiny(?: 2)?', 'uncharted', 'burnout(?: paradise)?', 'wipeout', 'hades(?: 2)?', 'civilization', 'satisfactory'])

/** Phrases that contain one of the words above and mean something else. */
export const MISREAD = [
  '(?:human|alien|elven|master|dying|ancient|rat|arms) races?', 'races? (?:of|against) (?:the )?(?:time|clock|elves|orcs|people|beings|creatures)', '(?:presidential|mayoral|election) race',
  'jump(?:s|ing)? (?:in|into|out)', 'runner beans?', 'car parks?', 'runs? (?:a|an|your|my|their|his|her|the)', 'blade runner', 'front ?runner', 'bull runs?', 'swing(?:s|ing)? (?:a|an|your|his|her|the)',
  'climb(?:s|ing)? (?:up )?(?:the |your way up the )?(?:\\w+ )?(?:ranks?|ladder|leader ?boards?)', 'climb(?:s|ing)? (?:up )?to (?:the )?(?:top|champion|fame|power)', '(?:trading|social|crypto|streaming|launch|gaming|this|your) platforms?',
  'hear me out', '(?<= (?:shooter|fps|football|platformer|runner) (?:set )?(?:on|in|at) (?:a|the) )rac(?:e|ing) (?:tracks?|circuits?)', '(?:football|soccer) (?:coins|hooligans?|ultras|mascots?)', 'wen (?:lambos?|ferraris?|moon|game|launch)', '(?:mak(?:e|es|ing)|earn(?:s|ing)?) money(?! (?:to|and) (?:buy|expand|open|hire|upgrade))', 'life ?hacks?', 'doom ?scroll(?:s|ing)?', 'shooting stars?', 'shoot(?:s|ing)? (?:up )?(?:to|for) the (?:moon|stars|sky)', 'photo ?shoots?', 'shoot(?:s|ing)? (?:photos?|pictures?|films?|movies?|a (?:film|movie))', 'glue guns?',
  'driv(?:e|es|ing) (?:me |you |him |her |everyone )?(?:crazy|mad|insane)', 'driv(?:e|es|ing) (?:up )?(?:the )?(?:prices?|volume|demand|value|fees|trading|engagement|holders)', 'boxing day',
  '(?:own|my|like a|office|mob|crime) boss', 'boss of', 'cod(?= .*(?:fish|salmon|tuna|trawler|chips))', '(?<=(?:fish|salmon|tuna|trawler|chips).* )cod',
  '(?:fish|think|septic|gas|water) tanks?', 'tank tops?', '(?:fire|freedom|crime|bull) ?fighters?', '(?:credit|debit|graphics|gift|report|business|birthday|greeting|christmas|post|score|sim) ?cards?', 'house of cards', 'karten lesen', '(?:on|below|upper|poop) deck', 'deck of (?:a|the) (?:\\w+ )?(?:ship|boat)',
  'beat(?:s|ing)? (?:up|them|him|her|everyone|everybody|everything|all|each|other|others|\\d+|(?:the|a|an|your|my|his|their|every) (?!beat|music)\\w+)', '(?:friend|game|idea|one) of mine', 'land mines?', 'baseball bats?', 'marble (?:statues?|floors?|columns?|temples?|halls?)', 'political part(?:y|ies)', 'part(?:y|ies) of',
  '(?:the|in|at|from|item|coin|upgrade|weapon|skin|in ?game) shops?', 'shops? (?:where|to|for) (?:you |we |players |they )?(?:can )?(?:buy|spend|upgrades?|items)', '(?:a|the|old|tall|abandoned|office|burning|apartment|this|from|to) buildings?',
  '(?:loud|good|cool|epic|nice|great|background) music', 'wall street', 'street (?:food|art)', '(?:bear|mouse) traps?', 'crash courses?', 'power ?plants?',
  '(?:aura|yield|airdrop|engagement|server|troll|click|content) farm(?:s|ing|ers?)?', 'farm(?:s|ing)? (?:xp|likes|followers|airdrops?|aura|engagement|points|yield)', '(?:sell|sells|selling|buy|dump) (?:the |their |my |your )?(?:coins?|tokens?|bags?|dips?|tops?)',
  '(?:set(?:s|ting)? up|buy(?:s|ing)?|place|put|blow(?:s|ing)?|air|cooling|electric|ceiling) (?:\\w+ )?fans?', 'fans? (?:that |which )?blow(?:s|ing)?', '(?:islands?|mountains?|castles?) (?:that |which )?(?:fly|float)',
  'train(?:s|ing)? (?:a|an|your|my|his|her|the|him|them|up|hard)', 'hit(?:s|ting)? (?:the )?(?:road|top|market|exchanges?)', 'price (?:goes |go |going )?up', 'number of', '(?:football|soccer) (?:fields?|pitch|stadium)', '(?:a|the|small|whole|big) battlefields?', 'fail safe', 'cover (?:art|image|up)', 'fast (?:food|money|paced|and simple)', 'guess (?:i|so)', 'dodg(?:e|es|ing) (?:the )?falling \\w+',
]

/** Ordinary words one letter away from a word above. Without them "bankers" would be a typo of "bakers". */
export const REAL_WORDS = ('advanced backers backing balance balances bankers banner beaming blowing booting bowing brother casing closets commands copper counters creates cruise derives deriving dessert experiences factor feeling firing fishers framing garbage guardian hostels hunted lawyers linking losing managed marking masking member '
  + 'minute painting panels pickles planets plating playback portion portions rafting raging raising resource riding ruining saying sealing seeding signals signer signers signing sparse spending stingers stories taking tapped thorough tracing trails training treading trivial unlock unlocked unlocks waking whereas').split(' ')

/** Comes right before a word that is not wanted. Dots are words that were already used. "Not too scary" is only about the next word. */
const NEGATED = /(?:^| )(?:(?:no|not|nothing|without|never|avoid|isn t|aren t|don t|doesn t|won t|instead of|rather than|anything but|sick of|tired of)(?: (?:a|an|any|the|about|another|more|like|want|or|nor|·+))*|(?:not|nothing|isn t|never) (?:too|very|so|really|that)) $/

/** Tells which of the words found in a text are not wanted. "No war or battles" asks for neither. */
export function negatedIn(text: string, found: { at: number; end: number }[]) {
  const used = found.reduce((s, f) => s.slice(0, f.at) + '·'.repeat(f.end - f.at) + s.slice(f.end), text)
  return (f: { at: number }) => NEGATED.test(used.slice(0, f.at))
}
