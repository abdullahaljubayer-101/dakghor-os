import { Suspense } from "react"

import { SectionNav, SectionTabs } from "@/components/section-nav"

const TABS = [
  { href: "/finance", label: "Overview" },
  { href: "/finance/cash-book", label: "Cash book" },
  { href: "/finance/reports", label: "Reports" },
  { href: "/finance/payouts", label: "Payouts" },
]

export default function FinanceLayout({ children }: LayoutProps<"/finance">) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <Suspense fallback={<SectionTabs label="Finance" tabs={TABS} pathname={null} />}>
        <SectionNav label="Finance" tabs={TABS} />
      </Suspense>
      {children}
    </div>
  )
}
