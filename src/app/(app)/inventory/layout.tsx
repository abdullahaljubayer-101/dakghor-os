import { Suspense } from "react"

import { SectionNav, SectionTabs } from "@/components/section-nav"

const TABS = [
  { href: "/inventory", label: "Products" },
  { href: "/inventory/collections", label: "Collections" },
  { href: "/inventory/purchases", label: "Purchases" },
  { href: "/inventory/returns", label: "Returns" },
  { href: "/inventory/history", label: "History" },
]

export default function InventoryLayout({ children }: LayoutProps<"/inventory">) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <Suspense fallback={<SectionTabs label="Inventory" tabs={TABS} pathname={null} />}>
        <SectionNav label="Inventory" tabs={TABS} also="/inventory/products" />
      </Suspense>
      {children}
    </div>
  )
}
