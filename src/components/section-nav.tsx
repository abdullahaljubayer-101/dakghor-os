"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"

import { cn } from "@/lib/utils"

export interface SectionTab {
  href: string
  label: string
}

/** The tabs on top of a section. The first tab is the section's own page, so it's only active there. */
export function SectionNav(props: { label: string; tabs: SectionTab[]; also?: string }) {
  return <SectionTabs {...props} pathname={usePathname()} />
}

export function SectionTabs({
  label,
  tabs,
  also,
  pathname,
}: {
  label: string
  tabs: SectionTab[]
  /** Pages under this path belong to the first tab too. */
  also?: string
  pathname: string | null
}) {
  return (
    <nav aria-label={label} className="-mx-4 flex gap-1 overflow-x-auto border-b px-4 md:mx-0 md:px-0">
      {tabs.map((tab, i) => {
        const under = i === 0 ? also : tab.href
        const active = pathname === tab.href || Boolean(under && pathname?.startsWith(`${under}/`))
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
