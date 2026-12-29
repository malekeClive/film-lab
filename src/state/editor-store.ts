import { create } from 'zustand'
import type { View } from '@/lib/engine/viewport'
import type { Histogram } from '@/lib/engine/histogram'
import type { ImageInfo } from '@/lib/image/inspect'
import { IDENTITY_RECIPE, type Recipe } from '@/lib/recipes/recipe'

export interface Photo {
  id: string
  name: string
  /** The chosen file, or the JPEG taken from a camera RAW file. It is only ever read. */
  file: Blob
  info: ImageInfo
  thumbnail: Blob
  thumbnailUrl: string
}

export interface Notice {
  id: number
  tone: 'error' | 'info'
  text: string
}

export type Dialog =
  | { kind: 'unsaved'; proceed: () => void }
  | { kind: 'delete-recipe' }

export interface EditorState {
  photos: Photo[]
  activeId: string | null
  /** The working recipe: what the preview, contact sheet and exports use. */
  recipe: Recipe
  /** What the working recipe started from. A difference means unsaved changes. */
  savedRecipe: Recipe
  /** The library, sorted by name. */
  recipes: Recipe[]
  dialog: Dialog | null
  showContactSheet: boolean
  view: View
  /** Split position as a fraction of the preview width. */
  split: number
  compare: boolean
  showHistogram: boolean
  histogramSource: 'original' | 'processed'
  histogram: Histogram | null
  /** Work in progress, shown in the status bar. */
  busy: string | null
  exporting: boolean
  notices: Notice[]
  /** Why there is no preview, when that is not simply "no photo". */
  renderError: string | null
  /** Size of the image the preview is rendered from. */
  previewSize: { width: number; height: number } | null
}

export const FIT_VIEW: View = { zoom: 'fit', center: { x: 0, y: 0 } }

export const useEditor = create<EditorState>(() => ({
  photos: [],
  activeId: null,
  recipe: IDENTITY_RECIPE,
  savedRecipe: IDENTITY_RECIPE,
  recipes: [],
  dialog: null,
  showContactSheet: false,
  view: FIT_VIEW,
  split: 0.5,
  compare: true,
  showHistogram: true,
  histogramSource: 'processed',
  histogram: null,
  busy: null,
  exporting: false,
  notices: [],
  renderError: null,
  previewSize: null,
}))

export const selectActivePhoto = (state: EditorState) =>
  state.photos.find((photo) => photo.id === state.activeId) ?? null

export function updateRecipe(patch: Partial<Recipe>): void {
  useEditor.setState((state) => ({ recipe: { ...state.recipe, ...patch } }))
}

let nextNoticeId = 1

export function notify(tone: Notice['tone'], text: string): void {
  useEditor.setState((state) => ({ notices: [...state.notices, { id: nextNoticeId++, tone, text }] }))
}

export function dismissNotice(id: number): void {
  useEditor.setState((state) => ({ notices: state.notices.filter((notice) => notice.id !== id) }))
}
