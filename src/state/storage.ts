import { LOOK_BATCHES } from '@/lib/recipes/looks'
import { Database } from '@/lib/storage/database'

let opening: Promise<Database> | null = null

export function openStorage(): Promise<Database> {
  opening ??= Database.open('film-lab', LOOK_BATCHES)
  return opening
}

/** Small per-browser preferences. Losing them is harmless. */
export const remembered = {
  get: (key: 'recipe' | 'photo') => localStorage.getItem(`film-lab:${key}`),
  set: (key: 'recipe' | 'photo', id: string) => localStorage.setItem(`film-lab:${key}`, id),
}
