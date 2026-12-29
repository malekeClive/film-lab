import { X } from 'lucide-react'
import { cn } from 'cn'
import { Button } from '@/components/ui/button'
import { dismissNotice, useEditor } from '@/state/editor-store'

export function Notices() {
  const notices = useEditor((state) => state.notices)
  return (
    <div aria-live="polite" className="max-h-40 shrink-0 overflow-y-auto">
      {notices.map((notice) => (
        <div key={notice.id} className="flex items-center gap-3 border-b bg-card py-1.5 pr-2 pl-4 text-sm">
          <p className={cn('min-w-0 flex-1 break-words', notice.tone === 'error' && 'text-destructive')}>{notice.text}</p>
          <Button size="icon-xs" variant="ghost" aria-label="Dismiss message" onClick={() => dismissNotice(notice.id)}>
            <X aria-hidden />
          </Button>
        </div>
      ))}
    </div>
  )
}
