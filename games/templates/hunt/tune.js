// Every number that decides something and is no dial. Metres, seconds, radians.

export const LAND = {
  /** Land that one can walk on, from its middle. The last metres slow him down until he stands. */ radius: 112, soft: 7,
  /** Where he comes in. */ start: { x: 6, z: -52, yaw: 0 },
}
export const WALK = {
  /** Metres a second: crouched, walking, running, and while the rifle is at the shoulder. */ low: 0.85, walk: 1.55, run: 3.9, aim: 0.55,
  /** With an animal on his shoulders, and how fast he gets going with it. He keeps this much more from every trunk. */ load: 1.28, loadStart: 1.1, loadTurn: 1.5, loadKeep: 0.3,
  /** How fast he gets going and stops, metres a second each second. */ start: 2.4, hurry: 3.4, stop: 4.2,
  /** How fast he turns on his way, radians a second: standing and running. */ turn: 3.1, turnRun: 2.1,
  /** Half his width: nearer to a trunk he never comes. */ wide: 0.3, /** What he keeps from the bark of a standing tree and of low things, so that shoulder, elbow and rifle have room. */ keep: 0.52, keepLow: 0.36, /** Metres he comes forward when he kneels, and when he gets up. */ down: 0.33, rise: 0.25,
}
/** Lifting an animal and laying it down. Seconds since he kneels beside it. */
export const LIFT = {
  /** First he kneels down. */ first: 0.85, /** It lies on his shoulders. He gets up. He stands. */ on: 2.3, rise: 2.65, up: 4.6, /** Seconds of the knee under the weight: up and down. */ slowUp: 1.45, slowDown: 1.15,
  /** Laying down: it leaves his shoulders, lies, he gets up. */ off: 1.2, lies: 2.15, done: 2.5, /** Metres before him where it lies then: on his knee he is 0.65 further on. */ ahead: 1.3,
}
/** A small animal in one hand: quicker, and nearer to him. */
export const HAND = { first: 0.7, on: 1, rise: 1.15, up: 2.2, slowUp: 0.85, slowDown: 0.9, off: 0.5, lies: 1.45, done: 1.65, ahead: 1.15 }
/** Taking a hide. Seconds since he is down beside its belly. */
export const SKIN = {
  /** First he kneels down. */ first: 0.85, /** The knife is in his hand, the belly is open, the hide is free, it is rolled, he gets up with it, it is tied to his pack. */ knife: 0.55, cuts: 1.45, frees: 4.25, rolled: 5.2, stows: 5.3, done: 6.75,
  /** Where he kneels: metres ahead of the middle of the animal, before its size. */ on: -0.02,
  /** So many hides he can carry, and how much slower each of them makes him. */ most: 3, slow: 0.03, /** Seconds E is held until it means the hide. */ hold: 0.38,
  /** In the camp: seconds for each of them, metres from one to the next, places in a row, and how far before him he puts it. */ hang: 1, step: 0.62, row: 6, puts: 0.85,
}
/** How this one is lifted and laid down. */
export const liftOf = (m) => (KIND[m?.kind]?.hand ? HAND : LIFT)
/** All tags used and an animal still out there: seconds he has to stand still before the hunt ends. */
export const RESTS = 10
export const EYE = { stand: 1.62, low: 1.14, knee: 1.06 }
export const RIFLE = {
  /** Metres a second out of the barrel. */ speed: 820, /** Sighted in at this distance. */ zero: 50, gravity: 9.81, /** Nothing is hit beyond. */ far: 320,
  /** Seconds until the rifle is at the shoulder, and until it is down again. */ up: 0.62, down: 0.34, /** Seconds to kneel. */ knee: 0.85,
  /** Seconds from the shot to the bolt, and the bolt itself. */ wait: 0.5, bolt: 1.75,
  /** Unrest of the sight in radians: standing, crouched, on the knee. */ sway: [0.0034, 0.0022, 0.0011], /** Moving, out of breath, breath held. */ moving: 2.4, tired: 1.6, held: 0.22,
  /** Room the rifle needs before him, and beside its barrel. When a trunk is in it he takes a step aside or back first. */ long: 1.3, slim: 0.13, /** Seconds he tries that each way before he aims all the same. */ tries: 1.3,
  /** Seconds one can hold the breath, and seconds to get it back. */ breath: 4, back: 5,
  /** Blow of the shot, radians, and how fast the sight comes back. */ kick: 0.026, settle: 3.4,
  /** Width of the view through the glass, radians, at each setting. */ glass: [0.226, 0.15, 0.1],
}
/** What one animal can notice. Distances in metres for a red deer that stands in the open on a clear day. */
export const SENSE = {
  see: 72, hear: 65, smell: 125,
  /** By pace: still, crouched, walking, running. */ shows: [0.35, 0.55, 1, 1.5], sounds: [0, 0.2, 0.55, 1.15], /** Standing, crouched, on the knee. */ low: [1, 0.62, 0.4],
  /** A head that is down in the grass sees less. */ grazing: 0.42,
  /** Alarm: head up, stiff, flight. */ up: 0.35, stiff: 0.7, flee: 1, /** How fast it calms down, in a second. */ calm: 0.14, calmStiff: 0.07,
  /** A shot drives off what is this near, and lifts heads further away. */ shot: 95, far: 210,
}
/** Size of the drawn body, metres a second he walks with one on his shoulders, how far from its middle he kneels to take its hide (without that he cannot), how well it sees, hears and smells beside a deer, and where its legs stand (metres ahead, behind, to the side, before size). */
export const KIND = {
  red: { size: 1, load: 1.28, skin: 0.98 }, hind: { size: 0.87, load: 1.42, skin: 0.9 }, calf: { size: 0.66, load: 1.52 },
  boar: { size: 1 / 1.75, load: 1.3, see: 0.55, hear: 1.1, smell: 1.15, legs: [0.36, -0.98, 0.16] },
  fox: { size: 1 / 3.2, load: 1.6, see: 0.95, hear: 1.3, smell: 1.25, legs: [0.4, -0.9, 0.11], hand: true },
  wolf: { size: 1 / 1.64, load: 1.36, see: 1.05, hear: 1.35, smell: 1.35, legs: [0.46, -0.8, 0.13] },
  /** heavy: nobody can carry it. */ bear: { size: 1 / 1.5, see: 0.58, hear: 1.05, smell: 1.5, legs: [0.62, -0.7, 0.19], heavy: true },
}
/** A wild boar that is hit and does not fall may turn on him. It says so long before it comes, comes in a line one can step out of, and once only. */
export const BOAR = {
  /** Chance by the place of the hit, and how near he has to be. */ turns: { lungs: 0.4, body: 0.75, leg: 0.85 }, from: 48,
  /** Seconds it stands, faces him and stamps before it comes. Longer when he is nearer than `near`. */ warns: 2.4, close: 3.1, near: 15,
  /** Metres a second, radians a second it can turn on its way, and from `sure` metres on it hardly bends any more. */ fast: 7, turn: 1.7, sure: 8.5, bend: 0.2,
  /** Metres beside its line in which it catches him. */ wide: 0.55, /** What a hit that stops it is worth more. */ stopped: 1.25,
}
/** Knocked down: seconds until he sits, starts to get up and stands. Metres a second he is thrown. */
export const FALL = { sits: 0.55, rise: 1.7, up: 3.7, thrown: 2.6 }
/** How each kind throws him, for man.knock(). under: it stays on top of him (anger.js). hard: 0 he sits down where he is .. 1 he flies, lands on his back and slides. by: radians to the side of its line. */
export const THROWS = { wolf: { under: true, by: 0.1 }, bear: { hard: 1, by: 0.3 } }
export const DEER = {
  walk: 1.05, wander: 0.85, trot: 3.6, run: 9.2, /** Radians a second it can turn: calm and in flight. */ turn: 1.15, turnRun: 1.75,
  /** Metres of a flight, and seconds of gallop before it trots. */ far: [75, 125], gallop: 6.5, /** Seconds until they graze again. */ wary: 14,
  /** Room it needs beside a trunk. */ wide: 0.55,
}
/** A wild boar: a quick short trot, a short gallop, soon at its roots again. */
export const HOG = { ...DEER, walk: 0.95, wander: 0.75, trot: 2.8, run: 7.2, turn: 1.4, turnRun: 2, far: [60, 105], gallop: 5, wary: 9 }
/** A fox: always on its way from one place to the next in a light trot, gone in a few leaps, and long on its guard. */
export const VIX = { ...DEER, walk: 2.5, wander: 2.3, trot: 3, run: 8.4, turn: 2.2, turnRun: 3, far: [70, 120], gallop: 6, wary: 16 }
/** A brown bear: an easy, heavy walk, and a gallop nobody outruns. push: how fast it gets going, it has much to move. */
export const BRUIN = { ...DEER, walk: 1.3, wander: 1.1, trot: 2.3, run: 12.1, turn: 0.95, turnRun: 1.6, far: [80, 125], gallop: 6, wary: 11, push: 4.8 }
/** A bear and the hunter. It says so three times before it comes, comes in a line one can step out of, and does no more than knock him down. */
export const BEAR = {
  /** So near it stands its ground when it notices him: the first time, and after it has given way once. How often in a hunt, and seconds of quiet after each time. */ ground: [21, 30], most: 2, rests: [45, 65],
  /** Up on its hind legs and down, in parts of the way a second, how quickly it drops at the end, and seconds it looks at him from up there. */ up: 0.62, down: 2.6, falls: 5.5, looks: 1.7,
  /** The false charge: metres a second, how hard it gets going and brakes, metres before him at which it stops, and when it strikes the ground there. */ bluff: 7.8, push: 4.6, brake: 11, stops: 6, stamps: [0.25, 1.9],
  /** Seconds it stamps and huffs there before it comes, and metres he has to go back so that it lets him. */ warns: 3.4, lets: 2.5,
  /** The real one: metres a second, from so near it hardly bends any more, metres beside its line in which it catches him, seconds it runs on. */ fast: 9.6, hard: 8, sure: 5.4, bend: 0.04, wide: 0.55, past: 1, /** The blow: seconds before it reaches him in which the paw goes up, metres from its middle to him when it lands, metres it goes beside him, how hard it stops then and seconds it stands over him. */ blow: 0.22, meets: 0.86, beside: 0.44, halts: 13, over: 1.1,
  /** What it is worth when a shot stops it, once it has stood up: as if hit from so many metres in a herd that knew, and this share of it. */ counts: 60, stopped: 0.4,
  /** Seconds of one pull at a log, and metres from it. */ pull: 2.6, reach: 0.72, /** Metres it keeps from the camp, from his way in, and from wolves. */ camp: 52, start: 74, wolves: 27,
}
/** Wolves. Metres a second, and the bite: where it holds a deer (metres beside and ahead of its middle, before size), from the root of its neck to its teeth and from its middle to the root of its neck (metres of the drawn body),
 *  the angle at which its head comes in and by how much it goes round behind her when she lies, seconds of the last snap, how fast the deer loses its speed under the weight, seconds until it goes down, and when the wolf shakes it after that. */
export const WOLF = { ...DEER, walk: 1.15, wander: 1.1, trot: 2.6, run: 10.2, turn: 1.9, turnRun: 2.6, bite: { fan: [[1.1, -3.4], [-1.9, -4.3], [2.7, -6.2], [-3.1, -7.4], [1.2, -8.9], [-1.4, -10.2]], /** Where those stand that hold nothing: beside and ahead of her as long as she runs, stands, and lies. */ waits: { 1: [1.6, 0.2, 1.5, 0.8, 1.3, 1.5], 2: [1.9, -4, 1.7, -3.2, 2.3, -1], 3: [2.1, -3, 1.9, -1.7, 1.7, 0.4], 4: [3, -5.4, 3.4, -2.2, 3.9, 0.3], 5: [2.9, -5.8, 2.6, -4.1, 3.3, -1.9] }, skin: { leg: [0.115, 0.58, -0.56], neck: [0.05, 1.36, 0.66] }, spots: { leg: [0.16, -0.53], neck: [0.06, 0.71] }, lies: { leg: [0.38, 0.29], neck: [0.07, 1.31], belly: [0.33, 0.72], flank: [0.28, 0.79], breast: [0.37, 1.06], ham: [0.2, 0.44] }, neck: 0.95, root: 0.42, from: 0.5, round: 0.35, snap: 0.22, falls: 2.9, neckAt: 1.75, kicks: [0.72, 1.6], shakes: [[1.4, 2.1]], eat: [4.2, 3.6, 2.4, 2.9], meal: [['ham', 0.4, 0.1], ['breast', 2.65, -0.2], ['belly', -1.57, 0], ['flank', 1.45, 0]] } }
/** The morning of a pack. Seconds, metres. */
export const HUNT = {
  /** Until the first hunt, and quiet after each. */ first: [22, 45], again: [32, 50], /** They howl before they go. */ howls: 9,
  /** So near to the herd they stop trotting. Deer lift their heads, and the run begins at the latest: so near, or so long after that. */ creeps: 36, seen: 30, rush: [15, 20], waits: [3.5, 6.5],
  /** Chance that a chase may end with a kill at all, kills in a run, grown deer that have to be left. */ wins: 0.36, kills: 1, leaves: 3,
  /** Seconds they keep running, and at the most when they are about to get one. */ tires: [5, 9], longest: 19, /** So near they get hold of it, where there is so much room ahead, and to each side. */ reach: 5, room: [22, 1.2],
  /** Seconds at the meal, seconds after which more of it is gone, and how much. */ feeds: [70, 105], eats: [9, 26, 50], left: [0.35, 0.65, 1],
  /** Chance that they come to what is left of an animal without its hide, and metres he has to be away from it. */ scents: [0.8, 38],
  /** How much of what they could notice of the hunter gets through to them. */ heeds: { chase: 0.2, scents: 0.35, takes: 0.12, feeds: 0.55, angry: 0, guards: 0, follows: 0.12 },
}
/** Wolves that turn on the hunter. It says so long before it comes, comes in a line one can step out of, and only one of them, once. */
export const ANGER = {
  /** What one that comes at him is worth when a shot stops it: as if hit from so many metres, and this share of it. */ counts: 60, stopped: 0.7,
  /** Chance that they come back after a shot at one of them, and that they stay at their food when he comes. */ returns: 0.65, guards: 0.6, /** How often in a hunt at the most, and seconds of quiet after each time. */ most: 3, rests: [44, 70],
  /** Seconds after they have run away until they come, they howl first, and how long they look for him. */ after: [4, 10], calls: 4.6, gives: 50, /** Metres a second on their way to him. */ trots: 5.4,
  /** Metres from him at which they stand around him, and radians from one to the next. */ ring: 11.5, /** One that warns from the fern comes out of it, but never closer than this. */ shows: 10.2, apart: 0.55, /** So near to their food they growl, and when he goes back so many metres they let him go. */ food: 15, lets: 2.5,
  /** Seconds it growls before it comes. Longer at their food and when it is nearer than `near`. */ warns: 3.2, close: 3.4, near: 13,
  /** Metres a second, radians a second it can turn on its way, and from `sure` metres on it hardly bends any more. */ fast: 7.2, turn: 2, sure: 11, bend: 0.01, /** Metres beside its line in which it catches him, and seconds until it leaves when it has missed him. */ wide: 0.42, past: 1.15,
}
/** A wolf that has caught him, on top of him. leaps: metres from him at which it gathers for the leap. holds: seconds until he has it off. back: how far before the place where he stood its middle is, when it reaches him and when he lies. thrown: metres a second and seconds it flies to the side. far, looks: how far it runs, and until when it looks back. */
export const MAUL = { leaps: 3.3, holds: 1.12, back: [0.72, 0.02], thrown: [4.4, 0.4], far: 5.2, looks: 2.5 }
/** Somebody carries an animal: they come nearer, stand between the trunks and look, and go along with him for a while. Chance, metres, seconds. */
export const FOLLOW = { /** Radians from one to the next. */ apart: 0.42, often: 0.55, near: [35, 110], ring: 36, long: [30, 55] }
/** Wolves around a wild boar. Metres, seconds, radians a second. */
export const BAY = {
  /** Chance that they go for a boar and not for deer, when there is one. */ often: 0.25, /** It turns to them when they are so near. */ stands: 9, /** How far away they go round it, and how fast. */ ring: 3.9, turns: 0.34,
  /** Until the first one tries, and between two of them. */ first: [2.2, 3.2], again: [1, 2], /** How often before they have had enough. */ tries: [3, 5], longest: 34,
  /** So near is too near: it is round, and goes for him so fast. */ near: 2.7, wheel: 4.6, rush: 5.2,
}
/** Points. Base times what the hit, the way there and the rest were worth. */
export const PAY = {
  base: 1000, fall: 0.6, hit: { lungs: 1.5, neck: 1.1, body: 0.9, leg: 0.5 }, /** What a strong stag is worth more. */ trophy: [0.88, 0.34], /** A hind, beside a stag. A young one is worth nothing and takes a tag all the same. */ hind: 0.6, /** A wild boar, by its strength. */ boar: [0.78, 0.3], /** A fox: small and shy, hard to come near and hard to hit. */ fox: [0.85, 0.15], /** A wolf: between a hind and a stag. */ wolf: [0.76, 0.12], /** A brown bear: one in the wood, keen and dangerous. Nobody can carry it, so all of it is paid where it lies. */ bear: [1.3, 0.3],
  /** Brought to the camp: this share of what it was worth, on top. */ home: 0.5, /** Only its hide: torn, good, perfect. */ hide: [0.08, 0.15, 0.22],
  near: [[20, 1.35, 'Very close'], [35, 1.15, 'Close']], long: [80, 1.25, 'Long shot'], unseen: 1.3, chain: 0.1, level: [0.8, 1, 1.25],
}
/** Easy, normal, hard: how fast they notice something, and how much the sight moves. */
export const LEVEL = { shy: [0.62, 1, 1.35], sway: [0.6, 1, 1.25] }
/** Loudness of the ground under his feet. */
export const LOUD = { grass: 0.75, needles: 0.7, leaves: 1.15, wet: 0.9, thicket: 1.1, rock: 0.8 }
