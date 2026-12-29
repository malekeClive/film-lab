import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { useEditor } from '@/state/editor-store'
import { deleteRecipe, saveRecipe } from '@/state/recipe-library'

const close = () => useEditor.setState({ dialog: null })

export function ConfirmDialog() {
  const dialog = useEditor((state) => state.dialog)
  const name = useEditor((state) => state.recipe.name) || 'Unnamed'
  const savedName = useEditor((state) => state.savedRecipe.name)

  return (
    <AlertDialog open={dialog !== null} onOpenChange={(open) => !open && close()}>
      <AlertDialogContent>
        {dialog?.kind === 'unsaved' && (
          <>
            <AlertDialogHeader>
              <AlertDialogTitle>Save changes to “{name}”?</AlertDialogTitle>
              <AlertDialogDescription>Your changes are lost if you discard them.</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction variant="secondary" onClick={dialog.proceed}>Discard</AlertDialogAction>
              <AlertDialogAction
                onClick={async () => {
                  if (await saveRecipe()) dialog.proceed()
                }}
              >
                Save
              </AlertDialogAction>
            </AlertDialogFooter>
          </>
        )}
        {dialog?.kind === 'delete-recipe' && (
          <>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete “{savedName}”?</AlertDialogTitle>
              <AlertDialogDescription>This cannot be undone. Export the recipe first if you may need it again.</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction variant="destructive" onClick={() => void deleteRecipe()}>Delete</AlertDialogAction>
            </AlertDialogFooter>
          </>
        )}
      </AlertDialogContent>
    </AlertDialog>
  )
}
