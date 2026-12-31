# Quiet Wood (hunt)

A hunt for red deer, wild boars, a fox and a brown bear in an old forest at sunrise, seen from behind the shoulder of the hunter: five minutes, three tags, ten cartridges. A pack of wolves lives in the same wood and hunts the same deer. Small herds graze, look up, wander on, and smell, hear and see: families of hinds with their young and one stag, led by an old hind who looks up most, and a few stags by themselves. One comes close against the wind, low and slowly, aims through the glass, holds the breath and has one good shot. An animal falls where it stands, or runs on and leaves prints to follow. Points come from where the shot went, how near it was and whether the herd had noticed anything. Then a choice: carry it to the camp on the shoulders, slowly and without a hand free for the rifle, for half of its points again, or stalk the next one.

Good for: hunting, stalking, a quiet game about patience. Works without changes, so keep it running after every edit. The player picks Easy, Normal or Hard on the title; the very first hunt is one step easier than the choice of the creator. Alone only. Best on a computer, with keyboard and mouse or a gamepad.

It stays calm and respectful, like a nature film: some blood where an animal was hit and on its way, and what wolves leave of a deer. No guts, no torn off parts, no fountains, no cries, no trophies on a wall. An animal lies down and is still. The dial `blood` at 0 takes all of it away. The cover, the clip and the first picture never show any.

Guides: real, real-effects
Engine: players

## Files

| File | Holds | Edit it to |
|---|---|---|
| `manifest.json` | name, controls, `params`, dials, moments | rename, tune |
| `main.js` | puts the parts together, title, start, end, test bot | change what happens when |
| `run.js` | one hunt: tags, cartridges, time, going to an animal, lifting and carrying it, the camp | change rules |
| `points.js` | what an animal is worth | see Points |
| `tune.js` | every number that decides something | tune with care, see Rules |
| `herds.js` | who is in a herd, and what they do: graze, look up, walk behind the leading hind, flee, lie down | change how they behave |
| `wolves.js` | the hunt of the pack from the first howl to the meal: when, after whom, whether it ends well, when they leave | change how often and how it ends |
| `pack.js` | how wolves run together, spread out, take hold of a deer and pull it down | leave alone |
| `anger.js` | wolves and the hunter: when they stand around him, growl, and one of them runs at him; how they go along with him when he carries an animal | leave alone, use the dial `attacks` |
| `bear.js` | the brown bear: what it does in peace, and how it warns a hunter who comes too near and runs at him | leave alone, use the dials `bears` and `attacks` |
| `bay.js` | a wild boar that stands its ground against the pack | |
| `blood.js` | where the picture shows blood, decides nothing | |
| `senses.js` | how they smell, hear and see, the wind, `WHY` a herd left | |
| `skin.js` | taking the hide of a stag or a hind instead of carrying all of it, and putting it down in the camp | use the dial `skinning`, see Rules |
| `shot.js` | flight of the bullet, what it meets | leave alone |
| `walk.js` | how the hunter walks, crouches, kneels and aims | |
| `places.js` | open places of the wood, ways around the trunks | leave alone |
| `camp.js` | where the camp is, the bed of branches, what stands in the way there | leave alone |
| `campsite.js` | what one sees of the camp | change how it looks |
| `hunter.js` | the body one sees, follows `walk.js` | |
| `camera.js` | behind the shoulder, through the glass | change the view |
| `scene.js` | light, wood, ground, hoof prints | change the light |
| `sound.js` | steps, wind, birds, the rifle, a stag that is startled | |
| `posters.js` | the flag at the camp and the boards with the coin | move them |
| `hud.js` | time, points, tags, cartridges, wind, where the herds are, the card of an animal, the way to the camp | change what stands on the screen |
| `controls.js` | keys, gamepad, thumbs, the level on the title | change controls |
| `unseen.js` | the hunt without a picture, for our server | leave alone |
| `bot.js` | a hunter who plays by himself, for tests | |

## Params

| Param | Default | Meaning | Sensible range |
|---|---|---|---|
| `minutes` | 5 | length of a hunt | 2 to 12 |
| `tags` | 3 | animals one may take, hinds and young ones count too; the hunt ends when all are taken and the last one is carried home or left | 1 to 6 |
| `rounds` | 10 | cartridges | 1 to 20 |
| `level` | 1 | 0 easy, 1 normal, 2 hard: how fast deer notice something, how much the sight moves, what is paid | 0 to 2 |
| `boars` | 2 | wild boars in the thicket: 0 none, 1 one, 2 two by themselves, 3 a pair and one | 0 to 3 |
| `foxes` | 1 | foxes, each alone and always on its way | 0 to 2 |
| `wolves` | 4 | wolves in the pack: 0 none, 1 one that only runs after deer and never gets one | 0 to 6 |
| `bears` | 1 | brown bears, each alone and far from the camp: 0 none | 0 to 2 |
| `attacks` | 1 | 1: a wolf may turn on the hunter after a shot at the pack or beside its food, and a bear stands its ground when he comes too near. 0: they always run from him | 0 or 1 |
| `blood` | 1 | 0 none and no eaten deer or old bones, 1 as in a nature film, 2 more of it; changes only the picture, never the run | 0 to 2 |
| `skinning` | 1 | 1: he may take the hide of a stag or a hind instead of carrying the whole animal. 0: only the whole animal | 0 or 1 |
| `shy` | 1 | how watchful the deer are, on top of the level | 0.4 to 2 |
| `herds` | 3 | herds in the wood | 1 to 5 |
| `size` | 3 | how big the herds are: hinds in a family (young ones and one stag come on top); herds of stags have one less | 1 to 5 |
| `light` | 0 | 0 low sun in the morning, 1 clear day, 2 grey sky | 0 to 2 |
| `prints` | 1 | whether a stag that was hit leaves prints | 0 or 1 |

There are no effect keys: nothing is sold in this game yet, every hunter has the same rifle.

## Points

`worthOf` in `points.js` works out a stag at the moment of the hit: 1000 times what the place of the hit is worth (lungs 1.5, neck 1.1, body 0.9, legs 0.5), the strength of the stag, near or far, whether the herd was calm, hits in a row, and the level. A hind is worth six tenths of an ordinary stag. A young one is worth nothing and still takes a tag, so one has to look before the shot; the glass says so. A wolf is worth a little more than a hind and less than a stag. A brown bear is worth most, about half as much again as a stag of the same strength. Nobody can carry it: when the hunter has gone to it, it pays in full, the share for the camp with it, the screen says so, and the hunt does not wait for it. What the pack kills pays nothing, takes no tag and cannot be taken. Six tenths are paid when it lies, the rest when the hunter has gone to it. Brought to the camp it pays half of its worth again (`PAY.home`), once. A hide pays less for the way home: 0.22 of the worth after one clean shot, 0.15 with a hole in the flank, 0.08 when it is torn (`PAY.hide`). It is light, so a hunter with hides goes on sooner; keep it below the whole animal. Walking, waiting and shooting at trees pay nothing, and must never pay. Everything goes through `ctx.run.add`. Whoever raises `PAY` or lets a hunt have more tags raises `scoring.maxPerRun` and `scoring.maxPerSecond` with it.

## Places to build on

- Something happens at a moment of the hunt: `run.on('hit' | 'miss' | 'flee' | 'lies' | 'taken' | 'lifts' | 'up' | 'down' | 'home' | 'over' | 'cuts' | 'hide' | 'stops' | 'hung', ...)` in `listen()` of `main.js`. The pack tells `'howls' | 'hunts' | 'bites' | 'kills' | 'fails'`, and with a boar `'bays' | 'rushes' | 'leaves'`. Nothing may be paid for what the pack does. A bear tells `'rears' | 'thuds' | 'huffs' | 'feints' | 'holds' | 'swats' | 'springs' | 'misses' | 'rams' | 'lets' | 'scared'`.
- Another way for a herd to behave: `calm()` in `herds.js`. Use the `rng` of the run and nothing else for chance.
- Another reward for a kind of shot: a line in `worthOf`, with a word that the card shows.
- Signs of the coin: `posters.js`. Prices only in the coin.

## Rules for changes

What may change: names and words, the light, signs, sounds, the picture on the screen, `params`, `PAY` within its limits, `SENSE`, `DEER`, `HOG`, `VIX`, `BRUIN`, `HUNT` and `BAY` in small steps, `BOAR.turns` (how often a hit boar turns on him), `ANGER.returns` and `ANGER.guards` (how often wolves do).

A wild boar sees badly and smells well. One that is hit and does not fall may turn on the hunter: it stands and faces him for at least 2.4 seconds, says so on the screen, then runs at him once in a line he can step out of. Another shot stops it and pays a quarter more. If it catches him he is knocked down for under four seconds and drops what he carries; he never dies and loses no points. Keep the warning, the single charge and the harmless fall: they are what makes it fair.

A fox trots about alone, puts its nose down here and there and is seldom long in one place. It hears and smells better than a deer, is small in the glass and gone in a few leaps. It never turns on anybody. He carries it by the hind legs in one hand, a little faster than a deer on his shoulders; the rifle hangs at his back all the same.

He can take the hide of a stag or a hind (`SKIN`, dial `skinning`): E held at the animal instead of tapped, in under seven seconds of kneeling, during which he cannot shoot. Whoever walks away breaks it off and goes on later where he stopped, and a wolf that knocks him down ends it too. He carries three hides at the most, together with one whole animal if he likes, each makes him a little slower. In the camp he puts them down in a row. The body stays in the wood and draws the pack. Without blood (`blood` 0) the picture goes dark while he does it. Boars, foxes, wolves and young deer have no hide to take.

The pack lives at the dark side of the wood, far from where the hunter comes in. It howls, goes after a herd one behind the other, creeps up and runs. Most chases end with the deer gone; one deer in a hunt at the most is pulled down and eaten, never a young one, never a strong stag, and never one of the last three (`HUNT`). Now and then it tries a wild boar: that one turns to them, goes for whoever comes too close, and they leave without it (`BAY`). A shot nearby drives them off, and a deer they were holding runs on. Wolves can be shot and taken like the others. They keep away from the hunter; when he carries an animal they may come nearer, stand between the trunks and go along with him for a while (`FOLLOW`).

They attack him for two reasons only (`ANGER`, dial `attacks`): he has shot at one of them and they come back, or he walks up to what they are eating. First they howl and stand around him at a distance. One growls for at least 2.8 seconds, with a sign over it and a sentence on the screen, and then it runs at him once, in a line he can step out of, also with an animal on his shoulders. A shot drives all of them off, a hit stops it, and walking away from their food or standing in the camp ends it. If it catches him he is knocked down for under four seconds and drops what he carries. After that they are quiet for at least 44 seconds, and it happens three times in a hunt at the most. Keep all of this: the reason, the warning, one wolf, one run, the harmless fall. One that is stopped pays no more than a hind, however near it was: they come to him, so shooting at them must never pay more than stalking (`ANGER.stopped`).

A brown bear lives by itself, at least 74 m from where the hunter comes in and never near the camp. It noses through the undergrowth, sniffs, pulls at fallen logs with a fore paw and stands up on its hind legs to look. It sees badly, smells better than anybody else in the wood, and gives way: to wolves, to a shot, and to a man it notices in time. Only a hunter it notices from less than 21 m, or 30 m when it has given way before, is warned (`BEAR`): it stands up and huffs, runs at him and stops six metres before him, strikes the ground and huffs there for at least 3.4 seconds, and all of it has a sign over it and a sentence on the screen. If he goes back two and a half metres, or stands in the camp, it lets him go. If he does not, it comes once, in a line he can step out of, and knocks him down for under four seconds. It stands beside him for about a second and leaves. A shot drives it off as long as it only warns, a hit stops it. After that it is quiet for at least 45 seconds, and it happens twice in a hunt at the most. Keep all of this. One that is hit after it has stood up pays less than a hind (`BEAR.stopped`), so making it angry must never pay more than stalking. One that is hit runs or lies down and turns on nobody. The carcass stays where it is. Wolves and bears keep away from each other.

What never changes: the land and its trunks (`wood.land`), `places.js`, `shot.js`, `unseen.js`, and that all of it moves in fixed steps out of the seed and the hands of the player. Our server plays every hunt again and must come to the same points, so nothing that decides may ask the picture, the quality, the clock or `Math.random`.

What is not possible here, so never promise it: animals other than red deer (stags, hinds, young ones), wild boars, foxes, wolves and brown bears, more than two bears, bear cubs, a bear that fights wolves or eats what he has shot, a bigger land, other seasons, night, rain or snow, a bow, traps, calls, dogs, vehicles, hunting together or against each other, animals that attack the hunter without a reason, hunt him or kill him, wolves that eat the deer on his shoulders, the hide of a boar, a fox, a wolf or a young deer, guts and torn off parts, crafting, selling hides, meat or fur, a shop, better rifles. If the creator wants something like that, build the nearest thing that is allowed and say so. The questions before a launch say the same, see src/lib/server/ai/ask/cannot-hunt.ts.
