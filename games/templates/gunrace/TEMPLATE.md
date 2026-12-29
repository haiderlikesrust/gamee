# Armed Race (gunrace)

Fast cars with two machine guns beside the bonnet race two laps on a 6.4 kilometre coast road in the evening. Whoever loses all armour spins out in smoke for two and a half seconds, comes back on the road and drives on. Beaten rivals pay, and so do pace and place.

Good for: races with guns, car combat, a chase on the road. Works without changes, so keep it running after every edit. For one player against up to seven computers. The player picks Easy, Normal or Hard on the title; the very first race is one step easier than the choice of the creator. Played on a computer, with a keyboard or a gamepad.

Guides: real, real-effects
Engine: vehicle, players

## Files

| File | Holds | Edit it to |
|---|---|---|
| `manifest.json` | name, controls, `params` | rename, tune |
| `main.js` | puts the parts together, title, start, finish, test bot | change what happens when |
| `cargun.js` | `GUN`: damage, rounds a second, reach, how wide it aims; whom the guns are on | change how the guns shoot |
| `hunt.js` | `HUNT`: armour, how long somebody is out; `PAY`: what a beaten rival is worth; how rivals shoot back | change the fight, see Points |
| `sight.js` | everything seen and heard of the guns: barrels, flash, streaks, sparks, smoke, fire, the sight, rounds and armour on the screen | change the look, colours and words |
| `race.js` | lamps, gates, laps, places, results | change rules |
| `points.js` | `TABLE`: what way, pace, a clean drive, the finish and the place pay | see Points |
| `craft.js`, `car.js`, `tune.js` | how a car drives, all its numbers | leave alone |
| `drivers.js` | how computers drive | change rivals |
| `contact.js` | cars that touch, slipstream | leave alone |
| `net.js` | not used here, there are no matches | leave alone |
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
| `rivals` | 7 | other cars. With 0 there is nobody to shoot at | 3 to 7 |
| `level` | 1 | how good the computers drive: 0 easy, 1 normal, 2 hard. Only what is picked at first | 0 to 2 |
| `gunPower` | 1 | how hard the guns hit, also those of the rivals. At 1 about twenty-six hits from near beat a rival, at 2 thirteen | 0.5 to 2 |
| `rounds` | 110 | ammunition. It is filled up four times a lap | 40 to 240 |
| `shootBack` | 1 | rivals never shoot, shoot softly, or harder: 0, 1, 2. They only fire at a player in front of them | 0 to 2 |

## Points

A beaten rival pays 120, and a quarter more for each one in a row within 15 seconds, up to 240. The same car pays again after eight seconds at the earliest, and twelve pay in a lap at most. On easy it is 60 percent. All of that is `PAY` in `hunt.js`. A rival who goes out for another reason pays nothing, and neither do hits.

A lap has eight sectors, and each one pays when it is done: for the way, for the pace against a perfect car, and a little more when it was driven clean. The finish pays, and the place pays at the finish: more against better computers, and nothing without other cars. The easier first race pays like an easy one. Everything goes through `ctx.run.add` in `points.js` and `hunt.js` and stands on the screen through `hud.points(got, why)`.

If you raise anything in `TABLE` or `PAY`, or let races be longer, raise `scoring.maxPerRun` and `scoring.maxPerSecond` with it. A lap pays 8716 for the drive and 2880 for beaten rivals at most, and a tier can multiply that by 1.5. Never take away the limits of `PAY` (`again` and `lap`): without them somebody could stand still and shoot the same rivals for ever.

## Rules for changes

What may change: names and words, colours and numbers of the cars (`LIVERIES`), the player's own car (`paint.js`), signs, sound, the picture on the screen, how the guns look (`sight.js`), how strong they are, ammunition, armour, how long somebody is out, whether rivals shoot, laps, rivals, and the points within their limits.

What never changes: the road and its gates (`games/engine-real/race`), the checks in `race.js` that make a lap count, the numbers in `craft.js`, `car.js` and `tune.js`, `net.js` and `contact.js`, and that nothing in `cargun.js` and `hunt.js` asks for the picture, the camera or `Math.random()`. Our server drives every race again, and a car that drives differently for one player would be refused or unfair.

What is not possible here, so never promise it: races with other people, night, rain or another time of day, another road, other vehicles, guns to change or to buy, rockets, mines, bombs, shields, nitro, things to pick up, people on foot, cars that are gone for good, pit stops, fuel, points for drifting, tuning, a faster car or a stronger gun for somebody who paid, more than eight cars, more than five laps, phones. If the creator wants something like that, build the nearest thing that is allowed and say so.

The coin does two things here. A holder with the gold look drives a gold car (`goldOf` in `paint.js`). A better score from a tier is counted by the engine. With a coin the player's car wears the colours of its logo. When the creator names other colours for it, return those in `ownLivery` and keep the emblem and the gold car. Nothing is sold: there is no shop button, and speed, damage, health, lives and skins do nothing.

Everything that is seen or heard goes by `car.model.object`, once a picture (`picture()` in `main.js`), never by `car.position`: the engine steps 60 times a second and draws in between. Nothing of the picture draws from `ctx.rng`. Real makes, badges and team names never appear. "Back on the road" always goes dark first and gives the car back slow enough to steer (100 km/h at most), never as a jump on the screen. Who only holds the gas must come last on Normal: `tests/motorsport-feel.test.ts` holds that.

## Moments

`enemy-beaten` (a rival is beaten) and `chain-four` (four in a row), and from the race `sharp-start`, `overtake`, `lead`, `lap-finished`, `best-lap`, `race-finished`, `podium`, `race-won`. All in `listen()` in `main.js`.
