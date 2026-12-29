const files = import.meta.glob<string>('/src/assets/camera-icons/*.webp', { query: '?url', import: 'default', eager: true })

const ICONS = new Map(Object.entries(files).map(([path, url]) => [path.split('/').at(-1)!.replace('.webp', ''), url]))

export const CUSTOM_ICON = ICONS.get('custom')!

/** A shipped look has its own camera, found by recipe id. Every other recipe shares the custom one. */
export const recipeIcon = (id: string): string => ICONS.get(id) ?? CUSTOM_ICON
