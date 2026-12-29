import { describeError } from '@/lib/image/errors'
import { LOOK_BATCHES } from '@/lib/recipes/looks'
import { IDENTITY_RECIPE, isNeutral, type Recipe } from '@/lib/recipes/recipe'
import { MAX_NAME_LENGTH, parseRecipe, parseRecipeJson, recipeNameProblem, sameRecipe, serializeRecipe, slugify } from '@/lib/recipes/schema'
import { saveBlob } from './save-blob'
import { notify, useEditor, type EditorState } from './editor-store'
import { openStorage, remembered } from './storage'

/** A draft is the working recipe before its first save. It is not in the library. */
export const isDraft = (recipe: Recipe) => recipe.id === IDENTITY_RECIPE.id

export const selectHasUnsavedChanges = (state: EditorState) => !sameRecipe(state.recipe, state.savedRecipe)

const byName = (a: Recipe, b: Recipe) => a.name.localeCompare(b.name, undefined, { numeric: true })

function activate(recipe: Recipe): void {
  useEditor.setState({ recipe, savedRecipe: recipe })
  remembered.set('recipe', recipe.id)
}

function putInLibrary(recipe: Recipe): void {
  useEditor.setState((state) => ({
    recipes: [...state.recipes.filter(({ id }) => id !== recipe.id), recipe].sort(byName),
  }))
}

function uniqueName(base: string): string {
  const taken = new Set(useEditor.getState().recipes.map(({ name }) => name))
  for (let n = 1; ; n++) {
    const suffix = n === 1 ? '' : ` ${n}`
    const name = base.slice(0, MAX_NAME_LENGTH - suffix.length) + suffix
    if (!taken.has(name)) return name
  }
}

export async function loadRecipes(): Promise<void> {
  const recipes: Recipe[] = []
  try {
    for (const stored of await (await openStorage()).listRecipes()) {
      try {
        recipes.push(parseRecipe(stored))
      } catch (error) {
        const name = (stored as { name?: unknown }).name
        notify('error', `Saved recipe “${String(name)}” was skipped. ${describeError(error)}`)
      }
    }
  } catch (error) {
    recipes.push(...LOOK_BATCHES.flat())
    notify('error', `Browser storage is not available, so nothing will be kept after a reload. ${describeError(error)}`)
  }
  useEditor.setState({ recipes: recipes.sort(byName) })
  const last = recipes.find(({ id }) => id === remembered.get('recipe'))
  if (last) activate(last)
}

/** Saves the working recipe. A draft becomes a new recipe. Returns whether it was saved. */
export async function saveRecipe(): Promise<boolean> {
  const { recipe } = useEditor.getState()
  const problem = recipeNameProblem(recipe.name)
  if (problem) {
    notify('error', problem)
    return false
  }
  const saved: Recipe = isDraft(recipe)
    ? { ...recipe, id: crypto.randomUUID(), name: uniqueName(recipe.name.trim()) }
    : { ...recipe, name: recipe.name.trim() }
  try {
    await (await openStorage()).putRecipe(saved)
  } catch (error) {
    notify('error', `“${saved.name}” was not saved. ${describeError(error)}`)
    return false
  }
  putInLibrary(saved)
  if (useEditor.getState().recipe === recipe) activate(saved)
  // Edited again while saving: keep those edits, now on top of the saved version.
  else useEditor.setState((state) => ({ savedRecipe: saved, recipe: { ...state.recipe, id: saved.id } }))
  return true
}

/** Runs now, or after the user has decided about unsaved changes. */
function guardUnsaved(proceed: () => void): void {
  if (selectHasUnsavedChanges(useEditor.getState())) useEditor.setState({ dialog: { kind: 'unsaved', proceed } })
  else proceed()
}

export function selectRecipe(id: string): void {
  if (id === useEditor.getState().recipe.id) return
  guardUnsaved(() => {
    const recipe = useEditor.getState().recipes.find((candidate) => candidate.id === id)
    if (recipe) activate(recipe)
  })
}

export function newRecipe(): void {
  guardUnsaved(() => activate(IDENTITY_RECIPE))
}

/** Copies what is on screen, unsaved changes included. The original keeps its saved state. */
export async function duplicateRecipe(): Promise<void> {
  const { recipe } = useEditor.getState()
  const copy = { ...recipe, id: crypto.randomUUID(), name: uniqueName(`${recipe.name.trim() || 'Untitled'} copy`) }
  try {
    await (await openStorage()).putRecipe(copy)
    putInLibrary(copy)
    activate(copy)
  } catch (error) {
    notify('error', `The copy was not saved. ${describeError(error)}`)
  }
}

export function askToDeleteRecipe(): void {
  const { recipe } = useEditor.getState()
  if (!isDraft(recipe)) useEditor.setState({ dialog: { kind: 'delete-recipe' } })
}

export async function deleteRecipe(): Promise<void> {
  const { savedRecipe } = useEditor.getState()
  try {
    await (await openStorage()).deleteRecipe(savedRecipe.id)
    useEditor.setState((state) => ({ recipes: state.recipes.filter(({ id }) => id !== savedRecipe.id) }))
    activate(IDENTITY_RECIPE)
  } catch (error) {
    notify('error', `“${savedRecipe.name}” was not deleted. ${describeError(error)}`)
  }
}

/** Adds recipe files to the library. An existing recipe is never overwritten. */
export async function importRecipes(files: File[]): Promise<void> {
  let last: Recipe | null = null
  for (const file of files) {
    try {
      let recipe = parseRecipeJson(await file.text())
      const existing = useEditor.getState().recipes.find(({ id }) => id === recipe.id)
      if (existing && sameRecipe(existing, recipe)) {
        notify('info', `${file.name}: “${recipe.name}” is already in the library.`)
        last = existing
        continue
      }
      if (existing || isDraft(recipe)) recipe = { ...recipe, id: crypto.randomUUID() }
      recipe = { ...recipe, name: uniqueName(recipe.name) }
      await (await openStorage()).putRecipe(recipe)
      putInLibrary(recipe)
      notify('info', `Imported “${recipe.name}”.`)
      last = recipe
    } catch (error) {
      notify('error', `${file.name} was not imported. ${describeError(error)}`)
    }
  }
  if (last) selectRecipe(last.id)
}

/** Exports what is on screen, unsaved changes included. */
export function exportRecipe(): void {
  const { recipe } = useEditor.getState()
  try {
    parseRecipe(recipe) // never write a file that could not be imported again
    saveBlob(new Blob([serializeRecipe(recipe)], { type: 'application/json' }), `${slugify(recipe.name)}.json`)
  } catch (error) {
    notify('error', `The recipe was not exported. ${describeError(error)}`)
  }
}

export const canSave = (state: EditorState) =>
  selectHasUnsavedChanges(state) && !(isDraft(state.recipe) && isNeutral(state.recipe))
