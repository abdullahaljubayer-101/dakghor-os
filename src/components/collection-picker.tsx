"use client"

import { XIcon } from "lucide-react"
import { useState } from "react"

import { Input } from "@/components/ui/input"

/** Search and pick collections; the picked ones show on top. */
export function CollectionPicker({
  collections,
  value,
  onChange,
}: {
  collections: { id: number; title: string }[]
  value: number[]
  onChange: (value: number[]) => void
}) {
  const [search, setSearch] = useState("")
  const words = search.toLowerCase().split(/\s+/).filter(Boolean)
  const found = words.length ? collections.filter((c) => !value.includes(c.id) && words.every((w) => c.title.toLowerCase().includes(w))).slice(0, 8) : []
  const add = (id: number) => {
    onChange([...value, id])
    setSearch("")
  }
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-1.5">
      {value.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {value.map((id) => {
            const title = collections.find((c) => c.id === id)?.title ?? "Unknown collection"
            return (
              <span key={id} className="inline-flex items-center gap-1 rounded-full bg-muted py-0.5 pr-1 pl-2.5 text-xs font-medium">
                {title}
                <button type="button" aria-label={`Remove ${title}`} onClick={() => onChange(value.filter((x) => x !== id))} className="rounded-full p-0.5 hover:bg-foreground/10">
                  <XIcon className="size-3" />
                </button>
              </span>
            )
          })}
        </div>
      )}
      <Input
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return
          e.preventDefault()
          if (found.length) add(found[0].id)
        }}
        placeholder="Search a collection to add"
        aria-label="Search a collection to add"
      />
      {words.length > 0 && (
        <ul className="divide-y overflow-hidden rounded-lg border">
          {found.map((c) => (
            <li key={c.id}>
              <button type="button" onClick={() => add(c.id)} className="w-full px-3 py-2 text-left text-sm hover:bg-muted">
                {c.title}
              </button>
            </li>
          ))}
          {!found.length && <li className="px-3 py-2 text-sm text-muted-foreground">No collection found.</li>}
        </ul>
      )}
    </div>
  )
}
