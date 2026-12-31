import type { BuildStep, Question, Topic } from '../../../brief'
import type { GameLook } from '../../../types'
import type { Kind as KindId } from './wishes'

// Questions written by hand, for when no model reads the description: in demo mode, when the daily limit is used up,
// when the provider is down, and for somebody who is not signed in yet. Every kind of game has its own.
// An answer is [what stands on the button, the line it brings into the brief].

type Choice = [text: string, line: string]
type Asked = [question: string, ...Choice[]]

export interface Kind {
  /** "A first-person shooter" */
  noun: string
  /** Who wins a contest: "The best shooters" */
  best: string
  /** Who stands in for other people. */
  rivals: string
  play: Asked
  end: Asked
  /** What is special about this kind of game. */
  must: Asked
  place: Asked
  /** Games without fights are asked about other things that must never be in them. */
  calm?: true
  /** For a kind where neither of the two lists fits. */
  never?: Asked
  /** For a kind whose runs cannot be over in a minute. */
  long?: Asked
}

/** Waves and duels take their time. */
const LONGER: Asked = ['How long should a good run take?', ['About five minutes', 'A run takes about five minutes.'], ['About ten minutes', 'A run takes about ten minutes.'], ['Twenty minutes or more', 'A good run takes twenty minutes or more.']]

const ON = 'A run goes on until the player is out of health, and it gets harder all the time.'
const CLOCK: Choice = ['When the time is up', 'A run has a clock. When it is up, the score counts.']

export const KINDS: Record<KindId, Kind> = {
  fps: {
    noun: 'A first-person shooter', best: 'The best shooters', rivals: 'fighters',
    play: ['What does the player do most of the time?', ['Take a town, room by room', 'The player takes a town street by street, and clears its houses room by room.'], ['Hold one place against attacks', 'The player holds one place against one attack after the other.'], ['Hunt a few strong targets', 'The player hunts a few strong targets, one after the other.']],
    end: ['How does a run end?', ['When the last mission is won', 'A run has a few missions. It is won after the last one, and lost when the player is out of health.'], ['With a last boss', 'A run is won when the last boss is beaten, and lost when the player is out of health.'], ['Only when the player is beaten', ON]],
    must: ['What kind of weapons should there be?', ['Real guns with recoil', 'The weapons are real kinds of guns, with recoil and reloading.'], ['Strange ones nobody has seen', 'The weapons are strange inventions, and each one works differently.'], ['One that gets better', 'The player has one weapon that gets stronger during a run.']],
    place: ['Where does it take place?', ['An abandoned city', 'It takes place in an abandoned city.'], ['A military base at night', 'It takes place in a military base at night.'], ['A harbour in the snow', 'It takes place in a harbour in the snow.']],
  },
  slasher: {
    noun: 'A sword and axe fighting game', best: 'The best fighters', rivals: 'warriors',
    play: ['What are most fights like?', ['Many enemies at once', 'Most fights are against many enemies at once.'], ['One strong enemy at a time', 'Most fights are against one strong enemy at a time.'], ['Small ones, then a boss', 'Every fight against small enemies leads to a boss.']],
    end: ['How does a run end?', ['Only when the player falls', ON], ['When the last boss is beaten', 'A run is won when the last boss is beaten.'], CLOCK],
    must: ['What does the hero fight with?', ['A heavy axe', 'The hero fights with a heavy axe that can be thrown.'], ['A fast sword', 'The hero fights with a fast sword and blocks at the right moment.'], ['Bare hands and magic', 'The hero fights with bare hands and magic.']],
    place: ['Where does it take place?', ['Frozen ruins', 'It takes place in frozen ruins.'], ['A burning castle', 'It takes place in a burning castle.'], ['An old temple in the jungle', 'It takes place in an old temple in the jungle.']],
  },
  racer: {
    noun: 'A racing game', best: 'The fastest drivers', rivals: 'drivers',
    play: ['What is a race about?', ['Clean lines and drifting', 'A race is about clean lines and drifting.'], ['Knocking others off the road', 'The player can knock other drivers off the road.'], ['Gadgets picked up on the track', 'The player picks up gadgets on the track and uses them.']],
    end: ['How does a race end?', ['After three laps', 'A race has three laps, and the place at the finish counts.'], ['At the end of a long road', 'A race goes from one place to another, without laps.'], ['When the time runs out', 'The player drives against a clock, and every checkpoint gives more time.']],
    must: ['What do players drive?', ['Fast street cars', 'Players drive fast street cars.'], ['Small karts', 'Players drive small karts.'], ['Something nobody expects', 'Players drive something that is no car at all.']],
    place: ['Where are the tracks?', ['A city at night', 'The tracks are in a city at night.'], ['A road along the coast', 'The tracks run along a coast.'], ['Mountains with snow', 'The tracks are in the mountains, with snow.']],
  },
  motorsport: {
    noun: 'A car racing game', best: 'The fastest drivers', rivals: 'drivers',
    play: ['What is a race about?', ['Late braking and clean lines', 'A race is about late braking and clean lines.'], ['Close racing in every bend', 'A race is about close racing in every bend.'], ['One perfect lap', 'A race is about one perfect lap.']],
    end: ['How long is a race?', ['Two laps', 'A race has two laps, and the place at the finish counts.'], ['One quick lap', 'A race has one lap, and the place at the finish counts.'], ['Four long laps', 'A race has four laps, and the place at the finish counts.']],
    must: ['How good are the other drivers?', ['Easy to beat', 'The other drivers are easy to beat.'], ['About as good as most people', 'The other drivers are about as good as most people.'], ['Very hard to beat', 'The other drivers are very hard to beat.']],
    place: ['What do the cars look like?', ['Black and yellow', 'The car of the player is black and yellow.'], ['White with one stripe', 'The car of the player is white with one stripe.'], ['Every car another colour', 'Every car has another colour.']],
  },
  gunrace: {
    noun: 'A car race with guns', best: 'The fastest drivers', rivals: 'drivers',
    play: ['What is a race about?', ['Late braking and clean lines', 'A race is about late braking and clean lines.'], ['Shooting the rivals off the road', 'A race is about shooting the rivals off the road.'], ['One perfect lap', 'A race is about one perfect lap.']],
    end: ['How long is a race?', ['Two laps', 'A race has two laps, and the place at the finish counts.'], ['One quick lap', 'A race has one lap, and the place at the finish counts.'], ['Four long laps', 'A race has four laps, and the place at the finish counts.']],
    must: ['How good are the other drivers?', ['Easy to beat', 'The other drivers are easy to beat.'], ['About as good as most people', 'The other drivers are about as good as most people.'], ['Very hard to beat', 'The other drivers are very hard to beat.']],
    place: ['What do the cars look like?', ['Black and yellow', 'The car of the player is black and yellow.'], ['White with one stripe', 'The car of the player is white with one stripe.'], ['Every car another colour', 'Every car has another colour.']],
  },
  boatrace: {
    noun: 'A boat race', best: 'The fastest skippers', rivals: 'skippers',
    play: ['What is a race about?', ['Clean lines around the buoys', 'A race is about clean lines around the buoys.'], ['Close racing on every wave', 'A race is about close racing on every wave.'], ['One perfect lap', 'A race is about one perfect lap.']],
    end: ['How long is a race?', ['Three laps', 'A race has three laps, and the place at the finish counts.'], ['One quick lap', 'A race has one lap, and the place at the finish counts.'], ['Five long laps', 'A race has five laps, and the place at the finish counts.']],
    must: ['How good are the other skippers?', ['Easy to beat', 'The other skippers are easy to beat.'], ['About as good as most people', 'The other skippers are about as good as most people.'], ['Very hard to beat', 'The other skippers are very hard to beat.']],
    place: ['How is the sea?', ['Calm, almost flat', 'The sea is calm and almost flat.'], ['Some waves', 'The sea has some waves.'], ['Rough, the boats jump', 'The sea is rough and the boats jump.']],
  },
  planerace: {
    noun: 'A plane race', best: 'The fastest pilots', rivals: 'pilots',
    play: ['What is a race about?', ['Clean lines through the gates', 'A race is about clean lines through the gates.'], ['Wing to wing all the way', 'A race is about flying wing to wing all the way.'], ['One perfect lap', 'A race is about one perfect lap.']],
    end: ['How long is a race?', ['Three laps', 'A race has three laps, and the place at the finish counts.'], ['One quick lap', 'A race has one lap, and the place at the finish counts.'], ['Five long laps', 'A race has five laps, and the place at the finish counts.']],
    must: ['How good are the other pilots?', ['Easy to beat', 'The other pilots are easy to beat.'], ['About as good as most people', 'The other pilots are about as good as most people.'], ['Very hard to beat', 'The other pilots are very hard to beat.']],
    place: ['How is the air?', ['Calm', 'The air is calm.'], ['A little rough', 'The air is a little rough.'], ['Rough, the planes shake', 'The air is rough and the planes shake.']],
  },
  bikerace: {
    noun: 'A motorbike race', best: 'The fastest riders', rivals: 'riders',
    play: ['What is a race about?', ['Late braking and deep leans', 'A race is about late braking and deep leans.'], ['Close racing in every bend', 'A race is about close racing in every bend.'], ['One perfect lap', 'A race is about one perfect lap.']],
    end: ['How long is a race?', ['Two laps', 'A race has two laps, and the place at the finish counts.'], ['One quick lap', 'A race has one lap, and the place at the finish counts.'], ['Four long laps', 'A race has four laps, and the place at the finish counts.']],
    must: ['How good are the other riders?', ['Easy to beat', 'The other riders are easy to beat.'], ['About as good as most people', 'The other riders are about as good as most people.'], ['Very hard to beat', 'The other riders are very hard to beat.']],
    place: ['What do the bikes look like?', ['Black and yellow', 'The bike of the player is black and yellow.'], ['White with one stripe', 'The bike of the player is white with one stripe.'], ['Every bike another colour', 'Every bike has another colour.']],
  },
  hunt: {
    noun: 'A hunt', best: 'The best hunters', rivals: 'hunters',
    play: ['What is a hunt about?', ['Getting close without a sound', 'A hunt is about getting close without a sound.'], ['One long and clean shot', 'A hunt is about one long and clean shot.'], ['Seeing them before they see you', 'A hunt is about seeing them before they see you.']],
    end: ['How long is a hunt?', ['Five minutes', 'A hunt takes five minutes.'], ['Three quick minutes', 'A hunt takes three minutes.'], ['Ten long minutes', 'A hunt takes ten minutes.']],
    must: ['How careful are the deer?', ['Easy to get close to', 'The deer are easy to get close to.'], ['About as careful as real ones', 'The deer are about as careful as real ones.'], ['Very hard to surprise', 'The deer are very hard to surprise.']],
    place: ['How do the deer live?', ['Alone or in pairs', 'The deer live alone or in pairs.'], ['Three in a herd', 'Three deer live in a herd.'], ['Five in a herd', 'Five deer live in a herd.']],
  },
  runner: {
    noun: 'A jumping game', best: 'The best climbers', rivals: 'runners',
    play: ['What does the player do most of the time?', ['Climb higher and higher', 'The player climbs higher and higher.'], ['Jump from island to island', 'The player jumps from one island to the next.'], ['Run away from something', 'Something chases the player, so stopping is no choice.']],
    end: ['How does a run end?', ['With one fall', 'One fall ends the run.'], ['At the top', 'A run is won at the top. A fall costs time, and not the run.'], CLOCK],
    must: ['What makes the way hard?', ['Ground that moves or breaks', 'Some of the ground moves, and some of it breaks.'], ['Animals that get in the way', 'Animals get in the way.'], ['Wind and weather', 'Wind and weather push the player.']],
    place: ['Where does it take place?', ['Islands in the sky', 'It takes place on islands in the sky.'], ['Roofs of a big city', 'It takes place on the roofs of a big city.'], ['Inside a giant tree', 'It takes place inside a giant tree.']],
  },
  survivors: {
    noun: 'A survival game against a swarm', best: 'The longest survivors', rivals: 'survivors',
    play: ['What does the player decide during a run?', ['Which new power to take', 'After every level the player picks one of three new powers.'], ['Where to stand and when to run', 'The player only moves, and the weapons fire by themselves.'], ['When to use one big attack', 'The player saves up for one big attack.']],
    end: ['How does a run end?', ['Only when the swarm wins', ON], ['At sunrise', 'A run is won when the sun comes up.'], ['After a last giant', 'A run ends with a giant, and beating it wins the run.']],
    must: ['Who comes in the swarm?', ['The undead', 'The swarm is made of the undead.'], ['Insects', 'The swarm is made of insects.'], ['Machines', 'The swarm is made of machines.']],
    place: ['Where does it take place?', ['A foggy field', 'It takes place on a foggy field.'], ['An empty city', 'It takes place in an empty city.'], ['A graveyard', 'It takes place in a graveyard.']],
  },
  royale: {
    noun: 'A last one standing game', best: 'The longest survivors', rivals: 'fighters',
    play: ['What does the player do most of the time?', ['Search for good gear', 'The player searches houses for good gear before the fights begin.'], ['Hide and wait', 'Hiding and waiting is as good as fighting.'], ['Look for every fight', 'Fights are quick and close, and there is always one nearby.']],
    end: ['How does a round end?', ['When one is left', 'A round ends when only one is left.'], ['When the storm has closed', 'A storm closes in, and the round ends when nothing is left outside of it.'], CLOCK],
    must: ['What should players find?', ['Weapons of all kinds', 'Players find weapons of all kinds.'], ['Vehicles', 'Players find vehicles they can drive.'], ['Tools to build cover', 'Players find tools to build their own cover.']],
    place: ['Where does it take place?', ['An island with villages', 'It takes place on an island with villages.'], ['A ruined city', 'It takes place in a ruined city.'], ['A frozen valley', 'It takes place in a frozen valley.']],
  },
  skies: {
    noun: 'A flying game with air fights', best: 'The best pilots', rivals: 'pilots',
    play: ['What does the player do most of the time?', ['Chase others in the air', 'The player chases enemy pilots and gets behind them.'], ['Attack targets below', 'The player attacks targets on the ground.'], ['Fly through narrow places', 'The player flies fast through narrow places.']],
    end: ['How does a flight end?', ['When the plane is lost', 'A flight goes on until the plane is lost, and more enemies come all the time.'], ['When the mission is done', 'Each flight is a mission with a clear goal.'], CLOCK],
    must: ['What do players fly?', ['Old propeller planes', 'Players fly old propeller planes.'], ['Fast jets', 'Players fly fast jets.'], ['Ships in space', 'Players fly small ships in space.']],
    place: ['Where does it take place?', ['Over the sea', 'It takes place over the sea.'], ['Between high mountains', 'It takes place between high mountains.'], ['Above the clouds at sunset', 'It takes place above the clouds at sunset.']],
  },
  tanks: {
    noun: 'A tank battle game', best: 'The best tank crews', rivals: 'tanks',
    play: ['How should the fights feel?', ['Slow and careful', 'Fights are slow, and one good shot decides.'], ['Fast and loud', 'Fights are fast, with many shots.'], ['Side by side with other tanks', 'The player fights in a group of tanks run by the computer.']],
    end: ['How does a battle end?', ['When one side is gone', 'A battle ends when all tanks of one side are gone.'], ['When a place is taken', 'A battle is won by taking a place and holding it.'], ['Only when the player is beaten', ON]],
    must: ['What should be special about it?', ['Cover that breaks', 'Walls and houses break when they are hit.'], ['Tanks that get better', 'The tank gets better parts during a run.'], ['Shots that bounce', 'Shots bounce off walls, so corners matter.']],
    place: ['Where does it take place?', ['A ruined town', 'It takes place in a ruined town.'], ['A desert', 'It takes place in a desert.'], ['A table with toys', 'It takes place on a table, and the tanks are toys.']],
  },
  fighter: {
    noun: 'A one on one fighting game', best: 'The best fighters', rivals: 'opponents',
    play: ['What wins a fight?', ['Blocking at the right moment', 'Blocking at the right moment opens the other one up.'], ['Long combos', 'Long combos win a fight.'], ['Using what stands around', 'Things that stand around can be used in a fight.']],
    end: ['How does a run end?', ['With the first fight lost', 'A run is a row of fights, and the first one lost ends it.'], ['When the champion is beaten', 'A run is won when the champion is beaten.'], ['After best of three', 'Every fight is best of three rounds.']],
    must: ['How do they fight?', ['With real martial arts', 'They fight with real martial arts.'], ['With wild special moves', 'Every fighter has a wild special move.'], ['With weapons', 'They fight with weapons.']],
    place: ['Where do they fight?', ['On a rooftop at night', 'They fight on a rooftop at night.'], ['In a crowded market', 'They fight in a crowded market.'], ['In an old arena', 'They fight in an old arena.']],
  },
  dungeon: {
    noun: 'A dungeon adventure', best: 'The deepest explorers', rivals: 'adventurers',
    play: ['What does the player do most of the time?', ['Fight room after room', 'The player fights from room to room.'], ['Look for treasure', 'The player looks for treasure, and the best of it is hidden.'], ['Avoid traps', 'The rooms are full of traps.']],
    end: ['How does a run end?', ['With a boss at the bottom', 'A run is won when the boss at the bottom is beaten.'], ['Only when the hero falls', 'It goes deeper and deeper until the hero falls.'], ['When the hero gets out', 'The player decides when to leave with the treasure. Who stays too long loses it.']],
    must: ['Who is the hero?', ['A knight', 'The hero is a knight.'], ['Somebody who does magic', 'The hero does magic.'], ['A thief', 'The hero is a thief who can sneak.']],
    place: ['What is down there?', ['Old graves', 'The dungeon is a row of old graves.'], ['Caves with glowing plants', 'The dungeon is made of caves with glowing plants.'], ['A sunken city', 'The dungeon is a sunken city.']],
  },
  horror: {
    noun: 'A horror game', best: 'The bravest players', rivals: 'survivors',
    play: ['What does the player do most of the time?', ['Hide and sneak', 'The player cannot fight, only hide and sneak.'], ['Search for things', 'The player searches for things that open the way out.'], ['Run', 'The player is chased most of the time.']],
    end: ['How does a run end?', ['When the player gets out', 'A run is won when the player gets out.'], ['When the morning comes', 'A run is won when the morning comes.'], ['When the player is caught', 'A run ends when the player is caught, and it gets worse all the time.']],
    must: ['Who is after the player?', ['Something that hears everything', 'Something is after the player, and it hears everything.'], ['Something that only moves in the dark', 'Something is after the player, and it only moves in the dark.'], ['A person with a mask', 'A person with a mask is after the player.']],
    place: ['Where does it take place?', ['An empty hospital', 'It takes place in an empty hospital.'], ['A house in the woods', 'It takes place in a house in the woods.'], ['A school at night', 'It takes place in a school at night.']],
  },
  dash: {
    noun: 'An endless running game', best: 'The farthest runners', rivals: 'runners',
    play: ['What does the player watch out for?', ['Things in the way', 'The player jumps, slides and changes lanes around things in the way.'], ['Things to pick up', 'The best way is where the most things to pick up are.'], ['Somebody right behind', 'Somebody is right behind the player and catches up after every mistake.']],
    end: ['How does a run end?', ['With the first crash', 'The first crash ends the run.'], ['After three mistakes', 'Three mistakes end the run.'], ['When the player is caught', 'A run ends when whoever is behind catches the player.']],
    must: ['How does the player move?', ['On foot', 'The player runs on foot.'], ['On a board', 'The player rides a board.'], ['On an animal', 'The player rides an animal.']],
    place: ['Where does it take place?', ['Roofs of a city', 'It takes place on the roofs of a city.'], ['Railway tracks', 'It takes place on railway tracks.'], ['An old temple', 'It takes place in an old temple.']],
  },
  towers: {
    noun: 'A tower defence game', best: 'The best defenders', rivals: 'armies', long: LONGER,
    play: ['What should decide most?', ['Where the towers stand', 'The way is fixed, and where the towers stand decides.'], ['What a tower grows into', 'Every tower can grow in two ways, and picking the right one decides.'], ['Helping at the right moment', 'The player also strikes from above, and the right moment decides.']],
    end: ['How does a run end?', ['When too many get through', 'A run goes on until too many enemies got through.'], ['After the last wave', 'A run is won after the last wave.'], ['With a giant at the end', 'A run ends with a giant that walks over everything.']],
    must: ['Who is marching?', ['Soldiers', 'The ones who march are soldiers.'], ['Monsters', 'The ones who march are monsters.'], ['Animals that are hungry', 'The ones who march are hungry animals, and they want the food of the player.']],
    place: ['Where does it take place?', ['A green valley', 'It takes place in a green valley.'], ['A desert road', 'It takes place along a desert road.'], ['A garden, seen from very close', 'It takes place in a garden, and everything is as small as insects.']],
  },
  blocks: {
    noun: 'A building game made of blocks', best: 'The best builders', rivals: 'settlers',
    // A day and a night take five minutes together, and nothing in this game is worth it without a night.
    long: ['How long should a good run take?', ['One night, about five minutes', 'A run is one day and one night, about five minutes.'], ['A few nights, a quarter of an hour', 'A run has a few nights and takes about a quarter of an hour.'], ['Half an hour or more', 'A good run takes half an hour or more.']],
    play: ['What does the player do most of the time?', ['Dig for things', 'The player digs for rare things deep down.'], ['Build', 'The player builds a home from what is there.'], ['Get ready for the night', 'By day the player gets ready, and at night monsters come.']],
    end: ['How does a run end?', ['After some nights', 'A run is won after some nights.'], ['When something big is done', 'A run is won when one big thing is built or lit, before time runs out.'], ['When the player falls', 'A run ends when the player falls, and every night is harder.'], CLOCK],
    must: ['What makes this world special?', ['Rare things far away', 'The rare things are far away from the start.'], ['Machines that can be built', 'The player can build simple machines.'], ['Creatures that help', 'Some creatures help the player.']],
    place: ['What does the world look like?', ['Hills and forests', 'The world is full of hills and forests.'], ['Islands in the sea', 'The world is made of islands in the sea.'], ['A red planet', 'The world is a red planet.']],
  },
  farm: {
    noun: 'A farming game', best: 'The best farmers', rivals: 'neighbours', calm: true,
    play: ['What does the player do most of the time?', ['Plant and harvest', 'The player plants, waters and harvests.'], ['Look after animals', 'The player looks after animals.'], ['Sell at the market', 'The player sells at the market and picks what pays best.']],
    end: ['How does a run end?', ['After one season', 'A run is one season, and what was earned in it counts.'], ['When a big order is done', 'A run is won when a big order is done in time.'], CLOCK],
    must: ['What should be special about the farm?', ['Weather that matters', 'The weather changes what the player should do.'], ['Strange plants', 'The plants are strange, and each one does something else.'], ['Neighbours with wishes', 'Neighbours come by with wishes.']],
    place: ['Where is the farm?', ['Between green hills', 'The farm lies between green hills.'], ['By the sea', 'The farm lies by the sea.'], ['On a small moon', 'The farm is on a small moon.']],
  },
  tycoon: {
    noun: 'A business game', best: 'The richest owners', rivals: 'owners', calm: true,
    play: ['What does the player do most of the time?', ['Buy and upgrade', 'The player buys machines and makes them better.'], ['Serve customers', 'The player serves customers by hand, and later others do it.'], ['Plan where things stand', 'How the rooms are laid out decides how fast everything goes.']],
    end: ['How does a run end?', ['When a big goal is reached', 'A run is won when a big goal is reached, and the time counts.'], CLOCK, ['When the money is gone', 'A run ends when the money of the business is gone.']],
    must: ['What does the business make?', ['Food', 'The business makes food.'], ['Toys', 'The business makes toys.'], ['Something that makes no sense', 'The business sells something that makes no sense, and people love it.']],
    place: ['Where is it?', ['A corner in a big city', 'It is on a corner in a big city.'], ['An old factory', 'It is in an old factory.'], ['A small island', 'It is on a small island.']],
  },
  tactics: {
    noun: 'A turn-based tactics game', best: 'The best commanders', rivals: 'commanders',
    play: ['What decides a fight?', ['Good cover', 'Where a unit stands decides, and cover matters.'], ['Units that work together', 'The units have skills that work together.'], ['Surprises', 'The player sees little of the map, so every step can be a surprise.']],
    end: ['How does a run end?', ['With the first fight lost', 'A run is a row of fights, and the first one lost ends it.'], ['When the goal is reached', 'Every map has a goal, like getting somebody out.'], ['When the last unit is gone', 'A run goes on until the last unit is gone.']],
    must: ['Who is in the squad?', ['Soldiers', 'The squad is made of soldiers.'], ['Heroes with magic', 'The squad is made of heroes with magic.'], ['Robots', 'The squad is made of robots.']],
    place: ['Where does it take place?', ['A ruined town', 'It takes place in a ruined town.'], ['A forest with old stones', 'It takes place in a forest with old stones.'], ['A ship in space', 'It takes place on a ship in space.']],
  },
  football: {
    noun: 'A football game', best: 'The best scorers', rivals: 'players of the other team', calm: true,
    play: ['How should a match feel?', ['Fast, with tricks', 'A match is fast, and tricks count.'], ['Passing and teamwork', 'Passing at the right moment wins a match.'], ['Rough, without rules', 'There are no fouls, and it gets rough.']],
    end: ['How does a match end?', ['After three minutes', 'A match lasts three minutes.'], ['With the fifth goal', 'The first team with five goals wins.'], ['With the first goal', 'The first goal wins, so every shot counts.']],
    must: ['What makes it special?', ['A ball that does strange things', 'The ball does strange things.'], ['Walls to play against', 'The ball bounces off the walls.'], ['Special shots', 'Every player has a special shot.']],
    place: ['Where do they play?', ['A cage between houses', 'They play in a cage between houses.'], ['A beach', 'They play on a beach.'], ['A big stadium', 'They play in a big stadium at night.']],
  },
  carball: {
    noun: 'A game of football with cars', best: 'The best scorers', rivals: 'drivers of the other team', calm: true,
    play: ['How should a match feel?', ['Fast, with goals out of the air', 'A match is fast, and the best goals are scored in the air.'], ['Passing and teamwork', 'Passing at the right moment wins a match.'], ['Rough, with wrecks', 'Cars ram each other, and a hard hit takes a car out for a moment.']],
    end: ['How does a match end?', ['When the time is up', 'A match lasts a few minutes, and most goals win.'], ['With the third goal', 'The first team with three goals wins.'], ['With the first goal', 'The first goal wins, so every shot counts.']],
    must: ['What makes it special?', ['A ball that does strange things', 'The ball does strange things.'], ['Cars that fly longer', 'The cars can fly for a long time.'], ['Things that lie on the pitch', 'Things on the pitch help or get in the way.']],
    place: ['Where do they play?', ['A stadium at dusk', 'They play in a stadium at dusk, under floodlights.'], ['A hall full of neon', 'They play in a dark hall full of neon light.'], ['A dry lake in the desert', 'They play on a dry lake in the desert.']],
  },
  golf: {
    noun: 'A mini golf game', best: 'The best golfers', rivals: 'golfers', calm: true,
    play: ['What makes a hole hard?', ['Things that move', 'Things that move are in the way.'], ['Hills and jumps', 'Hills and jumps send the ball off.'], ['Finding the short way', 'Every hole has a short way that is hard to hit.']],
    end: ['How does a round end?', ['After nine holes', 'A round has nine holes, and few strokes count.'], ['When the strokes are used up', 'The player has a number of strokes for the whole round.'], CLOCK],
    must: ['What should be special about it?', ['The ball can do tricks', 'The ball can jump once on every hole.'], ['Every hole tells a joke', 'Every hole is a joke of its own.'], ['It looks like a tiny world', 'Every hole looks like a tiny world.']],
    place: ['Where are the holes?', ['In a garden', 'The holes are in a garden.'], ['On rocks above the sea', 'The holes are on rocks above the sea.'], ['In a room full of toys', 'The holes are in a room full of toys.']],
  },
  puzzle: {
    noun: 'A puzzle game', best: 'The best solvers', rivals: 'players', calm: true,
    play: ['What does the player do most of the time?', ['Match things that are alike', 'The player matches things that are alike.'], ['Bring things to their place', 'Some things have to be brought to their place on the board.'], ['Plan a few moves ahead', 'There are few moves, so the player plans ahead.']],
    end: ['How does a run end?', ['When the moves are used up', 'A run ends when the moves are used up.'], ['After the last board', 'A run is won when the last board is done.'], CLOCK],
    must: ['What are the pieces?', ['Gems', 'The pieces are gems.'], ['Food', 'The pieces are food.'], ['Small animals', 'The pieces are small animals.']],
    place: ['What is around the board?', ['A quiet garden', 'The board lies in a quiet garden.'], ['An old library', 'The board lies in an old library.'], ['The open sky', 'The board floats in the open sky.']],
  },
  party: {
    noun: 'An obstacle race against computer players', best: 'The fastest runners', rivals: 'runners', calm: true,
    play: ['What gets players into trouble?', ['Things that knock them over', 'Big things knock players over.'], ['Ground that disappears', 'The ground disappears behind the slow ones.'], ['The others', 'The others push and shove.']],
    end: ['How does a round end?', ['Few get through', 'Only the first ones get to the next round.'], ['One is left', 'A round ends when only one is left.'], CLOCK],
    must: ['Who takes part?', ['Wobbly little people', 'Wobbly little people take part.'], ['Animals', 'Animals take part.'], ['Things from a kitchen', 'Things from a kitchen take part.']],
    place: ['Where is the course?', ['Above the clouds', 'The course is above the clouds.'], ['In a water park', 'The course is in a water park.'], ['In a giant bedroom', 'The course is in a giant bedroom.']],
  },
  rhythm: {
    noun: 'A music game', best: 'The best dancers', rivals: 'dancers', calm: true,
    play: ['What does the player do to the beat?', ['Hit notes as they come', 'The player hits notes as they come.'], ['Dance', 'The player dances, and every step is on the beat.'], ['Fight', 'The player fights, and every blow is on the beat.']],
    end: ['How does a run end?', ['With the song', 'A run is one song.'], ['With too many mistakes', 'Too many mistakes end the run.'], ['Never, it gets faster', 'The music gets faster until the player cannot follow.']],
    must: ['What kind of music?', ['Electronic', 'The music is electronic.'], ['Rock', 'The music is rock.'], ['Slow and warm', 'The music is slow and warm.']],
    place: ['Where does it take place?', ['A club at night', 'It takes place in a club at night.'], ['A street party', 'It takes place at a street party.'], ['A stage in space', 'It takes place on a stage in space.']],
  },
  city: {
    noun: 'An open town to drive and walk in', best: 'The best drivers', rivals: 'people of the town',
    play: ['What does the player do most of the time?', ['Deliver things', 'The player delivers things across the town.'], ['Get away from the police', 'The player does small crimes and gets away.'], ['Look around and find things', 'The player looks around and finds things that are hidden.']],
    end: ['How does a run end?', ['After one shift', 'A run is one shift, and what was earned in it counts.'], ['When the player is caught', 'A run ends when the player is caught.'], ['When a big job is done', 'A run is won when a big job is done.']],
    must: ['How do players get around?', ['Cars', 'Players get around by car.'], ['On foot and over roofs', 'Players get around on foot and over the roofs.'], ['Anything they find', 'Players can drive anything they find.']],
    place: ['What kind of town is it?', ['Sunny, by the sea', 'It is a sunny town by the sea.'], ['Big, rainy and full of lights', 'It is a big, rainy city full of lights.'], ['Small, where everybody knows you', 'It is a small town where everybody knows everybody.']],
  },
  cards: {
    noun: 'A card game', best: 'The best card players', rivals: 'opponents', calm: true, long: LONGER,
    // The cards fight, so "no fights" would take the game away.
    never: ['Is there something that must never be in it?', ['Blood', 'Blood.'], ['Being rushed', 'Anything that rushes the player.'], ['No, everything is fine', '']],
    play: ['What wins a game?', ['Building a good deck', 'The player builds a deck during a run, and good choices win.'], ['Knowing what the other one holds', 'Guessing what the other one holds wins a game.'], ['Cards that work together', 'Cards that work together win a game.']],
    end: ['How does a run end?', ['With the first game lost', 'A run is a row of games, and the first one lost ends it.'], ['When the master is beaten', 'A run is won when the master is beaten.'], ['After five games', 'A run has five games, and the points of all of them count.']],
    must: ['What is on the cards?', ['Creatures', 'The cards show creatures that fight.'], ['Magic', 'The cards are magic, and each one does something.'], ['People with odd jobs', 'The cards show people with odd jobs.']],
    place: ['Where do they play?', ['At a table in an old inn', 'They play at a table in an old inn.'], ['On a train at night', 'They play on a train at night.'], ['In the library of a wizard', 'They play in the library of a wizard.']],
  },
  /** The words point at no kind of game we know. */
  other: {
    noun: 'A game', best: 'The best players', rivals: 'opponents',
    play: ['What does the player do most of the time?', ['Fight', 'Most of the time the player fights.'], ['Run, jump or drive', 'Most of the time the player is on the move and must not make a mistake.'], ['Collect and build', 'Most of the time the player collects things and builds something from them.'], ['Think', 'Most of the time the player thinks and plans.']],
    end: ['How does a run end?', ['With a mistake', 'A run goes on until the player makes a mistake, and it gets harder all the time.'], ['When a goal is reached', 'A run is won when a goal is reached.'], CLOCK],
    must: ['What should people remember about it?', ['The world it takes place in', 'The world is what people remember, so it is full of details.'], ['One thing the player can do', 'The player can do one unusual thing, and the whole game is built around it.'], ['How funny it is', 'It is funny, and something silly happens all the time.']],
    place: ['Where does it take place?', ['A city', 'It takes place in a city.'], ['Out in nature', 'It takes place out in nature.'], ['A world that does not exist', 'It takes place in a world that does not exist.']],
  },
}

/** Ideas that are a kind of their own inside a kind. Only what differs is here. */
const INSIDE: [kind: KindId, words: RegExp, Partial<Kind>][] = [
  ['farm', /\bfish(?:ing|es|er)?\b|\bpesca\w*|\bangeln\b/i, {
    noun: 'A fishing game', best: 'The best fishers', rivals: 'fishers',
    play: ['What does the player do between two bites?', ['Look for a better spot', 'The player moves around to find better spots.'], ['Fight with the fish', 'Every fish pulls, and the player has to hold the line at the right moment.'], ['Sell and buy better gear', 'The player sells the catch and buys better gear.']],
    end: ['How does a run end?', ['When the sun goes down', 'A run is one day, and the catch of that day counts.'], ['With one huge fish', 'A run is won when the huge fish is caught.'], CLOCK],
    place: ['Where do they fish?', ['A quiet lake', 'It takes place at a quiet lake.'], ['The open sea', 'It takes place on the open sea.'], ['A hole in the ice', 'It takes place on a frozen lake.']],
  }],
  ['tycoon', /\b(?:cook\w*|kitchen|restaurant|chef|diner|cafe|pizz\w+|burgers?|cocina\w*|cuisine|küche)\b/i, {
    noun: 'A cooking game', best: 'The best cooks', rivals: 'cooks',
    play: ['What is the hard part?', ['Many orders at once', 'Many orders come at once, and the player keeps them apart.'], ['Good timing', 'Everything has to come off the fire at the right moment.'], ['Running the place', 'The player hires others and buys better equipment.']],
    end: ['How does a run end?', ['When the shift is over', 'A run is one shift, and what was earned in it counts.'], ['After three angry guests', 'Three angry guests end the run.'], ['When a big goal is reached', 'A run is won when a big goal is reached.']],
    must: ['What is on the menu?', ['Food everybody knows', 'The food is what everybody knows, like burgers and noodles.'], ['Food from other worlds', 'The food comes from other worlds and moves on the plate.'], ['One dish, made perfectly', 'It is all about one dish, made perfectly.']],
    place: ['Where is the kitchen?', ['A food truck', 'The kitchen is a food truck.'], ['A fine restaurant', 'The kitchen is in a fine restaurant.'], ['A ship in space', 'The kitchen is on a ship in space.']],
  }],
  ['tanks', /\b(?:ships?|boats?|pirates?|naval|submarines?|schiffe?|barcos?|piratas?|bateaux?|navires?|navios?)\b/i, {
    noun: 'A battle between ships', best: 'The best captains', rivals: 'captains',
    play: ['How should the fights feel?', ['Slow, with heavy cannons', 'Ships are slow, and one good broadside decides.'], ['Fast and close', 'Ships are fast, and fights are close.'], ['Boarding other ships', 'The player gets close, jumps over and fights on the other ship.']],
    end: ['How does a run end?', ['When the ship sinks', 'A run goes on until the ship of the player sinks, and more enemies come all the time.'], ['With a giant ship', 'A run is won when a giant ship is sunk.'], CLOCK],
    must: ['What should be special about it?', ['Wind and waves', 'Wind and waves decide how a ship moves.'], ['A ship that gets better', 'The ship gets better parts during a run.'], ['Treasure to find', 'There is treasure to find between the fights.']],
    place: ['Where does it take place?', ['Warm islands', 'It takes place between warm islands.'], ['A stormy sea at night', 'It takes place on a stormy sea at night.'], ['Between icebergs', 'It takes place between icebergs.']],
  }],
  ['football', /\b(?:basket ?ball|hoops?|dunk\w*|hockey|volley ?ball|tennis|baseball|rugby|handball|cricket|dodge ?ball|ping ?pong)\b/i, {
    noun: 'A sports game', best: 'The best scorers', rivals: 'players of the other team',
    must: ['What makes it special?', ['Wild special moves', 'Every player has a wild special move.'], ['A strange place to play', 'The place they play in gets in the way.'], ['No rules', 'There are no fouls, and it gets rough.']],
    end: ['How does a match end?', ['After three minutes', 'A match lasts three minutes.'], ['With a number of points', 'Whoever has the points first wins.'], ['With the first miss', 'The first miss ends the run.']],
    place: ['Where do they play?', ['A yard between houses', 'They play in a yard between houses.'], ['A beach', 'They play on a beach.'], ['A big hall full of light', 'They play in a big hall full of light.']],
  }],
  ['horror', /\bescape ?rooms?\b/i, {
    noun: 'An escape game', best: 'The fastest to get out', rivals: 'others who are locked in',
    play: ['What does the player do most of the time?', ['Find hidden things', 'The player finds hidden things.'], ['Solve riddles', 'The player solves riddles that open the next door.'], ['Use things together', 'The player combines things that do not seem to belong together.']],
    end: ['How does a run end?', ['When the last door opens', 'A run is won when the last door opens, and the time counts.'], CLOCK],
    must: ['What makes it hard?', ['A clock that is running', 'A clock is running all the time.'], ['A room that changes', 'The room changes while the player is in it.'], ['Somebody who watches', 'Somebody watches the player and gets in the way.']],
    place: ['Where is the player locked in?', ['An old house', 'It takes place in an old house.'], ['A ship', 'It takes place on a ship.'], ['A laboratory', 'It takes place in a laboratory.']],
  }],
]
/** For the tests. */
export const INSIDE_COUNT = INSIDE.length
export const kindFor = (kind: KindId, prompt: string): Kind => ({ ...KINDS[kind], ...INSIDE.find(([k, words]) => k === kind && words.test(prompt))?.[2] })

// ---- The same for every kind ---------------------------------------------------------

/** The first answer is about the picture as much as about the mood, so it says what the base can be. */
const SERIOUS: Record<GameLook, Choice> = {
  real: ['Serious and realistic', 'It looks and feels serious and realistic.'],
  soft: ['Serious', 'It feels serious, with muted colours.'],
  blocky: ['Serious', 'It feels serious, with muted colours.'],
}
export const moodFor = (look: GameLook): Asked => ['How should it feel?', SERIOUS[look], ['Dark and tense', 'It looks and feels dark and tense.'], ['Bright and friendly', 'It looks and feels bright and friendly.'], ['Funny and a little mad', 'It looks and feels funny and a little mad.']]
export const HARD: Asked = ['How hard should it be?', ['Easy, for everybody', 'It is easy, so that everybody gets somewhere on the first try.'], ['Easy first, then harder and harder', 'It is easy in the first minute and gets harder all the time.'], ['Hard from the first second', 'It is hard from the first second.']]
export const LENGTH: Asked = ['How long should a good run take?', ['One or two minutes', 'A run takes one or two minutes.'], ['About five minutes', 'A run takes about five minutes.'], ['Ten minutes or more', 'A good run takes ten minutes or more.']]
/** The last answer brings no line. "You decide" would be odd here. */
export const NEVER: Asked = ['Is there something that must never be in it?', ['Blood', 'Blood.'], ['Things that jump out to scare', 'Things that jump out to scare.'], ['No, everything is fine', '']]
export const NEVER_CALM: Asked = ['Is there something that must never be in it?', ['Fights and weapons', 'Fights and weapons.'], ['Being rushed', 'Anything that rushes the player.'], ['No, everything is fine', '']]

export const build = (id: string, topic: Topic, [text, ...answers]: Asked, step?: BuildStep): Question => ({
  id, topic, text, ...(step && { step }), answers: answers.map(([t, line], i) => ({ id: `a${i + 1}`, text: t, line, offers: [] })),
})
