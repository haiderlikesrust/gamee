# Coast Lap (motorsport)

Fast cars race two laps on a 6.4 kilometre coast road in the evening: start lamps, seven computers, bends, a bridge, a tunnel, places, lap times, a result and one more race. Alone, or up to eight people on one road.

Good for: realistic car racing, time trials, races with friends. Works without changes, so keep it running after every edit. Alone the player picks Easy, Normal or Hard on the title; the very first race is one step easier than the choice of the creator. Played on a computer, with a keyboard or a gamepad.

Guides: real, real-effects
Engine: vehicle, players

## Files

| File | Holds | Edit it to |
|---|---|---|
| `manifest.json` | name, controls, `params`, rooms | rename, tune |
| `main.js` | puts the parts together, title, start, finish, test bot | change what happens when |
| `race.js` | lamps, gates, laps, places, results | change rules |
| `points.js` | `TABLE`: what way, pace, a clean drive, the finish and the place pay | see Points |
| `craft.js`, `car.js`, `tune.js` | how a car drives, all its numbers | leave alone |
| `drivers.js` | how computers drive | change rivals |
| `contact.js` | cars that touch, slipstream | leave alone |
| `net.js` | how cars of other people are shown | leave alone |
| `unseen.js` | the race without a picture, for our server | leave alone |
| `scene.js` | light, coast, road, rock, plants, sea | change the world |
| `cars.js` | `LIVERIES`, which shape of a car is drawn how far away | change colours and numbers |
| `paint.js` | the coin on the player's own car: its two colours, its logo on doors and bonnet, its ticker on the tail, and the gold car | change how the own car looks |
| `camera.js` | behind the car, bonnet, look back, round the car at the finish | change the view |
| `effects.js` | smoke, dust, tyre marks, sparks, flames | |
| `sound.js` | engine, tyres, wind, the others going by | |
| `lights.js` | the arch over the line with its lamps, the logo and the name of the coin | change what stands over the line |
| `posters.js` | the coin on three boards beside the road | move or add signs. A line of poles stands 15 metres from the road: a board behind it is cut in two |
| `hud.js` | place, points, laps, times, map, speed, gear, names, result | change what stands on the screen |
| `controls.js` | keys, gamepad, thumbs, two settings | change controls |

## Params

| Param | Default | Meaning | Sensible range |
|---|---|---|---|
| `laps` | 2 | laps in a race, a bit more than two minutes each | 1 to 5 |
| `rivals` | 7 | other cars when somebody plays alone. 0 is a race against the clock | 0 to 7 |
| `level` | 1 | how good the computers are: 0 easy, 1 normal, 2 hard. Alone only what is picked at first, with others it counts | 0 to 2 |

`match.least` in the manifest is the time in seconds nobody can be faster than, for one lap. It protects a race with others from somebody who only says he is home. After a change that makes a lap much faster or shorter, set it to about 0.95 of the best lap of the computers.

## Points

A lap has eight sectors, and each one pays when it is done: for the way, for the pace against a perfect car, and a little more when it was driven clean. The finish pays, and the place pays at the finish: more against better computers, and nothing without other cars. The easier first race pays like an easy one. Everything goes through `ctx.run.add` in `points.js` and stands on the screen through `hud.points(got, why)`. Private races pay nothing.

Points are paid sector by sector, so a rule like "three times the points for 10 seconds" only counts when a sector ends in that time. If you raise anything in `TABLE` or let races be longer, raise `scoring.maxPerRun` and `scoring.maxPerSecond` with it. A lap may never pay more than `match.least.points` says (`home` with the finish and first place, `out` without them), or honest players are refused in public races. Do not pay for overtaking, for time or for driving in circles: whoever wants more points has to drive better.

## Rules for changes

What may change: names and words, colours and numbers of the cars (`LIVERIES`), the player's own car (`paint.js`), signs, sound, the picture on the screen, `params`, and the table of points within its limits.

What never changes: the road and its gates (`games/engine-real/race`), the checks in `race.js` that make a lap count, the numbers in `craft.js`, `car.js` and `tune.js`, `net.js`, `contact.js` and `match.least`. Our server drives every race again, and a car that drives differently for one player would be refused or unfair.

What is not possible here, so never promise it: night, rain or another time of day, another road, other vehicles, damage, pit stops, fuel, nitro, weapons, things to pick up, points for drifting, tuning, a faster car for somebody who paid, more than eight cars, more than five laps. If the creator wants something like that, build the nearest thing that is allowed and say so.

The coin does two things here. A holder with the gold look drives a gold car (`goldOf` in `paint.js`). A better score from a tier is counted by the engine. With a coin the player's car wears the colours of its logo. When the creator names other colours for it, return those in `ownLivery` and keep the emblem and the gold car. Nothing is sold: there is no shop button, and speed, damage, health, lives and skins do nothing.

Everything that is seen or heard goes by `car.model.object`, once a picture (`picture()` in `main.js`), never by `car.position`: the engine steps 60 times a second and draws in between. Nothing of the picture draws from `ctx.rng`. Real makes, badges and team names never appear. "Back on the road" always goes dark first and gives the car back slow enough to steer (100 km/h at most), never as a jump on the screen. Who only holds the gas must come last on Normal: `tests/motorsport-feel.test.ts` holds that.

## Moments

`sharp-start`, `overtake`, `lead`, `lap-finished`, `best-lap`, `race-finished`, `podium`, `race-won`, all in `listen()` in `main.js`.
