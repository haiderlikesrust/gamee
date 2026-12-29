# Block frontier: living on the island

What the player finds besides digging and fighting, and what the code promises about it. The files are named in the table of the template.

## My world

A solo casual title button. Like peace it has no points, ranked entry, creator rules or consumables. One `ctx.save` call holds two strings in `keep` because the engine resets `start` for all casual buttons. Only My world reads the survival string. Never read either string in a ranked run or a room.

`world.pack()` stores changed blocks and their states. The survival record adds occupied slots and wear, the player, clock, beacon and warden flags, unfinished crops, loose items, the flock, wolf bond and finale. Normal wandering enemies and shots do not persist. After death return at camp with the bag. Finish the last fight or survive the last night to end the run. On reopening, the island stays available for building and surviving. Both worlds together must fit in 32 KiB, and each has its share (`SHARE` in `land.js`): 18,000 characters for peace, the rest for My world. An older save that is larger keeps loading and may stay as large as it is. When the land of My world is full, the bag, health, clock and place are still saved with the last land that fitted. A save from another island or one that cannot be read is never written over by itself: `land.ask()` lets the player begin a new world in its place or keep it.

## On the water

Make a boat from five planks. Hold it at the surface of the lake or sea and press E or Use. Move to row. Jump, reach land or use it again to pack it. It stays in the bag. Teammates see the hull and oars. Block light drives the warm torch pools and cool cave shadows. The ripples, glints and flame flicker are visual only.

## Food and friends

Take seeds and meat from the camp chest. Tall grass drops seeds too. Use seeds on grass, dirt or farmland and use ripe wheat to gather two wheat and two seeds. Up to 96 plants grow at once. Digging early gets a seed back. Use meat on the glowing campfire or make another one with coal and three cobble.

Hold meat near the gray wolf and use it to make a friend. The wolf follows whoever tamed it, also below the ground, and fights nearby enemies. It helps against the beast only while somebody hits that himself, and never bites it last. When they have bitten it enough it lies down for 40 seconds, and after a death it is back in 30. A kill of the wolf leaves loot and earns nothing: no points, no tally, no `creature`. A guard it kills stays away. Without meat in the hand the wolf takes no key, and no sword or arrow finds it. Feed a pair within eight blocks two wheat (woollies or longears), two apples (rootlings) or two seeds (cluckers). Young animals grow for 50 seconds. Animals need a rest between births, and with 12 in the flock there are no more. Fed and born animals are the flock: far from everybody they are only a line in a list, and they come back when somebody is near. `animals.flock()` gives that list for a save, `animals.takeFlock(list)` takes it back in `startRun`. The team shares the wolf, fields and animals: the host decides, and whoever hears no answer has his food back. Set `animals` to 0 to start without animals.

## Villages

Reedbank and Clay Hill each have two houses and a striped stall. Face a person and press E or Use. At the trader hold two wheat for twelve arrows or four gold for iron armor. If the game has a shop, hold an opal to open it. The opal stays in the bag. Patrols use the shared sky clock. The homes also stand in peace, without their residents.

## Equipment

Use a workbench to make a bow from four sticks and wool. Two sticks and one cobble make eight arrows anywhere. Hold Dig to fire and aim above distant targets. Each arrow stops on the first wall or creature. The strongest coat in the bag is worn automatically. Leather, iron and gold block 18%, 32% and 46% of damage. Press V to see the helmet and vest. These recipes are for survival and team play. Hearts keeps its own equipment.

## Below the beacons

Look for the lit ladder arch nine blocks east or west of each of the first three beacons. Let go to descend, hold Jump to climb. Step off bright floor tiles before they fire. Back away from Briar Bell, dodge the fan of Kiln Eye, and keep moving against Glass Chime. They drop gold and opal. The far arches lead to a geode under camp and the old mine. Only Old Mossback ends the hunt.
