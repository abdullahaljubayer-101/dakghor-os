import { Suspense } from "react"

import { PrinterProvider } from "@/components/printer/printer-provider"
import { Skeleton } from "@/components/ui/skeleton"

import { AppNav, BusinessName, SignOutButton } from "./app-nav"

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <PrinterProvider>
      <div className="flex min-h-dvh flex-col">
        <header className="sticky top-0 z-30 border-b bg-background/90 backdrop-blur supports-backdrop-filter:bg-background/75">
          <div className="mx-auto flex h-14 w-full max-w-6xl items-center gap-3 px-4">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <span className="grid size-7 shrink-0 place-items-center rounded-md bg-foreground text-xs font-semibold text-background">
                D
              </span>
              <div className="min-w-0 leading-tight">
                <p className="text-sm font-semibold">DakghorOS</p>
                <Suspense fallback={<Skeleton className="mt-0.5 h-3 w-24" />}>
                  <BusinessName />
                </Suspense>
              </div>
            </div>
            <AppNav className="hidden sm:flex" />
            <SignOutButton />
          </div>
          <AppNav className="flex border-t px-4 sm:hidden" />
        </header>
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 pb-24 sm:pb-10">{children}</main>
      </div>
    </PrinterProvider>
  )
}
