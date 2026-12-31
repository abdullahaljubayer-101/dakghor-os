import { BadgePercentIcon, BellIcon, BoxesIcon, LayoutDashboardIcon, MegaphoneIcon, PackageIcon, SettingsIcon, ShoppingCartIcon, UsersIcon, WalletIcon, type LucideIcon } from "lucide-react"

export interface NavItem {
  href: string
  label: string
  icon: LucideIcon
}

export interface NavSection {
  /** Shown above the group in the expanded sidebar; leave out for no heading. */
  title?: string
  items: NavItem[]
}

/**
 * The app's sidebar. To add a tab, add an item here and a page at its href; the sidebar, the mobile
 * menu and the active highlight all follow.
 */
export const NAV: NavSection[] = [
  {
    items: [
      { href: "/dashboard", label: "Dashboard", icon: LayoutDashboardIcon },
      { href: "/orders", label: "Orders", icon: PackageIcon },
      { href: "/abandoned", label: "Abandoned carts", icon: ShoppingCartIcon },
      { href: "/customers", label: "Customers", icon: UsersIcon },
      { href: "/inventory", label: "Inventory", icon: BoxesIcon },
      { href: "/discounts", label: "Discounts", icon: BadgePercentIcon },
      { href: "/notifications", label: "Notifications", icon: BellIcon },
      { href: "/marketing", label: "Marketing", icon: MegaphoneIcon },
      { href: "/finance", label: "Finance", icon: WalletIcon },
    ],
  },
  {
    title: "Account",
    items: [{ href: "/settings", label: "Settings", icon: SettingsIcon }],
  },
]

export const isActive = (pathname: string | null, href: string) =>
  pathname !== null && (pathname === href || pathname.startsWith(href + "/"))
