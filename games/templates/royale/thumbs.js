// The buttons on a phone. Eight would cover half of the picture, so only those are there that can do something now:
// one to jump and one to open the canopy in the air, then what the hands hold and what a hurt player needs.

/** now() says what there is: { state, gun, slots, grenades, hurt, kits }. */
export function createThumbs({ input }, now) {
  if (!input.touch) return { update() {} }
  input.bind('jump', { touch: 'Jump', big: true })
  return {
    update() {
      const n = now(), down = n.state === 'down', set = {
        jump: n.state === 'aboard' ? 'Jump' : n.state === 'fall' ? 'Open' : null,
        fire: down ? (n.gun ? 'Fire' : 'Strike') : null, aim: down && n.gun ? 'Aim' : null, reload: down && n.gun ? 'Reload' : null,
        next: down && n.slots > 1 ? 'Swap' : null, treat: down && n.kits && n.hurt ? 'Treat' : null, ability: down && n.grenades > 0 ? 'Grenade' : null, crouch: down ? 'Duck' : null,
      }
      for (const k in set) input.button(k, set[k])
      // The small map opens with a finger as well, so its button goes first when it gets crowded.
      input.button('map', Object.values(set).filter(Boolean).length < 6 ? 'Map' : null)
    },
  }
}
