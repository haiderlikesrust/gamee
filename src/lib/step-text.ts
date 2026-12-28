import { MILESTONES, type MilestoneId } from './types'

/** What each part of the build adds, for somebody who plays. */
export const STEP_TEXT: Record<MilestoneId, string> = {
  playable: 'Its own theme, name and controls on top of the starting game.',
  core: 'The mechanics the creator asked for, with a clear way to win and lose.',
  world: 'Levels, props, light and textures that belong to this game.',
  economy: 'The shop, what items do, and what holders get.',
  depth: 'More levels and enemies, a finale, a reason to come back.',
  polish: 'Animation, camera, sound, menus, touch controls, speed.',
  upkeep: 'Kept for bug fixes and the changes the creator asks for.',
}

/** A part of the build within a sentence: "the first own version", "world and art". */
export const partText = (id: string | null | undefined): string => (id === 'playable' ? 'the first own version' : MILESTONES.find((m) => m.id === id)?.name.toLowerCase() ?? 'the next part')
