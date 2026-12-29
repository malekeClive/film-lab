import { Download, PanelLeft, PanelRight } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import type { ExportFormat } from '@/lib/export/export-image'
import { editor } from '@/state/editor-controller'
import { useEditor } from '@/state/editor-store'
import { canSave, saveRecipe, selectHasUnsavedChanges } from '@/state/recipe-library'

interface ToolbarProps {
  leftOpen: boolean
  rightOpen: boolean
  onToggleLeft: () => void
  onToggleRight: () => void
}

export function Toolbar({ leftOpen, rightOpen, onToggleLeft, onToggleRight }: ToolbarProps) {
  const [format, setFormat] = useState<ExportFormat>('jpeg')
  const recipeName = useEditor((state) => state.recipe.name)
  const unsaved = useEditor(selectHasUnsavedChanges)
  const savable = useEditor(canSave)
  const canExport = useEditor((state) => state.previewSize !== null && state.busy === null)

  return (
    <header className="flex h-12 shrink-0 items-center gap-3 border-b px-3">
      <Button size="icon-sm" variant="ghost" aria-label="Photos panel" aria-pressed={leftOpen} onClick={onToggleLeft}>
        <PanelLeft aria-hidden />
      </Button>
      <h1 className="text-sm font-semibold whitespace-nowrap">Film Lab</h1>
      <p className="min-w-0 truncate text-sm text-muted-foreground">
        Recipe: <span className="text-foreground">{recipeName || 'Unnamed'}</span>
        {unsaved && <span> (unsaved changes)</span>}
      </p>
      <div className="ml-auto flex items-center gap-2">
        <Button size="sm" variant="secondary" disabled={!savable} title="⌘S" onClick={() => void saveRecipe()}>
          Save recipe
        </Button>
        <Select value={format} onValueChange={(value) => setFormat(value as ExportFormat)}>
          <SelectTrigger size="sm" aria-label="Export format">
            <SelectValue />
          </SelectTrigger>
          <SelectContent position="popper" align="end">
            <SelectItem value="jpeg">JPEG, quality 95</SelectItem>
            <SelectItem value="png">PNG, lossless</SelectItem>
          </SelectContent>
        </Select>
        <Button size="sm" disabled={!canExport} onClick={() => void editor.exportActive(format)}>
          <Download aria-hidden /> Export photo
        </Button>
        <Button size="icon-sm" variant="ghost" aria-label="Details panel" aria-pressed={rightOpen} onClick={onToggleRight}>
          <PanelRight aria-hidden />
        </Button>
      </div>
    </header>
  )
}
