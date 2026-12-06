"use client"

import { ImageUpIcon, Loader2Icon, Trash2Icon } from "lucide-react"
import { useRef, useState, useTransition } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

import { removeBrandingAction, uploadBrandingAction } from "./actions"

const MAX_SIDE = 512

/**
 * Shrinks the picked image in the browser before upload (at most 512 px, WebP), so uploads are quick
 * and small. A profile picture is cropped to a centred square.
 */
async function prepareImage(file: File, square: boolean): Promise<File> {
  const bitmap = await createImageBitmap(file)
  const side = Math.min(bitmap.width, bitmap.height)
  const sx = square ? (bitmap.width - side) / 2 : 0
  const sy = square ? (bitmap.height - side) / 2 : 0
  const sw = square ? side : bitmap.width
  const sh = square ? side : bitmap.height
  const scale = Math.min(1, MAX_SIDE / Math.max(sw, sh))
  const canvas = document.createElement("canvas")
  canvas.width = Math.round(sw * scale)
  canvas.height = Math.round(sh * scale)
  canvas.getContext("2d")!.drawImage(bitmap, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", 0.9))
  if (!blob) throw new Error("Could not read that image.")
  return new File([blob], `image.webp`, { type: "image/webp" })
}

export function ImageUpload({
  kind,
  url,
  fallback,
  hint,
}: {
  kind: "logo" | "avatar"
  url: string | null
  /** Shown when there's no image, e.g. the first letter of the name. */
  fallback: string
  hint: string
}) {
  const input = useRef<HTMLInputElement>(null)
  const [preview, setPreview] = useState(url)
  const [pending, start] = useTransition()
  const round = kind === "avatar"

  function pick(file: File | undefined) {
    if (!file) return
    if (!file.type.startsWith("image/")) return void toast.error("Choose an image file.")
    start(async () => {
      try {
        const image = await prepareImage(file, round)
        const data = new FormData()
        data.set("file", image)
        const result = await uploadBrandingAction(kind, data)
        if (!result.ok) return void toast.error(result.message)
        setPreview(result.url)
        toast.success(result.message)
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Could not upload that image.")
      } finally {
        if (input.current) input.current.value = ""
      }
    })
  }

  function remove() {
    start(async () => {
      const result = await removeBrandingAction(kind)
      if (!result.ok) return void toast.error(result.message)
      setPreview(null)
      toast.success(result.message)
    })
  }

  return (
    <div className="flex items-center gap-4">
      <button
        type="button"
        onClick={() => input.current?.click()}
        disabled={pending}
        className={cn(
          "group relative grid size-16 shrink-0 place-items-center overflow-hidden border bg-muted text-xl font-semibold text-muted-foreground uppercase transition-colors hover:border-foreground/30",
          round ? "rounded-full" : "rounded-xl",
        )}
        aria-label={kind === "logo" ? "Change logo" : "Change profile picture"}
      >
        {preview ? (
          // eslint-disable-next-line @next/next/no-img-element -- small user image from Supabase Storage
          <img src={preview} alt="" className={cn("size-full", round ? "object-cover" : "object-contain p-1")} />
        ) : (
          fallback.slice(0, 1)
        )}
        {pending && (
          <span className="absolute inset-0 grid place-items-center bg-background/70">
            <Loader2Icon className="size-5 animate-spin text-foreground" />
          </span>
        )}
      </button>
      <div className="grid gap-1.5">
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => input.current?.click()} disabled={pending}>
            <ImageUpIcon />
            {preview ? "Change" : "Upload"}
          </Button>
          {preview && (
            <Button type="button" variant="ghost" size="sm" onClick={remove} disabled={pending}>
              <Trash2Icon />
              Remove
            </Button>
          )}
        </div>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </div>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => pick(e.target.files?.[0])}
      />
    </div>
  )
}
