import type { LucideIcon } from "lucide-react"
import Link from "next/link"

import { cn } from "@/lib/utils"

/** A headline number with a label, a small note and an optional link. */
export function StatCard({
  label,
  value,
  note,
  icon: Icon,
  href,
  tone = "default",
}: {
  label: string
  value: React.ReactNode
  note?: React.ReactNode
  icon?: LucideIcon
  href?: string
  tone?: "default" | "positive" | "warning"
}) {
  const body = (
    <div
      className={cn(
        "flex h-full flex-col gap-3 rounded-xl border bg-background p-4 shadow-xs transition-colors",
        href && "hover:border-foreground/20 hover:bg-muted/30",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium text-muted-foreground">{label}</p>
        {Icon && (
          <span
            className={cn(
              "grid size-8 place-items-center rounded-lg bg-muted text-muted-foreground",
              tone === "positive" && "bg-emerald-50 text-emerald-700",
              tone === "warning" && "bg-amber-50 text-amber-700",
            )}
          >
            <Icon className="size-4" />
          </span>
        )}
      </div>
      <p className="text-2xl font-semibold tracking-tight tabular-nums">{value}</p>
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
    </div>
  )
  return href ? (
    <Link href={href} className="block h-full">
      {body}
    </Link>
  ) : (
    body
  )
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string
  description?: React.ReactNode
  actions?: React.ReactNode
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions}
    </div>
  )
}
