import { Suspense } from "react"

import { FinanceNav, Tabs } from "./finance-nav"

export default function FinanceLayout({ children }: LayoutProps<"/finance">) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <Suspense fallback={<Tabs pathname={null} />}>
        <FinanceNav />
      </Suspense>
      {children}
    </div>
  )
}
