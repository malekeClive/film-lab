import { cn } from "cn"
import { Slider as SliderPrimitive } from "radix-ui"
import * as React from "react"

/**
 * Single-value shadcn slider for ranges centered on zero: a center tick replaces
 * the filled range, and the accessible name goes on the thumb.
 */
function Slider({
  className,
  "aria-label": ariaLabel,
  "aria-valuetext": ariaValueText,
  ...props
}: React.ComponentProps<typeof SliderPrimitive.Root>) {
  return (
    <SliderPrimitive.Root
      data-slot="slider"
      className={cn("relative flex h-5 w-full touch-none items-center select-none", className)}
      {...props}
    >
      <SliderPrimitive.Track className="relative h-1 w-full rounded-full bg-input">
        <span aria-hidden className="absolute -top-1 left-1/2 h-3 w-px -translate-x-1/2 bg-muted-foreground" />
      </SliderPrimitive.Track>
      <SliderPrimitive.Thumb
        aria-label={ariaLabel}
        aria-valuetext={ariaValueText}
        className="block size-3.5 rounded-full border-2 border-background bg-foreground outline-none hover:bg-primary focus-visible:bg-primary focus-visible:ring-2 focus-visible:ring-ring"
      />
    </SliderPrimitive.Root>
  )
}

export { Slider }
