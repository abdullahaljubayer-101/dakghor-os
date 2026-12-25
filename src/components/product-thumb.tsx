import { ImageIcon } from "lucide-react"

import { thumb } from "@/lib/inventory"
import { cn } from "@/lib/utils"

export function ProductThumb({ url, className }: { url: string | null; className?: string }) {
  return (
    <span className={cn("grid size-10 shrink-0 place-items-center overflow-hidden rounded-lg border bg-muted text-muted-foreground", className)}>
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element -- Shopify's image server already sends the right size
        <img src={thumb(url)} alt="" loading="lazy" className="size-full object-cover" />
      ) : (
        <ImageIcon className="size-4" />
      )}
    </span>
  )
}
