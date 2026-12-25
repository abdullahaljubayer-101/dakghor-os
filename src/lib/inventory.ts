/** Suppliers from the finance sheets, always offered. Any other name can be typed. */
export const SUPPLIERS = ["China Source", "Wholesale", "Kyoto Merch"]

export const PRODUCT_STATUSES: Record<string, string> = {
  active: "Active",
  draft: "Draft",
  archived: "Archived",
  unlisted: "Unlisted",
  deleted: "Deleted in Shopify",
}

export const MOVE_KINDS: Record<string, string> = {
  purchase: "Purchase arrived",
  sale: "Sold",
  edit: "Order changed",
  cancel: "Order cancelled",
  return: "Parcel received",
  damaged: "Damaged",
  lost: "Lost",
  count: "Stock counted",
  shopify: "Changed in Shopify",
}

export const productName = (p: { title: string; variant_title: string | null }) =>
  p.variant_title ? `${p.title} - ${p.variant_title}` : p.title

/** A small version of a photo on Shopify's image server. */
export const thumb = (url: string, width = 120) => `${url}${url.includes("?") ? "&" : "?"}width=${width}`

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", nbsp: " " }

/** Shopify's description as plain lines, for editing. */
export const htmlToText = (html: string) =>
  html
    .replace(/<li[^>]*>/gi, "- ")
    .replace(/<br\s*\/?>|<\/(p|div|li|h[1-6]|ul|ol)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, e: string) => ENTITIES[e])
    .replace(/\n{2,}/g, "\n")
    .trim()

/** The other way round: one paragraph a line, with the "Size:" part in bold like the products you have. */
export const textToHtml = (text: string) =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => line.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"))
    .map((line) => `<p>${line.replace(/^([^:]{1,30}:)(?=\s|$)/, "<strong>$1</strong>")}</p>`)
    .join("")
