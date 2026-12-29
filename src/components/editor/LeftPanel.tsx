import { TriangleAlert, X } from 'lucide-react'
import { cn } from 'cn'
import { Button } from '@/components/ui/button'
import { editor } from '@/state/editor-controller'
import { useEditor } from '@/state/editor-store'
import { ImportButton } from './ImportButton'
import { RecipeList } from './RecipeList'

export function LeftPanel() {
  const photos = useEditor((state) => state.photos)
  const activeId = useEditor((state) => state.activeId)

  return (
    <aside aria-label="Photos and recipes" className="flex w-60 shrink-0 flex-col border-r">
      <div className="p-3">
        <ImportButton className="w-full" />
      </div>
      <section aria-labelledby="photos-heading" className="flex min-h-0 flex-1 flex-col">
        <h2 id="photos-heading" className="flex justify-between px-3 pb-2 text-xs font-medium text-muted-foreground">
          Photos <span>{photos.length}</span>
        </h2>
        <ul className="min-h-0 flex-1 space-y-1 overflow-y-auto px-2 pt-0.5 pb-3">
          {photos.map((photo) => (
            <li key={photo.id} className="group relative">
              <button
                type="button"
                aria-current={photo.id === activeId}
                onClick={() => {
                  useEditor.setState({ showContactSheet: false })
                  void editor.selectPhoto(photo.id)
                }}
                className={cn(
                  'flex w-full items-center gap-3 rounded-md p-1.5 pr-9 text-left hover:bg-accent focus-visible:outline-2',
                  photo.id === activeId && 'bg-accent outline-1 outline-primary',
                )}
              >
                <img src={photo.thumbnailUrl} alt="" className="size-14 shrink-0 rounded-sm bg-stage object-contain" />
                <span className="min-w-0 text-xs">
                  <span className="block truncate" title={photo.name}>{photo.name}</span>
                  <span className="block text-muted-foreground">{photo.info.width} × {photo.info.height}</span>
                  {photo.info.warnings.length > 0 && (
                    <span className="flex items-center gap-1 text-primary">
                      <TriangleAlert className="size-3" aria-hidden /> See details
                    </span>
                  )}
                </span>
              </button>
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label={`Remove ${photo.name} from Film Lab`}
                className="absolute top-1/2 right-1.5 -translate-y-1/2 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"
                onClick={() => void editor.removePhoto(photo.id)}
              >
                <X aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
      </section>
      <RecipeList />
    </aside>
  )
}
