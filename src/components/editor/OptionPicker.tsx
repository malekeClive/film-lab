import { cn } from 'cn'
import { RadioGroup } from 'radix-ui'

interface Option<T extends string> {
  value: T
  label: string
  /** Marks options whose settings are not neutral. */
  edited: boolean
  /** Shows a color swatch in place of the label. */
  color?: string
}

interface OptionPickerProps<T extends string> {
  label: string
  value: T
  options: Option<T>[]
  onChange: (value: T) => void
}

/** One row of choices for which part of a section is being edited. */
export function OptionPicker<T extends string>({ label, value, options, onChange }: OptionPickerProps<T>) {
  return (
    <RadioGroup.Root
      aria-label={label}
      orientation="horizontal"
      value={value}
      onValueChange={(next) => onChange(next as T)}
      className="mb-3 flex gap-1"
    >
      {options.map((option) => (
        <RadioGroup.Item
          key={option.value}
          value={option.value}
          aria-label={option.edited ? `${option.label}, edited` : option.label}
          title={option.color && option.label}
          className={cn(
            'relative flex h-7 flex-1 items-center justify-center rounded-sm text-xs text-muted-foreground outline-none',
            'hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring',
            'data-[state=checked]:bg-accent data-[state=checked]:text-foreground',
          )}
        >
          {option.color ? (
            <span aria-hidden className="size-4 rounded-full" style={{ backgroundColor: option.color }} />
          ) : (
            option.label
          )}
          {option.edited && <span aria-hidden className="absolute top-0.5 right-0.5 size-1.5 rounded-full bg-primary" />}
        </RadioGroup.Item>
      ))}
    </RadioGroup.Root>
  )
}
