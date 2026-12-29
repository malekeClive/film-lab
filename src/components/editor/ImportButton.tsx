import { Plus } from 'lucide-react'
import { useRef } from 'react'
import { Button } from '@/components/ui/button'
import { editor } from '@/state/editor-controller'
import { useEditor } from '@/state/editor-store'

export function ImportButton({ className }: { className?: string }) {
  const input = useRef<HTMLInputElement>(null)
  const busy = useEditor((state) => state.busy !== null)
  return (
    <>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png"
        multiple
        hidden
        onChange={(event) => {
          const files = [...(event.target.files ?? [])]
          event.target.value = '' // lets the same file be chosen again
          void editor.importFiles(files)
        }}
      />
      <Button size="sm" variant="secondary" className={className} disabled={busy} onClick={() => input.current?.click()}>
        <Plus aria-hidden /> Import photos
      </Button>
    </>
  )
}
