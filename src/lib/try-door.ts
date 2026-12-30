// The page in front of a starting game that is played with others as much as alone: how to play it, and three ways in.
// Only games that stand here have one. Every other game begins with its own title.

export interface Door { line: string; how: string; keys: { keys: string[]; does: string }[]; /** The same for thumbs. */ touch: { keys: string[]; does: string }[]; alone: string; others: string; friends: string; /** Below each way. */ about: { alone: string; others: string; friends: string } }

const DOORS: Record<string, Door> = {
  boatrace: {
    line: 'Eight power boats, fourteen pairs of buoys, three laps. The first over the line wins.',
    how: 'How to drive',
    keys: [
      { keys: ['W', '↑'], does: 'Power' }, { keys: ['S', '↓'], does: 'Brake, hold it to go back' }, { keys: ['A', 'D', '←', '→'], does: 'Steer' },
      { keys: ['Space'], does: 'Tight turn' }, { keys: ['R'], does: 'Back to the buoys' }, { keys: ['C'], does: 'Change the camera' },
    ],
    touch: [{ keys: ['Left thumb'], does: 'Steer' }, { keys: ['Brake'], does: 'Slow down before a bend' }, { keys: ['Tight'], does: 'Turn harder' }, { keys: ['View'], does: 'Change the camera' }],
    alone: 'Race alone', others: 'Find a race', friends: 'Race with friends',
    about: { alone: 'Against seven computers', others: 'Meet whoever is here', friends: 'Send a link, up to 8 boats' },
  },
  planerace: {
    line: 'Eight race planes, eighteen gates, three laps. Or free flight over the whole coast.',
    how: 'How to fly',
    keys: [
      { keys: ['W'], does: 'Gas' }, { keys: ['S'], does: 'Slow down' }, { keys: ['A', 'D', '←', '→'], does: 'Turn' },
      { keys: ['↑', 'Space'], does: 'Up' }, { keys: ['↓', 'Shift'], does: 'Down' }, { keys: ['Q', 'E'], does: 'Roll once around' }, { keys: ['F'], does: 'Smoke' }, { keys: ['C'], does: 'Change the camera' },
    ],
    touch: [{ keys: ['Left thumb'], does: 'Turn, up and down' }, { keys: ['Slower'], does: 'Slow down' }, { keys: ['Smoke'], does: 'On and off' }, { keys: ['View'], does: 'Change the camera' }],
    alone: 'Fly alone', others: 'Find a race', friends: 'Race with friends',
    about: { alone: 'A race, or free flight', others: 'Meet whoever is here', friends: 'Send a link, up to 8 planes' },
  },
  bikerace: {
    line: 'Eight superbikes, one coast road, two laps. The first over the line wins.',
    how: 'How to ride',
    keys: [
      { keys: ['W', '↑'], does: 'Gas' }, { keys: ['S', '↓'], does: 'Brake' }, { keys: ['A', 'D', '←', '→'], does: 'Lean and steer' },
      { keys: ['Space'], does: 'Lift the front wheel' }, { keys: ['R'], does: 'Back on the road' }, { keys: ['C'], does: 'Change the camera' },
    ],
    touch: [{ keys: ['Left thumb'], does: 'Lean and steer' }, { keys: ['Brake'], does: 'Slow down before a bend' }, { keys: ['Lift'], does: 'Lift the front wheel' }, { keys: ['View'], does: 'Change the camera' }],
    alone: 'Race alone', others: 'Find a race', friends: 'Race with friends',
    about: { alone: 'Against seven computers', others: 'Meet whoever is here', friends: 'Send a link, up to 8 riders' },
  },
  motorsport: {
    line: 'Eight fast cars, one coast road, two laps. The first over the line wins.',
    how: 'How to drive',
    keys: [
      { keys: ['W', '↑'], does: 'Gas' }, { keys: ['S', '↓'], does: 'Brake, hold it to reverse' }, { keys: ['A', 'D', '←', '→'], does: 'Steer' },
      { keys: ['Space'], does: 'Handbrake' }, { keys: ['R'], does: 'Back on the road' }, { keys: ['C'], does: 'Change the camera' },
    ],
    touch: [{ keys: ['Left thumb'], does: 'Steer' }, { keys: ['Brake'], does: 'Slow down before a bend' }, { keys: ['Slide'], does: 'Handbrake' }, { keys: ['View'], does: 'Change the camera' }],
    alone: 'Race alone', others: 'Find a race', friends: 'Race with friends',
    about: { alone: 'Against seven computers', others: 'Meet whoever is here', friends: 'Send a link, up to 8 drivers' },
  },
}
export const doorOf = (id: string): Door | null => (Object.hasOwn(DOORS, id) ? DOORS[id]! : null)
