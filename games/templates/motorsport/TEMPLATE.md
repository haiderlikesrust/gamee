# Realistic car race (motorsport)

Fast cars race two laps on a 6.4 kilometre coast road in the evening: start lamps, seven computers, bends, a bridge, a tunnel, places, lap times, a result and one more race. Alone, or up to eight people on one road.

Good for: realistic car racing, time trials, races with friends. Works without changes, so keep it running after every edit. Alone the player picks Easy, Normal or Hard on the title; the very first race is one step easier than the choice of the creator. Test version: no points, no damage, no pit lane yet.

Engine: vehicle

## Files

| File | Holds | Edit it to |
|---|---|---|
| `manifest.json` | name, controls, `params`, rooms | rename, tune |
| `main.js` | puts the parts together, title, start, finish, test bot | change what happens when |
| `race.js` | lamps, gates, laps, places, results | change rules |
| `craft.js`, `car.js`, `tune.js` | how a car drives, all its numbers | change how driving feels |
| `drivers.js` | how computers drive | change rivals |
| `contact.js` | cars that touch, slipstream | |
| `net.js` | how cars of other people are shown | |
| `scene.js` | light, coast, road, rock, plants, sea | change the world |
| `cars.js` | `LIVERIES`, which shape of a car is drawn how far away | change colours and numbers |
| `camera.js` | behind the car, bonnet, look back, round the car at the finish | change the view |
| `effects.js` | smoke, dust, tyre marks, sparks, flames | |
| `sound.js` | engine, tyres, wind, the others going by | |
| `lights.js` | the arch over the line with its lamps | |
| `posters.js` | the coin on three boards beside the road | |
| `hud.js` | place, laps, times, map, speed, gear, names, result | change what stands on the screen |
| `controls.js` | keys, gamepad, thumbs, two settings | change controls |

## Params

| Param | Default | Meaning | Sensible range |
|---|---|---|---|
| `laps` | 2 | laps in a race, a bit more than two minutes each | 1 to 5 |
| `rivals` | 7 | other cars when somebody plays alone. 0 is a race against the clock | 0 to 7 |
| `level` | 1 | how good the computers are: 0 easy, 1 normal, 2 hard. Alone only what is picked at first, with others it counts | 0 to 2 |

`match.least` in the manifest is the time in seconds nobody can be faster than, for one lap. It protects a race with others from somebody who only says he is home. After a change that makes a lap much faster or shorter, set it to about 0.95 of the best lap of the computers.

## Rules for changes

Everything that is seen or heard goes by `car.model.object`, once a picture (`picture()` in `main.js`), never by `car.position`: the engine steps 60 times a second and draws in between. Nothing of the picture draws from `ctx.rng`. Real makes, badges and team names never appear. "Back on the road" always goes dark first and gives the car back slow enough to steer (100 km/h at most), never as a jump on the screen. Who only holds the gas must come last on Normal: `tests/motorsport-feel.test.ts` holds that.

## Moments

`sharp-start`, `overtake`, `lead`, `lap-finished`, `best-lap`, `race-finished`, `podium`, `race-won`, all in `listen()` in `main.js`.
