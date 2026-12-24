import type { Mood, MoodDef } from './sky'

// Numbers of the scanned skies in public/game-assets/real/light-scan.
// at, mean and boost are measured from the pictures: scripts/make-skies.ts prints them.
// near and far start from the measured horizon, held back toward the sun: haze that bright would cover the street.

export const SCAN_SKIES: Partial<Record<Mood, Partial<MoodDef>>> = {
  overcast: { at: 0.501, mean: [0.253, 0.261, 0.273], near: [0.32, 0.325, 0.327], far: [0.2, 0.207, 0.212], boost: 0.4033, tint: [1, 1, 1] },
  noon: { at: 0.501, mean: [0.165, 0.204, 0.267], near: [0.31, 0.322, 0.33], far: [0.21, 0.236, 0.262], boost: 0.6154, tint: [1, 1, 1] },
  dusk: { at: 0.5, mean: [0.18, 0.199, 0.276], near: [0.47, 0.29, 0.205], far: [0.14, 0.135, 0.158], boost: 0.6429, tint: [1, 1, 1] },
  storm: { at: 0.499, mean: [0.206, 0.223, 0.237], near: [0.35, 0.356, 0.35], far: [0.118, 0.127, 0.131], boost: 0.4975, tint: [1, 1, 1] },
  dawn: { at: 0.514, mean: [0.195, 0.199, 0.225], near: [0.45, 0.352, 0.27], far: [0.14, 0.15, 0.163], boost: 0.4737, tint: [1, 1, 1] },
  night: { at: 0.525, mean: [0.115, 0.143, 0.185], near: [0.164, 0.188, 0.218], far: [0.099, 0.119, 0.154], boost: 0.6269, tint: [1, 1, 1] },
}
