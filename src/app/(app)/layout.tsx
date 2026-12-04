import { Suspense } from "react"

import { PrinterProvider } from "@/components/printer/printer-provider"
import { Skeleton } from "@/components/ui/skeleton"

import { AccountBlock, Brand, BusinessName, SignOutButton } from "./app-nav"
import { AppShell } from "./app-shell"

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <PrinterProvider>
      <AppShell
        brand={
          <Brand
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
        signOut={<SignOutButton />}
      >
        {children}
      </AppShell>
    </PrinterProvider>
  )
}
