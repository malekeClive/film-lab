import { ChevronDown } from 'lucide-react'
import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'

interface PanelSectionProps {
  title: string
  children: ReactNode
  /** Adds a Reset button, enabled while there is something to reset. */
  reset?: { enabled: boolean; onReset: () => void }
}

export function PanelSection({ title, children, reset }: PanelSectionProps) {
  return (
    <Collapsible defaultOpen className="border-b">
      <div className="flex items-center pr-3">
        <h2 className="flex-1">
          <CollapsibleTrigger className="group flex w-full items-center gap-2 px-4 py-3 text-sm font-medium focus-visible:outline-2 focus-visible:-outline-offset-2">
            <ChevronDown className="size-4 text-muted-foreground group-data-[state=closed]:-rotate-90" aria-hidden />
            {title}
          </CollapsibleTrigger>
        </h2>
        {reset && (
          <Button size="xs" variant="ghost" aria-label={`Reset ${title}`} disabled={!reset.enabled} onClick={reset.onReset}>
            Reset
          </Button>
        )}
      </div>
      <CollapsibleContent className="px-4 pb-4">{children}</CollapsibleContent>
    </Collapsible>
  )
}
