"use client"

import { Loader2Icon, PlusIcon } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"

import { showResult } from "@/components/action-result"
import { ProductThumb } from "@/components/product-thumb"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import type { CollectionSummary } from "@/lib/collections"

import { addCollectionAction } from "./actions"

export function CollectionsView({ collections }: { collections: CollectionSummary[] }) {
  const [search, setSearch] = useState("")
  const words = search.toLowerCase().split(/\s+/).filter(Boolean)
  const found = collections.filter((c) => words.every((w) => c.title.toLowerCase().includes(w)))
  return (
    <section className="grid grid-cols-[minmax(0,1fr)] gap-3">
      <Input
        type="search"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Search collections"
        aria-label="Search collections"
        className="h-9"
      />
      <div className="overflow-hidden rounded-xl border bg-background">
        <h2 className="flex min-h-12 items-center border-b px-4 text-base font-semibold">
          {found.length} collection{found.length === 1 ? "" : "s"}
        </h2>
        {found.length === 0 ? (
          <p className="px-6 py-14 text-center text-sm text-muted-foreground">{search ? "No collections match." : "No collections yet."}</p>
        ) : (
          <ul className="divide-y">
            {found.map((c) => (
              <li key={c.id}>
                <Link href={`/inventory/collections/${c.id}`} className="flex items-center gap-3 px-4 py-2.5 text-sm transition-colors hover:bg-muted/40">
                  <ProductThumb url={c.image} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{c.title}</span>
                    {(!c.online || c.smart) && (
                      <span className="block text-xs text-muted-foreground">
                        {[!c.online && "Hidden on the website", c.smart && "Filled by rules in Shopify"].filter(Boolean).join(", ")}
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 text-muted-foreground tabular-nums">
                    {c.products} product{c.products === 1 ? "" : "s"}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}

export function AddCollection() {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [title, setTitle] = useState("")
  const [pending, start] = useTransition()
  return (
    <>
      <Button onClick={() => (setTitle(""), setOpen(true))}>
        <PlusIcon />
        Add collection
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault()
              start(async () => {
                const result = await addCollectionAction({ title, description: "" })
                showResult(result)
                if (!result.ok) return
                setOpen(false)
                if (result.id) router.push(`/inventory/collections/${result.id}`)
              })
            }}
          >
            <DialogHeader>
              <DialogTitle>Add collection</DialogTitle>
              <DialogDescription>It is made in Shopify and has its own page on the website right away.</DialogDescription>
            </DialogHeader>
            <div className="grid gap-1.5">
              <Label htmlFor="collection-name">Name</Label>
              <Input id="collection-name" value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={255} autoComplete="off" />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={pending}>
                Cancel
              </Button>
              <Button type="submit" disabled={pending}>
                {pending && <Loader2Icon className="animate-spin" />}
                Add
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}
