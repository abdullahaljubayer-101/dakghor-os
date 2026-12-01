"use client"

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { cn } from "@/lib/utils"

export const NO_CHANGE = "__no_change__"

/** A select whose first option means "leave this status as it is". */
export function StatusSelect({
  label,
  options,
  value,
  onChange,
  className,
}: {
  label: string
  options: { value: string; label: string }[]
  value: string
  onChange: (value: string) => void
  className?: string
}) {
  const items = [{ value: NO_CHANGE, label: `${label}: no change` }, ...options]
  return (
    <Select items={items} value={value} onValueChange={(v) => onChange((v as string | null) ?? NO_CHANGE)}>
      <SelectTrigger aria-label={label} className={cn("w-full min-w-44 sm:w-auto", className)}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
