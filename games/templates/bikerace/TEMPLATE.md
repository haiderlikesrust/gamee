# Knee Down (bikerace)

Eight motorbikes race two laps on a 6.4 kilometre coast road in the evening: start lamps, seven computers, bends, a bridge, a tunnel, places, lap times, a result and one more race. Alone, or up to eight people on one road.

Good for: realistic motorbike racing, time trials, races with friends. Works without changes, so keep it running after every edit. Alone the player picks Easy, Normal or Hard on the title; the very first race is one step easier than the choice of the creator. Played on a computer, with a keyboard or a gamepad.

Guides: real, real-effects
Engine: vehicle, players

## Files

| File | Holds | Edit it to |
|---|---|---|
| `manifest.json` | name, controls, `params`, rooms | rename, tune |
| `main.js` | puts the parts together, title, start, finish, test bot | change what happens when |
| `race.js` | lamps, gates, laps, places, results | change rules |
| `points.js` | `TABLE`: what way, pace, a clean drive, the finish and the place pay | see Points |
| `craft.js`, `bike.js`, `tune.js` | how a bike rides, falls and stands up again, the riding help, all numbers | leave alone |
| `drivers.js` | how computers ride | change rivals |
| `contact.js` | bikes that touch, slipstream | leave alone |
| `net.js` | how bikes of other people are shown | leave alone |
| `unseen.js` | the race without a picture, for our server | leave alone |
| `scene.js` | light, coast, road, rock, plants, sea | change the world |
| `bikes.js` | `LIVERIES`, which shape of a bike and its rider is drawn how far away | change colours |
| `paint.js` | the coin on the player's own bike, suit and helmet: its two colours, its logo, and the gold bike | change how the own bike looks |
| `camera.js` | behind the bike, over the bar with his own eyes, look back, falls, round the bike at the finish | change the view |
| `effects.js` | what a knock throws off. Smoke, dust, tyre marks and sparks of a bike come from `BikeRide` of the engine | |
| `sound.js` | engine, tyres, wind, falls, the others going by | |
| `lights.js` | the arch over the line with its lamps, the logo and the name of the coin | change what stands over the line |
| `posters.js` | the coin on three boards beside the road | move or add signs. A line of poles stands 15 metres from the road: a board behind it is cut in two |
| `hud.js` | place, points, laps, times, map, speed, gear, names, result | change what stands on the screen |
| `controls.js` | keys, gamepad, thumbs, two settings | change controls |

## Params

| Param | Default | Meaning | Sensible range |
|---|---|---|---|
| `laps` | 2 | laps in a race, a bit more than two minutes each | 1 to 5 |
| `rivals` | 7 | other bikes when somebody plays alone. 0 is a race against the clock | 0 to 7 |
| `level` | 1 | how good the computers are: 0 easy, 1 normal, 2 hard. Alone only what is picked at first, with others it counts | 0 to 2 |

`match.least` in the manifest is the time in seconds nobody can be faster than, for one lap. It protects a race with others from somebody who only says he is home. After a change that makes a lap much faster or shorter, set it to about 0.95 of the best lap of the computers.

## Points

A lap has eight sectors, and each one pays when it is done: for the way, for the pace against a perfect bike, and a little more when it was ridden clean. The finish pays, and the place pays at the finish: more against better computers, and nothing without other bikes. The easier first race pays like an easy one. Everything goes through `ctx.run.add` in `points.js` and stands on the screen through `hud.points(got, why)`. Private races pay nothing.

Points are paid sector by sector, so a rule like "three times the points for 10 seconds" only counts when a sector ends in that time. If you raise anything in `TABLE` or let races be longer, raise `scoring.maxPerRun` and `scoring.maxPerSecond` with it. A lap may never pay more than `match.least.points` says (`home` with the finish and first place, `out` without them), or honest players are refused in public races. Do not pay for overtaking, for wheelies, for time or for riding in circles: whoever wants more points has to ride better.

## The riding help and falls

With the help on, which is how everybody begins, a key means "over to that side": `aid()` in `bike.js` works out the lean, brakes before a bend that is too fast and leans against the edge of the road. It does not ride round a bend for him: without a key the bike goes straight on. Whoever does not steer, or only holds one key down, is helped with less speed in the bends. Without the help the keys are the lean itself: faster for somebody who can, and braking hard deep in a lean throws him off. A fall costs about three seconds and the clean part of a sector. The computers ride the same bike and lean it themselves.

## Rules for changes

What may change: names and words, colours of the bikes (`LIVERIES`), the player's own bike (`paint.js`), signs, sound, the picture on the screen, `params`, and the table of points within its limits.

What never changes: the road and its gates (`games/engine-real/race`), the checks in `race.js` that make a lap count, the numbers in `craft.js`, `bike.js` and `tune.js`, `net.js`, `contact.js` and `match.least`. Our server rides every race again, and a bike that rides differently for one player would be refused or unfair.

What is not possible here, so never promise it: night, rain or another time of day, another road, other vehicles, two people on one bike, damage, injuries, pit stops, fuel, nitro, weapons, kicking others, things to pick up, points for wheelies or tricks, tuning, a faster bike for somebody who paid, more than eight bikes, more than five laps. If the creator wants something like that, build the nearest thing that is allowed and say so.

The coin does two things here. A holder with the gold look rides a gold bike (`ownLivery` in `paint.js`). A better score from a tier is counted by the engine. With a coin the player's bike wears the colours of its logo. When the creator names other colours for it, return those in `ownLivery` and keep the emblem and the gold bike. Nothing is sold: there is no shop button, and speed, damage, health, lives and skins do nothing.

Everything that is seen or heard goes by `bike.model.object`, once a picture (`picture()` in `main.js`), never by `bike.position`: the engine steps 60 times a second and draws in between. Nothing of the picture draws from `ctx.rng`. Real makes, badges and team names never appear. "Back on the road" always goes dark first and gives the bike back slow enough to steer (100 km/h at most), never as a jump on the screen. Who only holds the gas must come last on Normal: `tests/bikerace.test.ts` holds that.

## Moments

`sharp-start`, `overtake`, `lead`, `lap-finished`, `best-lap`, `race-finished`, `podium`, `race-won`, all in `listen()` in `main.js`.
