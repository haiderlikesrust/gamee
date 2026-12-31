# Template library

The bases today: fps, royale, slasher, racer, runner, towers, cards, puzzle, dash, blocks, carball and football. The other names on this page are plans that rest. The server picks one from the prompt (see `planFor`). A template can only be picked once `games/templates/<id>/` holds main.js, a valid manifest.json with its own id, TEMPLATE.md and every file they import. Write TEMPLATE.md last, or build the folder elsewhere and move it in when it is finished. Every one is a complete, fun, original game on its own, and an easy starting point for the AI builder.

What every template must have: `manifest.json`, `main.js` plus small modules, `TEMPLATE.md` (files, params, effect keys, extension points, which of `games/docs/*.md` the AI needs, the most useful one first, as `Guides: models, props`, and which parts of `games/ENGINE.md` the code is written with, as `Engine: players, physics`), a bot that plays it, all tuning in `manifest.params`, 8 to 14 `dials` and 6 to 14 `moments` (below), all four permanent effect keys used (damage, speed, health, skin, each translated to something that makes sense in that genre), the `gold` unlock, and mouse and keyboard, gamepad and touch.

**The coin is the money in every game.** Each template shows it: the balance and holder tier on the title screen, prices only ever in the launched coin (`coin.symbol`, never a made-up currency name), and one place inside the world where it is spent, such as a merchant, a vending machine or a pit stop, which opens the built-in shop when the player walks up to it or picks it between rounds. Things collected during a run are points, stars or parts. They are never called by the coin's name and never look like the coin, because they are not worth anything outside the run. Nothing that costs coins may be needed to finish.

**The coin hangs in the world.** Every template has a `posters.js` that puts up a few signs with `ctx.signs` where a real place would have them: a billboard over the street, running light on the stands, a flag at the camp. Few and tasteful, one of them in view within the first ten seconds and one behind the title menu when that fits. Nothing in the game may depend on them, because a creator can switch them off.

**Dials and moments make a game the creator's own.** A dial is a param the creator can turn without a build, with a label that somebody understands who never plays games. Play both ends of every range (`npm run templates:check -- <id> --dials`). A moment is something that happens in play and can start a rule of the creator, such as "a boss is beaten". It is called with `ctx.moment(key)` at that instant. Pick the ones people would name first, some that happen every few seconds and some that are rare. `also` of a moment holds what people call it in a chat ("shoot someone in the head" for a headshot), so that a description is understood without code: words for the thing and for what is done to it, and never a word that means another moment as well. The builder does not get them, because they would cost money at every step. The policy check refuses a template whose dials or moments are not in its code. A player's damage and speed go through `hurt` and `speedScale`, or are multiplied by `ctx.run.boost()`, so that a boost from a rule works. What makes no sense in a game, like weather at a card table, goes into `"without"` in the manifest, and then nobody is offered it. Section 16 of `games/ENGINE.md` has the details. TEMPLATE.md lists all of them and where they are called.

**Card packs are the one exception.** When a creator's words ask for them (`docs/PLUGINS.md`), the AI adds places for real cards, paid in USDC on our own sheet, never in the coin. They are exempt from "prices only ever in the launched coin" and from "no packs, no gambling" below, because the game neither sells them nor hears more than the name of a card. A template has none: its `packs` stay empty. Leave free floor three to six metres ahead of the start, to one side and in view, where the AI can put it.

**The shop has to do what it says.** The default shop of each genre is `GENRES[id].shop` in `src/lib/server/ai/genres.ts`. Make the effects do what those texts say. The ones that need care: dash damage = stronger power-ups; towers health = the gate; blocks damage = digging and hitting; farm and tycoon damage = work done by tools or machines; football, carball and golf damage = harder shots, carball health = a bigger tank for the boost, golf speed = the ball rolls faster; puzzle damage = stronger special gems, speed = gems fall faster; party damage = harder shoves; rhythm damage = crowd reaction, health = the health bar; city speed = every vehicle; cards damage = creatures, health = the player's health; tactics damage and health = your units.

**Same seed, same run.** Everything that changes play (levels, enemies, drops, card order) uses `ctx.rng`. `Math.random` is only for looks. Everybody gets another course, so what brings points comes from a shuffled bag and not from dice: `npx tsx scripts/luck.ts <id>` says whether the course decides too much. The `bot` is only in the file of our tests, never in the one that players get. Progress that would be worth keeping between visits lives in one plain object in one place, so saving can be added later without touching the rest.

**Every game has its own full window page** at `/play/<coin address>`. A template has to work there from a 360 px wide phone, upright and sideways, to an ultrawide screen: nothing important under a notch, no button covering another, the picture filling the window without black bars.

**Every base game has a clip and a page to try it.** `/try/<id>` is there as soon as the folder is complete. Give it a moment that most people reach within a minute or two, with a key like `position-taken`, `lap-finished` or `enemy-beaten`: that is what earns practice coins there. `npm run clips` lets the bot play every game that has no clip yet or has changed, and keeps six silent seconds in `public/brand/clips/`: 1280x640, half of that for phones, and the first picture. It needs Chrome and ffmpeg on your computer, and `npm run engine` first. Look at the result: the first second has to show the best of the game. When it does not, run it with `--sheet`, look at the sheet and cut again with `--at <second>`, or use `--skip <seconds>` for a game that gets good later. Without a clip a game shows its cover. A site that is already running needs a restart before it serves a new file.

**Three looks.** The owner does not want every game to look like a cartoon. A shooter has to feel like a modern military shooter, so each base has a default look, and a prompt can ask for another one where both exist.

| Look | What it means | Bases |
|---|---|---|
| `real` | Photo-like materials, real human proportions, cinematic light, worn and dirty surfaces, muted colours | fps, royale, carball, football, motorsport, gunrace, boatrace, planerace, bikerace, hunt. Planned: survivors, skies, tanks, fighter, dungeon, horror, tactics, city |
| `blocky` | One metre blocks, 16 by 16 pixel textures without smoothing, box people and animals, square sun and clouds | blocks |
| `soft` | Rounded clay forms and bright theme colours | slasher, racer, runner, dash, towers, puzzle, cards. Planned: farm, tycoon, golf, party, rhythm |

The look of a base is the `look` in its `manifest.json`, and it names the engine the game runs on. That is not a judgement about its art: `towers` and `cards` run on the soft engine and still look like a painted valley and an old inn, because they bring their own materials, light and post-processing. What counts for players is how a game looks. What counts for the code is which engine has the calls it makes.

Original designs in all three: no real weapon or car brands, no uniforms, maps, characters, textures or names from an existing game.

| id | Name | In one line | Prompts it should catch |
|---|---|---|---|
| fps | Modern shooter | Take a town at war, street by street and room by room | shooter, call of duty, doom, sniper, military, special forces |
| slasher | Myth slasher | Third-person combos, dodges and big bosses | god of war, souls, samurai, viking, boss fight |
| racer | Drift racer | Boost, drift and beat the lap ghost | racing, kart, drift, f1, motorbike |
| runner | Sky runner | Jump between islands, grab coins, do not fall | platformer, mario, parkour, obby, jump and run |
| survivors | Horde night | Survive the swarm, level up, pick your powers | vampire survivors, zombies, roguelike, horde, bullet heaven |
| royale | Last island | Land, loot and be the last one standing | battle royale, fortnite, pubg, last man standing, loot |
| skies | Sky aces | Dogfights in planes or starships | plane, jet, pilot, space battle, starfighter |
| tanks | Tank clash | Heavy guns, breakable cover, two teams | tank, world of tanks, artillery, mech, warship |
| fighter | Rooftop duel | One on one: strike, block, throw, special | street fighter, tekken, mortal kombat, boxing, wrestling, karate |
| dungeon | Deep dungeon | Isometric rooms, loot and a boss at the bottom | diablo, dungeon, rpg, loot, wizard, dragon |
| horror | Lights out | Find the keys, mind the battery, do not be seen | horror, scary, ghost, escape, backrooms, stealth |
| dash | Rooftop dash | Three lanes over roofs and trains, a drone behind you | subway surfers, temple run, endless runner |
| towers | Valley defence | Build towers, stop the march | tower defence, bloons, defend the base, waves of enemies strategy |
| blocks | Block frontier | Dig, build and last the night | minecraft, voxel, crafting, survival, building, sandbox |
| farm | Little farm | Plant, fish and sell before the season ends | farming, stardew, harvest, cosy, fishing, animals, gardening |
| tycoon | Workshop tycoon | Start with one machine, end with a factory | tycoon, idle, business, factory, shop, restaurant |
| tactics | Squad tactics | Four units, one grid, think before you move | chess, turn based, strategy, xcom, war strategy, fire emblem |
| football | Night match | Five against five under floodlights, most goals win | football, soccer, fifa, futsal, penalties, world cup, five a side |
| carball | Floodlight cup | Rocket cars, one big ball and two goals | rocket league, car soccer, football with cars, ice hockey with cars |
| motorsport | Coast Lap | Eight fast cars, one road along the coast, two laps | realistic car racing, realistic racing game, racing simulator, supercar racing |
| gunrace | Armed race | The coast road with a gun on the bonnet | realistic race with guns, armed supercar racing, racing simulator with weapons |
| boatrace | Harbour Run | Eight power boats around the buoys below the cliffs, three laps | boat race, power boat racing, speedboat racing, racing around buoys |
| planerace | Cape Race | Eight race planes low through eighteen gates, or free flight over the whole coast | plane race, air race, race planes, free flight |
| bikerace | Knee Down | Eight superbikes on one coast road, two laps, knee on the ground | motorbike race, motorcycle racing, superbike racing |
| hunt | Quiet Wood | Stalk deer and wild boars through an old forest where wolves hunt and a brown bear lives, one good shot at a time | hunting game, deer hunt, deer stalking, the hunter call of the wild |
| golf | Tiny golf | Nine odd holes, as few strokes as you can | golf, mini golf, bowling, billiards, marble |
| puzzle | Gem trays | Match, chain and beat the goal | candy crush, match three, tetris, puzzle, brain |
| party | Wobble run | Thirty racers, one obstacle course, few qualify | fall guys, party, obstacle course, battle of friends |
| rhythm | Night beat | Hit the notes, keep the crowd dancing | guitar hero, music, dance, dj, beat |
| city | Open town | Drive, walk, deliver, get away | gta, open world, taxi, delivery, police chase, driving |
| cards | Card duel | Build a deck, summon, outsmart | hearthstone, trading cards, pokemon, deck, magic |

## Briefs

**survivors.** Top-down. A lantern-bearing ranger in a moonlit mushroom forest. Weapons fire by themselves (orbiting blades, bolts, frost rings, bees, falling stars, a boomerang), you only move and dash. Drops give experience, each level offers three cards, weapons evolve in pairs. Hundreds of enemies through the crowd renderer, five kinds, a mini boss every two minutes, a ten minute finale. Runs last 5 to 10 minutes.

**royale.** Through the player's eyes. An aircraft crosses an island half a kilometre wide with eight named places: a village, a harbour, a chalk pit, a farm, a camp in the pines, a hill with a mast, a depot, a post on the coast. Jump where you like, hang under a canopy, land with a knife, search houses. Six kinds of guns in three grades, vests, bandages, grenades, two supply crates from the sky, a ring of smoke that closes in four steps, a map on M. 23 computers that jump, search, fight each other, treat themselves and go with the ring. Alone, pairs or squads of four, up to 24. About four to five minutes. What the engine has for it stands in `games/docs/real-island.md`.

**skies.** Chase camera flight. Param `setting`: `sky` (clouds, mesas, airships) or `space` (asteroids, a ringed planet, a carrier). Guns with heat, lock-on missiles, flares, boost. Waves and mission goals: escort, destroy, ace duel, trench-like canyon run of its own design.

**tanks.** Third person armour in a ruined town whose walls break. Your team of three against three, capture zones, penetration by angle shown clearly, three tank classes, shells that arc, artillery warning circles. Param `setting`: `land` or `sea` for warships.

**fighter.** Side view, rooftop dojo at dusk. Four original fighters with different reach, speed and specials. Light, heavy, launcher, throw, block, meter special. A ladder of opponents with rising skill, best of three rounds, a mirror boss. Must feel responsive: hits land within 5 frames of the press for light attacks.

**dungeon.** Isometric. Seeded floors of linked rooms with torches, traps, chests and secret walls. Three classes (blade, bow, staff). Gear with three stats and readable names, potions, a merchant between floors, a boss every third floor, a run ends in death or at floor nine.

**horror.** First person, dark mansion. A flashlight with a battery, keys and fuses to find, notes with the story, hiding spots, a creature that hears and learns your routes, moments of safety. Fear through sound, light and pacing. No blood, no gore, no sudden loud sounds above the mix.

**dash.** Three lanes over rooftops and freight wagons. Jump, slide, switch, wall run, ramps to an upper route. Power-ups (magnet, double, jetpack, shield), three small goals at a time that raise the multiplier, speed that keeps rising, a chaser that gives one second chance. Every run starts the same: first roof, first goals, x1. Nobody has health here, so `without` says `damage`, and healing gives lead on the chaser back. Together up to 8 run over the same roofs: a race to a goal, the last one the chaser gets, or the most points. runner has the same three ways on its islands, with a storm that rises for all. What each of them does then is in its TEMPLATE.md under "With other people".

**towers.** Winding valley path with a fork. Six towers with two upgrade branches each, 25 waves, flying and armoured and splitting enemies, two active powers, early-call bonus, a boss every eighth wave. Clear range and damage numbers. Fast forward button. Rain, snow and night show in the valley, also when a rule changes them in a run. Up to four hold the valley together, each with his own supplies, towers and colour (`crew.js`).

**blocks.** The blocky one: pixel textures, box people, square clouds. A finite voxel world, 160 by 160, with caves, ores, forest, desert and snow. Dig, carry, craft at a bench and a furnace, build, eat, fight what comes at night. Goal: light four beacons, each in another land and for better things, then beat the beast they wake. On the seventh night it comes by itself. The island is new in every run. A second button, "Build in peace", keeps its world for the next visit ([SAVES.md](SAVES.md)), gives every block, no creatures and no points. With others: up to six on one island, with the same land, chests, beacons and beast, or up to eight against each other, each side with a heart to build around (guide `games/docs/blocks-together.md`).

**farm.** A small valley. Till, plant, water, harvest six crops, feed animals, fish with a timing game, sell at the stand, buy seeds and upgrades. Four seasons of three short days, orders from villagers with little stories, final score by coins and happiness. Calm, no fail state except time.

**tycoon.** Walk your owner through an open-roof workshop. Pads buy machines, belts move goods, customers queue, staff can be hired, breakdowns to fix by hand, three floors to unlock, a prestige restart with a multiplier. Something new to buy at least every 20 seconds in the first five minutes. Money in the game is points, never the real coin.

**tactics.** Square grid, seeded battlefields. Four units from six classes against a squad, height and cover, two actions each, clear hit chances and previews, undo a move, three objectives (defeat, hold, rescue), five battles in a run with one upgrade between them.

**football.** Five against five on a small pitch between boards, so the ball never goes out. One person steers the figure at the ball: pass, long ball, shoot with charge, tackle, slide, sprint with breath, change figure, keepers that dive. Two halves of two minutes, golden goal, alone a cup of three matches against sides that get better. With others up to five on each side, each steers one figure or more, computers do the rest. Its people are `footballer()` ([games/docs/real-footballer.md](../games/docs/real-footballer.md)), its ball is the shared ball of the engine.

**carball.** The realistic one with a ball. Two sides of one to four cars in a closed arena at dusk: boost, jump, flip, fly, drive up the walls, and hit a ball bigger than a car into a goal. Alone it is a cup of three matches against computers that get better, with others a match with the most goals, halves and overtime. Its ball is the shared ball of the engine (`room.ball`, [games/docs/together.md](../games/docs/together.md)) and its hall is `stands()` and `wetFloor()` ([games/docs/real-stadium.md](../games/docs/real-stadium.md)), so the next game with a ball or a pitch can start from both.

**golf.** Nine handmade holes, each with one idea (windmill, loop, bridge, sand, ice, moving blocks, teleporter, volcano, a castle). Drag back to aim with a preview line, par scoring, best line replay, out of bounds. Param `sport`: `golf` or `bowling`.

**puzzle.** A jeweller's bench under one lamp, seen from above. A tray of 8 by 8 cut stones in six shapes that differ by outline as well as colour. Swap, match three or more, make special stones and swap two of them, chains with rising tones that pay more with every wave. 30 trays with orders (points, stones, ice, rough stones, brass keys), then an endless one. A hint after 6 seconds, never a dead board. No sky and no health, and its manifest says so. With others: up to 8 get the same trays, each on a board of his own, and the most points win when the time is up.

**party.** Thirty wobbly racers. Three rounds: an obstacle race (half qualify), a survival platform with vanishing tiles, a final climb. Physics shoves, dives, checkpoints, bots with different skill and silly mistakes. Six obstacle kinds arranged by seed.

**rhythm.** Four lanes of light. Songs come from the engine's song maker, five styles, three difficulties, holds and doubles, judged Perfect, Good, Miss, a crowd that reacts, a health bar that is generous. Keys D F J K, touch lanes, latency setting.

**city.** The realistic open world. A coastal city with a harbour, a downtown, suburbs and hills outside, about 1.2 km across, loaded in pieces while you move. On foot or in any of six vehicles, traffic and people with instanced crowds, day turning into night. Jobs from phone boxes: deliveries, taxi fares, a race, a getaway from patrol cars with a heat level that cools when out of sight. No shooting of bystanders, no real brands.

**cards.** A wooden table in lamplight. 40 cards across three temperaments, creatures that rise from the cards in 3D, one resource that grows each turn, a 20 card deck, keywords explained on hover. A ladder of six opponents, pick one of three cards after each win. An honest AI opponent that never sees your hand. With others: two people, one duel, one of three even decks each, a clock for every turn, and cards that nobody but their owner can look up. No packs, no gambling. The room has times of day but no weather, so `without` says `weather`.
