import { Skeleton } from "@/components/ui/skeleton"

/** Shown the moment an order is clicked, while its details load. */
export default function Loading() {
  return (
    <div className="grid gap-4" aria-busy>
      <Skeleton className="h-5 w-24" />
      <div className="grid gap-4 lg:grid-cols-[1fr_340px] lg:items-start">
        <div className="grid gap-4">
          <Skeleton className="h-8 w-56" />
          <Skeleton className="h-40 w-full" />
          <Skeleton className="h-56 w-full" />
        </div>
        <div className="grid gap-4">
          <Skeleton className="h-64 w-full" />
          <Skeleton className="h-40 w-full" />
        </div>
      </div>
    </div>
  )
}
