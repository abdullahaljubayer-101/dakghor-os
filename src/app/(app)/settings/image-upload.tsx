"use client"

import { ImageUpIcon, Loader2Icon, Trash2Icon } from "lucide-react"
import { useRef, useState, useTransition } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { shrinkImage } from "@/lib/image"
import { cn } from "@/lib/utils"

import { removeBrandingAction, uploadBrandingAction } from "./actions"

const MAX_SIDE = 512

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
        const image = await shrinkImage(file, MAX_SIDE, round)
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
