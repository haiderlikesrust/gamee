import { FACES } from './profile'

// The pictures of players. All made by us, so nobody can upload one. The files are in public/brand/players, 320 by 320.
// New ones go at the end: a profile keeps the number of its picture.
const NAMES = [
  'Astronaut frog', 'Fox pilot', 'Robot', 'Knight', 'Owl with headphones', 'Shark', 'Racing driver', 'Cactus', 'Octopus captain', 'Ghost', 'Bear', 'Ninja cat',
  'Skeleton', 'Penguin boxer', 'Alien gardener', 'Dragon', 'Diver', 'Raccoon', 'Mushroom wizard', 'Wolf', 'Toaster', 'Viking goat', 'Snowman', 'Lion',
]
const inside = (n: number) => ((n % FACES) + FACES) % FACES
export const faceName = (n: number): string => NAMES[inside(n)]!
export const faceUrl = (n: number): string => `/brand/players/${String(inside(n) + 1).padStart(2, '0')}.webp`
