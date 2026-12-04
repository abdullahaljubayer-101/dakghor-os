"use client"

import { Loader2Icon, MenuIcon, PanelLeftCloseIcon, PanelLeftOpenIcon, XIcon, type LucideIcon } from "lucide-react"
import Link, { useLinkStatus } from "next/link"
import { usePathname } from "next/navigation"
import { Suspense, useEffect, useState, useSyncExternalStore } from "react"

import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

import { isActive, NAV } from "./nav-config"

const COLLAPSED_KEY = "dakghoros:sidebar-collapsed"

// The collapsed setting lives in localStorage; this tiny store lets React read it without a flash on load.
const collapsedListeners = new Set<() => void>()
function readCollapsed() {
  try {
    return localStorage.getItem(COLLAPSED_KEY) === "1"
  } catch {
    return false
  }
}
function writeCollapsed(value: boolean) {
  try {
    localStorage.setItem(COLLAPSED_KEY, value ? "1" : "0")
  } catch {}
  collapsedListeners.forEach((l) => l())
}
function subscribeCollapsed(listener: () => void) {
  collapsedListeners.add(listener)
  return () => collapsedListeners.delete(listener)
}

/**
 * Dashboard frame: a sidebar on desktop (collapsible to icons) and a top bar with a slide-in menu on
 * phones. `brand` and `account` are server-rendered and passed in.
 */
export function AppShell({
  brand,
  account,
  signOut,
  children,
}: {
  brand: React.ReactNode
  account: React.ReactNode
  /** Just the sign-out button, for the collapsed sidebar. */
  signOut: React.ReactNode
  children: React.ReactNode
}) {
  const collapsed = useSyncExternalStore(subscribeCollapsed, readCollapsed, () => false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const toggleCollapsed = () => writeCollapsed(!collapsed)

  useEffect(() => {
    if (!mobileOpen) return
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMobileOpen(false)
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [mobileOpen])

  return (
    <div className="flex min-h-dvh bg-muted/30">
      {/* Desktop sidebar */}
      <aside
        className={cn(
          "sticky top-0 hidden h-dvh shrink-0 flex-col border-r bg-background transition-[width] duration-200 md:flex",
          collapsed ? "w-16" : "w-60",
        )}
      >
        <SidebarBody collapsed={collapsed} brand={brand} account={collapsed ? signOut : account} />
        <div className={cn("border-t p-2", collapsed && "flex justify-center")}>
          <Button
            variant="ghost"
            size="sm"
            onClick={toggleCollapsed}
            className={cn("w-full justify-start text-muted-foreground", collapsed && "w-auto justify-center")}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {collapsed ? <PanelLeftOpenIcon /> : <PanelLeftCloseIcon />}
            {!collapsed && "Collapse"}
          </Button>
        </div>
      </aside>

      {/* Phone menu */}
      <div
        className={cn(
          "fixed inset-0 z-40 bg-black/40 transition-opacity md:hidden",
          mobileOpen ? "opacity-100" : "pointer-events-none opacity-0",
        )}
        onClick={() => setMobileOpen(false)}
        aria-hidden
      />
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col border-r bg-background shadow-xl transition-transform duration-200 md:hidden",
          mobileOpen ? "translate-x-0" : "-translate-x-full",
        )}
        aria-hidden={!mobileOpen}
        inert={!mobileOpen}
      >
        <Button
          variant="ghost"
          size="icon"
          className="absolute top-3 right-3"
          onClick={() => setMobileOpen(false)}
          aria-label="Close menu"
        >
          <XIcon />
        </Button>
        <SidebarBody collapsed={false} brand={brand} account={account} onNavigate={() => setMobileOpen(false)} />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Phone top bar */}
        <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b bg-background/90 px-3 backdrop-blur md:hidden">
          <Button variant="ghost" size="icon" onClick={() => setMobileOpen(true)} aria-label="Open menu">
            <MenuIcon />
          </Button>
          <div className="min-w-0">{brand}</div>
        </header>
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 pb-16 md:px-8 md:py-8">{children}</main>
      </div>
    </div>
  )
}

function SidebarBody({
  collapsed,
  brand,
  account,
  onNavigate,
}: {
  collapsed: boolean
  brand: React.ReactNode
  account: React.ReactNode
  /** Called when a link is clicked (closes the phone menu). */
  onNavigate?: () => void
}) {
  return (
    <>
      <div className={cn("flex h-16 items-center border-b px-4", collapsed && "justify-center px-0")}>
        {collapsed ? (
          <span className="grid size-8 place-items-center rounded-lg bg-foreground text-sm font-semibold text-background">
            D
          </span>
        ) : (
          brand
        )}
      </div>
      {/* The current path is request data, so the highlighted link streams in (cache components). */}
      <Suspense fallback={<NavList pathname={null} collapsed={collapsed} onNavigate={onNavigate} />}>
        <CurrentNavList collapsed={collapsed} onNavigate={onNavigate} />
      </Suspense>
      <div className={cn("border-t p-2", collapsed && "flex justify-center")}>{account}</div>
    </>
  )
}

/** Swaps the icon for a spinner while that page is loading. */
function NavIcon({ icon: Icon }: { icon: LucideIcon }) {
  const { pending } = useLinkStatus()
  return pending ? <Loader2Icon className="size-4 shrink-0 animate-spin" /> : <Icon className="size-4 shrink-0" />
}

function CurrentNavList(props: { collapsed: boolean; onNavigate?: () => void }) {
  return <NavList pathname={usePathname()} {...props} />
}

function NavList({
  pathname,
  collapsed,
  onNavigate,
}: {
  pathname: string | null
  collapsed: boolean
  onNavigate?: () => void
}) {
  return (
    <nav className="flex-1 overflow-y-auto p-2" aria-label="Main">
      {NAV.map((section, i) => (
        <div key={i} className={cn(i > 0 && "mt-4")}>
          {section.title && !collapsed && (
            <p className="px-3 pb-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
              {section.title}
            </p>
          )}
          {section.title && collapsed && <div className="mx-3 mb-2 border-t" />}
          <ul className="grid gap-0.5">
            {section.items.map((item) => {
              const active = isActive(pathname, item.href)
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    title={collapsed ? item.label : undefined}
                    onClick={onNavigate}
                    className={cn(
                      "flex h-9 items-center gap-3 rounded-md px-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
                      active && "bg-muted text-foreground",
                      collapsed && "justify-center px-0",
                    )}
                  >
                    <NavIcon icon={item.icon} />
                    {!collapsed && item.label}
                  </Link>
                </li>
              )
            })}
          </ul>
        </div>
      ))}
    </nav>
  )
}
