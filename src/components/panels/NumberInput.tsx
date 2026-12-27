import { useState } from 'react'

interface NumberInputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'> {
  value: number
  onValueChange: (value: number) => void
}

/**
 * A number field that lets you finish typing. While it has focus it shows exactly what was typed, and
 * passes on every value that is a complete number. "-", "" and "1e" are not numbers yet: writing 0 back
 * into the field at that point would turn "-50" into "50".
 */
export function NumberInput({ value, onValueChange, min, max, onBlur, ...props }: NumberInputProps) {
  const [draft, setDraft] = useState<string | null>(null)

  return (
    <input
      {...props}
      type="number"
      min={min}
      max={max}
      value={draft ?? value}
      onChange={(e) => {
        setDraft(e.target.value)
        const number = e.target.valueAsNumber
        if (!Number.isFinite(number)) return
        onValueChange(Math.min(Number(max ?? Infinity), Math.max(Number(min ?? -Infinity), number)))
      }}
      onBlur={(e) => {
        // An emptied field means 0, as it did before
        if (e.target.value === '' && !e.target.validity.badInput) onValueChange(Number(min ?? 0))
        setDraft(null)
        onBlur?.(e)
      }}
    />
  )
}
