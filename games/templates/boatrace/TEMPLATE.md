# Harbour Run (boatrace)

Long power boats race three laps of 3.1 kilometres around fourteen pairs of buoys, in a bay below high cliffs in the evening: start lamps, seven computers, real waves, an arch of rock, places, lap times, a result and one more race. Alone, or up to eight people on one sea.

Good for: realistic boat racing, time trials, races with friends. Works without changes, so keep it running after every edit. Alone the player picks Easy, Normal or Hard on the title; the very first race is one step easier than the choice of the creator. Played on a computer, with a keyboard or a gamepad.

Guides: real, real-effects
Engine: vehicle, players

## Files

| File | Holds | Edit it to |
|---|---|---|
| `manifest.json` | name, controls, `params`, rooms | rename, tune |
| `main.js` | puts the parts together, title, start, finish, test bot | change what happens when |
| `race.js` | lamps, buoys, laps, places, results | change rules |
| `points.js` | `TABLE`: what way, pace, a clean drive, the finish and the place pay | see Points |
| `craft.js`, `boat.js`, `sea.js`, `tune.js` | how a boat drives, the waves, all numbers | leave alone |
| `drivers.js` | how computers drive | change rivals |
| `contact.js` | boats that touch, slipstream | leave alone |
| `net.js` | how boats of other people are shown | leave alone |
| `unseen.js` | the race without a picture, for our server | leave alone |
| `scene.js` | light, coast, rock, the sea | change the world |
| `boats.js` | `LIVERIES`, which shape of a boat is drawn how far away | change colours |
| `paint.js` | the coin on the player's own boat: its two colours, its logo, and the gold boat | change how the own boat looks |
| `buoys.js` | the red and yellow buoys with the logo, the light over the next pair | change how a buoy looks |
| `camera.js` | behind the boat, over the bow, look back, round the boat at the finish | change the view |
| `effects.js` | wake, spray, smoke at the start | |
| `sound.js` | engines, water, wind, the others going by | |
| `lights.js` | the floating gate over the line with its lamps, the logo and the name of the coin | change what stands over the line |
| `posters.js` | the floating boards of the coin beside the course | move the boards |
| `hud.js` | place, points, laps, times, map, speed, names, result | change what stands on the screen |
| `controls.js` | keys, gamepad, thumbs, two settings | change controls |

## Params

| Param | Default | Meaning | Sensible range |
|---|---|---|---|
| `laps` | 3 | laps in a race, about a minute and a half each | 1 to 6 |
| `rivals` | 7 | other boats when somebody plays alone. 0 is a race against the clock | 0 to 7 |
| `level` | 1 | how good the computers are: 0 easy, 1 normal, 2 hard. Alone only what is picked at first, with others it counts | 0 to 2 |
| `waves` | 0.4 | how high the sea is: 0.2 is calm, at 0.5 the boats jump | 0.2 to 0.5 |

`match.least` in the manifest is the time in seconds nobody can be faster than, for one lap. It protects a race with others from somebody who only says he is home. After a change that makes a lap much faster or shorter, set it to about 0.95 of the best lap of the computers.

## Points

A lap has seven sectors of two pairs of buoys, and each one pays when it is done: for the way, for the pace against a perfect boat, and a little more when it was driven clean. The finish pays, and the place pays at the finish: more against better computers, and nothing without other boats. The easier first race pays like an easy one. Everything goes through `ctx.run.add` in `points.js` and stands on the screen through `hud.points(got, why)`. Private races pay nothing.

Points are paid sector by sector, so a rule like "three times the points for 10 seconds" only counts when a sector ends in that time. If you raise anything in `TABLE` or let races be longer, raise `scoring.maxPerRun` and `scoring.maxPerSecond` with it. A lap may never pay more than `match.least.points` says (`home` with the finish and first place, `out` without them), or honest players are refused in public races. Do not pay for overtaking, for jumps, for time or for driving in circles: whoever wants more points has to drive better.

## Rules for changes

What may change: names and words, colours of the boats (`LIVERIES`), the player's own boat (`paint.js`), signs, sound, the picture on the screen, `params`, and the table of points within its limits.

What never changes: the course and its buoys (`games/engine-real/race`), the checks in `race.js` that make a lap count, the numbers in `craft.js`, `boat.js`, `sea.js` and `tune.js`, `net.js`, `contact.js` and `match.least`. Our server drives every race again on the same waves, and a boat that drives differently for one player would be refused or unfair.

One missed pair of buoys holds the engines back for a moment. After two in a row the boat is put back between the last ones.

What is not possible here, so never promise it: night, rain, storms or another time of day, another bay, river or lake, other vehicles, damage, sinking, fuel, nitro, weapons, things to pick up, points for jumps or tricks, tuning, a faster boat for somebody who paid, more than eight boats, more than six laps. If the creator wants something like that, build the nearest thing that is allowed and say so.

The coin does two things here. A holder with the gold look drives a gold boat (`boats.js` asks `ctx.coin.unlocked('gold')`, `ownLivery` in `paint.js` paints it). A better score from a tier is counted by the engine. With a coin the player's boat wears the colours of its logo. When the creator names other colours for it, return those in `ownLivery` and keep the emblem and the gold boat. Nothing is sold: there is no shop button, and speed, damage, health, lives and skins do nothing.

Everything that is seen or heard goes by `boat.model.object`, once a picture (`picture()` in `main.js`), never by `boat.position`: the engine steps 60 times a second and draws in between. There is one sea for the picture and the driving (`createSea`): never move the water in the picture alone. Nothing of the picture draws from `ctx.rng`. Real makes, badges and team names never appear. "Back to the buoys" always goes dark first and gives the boat back slow enough to steer, never as a jump on the screen. Who only holds the power must come last on Normal: `tests/boatrace.test.ts` holds that.

## Moments

`sharp-start`, `overtake`, `lead`, `lap-finished`, `best-lap`, `race-finished`, `podium`, `race-won`, all in `listen()` in `main.js`.
