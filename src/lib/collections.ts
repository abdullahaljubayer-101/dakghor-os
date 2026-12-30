/** How the website orders a collection's products, in Shopify's words and ours. */
export const COLLECTION_SORTS = [
  { value: "MANUAL", label: "Your own order" },
  { value: "BEST_SELLING", label: "Best selling first" },
  { value: "CREATED_DESC", label: "Newest first" },
  { value: "CREATED", label: "Oldest first" },
  { value: "PRICE_ASC", label: "Cheapest first" },
  { value: "PRICE_DESC", label: "Most expensive first" },
  { value: "ALPHA_ASC", label: "Name, A to Z" },
  { value: "ALPHA_DESC", label: "Name, Z to A" },
  { value: "MOST_RELEVANT", label: "Most relevant first" },
] as const

export type CollectionSort = (typeof COLLECTION_SORTS)[number]["value"]

export interface CollectionSummary {
  id: number
  title: string
  handle: string
  image: string | null
  products: number
  /** Shown on the website. */
  online: boolean
  /** Shopify fills it by rules, so products can't be picked by hand. */
  smart: boolean
}

export interface CollectionDetail extends CollectionSummary {
  description: string
  sort: CollectionSort
  /** Shopify product IDs, in the order the website shows them. */
  productIds: number[]
}
