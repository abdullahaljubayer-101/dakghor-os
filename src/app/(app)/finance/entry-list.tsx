import Link from "next/link"

import type { FinanceEntryRow } from "@/lib/database.types"
import { entryChange, entryTitle, formatDay } from "@/lib/finance"
import { formatTaka } from "@/lib/orders"
import { cn } from "@/lib/utils"

import { EditEntryButton, type EntryFormOptions } from "./entry-dialog"

/** Cash book lines, the same on a phone and a computer. With `accountId`, amounts are what changed in that fund. */
export function EntryList({
  entries,
  accountId,
  ...options
}: EntryFormOptions & { entries: FinanceEntryRow[]; accountId?: string }) {
  const nameOf = (id: string | null) => options.accounts.find((a) => a.id === id)?.name ?? ""
  return (
    <ul className="divide-y">
      {entries.map((entry) => {
        const change = entryChange(entry, accountId)
        const moved = !accountId && (entry.kind === "transfer" || entry.kind === "reserve")
        const where = entry.kind === "transfer" ? `${nameOf(entry.account_id)} to ${nameOf(entry.to_account_id)}` : entry.source === "sheet" ? "Finance sheet" : nameOf(entry.account_id)
        const link = entry.payout_id ? `/finance/payouts/${entry.payout_id}` : entry.order_id ? `/orders/${entry.order_id}` : null
        const title = entryTitle(entry)
        return (
          <li key={entry.id} className="flex items-center gap-3 px-4 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">
                {link ? (
                  <Link href={link} className="underline-offset-4 hover:underline">
                    {title}
                  </Link>
                ) : (
                  title
                )}
              </p>
              <p className="truncate text-xs text-muted-foreground">
                {[formatDay(entry.entry_date), where, entry.note].filter(Boolean).join(" · ")}
              </p>
            </div>
            <p
              className={cn(
                "shrink-0 text-sm font-semibold tabular-nums",
                moved ? "text-muted-foreground" : change > 0 && "text-emerald-700",
              )}
            >
              {moved ? formatTaka(Math.abs(Number(entry.amount))) : `${change < 0 ? "−" : "+"}${formatTaka(Math.abs(change))}`}
            </p>
            {entry.source === "book" && <EditEntryButton key={entry.updated_at} entry={entry} {...options} />}
          </li>
        )
      })}
    </ul>
  )
}
