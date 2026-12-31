import { Suspense } from "react"

import { SectionNav, SectionTabs } from "@/components/section-nav"

const TABS = [
  { href: "/notifications", label: "Order messages" },
  { href: "/notifications/history", label: "History" },
]

export default function NotificationsLayout({ children }: LayoutProps<"/notifications">) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <Suspense fallback={<SectionTabs label="Notifications" tabs={TABS} pathname={null} />}>
        <SectionNav label="Notifications" tabs={TABS} />
      </Suspense>
      {children}
    </div>
  )
}
