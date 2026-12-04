import { cn } from "@/lib/utils"

export function PayoutStatus({ status }: { status: string }) {
  const paid = status === "paid"
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium capitalize ring-1 ring-inset",
        paid ? "bg-emerald-50 text-emerald-700 ring-emerald-600/20" : "bg-amber-50 text-amber-700 ring-amber-600/20",
      )}
    >
      {status.replaceAll("_", " ")}
    </span>
  )
}
