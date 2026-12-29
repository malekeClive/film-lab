import { useEffect, useState } from 'react'
import { ConfirmDialog } from '@/components/editor/ConfirmDialog'
import { LeftPanel } from '@/components/editor/LeftPanel'
import { Notices } from '@/components/editor/Notices'
import { PreviewStage } from '@/components/editor/PreviewStage'
import { RightPanel } from '@/components/editor/RightPanel'
import { StatusBar } from '@/components/editor/StatusBar'
import { Toolbar } from '@/components/editor/Toolbar'
import { editor } from '@/state/editor-controller'
import { useEditor } from '@/state/editor-store'
import { importRecipes, saveRecipe, canSave, selectHasUnsavedChanges } from '@/state/recipe-library'

export function App() {
  const [leftOpen, setLeftOpen] = useState(() => window.innerWidth >= 900)
  const [rightOpen, setRightOpen] = useState(() => window.innerWidth >= 1100)

  useEffect(() => {
    void editor.load()
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 's') return
      event.preventDefault()
      const state = useEditor.getState()
      if (!event.repeat && !state.dialog && canSave(state)) void saveRecipe()
    }
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (selectHasUnsavedChanges(useEditor.getState())) event.preventDefault()
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('beforeunload', onBeforeUnload)
    }
  }, [])

  useEffect(() => {
    // Without this, a photo dropped on the page replaces the app.
    const onDragOver = (event: DragEvent) => event.preventDefault()
    const onDrop = (event: DragEvent) => {
      event.preventDefault()
      const files = [...(event.dataTransfer?.files ?? [])]
      const isRecipe = (file: File) => file.name.toLowerCase().endsWith('.json')
      void importRecipes(files.filter(isRecipe))
      void editor.importFiles(files.filter((file) => !isRecipe(file)))
    }
    window.addEventListener('dragover', onDragOver)
    window.addEventListener('drop', onDrop)
    return () => {
      window.removeEventListener('dragover', onDragOver)
      window.removeEventListener('drop', onDrop)
    }
  }, [])

  return (
    <div className="flex h-full flex-col">
      <Toolbar
        leftOpen={leftOpen}
        rightOpen={rightOpen}
        onToggleLeft={() => setLeftOpen((open) => !open)}
        onToggleRight={() => setRightOpen((open) => !open)}
      />
      <div className="flex min-h-0 flex-1">
        {leftOpen && <LeftPanel />}
        <main className="flex min-w-0 flex-1 flex-col">
          <Notices />
          <PreviewStage />
          <StatusBar />
        </main>
        {rightOpen && <RightPanel />}
      </div>
      <ConfirmDialog />
    </div>
  )
}
