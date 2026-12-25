"use client"

import { useRouter } from "next/navigation"
import { useTransition } from "react"

import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { ENTRY_KINDS, todayDhaka, type Account } from "@/lib/finance"
import { cn } from "@/lib/utils"

export function CashBookFilters({
  accounts,
  startsOn,
  ...filters
}: {
  month: string
  fund: string
  kind: string
  accounts: Account[]
  startsOn: string
}) {
  const router = useRouter()
  const [pending, start] = useTransition()

  function apply(change: Partial<typeof filters>) {
    const params = new URLSearchParams()
    for (const [key, value] of Object.entries({ ...filters, ...change })) if (value) params.set(key, value)
    start(() => router.replace(`/finance/cash-book${params.size ? `?${params}` : ""}`, { scroll: false }))
  }

  const funds = [{ value: "all", label: "Every fund" }, ...accounts.map((a) => ({ value: a.id, label: `${a.name}'s fund` }))]
  const kinds = [{ value: "all", label: "Every type" }, ...Object.entries(ENTRY_KINDS).map(([value, k]) => ({ value, label: k.label }))]

  return (
    <div className={cn("flex flex-wrap gap-2 transition-opacity", pending && "opacity-60")}>
      <Input
        type="month"
        aria-label="Month"
        className="w-full bg-background sm:w-44"
        value={filters.month}
        min={startsOn.slice(0, 7)}
        max={todayDhaka().slice(0, 7)}
        onChange={(e) => apply({ month: e.target.value })}
      />
      <Filter label="Fund" items={funds} value={filters.fund || "all"} onChange={(v) => apply({ fund: v })} />
      <Filter label="Type" items={kinds} value={filters.kind || "all"} onChange={(v) => apply({ kind: v })} />
    </div>
  )
}

function Filter({
  label,
  items,
  value,
  onChange,
}: {
  label: string
  items: { value: string; label: string }[]
  value: string
  onChange: (value: string) => void
}) {
  return (
    <Select items={items} value={value} onValueChange={(v) => v && onChange(v === "all" ? "" : (v as string))}>
      <SelectTrigger className="flex-1 bg-background sm:w-44 sm:flex-none" aria-label={label}>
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
