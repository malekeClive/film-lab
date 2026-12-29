import { Copy, FileDown, FileUp, Plus, Trash2 } from 'lucide-react'
import { cn } from 'cn'
import { useRef } from 'react'
import { Button } from '@/components/ui/button'
import { recipeIcon } from '@/lib/recipes/icons'
import { useEditor } from '@/state/editor-store'
import {
  askToDeleteRecipe, duplicateRecipe, exportRecipe, importRecipes, isDraft, newRecipe, selectHasUnsavedChanges, selectRecipe,
} from '@/state/recipe-library'

export function RecipeList() {
  const recipes = useEditor((state) => state.recipes)
  const active = useEditor((state) => state.recipe)
  const unsaved = useEditor(selectHasUnsavedChanges)
  const input = useRef<HTMLInputElement>(null)
  const draft = isDraft(active)

  const row = (id: string, name: string, note: string | null, onClick?: () => void) => (
    <li key={id}>
      <button
        type="button"
        aria-current={id === active.id}
        onClick={onClick}
        className={cn(
          'flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left text-sm hover:bg-accent focus-visible:outline-2',
          id === active.id && 'bg-accent outline-1 outline-primary',
        )}
      >
        <img src={recipeIcon(id)} alt="" width={32} height={32} className="size-8 shrink-0 rounded-md" />
        <span className="min-w-0 flex-1 truncate">{name}</span>
        {note && <span className="text-xs text-primary">{note}</span>}
      </button>
    </li>
  )

  return (
    <section aria-labelledby="recipes-heading" className="flex max-h-[45%] shrink-0 flex-col border-t">
      <div className="flex items-center px-3 pt-2">
        <h2 id="recipes-heading" className="flex-1 text-xs font-medium text-muted-foreground">Recipes</h2>
        <Button size="xs" variant="ghost" onClick={newRecipe}>
          <Plus aria-hidden /> New
        </Button>
      </div>
      <ul className="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2 py-1">
        {draft && row(active.id, active.name || 'Unnamed', unsaved ? 'Not saved' : null)}
        {recipes.map(({ id, name }) =>
          row(id, id === active.id ? active.name || 'Unnamed' : name, id === active.id && unsaved ? 'Edited' : null, () =>
            selectRecipe(id),
          ),
        )}
      </ul>
      <input
        ref={input}
        type="file"
        accept="application/json,.json"
        multiple
        hidden
        data-testid="recipe-files"
        onChange={(event) => {
          const files = [...(event.target.files ?? [])]
          event.target.value = ''
          void importRecipes(files)
        }}
      />
      <div className="flex items-center gap-1 border-t px-2 py-1.5">
        <Button size="icon-xs" variant="ghost" aria-label="Duplicate recipe" title="Duplicate" onClick={() => void duplicateRecipe()}>
          <Copy aria-hidden />
        </Button>
        <Button size="icon-xs" variant="ghost" aria-label="Delete recipe" title="Delete" disabled={draft} onClick={askToDeleteRecipe}>
          <Trash2 aria-hidden />
        </Button>
        <Button size="xs" variant="ghost" className="ml-auto" onClick={() => input.current?.click()}>
          <FileUp aria-hidden /> Import
        </Button>
        <Button size="xs" variant="ghost" aria-label="Export recipe" onClick={exportRecipe}>
          <FileDown aria-hidden /> Export
        </Button>
      </div>
    </section>
  )
}
