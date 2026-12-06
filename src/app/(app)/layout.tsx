import { Suspense } from "react"

import { PrinterProvider } from "@/components/printer/printer-provider"
import { Skeleton } from "@/components/ui/skeleton"

import { AccountBlock, Brand, BrandMark, BusinessName, LogoSquare, SignOutButton } from "./app-nav"
import { AppShell } from "./app-shell"
import { NoticeToast } from "./notice-toast"

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <PrinterProvider>
      <AppShell
        brand={
          <Brand
            mark={
              <Suspense fallback={<LogoSquare />}>
                <BrandMark />
              </Suspense>
            }
            businessName={
              <Suspense fallback={<Skeleton className="mt-0.5 h-3 w-20" />}>
                <BusinessName />
              </Suspense>
            }
          />
        }
        account={
          <Suspense fallback={<Skeleton className="h-11 w-full" />}>
            <AccountBlock />
          </Suspense>
        }
        mark={
          <Suspense fallback={<LogoSquare />}>
            <BrandMark />
          </Suspense>
        }
        signOut={<SignOutButton />}
      >
        {children}
        <Suspense>
          <NoticeToast />
        </Suspense>
      </AppShell>
    </PrinterProvider>
  )
}
