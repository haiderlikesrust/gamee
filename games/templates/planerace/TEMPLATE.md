# Cape Race (planerace)

Race planes fly three laps of 6.5 kilometres through eighteen gates of tall cloth pylons, low over the sea and along the mountains in the evening: a flying start behind lamps, seven computers, weight in every turn, places, lap times, a result and one more race. Alone, or up to eight people over one coast. A second button on the title is free flight: one takes off from the coast road and flies wherever one wants.

Good for: realistic air racing, time trials, races with friends, looking around from above. Works without changes, so keep it running after every edit. Alone the player picks Easy, Normal or Hard on the title; the very first race is one step easier than the choice of the creator. Played on a computer, with a keyboard or a gamepad.

Guides: real, real-effects
Engine: vehicle, players

## Files

| File | Holds | Edit it to |
|---|---|---|
| `manifest.json` | name, controls, `params`, rooms | rename, tune |
| `main.js` | puts the parts together, title, start, finish, free flight, test bot | change what happens when |
| `race.js` | lamps, gates, laps, places, results | change rules |
| `free.js` | free flight: the runway, and where one goes on after a crash | change free flight |
| `points.js` | `TABLE`: what way, pace, a clean flight, the finish and the place pay | see Points |
| `craft.js`, `plane.js`, `tune.js` | how a plane flies, all numbers | leave alone |
| `drivers.js` | how computers fly | change rivals |
| `net.js` | how planes of other people are shown | leave alone |
| `unseen.js` | the race without a picture, for our server | leave alone |
| `scene.js` | light, coast, road, the sea | change the world |
| `planes.js` | `LIVERIES`, which shape of a plane is drawn how far away | change colours |
| `paint.js` | the coin on the player's own plane: its colours, its logo, and the gold plane | change how the own plane looks |
| `wheels.js` | the wheels that fold away after the start | |
| `pylons.js` | the striped pylons with the logo, the light over the next gate | change how a gate looks |
| `camera.js` | behind the plane, from the seat, look back, beside the plane at the finish | change the view |
| `effects.js` | smoke, vapour at the wing tips, dust and spray | |
| `sound.js` | engine, propeller, wind, the others going by | |
| `posters.js` | the boards of the coin on the sea and on the hills | move the boards |
| `hud.js` | place, points, laps, times, map, speed, height, names, result | change what stands on the screen |
| `controls.js` | keys, gamepad, thumbs, three settings | change controls |

## Params

| Param | Default | Meaning | Sensible range |
|---|---|---|---|
| `laps` | 3 | laps in a race, about a minute each | 1 to 6 |
| `rivals` | 7 | other planes when somebody plays alone. 0 is a race against the clock | 0 to 7 |
| `level` | 1 | how good the computers are: 0 easy, 1 normal, 2 hard. Alone only what is picked at first, with others it counts | 0 to 2 |
| `gusts` | 0.6 | how much the air shakes the planes: 0 is still, 1.2 is rough | 0 to 1.2 |

`match.least` in the manifest is the time in seconds nobody can be faster than, for one lap. It protects a race with others from somebody who only says he is home. After a change that makes a lap much faster or shorter, set it to about 0.95 of the best lap of the computers.

## Points

A lap has nine sectors of two gates, and each one pays when it is done: for the way, for the pace against a perfect plane, and a little more when it was flown clean. The finish pays, and the place pays at the finish: more against better computers, and nothing without other planes. The easier first race pays like an easy one. Everything goes through `ctx.run.add` in `points.js` and stands on the screen through `hud.points(got, why)`. Private races and free flight pay nothing.

Points are paid sector by sector, so a rule like "three times the points for 10 seconds" only counts when a sector ends in that time. If you raise anything in `TABLE` or let races be longer, raise `scoring.maxPerRun` and `scoring.maxPerSecond` with it. A lap may never pay more than `match.least.points` says (`home` with the finish and first place, `out` without them), or honest players are refused in public races. Do not pay for overtaking, for rolls, for time or for flying in circles: whoever wants more points has to fly better.

## Rules for changes

What may change: names and words, colours of the planes (`LIVERIES`), the player's own plane (`paint.js`), signs, sound, the picture on the screen, `params`, and the table of points within its limits.

What never changes: the course and its gates (`games/engine-real/race`), the checks in `race.js` that make a lap count, the numbers in `craft.js`, `plane.js` and `tune.js`, `net.js` and `match.least`. Our server flies every race again in the same air, and a plane that flies differently for one player would be refused or unfair.

A missed gate, or a pylon that was touched, holds the engine back for a moment. After two missed gates in a row the plane is put back on the course. Whoever flies into the ground goes on from the course too.

What is not possible here, so never promise it: night, rain, storms or another time of day, another coast, city or desert, other aircraft or vehicles, damage, landing, fuel, nitro, weapons, things to pick up, points for rolls or tricks, tuning, a faster plane for somebody who paid, more than eight planes, more than six laps, free flight with other people. If the creator wants something like that, build the nearest thing that is allowed and say so.
