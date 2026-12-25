import { PRODUCT_STATUSES } from "@/lib/inventory"
import { cn } from "@/lib/utils"

const base = "inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset"

export function StockBadge({ status, state }: { status: string; state: string }) {
  if (status !== "active") {
    return <span className={cn(base, "bg-zinc-100 text-zinc-600 ring-zinc-500/20")}>{PRODUCT_STATUSES[status] ?? status}</span>
  }
  if (state === "out") return <span className={cn(base, "bg-rose-50 text-rose-700 ring-rose-600/20")}>Sold out</span>
  if (state === "low") return <span className={cn(base, "bg-amber-50 text-amber-700 ring-amber-600/20")}>Low stock</span>
  return <span className={cn(base, "bg-emerald-50 text-emerald-700 ring-emerald-600/20")}>In stock</span>
}
