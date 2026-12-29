import type { Recipe } from './recipe'
import { parseRecipeJson } from './schema'

const read = (files: Record<string, string>): readonly Recipe[] => Object.values(files).map(parseRecipeJson)

/** Looks inspired by Fujifilm's film simulations. See recipes/README.md. */
export const FILM_LOOKS = read(
  import.meta.glob<string>('/recipes/film/*.json', { query: '?raw', import: 'default', eager: true }),
)

/** Looks inspired by other cameras and film stocks. */
export const CAMERA_LOOKS = read(
  import.meta.glob<string>('/recipes/camera/*.json', { query: '?raw', import: 'default', eager: true }),
)

/** Looks that earlier versions added. Untouched copies are removed from existing libraries. */
export const RETIRED_LOOKS = read(
  import.meta.glob<string>('/recipes/archive/*.json', { query: '?raw', import: 'default', eager: true }),
)

/**
 * Looks by the database version that adds them. To ship more, add a batch and
 * raise that version. The first two batches are retired.
 */
export const LOOK_BATCHES: readonly (readonly Recipe[])[] = [[], [], FILM_LOOKS, CAMERA_LOOKS]
