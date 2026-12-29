import { Input } from '@/components/ui/input'
import { MAX_DESCRIPTION_LENGTH, MAX_NAME_LENGTH } from '@/lib/recipes/schema'
import { updateRecipe, useEditor } from '@/state/editor-store'
import { PanelSection } from './PanelSection'

export function RecipeSection() {
  const name = useEditor((state) => state.recipe.name)
  const description = useEditor((state) => state.recipe.description)
  return (
    <PanelSection title="Recipe">
      <div className="grid grid-cols-[4.5rem_1fr] items-center gap-y-2 text-xs">
        <label htmlFor="recipe-name">Name</label>
        <Input
          id="recipe-name"
          className="h-8 md:text-xs"
          value={name}
          maxLength={MAX_NAME_LENGTH}
          aria-invalid={name.trim() === ''}
          onChange={(event) => updateRecipe({ name: event.target.value })}
        />
        <label htmlFor="recipe-notes">Notes</label>
        <Input
          id="recipe-notes"
          className="h-8 md:text-xs"
          value={description}
          maxLength={MAX_DESCRIPTION_LENGTH}
          onChange={(event) => updateRecipe({ description: event.target.value })}
        />
      </div>
    </PanelSection>
  )
}
