"use client"

import { Loader2Icon, SearchIcon } from "lucide-react"
import { useEffect, useEffectEvent, useRef, useState } from "react"

import { Input } from "@/components/ui/input"

/** How long typing must stop before the search runs, so the server isn't asked on every key. */
const SEARCH_DEBOUNCE_MS = 400

/** A search box that searches by itself once you stop typing. Enter searches right away. */
export function SearchBox({
  value,
  onSearch,
  loading,
  label,
  placeholder,
  className,
}: {
  /** The search the page shows now. */
  value: string
  onSearch: (term: string) => void
  /** The page is loading a search or filter. */
  loading: boolean
  label: string
  placeholder: string
  className?: string
}) {
  const [text, setText] = useState(value)
  const searched = useRef(value)

  const search = useEffectEvent((term: string) => {
    if (term === searched.current) return
    searched.current = term
    onSearch(term)
  })
  useEffect(() => {
    const timer = setTimeout(() => search(text.trim()), SEARCH_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [text])
  useEffect(() => {
    // Follow the page when the search changes some other way (back button, a link). While a search is loading, the
    // page still shows the one before it.
    if (loading || value === searched.current) return
    searched.current = value
    setText(value)
  }, [value, loading])

  const Icon = loading ? Loader2Icon : SearchIcon
  return (
    <form
      role="search"
      className={className}
      onSubmit={(e) => {
        e.preventDefault()
        const term = text.trim()
        if (term === searched.current) return
        searched.current = term
        onSearch(term)
      }}
    >
      <div className="relative">
        <Icon
          className={`pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground ${loading ? "animate-spin" : ""}`}
        />
        <Input
          type="search"
          enterKeyHint="search"
          autoComplete="off"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={placeholder}
          aria-label={label}
          className="h-9 pl-8"
        />
      </div>
    </form>
  )
}
