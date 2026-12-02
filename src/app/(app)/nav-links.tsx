"use client"

import { Loader2Icon, PackageIcon, SettingsIcon, type LucideIcon } from "lucide-react"
import Link, { useLinkStatus } from "next/link"
import { usePathname } from "next/navigation"

import { cn } from "@/lib/utils"

const LINKS = [
  { href: "/orders", label: "Orders", icon: PackageIcon },
  { href: "/settings", label: "Settings", icon: SettingsIcon },
] as const

export function NavLinks({ className }: { className?: string }) {
  const pathname = usePathname()
  return <NavLinksView className={className} pathname={pathname} />
}

/** Rendered without the current path while the page streams in (no link highlighted yet). */
export function NavLinksView({ className, pathname }: { className?: string; pathname: string | null }) {
  return (
    <nav className={cn("items-center gap-1", className)}>
      {LINKS.map(({ href, label, icon: Icon }) => {
        const active = pathname !== null && (pathname === href || pathname.startsWith(href + "/"))
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground sm:flex-none",
              active && "text-foreground sm:bg-muted",
              active && "max-sm:shadow-[inset_0_-2px_0_var(--foreground)] max-sm:rounded-none",
            )}
          >
            <NavIcon icon={Icon} />
            {label}
          </Link>
        )
      })}
    </nav>
  )
}

/** Swaps the icon for a spinner while that page is loading. */
function NavIcon({ icon: Icon }: { icon: LucideIcon }) {
  const { pending } = useLinkStatus()
  return pending ? <Loader2Icon className="size-4 animate-spin" /> : <Icon className="size-4" />
}
