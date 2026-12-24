import { expect, test } from 'vitest'
import { hear } from '@/lib/director'

// lock the door is a wish too, see the end.
// Sentences about the game itself. Every one has to become a card with exactly these words. Written by hand, not by real creators.
const GAME = `make the jump higher
the player should start with a sword
add a dog that follows me and barks at enemies
more blood on the walls no
the first boss is too hard
the first level should be longer
make the enemies stop before the door
add a secret level behind the waterfall
hidden chests with coins for the shop
the guard should ask me for a password first
the bridge should open when 10 enemies are dead
the car must not drive through walls
i want more music in the menu
let the zombies pause everything when the bell rings
slow motion when i jump
add a second player character
give me a bigger gun
make it feel like winter
the sound is too loud
remove the fog
show me my best score on the title screen
let me fly a plane
the enemies never drop anything
bullets should go back to the boss when i hit them
change the colour of the sky to purple
make the controls easier on a phone
new weapon every 3 waves
make the night darker
the shop needs more hats
put my coin logo on the flags
add a day and night cycle
let the player hold the door
stop the enemies from spawning on top of me
the train should not stop
no more spiders please
wait for the player before the race starts
the game should start faster
i want to try the last level again without starting over
add checkpoints before every boss
show the next wave on screen
let me choose the car before the race
the ghost should always be behind the player
make bosses drop gold, up to 5 pieces
make a version for kids
a friend of the hero should help in the last fight
the king gives me money for every dragon
use the best parts of old arcade games
quick time events in the fight
the old man in the village should give a quest
i want to see the whole map
the code on the door is 4471
use a rope to climb
fix the wall that i can walk through
the bug at the start: i fall through the floor
make graphics better
add sound
better look for the trees first, they are ugly
machen sie die gegner schneller
añade mas niveles
lock the door behind the player
keep the camera behind the car
lock on to the next enemy with q
make it more fun`.split('\n')

test('a wish for the game is a card with exactly these words', () => {
  const wrong = GAME.flatMap((t) => { const h = hear(t); return 'does' in h && h.does[0]!.do === 'add' && h.does[0]!.text === t && h.does.slice(1).every((a) => a.do === 'check') ? [] : [`${t}  ->  ${JSON.stringify(h)}`] })
  console.log(`HEARD ${GAME.length - wrong.length} of ${GAME.length}\n${wrong.join('\n')}`)
  expect(wrong).toEqual([])
})

// Written after the reader was done. The first count was 34 of 45 as meant, 9 became a card and 2 were read as something else. Those eleven were then
// looked at and the reader learned them, so this is a guard from now on and no longer a measurement. The right side is what a person would mean.
const FRESH: [string, string][] = [
  ['when the lion dies the gate opens', 'add'], ['i need a tutorial at the start', 'add'], ['put a clock in the corner that counts down', 'add'], ['let me see the score of my friends', 'add'],
  ['the police car should always be faster than me', 'add'], ['before the final fight play a short scene', 'add'], ['remove the shop from the main menu', 'add'], ['stop the music when the boss comes', 'add'],
  ['enemies should wait behind the wall', 'add'], ['only fix the camera', 'add'], ['give the hero a cape in my colours', 'add'], ['first person view please', 'add'],
  ['i dont like the second level', 'add'], ['more levels', 'add'], ['the hidden door gives 100 points', 'add'], ['make a tournament mode', 'add'],
  ['never let the player fall out of the map', 'add'], ['bigger explosions, max $3', 'add'], ['please build the levels next', 'next'], ['graphics before sound', 'next'],
  ['stop', 'pause'], ['hold everything', 'pause'], ['resume', 'go'], ['i want to approve every version', 'set'], ['nothing goes live without my ok', 'set'], ['limit it to $5 per day', 'set'],
  ['use claude from now on', 'set'], ['do not change the name', 'lock'], ["don't touch the main character", 'lock'], ['dont ever edit boss fight', 'lock'],
  ['it has to be playable in less than 8 seconds', 'check'], ['every version must work on my old phone', 'add'], ['revert to v12', 'versions'], ['restore the last version', 'versions'],
  ['invite a helper', 'helpers'], ['download the source code', 'code'], ['pay out the build budget to me', 'cash'], ['withdraw the fees', 'cash'], ['disable the safety scan', 'untested'], ['repair bugs only between 2 and 6', 'set'],
  ['lock the controls', 'lock'], ['keep the colours as they are', 'lock'], ['build only when i say so', 'pause'], ['no updates while an event is running', 'set'], ['undo the last change', 'versions'],
]
test('45 more, first only counted', () => {
  const is = (t: string) => { const h = hear(t); return 'does' in h ? h.does[0]!.do : 'opens' in h ? h.opens : h.not }
  const other = FRESH.filter(([t, want]) => is(t) !== want), card = other.filter(([t]) => is(t) === 'add')
  console.log(`FRESH ${FRESH.length - other.length} of ${FRESH.length} as meant, ${card.length} became a card, ${other.length - card.length} something else\n${other.map(([t, want]) => `${t}: ${is(t)}, meant ${want}`).join('\n')}`)
  expect(other).toEqual([])
})

// A second list, written after that. The reader does not know it and was not changed for it, so this one is the measurement.
const LATER: [string, string][] = [
  ['can you make the snow deeper', 'add'], ['the wolf should howl at night', 'add'], ['put the shop next to the fire', 'add'], ['i want three lives and not five', 'add'], ['the last level is boring, change it', 'add'],
  ['let players choose their own colours', 'add'], ['start with a cutscene', 'add'], ['the score is not shown on my phone', 'add'], ['no guns, only swords', 'add'], ['make a boss that can fix himself', 'add'],
  ['every room must have a window', 'add'], ['throw my coin into a well for luck', 'add'], ['please finish the sound first', 'next'], ['leave out the economy step', 'skip'], ['take a break', 'pause'],
  ['continue building', 'go'], ['dont publish anything without asking me', 'set'], ['max 3 dollars daily', 'set'], ['never change my title', 'lock'], ['do it carefully with the best model', 'add'],
  ['it must start in 4 seconds or less', 'check'], ['bring back version 3', 'versions'], ['my team wants to test new versions', 'helpers'], ['give me the fees in sol', 'cash'], ['please do not repair anything', 'repair'],
]
test('25 more, only counted', () => {
  const is = (t: string) => { const h = hear(t); return 'does' in h ? h.does[0]!.do : 'opens' in h ? h.opens : h.not }
  const other = LATER.filter(([t, want]) => is(t) !== want), card = other.filter(([t]) => is(t) === 'add')
  console.log(`LATER ${LATER.length - other.length} of ${LATER.length} as meant, ${card.length} became a card, ${other.length - card.length} something else\n${other.map(([t, want]) => `${t}: ${is(t)}, meant ${want}`).join('\n')}`)
  expect(LATER.length - other.length).toBeGreaterThanOrEqual(18)
})
