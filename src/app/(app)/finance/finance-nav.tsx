"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"

import { cn } from "@/lib/utils"

const TABS = [
  { href: "/finance", label: "Overview" },
  { href: "/finance/cash-book", label: "Cash book" },
  { href: "/finance/reports", label: "Reports" },
  { href: "/finance/payouts", label: "Payouts" },
]

export function FinanceNav() {
  return <Tabs pathname={usePathname()} />
}

export function Tabs({ pathname }: { pathname: string | null }) {
  return (
    <nav aria-label="Finance" className="-mx-4 flex gap-1 overflow-x-auto border-b px-4 md:mx-0 md:px-0">
      {TABS.map((tab) => {
        const active = pathname === tab.href || (tab.href !== "/finance" && pathname?.startsWith(`${tab.href}/`))
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "-mb-px border-b-2 px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors",
              active ? "border-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {tab.label}
          </Link>
        )
      })}
    </nav>
  )
}
