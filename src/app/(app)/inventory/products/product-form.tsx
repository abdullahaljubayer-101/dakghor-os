"use client"

import { ChevronLeftIcon, ImagePlusIcon, Loader2Icon, XIcon } from "lucide-react"
import { useRouter } from "next/navigation"
import { useRef, useState, useTransition } from "react"
import { toast } from "sonner"

import { showResult } from "@/components/action-result"
import { CollectionPicker } from "@/components/collection-picker"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import type { ProductRow } from "@/lib/database.types"
import { shrinkImage } from "@/lib/image"
import { htmlToText, thumb } from "@/lib/inventory"
import { formatTaka } from "@/lib/orders"

import { addProductAction, saveProductAction, uploadPhotoAction } from "../actions"

/** `id`: already on the product. `url` alone: uploaded just now. */
type Photo = { key: string; preview: string; id?: string; url?: string }

const STATUSES = [
  { value: "active", label: "Active: on the website" },
  { value: "draft", label: "Draft: hidden, not ready" },
  { value: "archived", label: "Archived: hidden, not sold any more" },
]

const numberOrNaN = (v: string) => (v.trim() === "" ? NaN : Number(v))
const numberOrNull = (v: string) => (v.trim() === "" ? null : Number(v))

interface Props {
  product: ProductRow | null
  photos: { id: string; url: string }[]
  types: string[]
  tags: string[]
  collections: { all: { id: number; title: string }[]; mine: number[] }
}

/** Next.js keeps a page you leave as it was, so a new key after adding gives a blank form for the next product. */
export function ProductForm(props: Props) {
  const [round, setRound] = useState(0)
  return <ProductFields key={round} {...props} onAdded={() => setRound((n) => n + 1)} />
}

function ProductFields({ product, photos: saved, types, tags: knownTags, collections, onAdded }: Props & { onAdded: () => void }) {
  const router = useRouter()
  const originalText = htmlToText(product?.description ?? "")
  const [title, setTitle] = useState(product?.title ?? "")
  const [type, setType] = useState(product?.product_type ?? "")
  const [tags, setTags] = useState(product?.tags ?? [])
  const [picked, setPicked] = useState(collections.mine)
  const [tagText, setTagText] = useState("")
  const [description, setDescription] = useState(product ? originalText : "Size: \nPCS: ")
  const [price, setPrice] = useState(product ? String(product.price) : "")
  const [compare, setCompare] = useState(product?.compare_at_price == null ? "" : String(product.compare_at_price))
  const [cost, setCost] = useState(product?.cost == null ? "" : String(product.cost))
  const [low, setLow] = useState(String(product?.low_stock_at ?? 1))
  const [stock, setStock] = useState("0")
  const [status, setStatus] = useState(product?.status === "archived" || product?.status === "draft" ? product.status : "active")
  const [photos, setPhotos] = useState<Photo[]>(saved.map((p) => ({ key: p.id, preview: thumb(p.url, 240), id: p.id })))
  const [uploading, setUploading] = useState(0)
  const [pending, start] = useTransition()
  const picker = useRef<HTMLInputElement>(null)

  async function addPhotos(files: FileList | null) {
    const list = [...(files ?? [])]
    if (picker.current) picker.current.value = ""
    setUploading((n) => n + list.length)
    // One after the other, so they keep the order they were picked in.
    for (const file of list) {
      try {
        const small = await shrinkImage(file, 2000)
        const data = new FormData()
        data.set("file", small)
        const result = await uploadPhotoAction(data)
        if (result.ok) {
          setPhotos((p) => [...p, { key: result.url, preview: URL.createObjectURL(small), url: result.url }])
        } else toast.error(`${file.name}: ${result.message}`)
      } catch {
        toast.error(`${file.name}: could not read this image.`)
      } finally {
        setUploading((n) => n - 1)
      }
    }
  }

  function addTag() {
    const next = tagText.split(",").map((t) => t.trim()).filter((t) => t && !tags.includes(t))
    if (next.length) setTags([...tags, ...new Set(next)])
    setTagText("")
  }

  function save(event: React.FormEvent) {
    event.preventDefault()
    start(async () => {
      const input = {
        title,
        productType: type,
        tags,
        collections: {
          join: picked.filter((id) => !collections.mine.includes(id)),
          leave: collections.mine.filter((id) => !picked.includes(id)),
        },
        description: product && description === originalText ? null : description,
        price: numberOrNaN(price),
        compareAtPrice: numberOrNull(compare),
        cost: numberOrNull(cost),
        lowStockAt: numberOrNaN(low),
        status: status as "active" | "draft" | "archived",
        photos: photos.map((p) => (p.id ? { id: p.id } : { url: p.url! })),
      }
      if (product) return showResult(await saveProductAction(product.id, input))
      const result = await addProductAction({ ...input, stock: numberOrNaN(stock) })
      showResult(result)
      if (!result.ok) return
      router.push(result.id ? `/inventory/products/${result.id}` : "/inventory")
      onAdded()
    })
  }

  const priceNumber = Number(price)
  const costNumber = numberOrNull(cost)
  const busy = pending || uploading > 0

  return (
    <form onSubmit={save} className="grid gap-4">
      <Card>
        <CardHeader>
          <CardTitle>Photos</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-2">
          <div className="flex flex-wrap gap-3">
            {photos.map((photo, i) => (
              <div key={photo.key} className="relative size-24 overflow-hidden rounded-lg border bg-muted">
                {/* eslint-disable-next-line @next/next/no-img-element -- a preview of the picked photo */}
                <img src={photo.preview} alt={`Photo ${i + 1}`} className="size-full object-cover" />
                {i === 0 && <span className="absolute bottom-1 left-1 rounded bg-background/90 px-1.5 text-[11px] font-medium">Main</span>}
                {i > 0 && (
                  <button
                    type="button"
                    aria-label={`Move photo ${i + 1} forward`}
                    onClick={() => setPhotos((p) => p.map((x, j) => (j === i - 1 ? p[i] : j === i ? p[i - 1] : x)))}
                    className="absolute bottom-1 left-1 grid size-6 place-items-center rounded bg-background/90 hover:bg-background"
                  >
                    <ChevronLeftIcon className="size-4" />
                  </button>
                )}
                <button
                  type="button"
                  aria-label={`Remove photo ${i + 1}`}
                  onClick={() => setPhotos((p) => p.filter((x) => x.key !== photo.key))}
                  className="absolute top-1 right-1 grid size-6 place-items-center rounded bg-background/90 hover:bg-background"
                >
                  <XIcon className="size-4" />
                </button>
              </div>
            ))}
            <button
              type="button"
              onClick={() => picker.current?.click()}
              className="grid size-24 place-items-center rounded-lg border border-dashed text-xs text-muted-foreground transition-colors hover:border-foreground/40 hover:text-foreground"
            >
              <span className="grid justify-items-center gap-1">
                {uploading ? <Loader2Icon className="size-5 animate-spin" /> : <ImagePlusIcon className="size-5" />}
                {uploading ? "Uploading" : "Add photos"}
              </span>
            </button>
          </div>
          <input
            ref={picker}
            type="file"
            multiple
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => addPhotos(e.target.files)}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Details</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4">
          <Field id="title" label="Name" value={title} onChange={setTitle} required maxLength={255} />
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label>Type</Label>
              <Select items={types.map((t) => ({ value: t, label: t }))} value={type || null} onValueChange={(v) => v && setType(v as string)}>
                <SelectTrigger className="w-full" aria-label="Type">
                  <SelectValue placeholder="Pick a type" />
                </SelectTrigger>
                <SelectContent>
                  {types.map((t) => (
                    <SelectItem key={t} value={t}>
                      {t}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label>Status</Label>
              <Select items={STATUSES} value={status} onValueChange={(v) => v && setStatus(v as string)}>
                <SelectTrigger className="w-full" aria-label="Status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {STATUSES.map((s) => (
                    <SelectItem key={s.value} value={s.value}>
                      {s.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="tag">Tags</Label>
            {tags.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {tags.map((t) => (
                  <span key={t} className="inline-flex items-center gap-1 rounded-full bg-muted py-0.5 pr-1 pl-2.5 text-xs font-medium">
                    {t}
                    <button type="button" aria-label={`Remove ${t}`} onClick={() => setTags(tags.filter((x) => x !== t))} className="rounded-full p-0.5 hover:bg-foreground/10">
                      <XIcon className="size-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
            <Input
              id="tag"
              list="known-tags"
              value={tagText}
              placeholder="Type a tag and press Enter"
              onChange={(e) => setTagText(e.target.value)}
              onBlur={addTag}
              onKeyDown={(e) => {
                if (e.key !== "Enter") return
                e.preventDefault()
                addTag()
              }}
            />
            <datalist id="known-tags">
              {knownTags.map((t) => (
                <option key={t} value={t} />
              ))}
            </datalist>
          </div>
          <div className="grid gap-1.5">
            <Label>Collections</Label>
            <CollectionPicker collections={collections.all} value={picked} onChange={setPicked} />
            {!picked.length && <p className="text-xs text-muted-foreground">Pick at least one, or customers can only find it by searching.</p>}
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="description">Description</Label>
            <textarea
              id="description"
              rows={5}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm"
            />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Price and stock</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <Field id="price" label="Price (Tk)" value={price} onChange={setPrice} number required />
          <Field id="compare" label="Old price (Tk)" value={compare} onChange={setCompare} number hint="Crossed out on the website. Leave empty for no discount." />
          <Field
            id="cost"
            label="Cost (Tk)"
            value={cost}
            onChange={setCost}
            number
            hint={
              costNumber !== null && priceNumber > 0
                ? `You earn ${formatTaka(priceNumber - costNumber)} on each, before delivery.`
                : "What one piece costs you. New orders use it for profit."
            }
          />
          <Field id="low" label="Low stock level" value={low} onChange={setLow} number whole required hint="You're warned when this many or fewer are left." />
          {!product && <Field id="stock" label="In stock now" value={stock} onChange={setStock} number whole required hint="Leave 0 if you will add it with a purchase." />}
        </CardContent>
      </Card>

      <div className="flex justify-end">
        <Button type="submit" disabled={busy}>
          {pending && <Loader2Icon className="animate-spin" />}
          {product ? "Save" : "Add product"}
        </Button>
      </div>
    </form>
  )
}

function Field({
  id,
  label,
  value,
  onChange,
  hint,
  number,
  whole,
  ...props
}: {
  id: string
  label: string
  value: string
  onChange: (v: string) => void
  hint?: string
  number?: boolean
  whole?: boolean
  required?: boolean
  maxLength?: number
}) {
  return (
    <div className="grid content-start gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        {...(number ? { type: "number", inputMode: whole ? "numeric" : "decimal", min: 0, step: whole ? 1 : 0.01 } : {})}
        {...props}
      />
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}
