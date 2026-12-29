"use client"

import { use } from "react"

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { codeStatus } from "@/lib/discounts"
import { cn } from "@/lib/utils"

import type { LoadedCodes } from "./load-codes"

const NONE = "__none__"

/** Shopify's discount codes. The ones that can't be used now are shown, but can't be picked. */
export function CodeSelect({ loaded, value, onChange }: { loaded: Promise<LoadedCodes>; value: string | null; onChange: (code: string | null) => void }) {
  const { codes, error } = use(loaded)
  if (error) return <p className="text-sm text-destructive">{error}</p>
  return (
    <Select
      items={[{ value: NONE, label: "No code" }, ...codes.map((c) => ({ value: c.code, label: c.code }))]}
      value={value ?? NONE}
      onValueChange={(v) => onChange(!v || v === NONE ? null : (v as string))}
    >
      <SelectTrigger className="w-full" aria-label="Discount code">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE}>No code</SelectItem>
        {codes.map((c) => {
          const active = c.status === "active"
          return (
            <SelectItem key={c.code} value={c.code} disabled={!active}>
              <span className="grid min-w-0 whitespace-normal">
                <span className="flex items-center gap-2">
                  <span className={cn("size-1.5 shrink-0 rounded-full", active ? "bg-money-in" : "bg-muted-foreground/50")} />
                  <span className="font-medium">{c.code}</span>
                  <span className={cn("text-xs", active ? "text-money-in" : "text-muted-foreground")}>{codeStatus(c)}</span>
                </span>
                {c.summary && <span className="pl-3.5 text-xs text-muted-foreground">{c.summary}</span>}
              </span>
            </SelectItem>
          )
        })}
      </SelectContent>
    </Select>
  )
}
