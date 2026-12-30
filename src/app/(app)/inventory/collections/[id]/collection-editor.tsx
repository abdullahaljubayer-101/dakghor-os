"use client"

import { ArrowDownIcon, ArrowUpIcon, ChevronsUpIcon, Loader2Icon, PlusIcon, SearchIcon, Trash2Icon, XIcon } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"

import { showResult } from "@/components/action-result"
import { ProductThumb } from "@/components/product-thumb"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import type { ActionResult } from "@/app/(app)/orders/actions"
import { COLLECTION_SORTS, type CollectionDetail } from "@/lib/collections"
import { htmlToText } from "@/lib/inventory"
import { formatTaka } from "@/lib/orders"

import { addToCollectionAction, deleteCollectionAction, moveProductAction, removeFromCollectionAction, saveCollectionAction } from "../actions"

export interface CollectionProduct {
  id: string
  shopifyId: number
  title: string
  image: string | null
  stock: number
  price: number
  status: string
}

/** Shopify may know a product DakghorOS doesn't have yet, so its row can be missing. */
export function CollectionProducts({ collection, products }: { collection: CollectionDetail; products: CollectionProduct[] }) {
  const [search, setSearch] = useState("")
  const [busy, setBusy] = useState<number | null>(null)
  const [, start] = useTransition()
  const byId = new Map(products.map((p) => [p.shopifyId, p]))
  const inside = new Set(collection.productIds)
  const words = search.toLowerCase().split(/\s+/).filter(Boolean)
  const matches = (p: CollectionProduct) => words.every((w) => p.title.toLowerCase().includes(w))
  const canAdd = words.length && !collection.smart ? products.filter((p) => !inside.has(p.shopifyId) && p.status !== "archived" && matches(p)) : []
  const shown = collection.productIds
    .map((id, i) => ({ id, i, p: byId.get(id) }))
    .filter(({ p }) => !words.length || (p && matches(p)))
  const last = collection.productIds.length - 1
  const own = collection.sort === "MANUAL"

  function run(id: number, action: () => Promise<ActionResult>) {
    setBusy(id)
    start(async () => {
      const result = await action()
      if (!result.ok || result.message !== "Moved.") showResult(result)
      setBusy(null)
    })
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Products</CardTitle>
      </CardHeader>
      <CardContent className="grid grid-cols-[minmax(0,1fr)] gap-3">
        <div className="relative">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={collection.smart ? "Search in this collection" : "Search a product to add or find"}
            aria-label="Search products"
            className="pl-8"
          />
        </div>
        {collection.smart && <p className="text-sm text-muted-foreground">Shopify fills this collection by its rules. Change the rules in Shopify.</p>}
        {canAdd.length > 0 && (
          <div className="overflow-hidden rounded-lg border">
            <p className="flex items-center justify-between gap-2 border-b bg-muted/40 px-3 py-1.5 text-xs font-medium text-muted-foreground">
              Not in this collection
              {canAdd.length > 1 && canAdd.length <= 200 && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={busy !== null}
                  onClick={() => run(-1, () => addToCollectionAction(collection.id, canAdd.map((p) => p.shopifyId)))}
                >
                  {busy === -1 && <Loader2Icon className="animate-spin" />}
                  Add all {canAdd.length}
                </Button>
              )}
            </p>
            <ul className="divide-y">
              {canAdd.slice(0, 8).map((p) => (
                <li key={p.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                  <ProductThumb url={p.image} className="size-8" />
                  <span className="min-w-0 flex-1 truncate">{p.title}</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy !== null}
                    aria-label={`Add ${p.title}`}
                    onClick={() => run(p.shopifyId, () => addToCollectionAction(collection.id, [p.shopifyId]))}
                  >
                    {busy === p.shopifyId ? <Loader2Icon className="animate-spin" /> : <PlusIcon />}
                    Add
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {shown.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            {words.length ? "No product in this collection matches." : "No products yet. Search for one above to add it."}
          </p>
        ) : (
          <ul className="divide-y">
            {shown.map(({ id, i, p }) => (
              <li key={id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm sm:flex-nowrap" aria-busy={busy === id}>
                <ProductThumb url={p?.image ?? null} />
                <span className="min-w-0 flex-1 basis-40">
                  {p ? (
                    <Link href={`/inventory/products/${p.id}`} className="block truncate font-medium underline-offset-4 hover:underline">
                      {p.title}
                    </Link>
                  ) : (
                    <span className="font-medium">A product that isn&apos;t in DakghorOS yet</span>
                  )}
                  {p && (
                    <span className="block text-xs text-muted-foreground">
                      {formatTaka(p.price)}, {p.stock > 0 ? `${p.stock} in stock` : "sold out"}
                      {p.status !== "active" && `, ${p.status}`}
                    </span>
                  )}
                </span>
                <span className="ml-auto flex shrink-0">
                  {busy === id && <Loader2Icon className="m-2 size-4 animate-spin" />}
                  {own && (
                    <>
                      <Move label="to the top" icon={<ChevronsUpIcon />} disabled={busy !== null || i === 0} onClick={() => run(id, () => moveProductAction(collection.id, id, 0))} />
                      <Move label="up" icon={<ArrowUpIcon />} disabled={busy !== null || i === 0} onClick={() => run(id, () => moveProductAction(collection.id, id, i - 1))} />
                      <Move label="down" icon={<ArrowDownIcon />} disabled={busy !== null || i === last} onClick={() => run(id, () => moveProductAction(collection.id, id, i + 1))} />
                    </>
                  )}
                  {!collection.smart && (
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label={`Take ${p?.title ?? "this product"} out`}
                      disabled={busy !== null}
                      onClick={() => run(id, () => removeFromCollectionAction(collection.id, [id]))}
                    >
                      <XIcon />
                    </Button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

function Move({ label, icon, disabled, onClick }: { label: string; icon: React.ReactNode; disabled: boolean; onClick: () => void }) {
  return (
    <Button type="button" size="icon" variant="ghost" aria-label={`Move ${label}`} title={`Move ${label}`} disabled={disabled} onClick={onClick}>
      {icon}
    </Button>
  )
}

export function CollectionForm({ collection }: { collection: CollectionDetail }) {
  const original = htmlToText(collection.description)
  const [title, setTitle] = useState(collection.title)
  const [description, setDescription] = useState(original)
  const [sort, setSort] = useState(collection.sort)
  const [online, setOnline] = useState(collection.online)
  const [pending, start] = useTransition()
  return (
    <Card>
      <CardHeader>
        <CardTitle>Details</CardTitle>
      </CardHeader>
      <CardContent>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            start(async () =>
              showResult(
                await saveCollectionAction({
                  id: collection.id,
                  title,
                  description: description === original ? null : description,
                  sort,
                  online,
                  wasOnline: collection.online,
                }),
              ),
            )
          }}
        >
          <div className="grid gap-1.5">
            <Label htmlFor="title">Name</Label>
            <Input id="title" value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={255} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="description">Description</Label>
            <textarea
              id="description"
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm"
            />
          </div>
          <div className="grid gap-1.5">
            <Label>Order on the website</Label>
            <Select items={COLLECTION_SORTS} value={sort} onValueChange={(v) => v && setSort(v)}>
              <SelectTrigger className="w-full" aria-label="Order on the website">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {COLLECTION_SORTS.map((s) => (
                  <SelectItem key={s.value} value={s.value}>
                    {s.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Label className="flex items-center gap-2 font-normal">
            <Checkbox checked={online} onCheckedChange={(v) => setOnline(v === true)} />
            Show on the website
          </Label>
          <Button type="submit" disabled={pending} className="justify-self-end">
            {pending && <Loader2Icon className="animate-spin" />}
            Save
          </Button>
        </form>
      </CardContent>
    </Card>
  )
}

export function DeleteCollection({ id, title }: { id: number; title: string }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [pending, start] = useTransition()
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        <Trash2Icon />
        Delete
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete {title}?</DialogTitle>
            <DialogDescription>
              Its page on the website goes away, and links to it stop working. The products stay. This can&apos;t be undone.
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const result = await deleteCollectionAction(id)
                  showResult(result)
                  if (result.ok) router.push("/inventory/collections")
                })
              }
            >
              {pending && <Loader2Icon className="animate-spin" />}
              Delete
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
