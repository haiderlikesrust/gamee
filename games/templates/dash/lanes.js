// Measures every file agrees on. Forward is +Z, right is -X.

/** Width of a lane in metres. */
export const LANE = 2.4
/** Left, middle, right. */
export const LANES = [-1, 0, 1]
export const laneX = (lane) => -lane * LANE
/** Height of the upper route: the roof of a freight wagon. */
export const DECK = 2.9
/** Districts under a roof: no rain, a jet flies lower and never lies on the way. */
export const COVERED = ['hall']
/** Half width of the floor. The parapets and rails stand here. */
export const EDGE = 5.6
/** Where the feet are on a wall, sideways from the middle of the outer lane. */
export const WALL_IN = 0.92
