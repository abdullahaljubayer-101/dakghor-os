"use server"

import { refresh } from "next/cache"
import { z } from "zod"

import type { ActionResult } from "@/app/(app)/orders/actions"
import { COLLECTION_SORTS, type CollectionSort } from "@/lib/collections"
import { getShopifyCredentials, requireBusiness } from "@/lib/dal"
import { getAccessToken, ShopifyError } from "@/lib/integrations/shopify"
import {
  changeCollectionProducts,
  createCollection,
  deleteCollection,
  fetchCollections,
  moveInCollection,
  setCollectionOnline,
  updateCollection,
} from "@/lib/integrations/shopify-collections"
import { textToHtml } from "@/lib/inventory"

export type CollectionResult = ActionResult & { id?: number }
const fail = (message: string): CollectionResult => ({ ok: false, message })
const id = z.number().int().positive()
const title = z.string().trim().min(1, "Enter the collection's name.").max(255, "The name is too long.")
const description = z.string().max(20_000, "The description is too long.")

/** Runs a change in Shopify and shows the page again as it is there now. */
async function change(
  run: (creds: NonNullable<Awaited<ReturnType<typeof getShopifyCredentials>>>, token: string) => Promise<CollectionResult>,
): Promise<CollectionResult> {
  const creds = await getShopifyCredentials(await requireBusiness())
  if (!creds) return fail("Connect Shopify in Settings first.")
  try {
    return await run(creds, await getAccessToken(creds))
  } catch (e) {
    if (!(e instanceof ShopifyError)) console.error("[collections]", e)
    return fail(e instanceof ShopifyError ? `Shopify: ${e.message}` : "Something went wrong. Please try again.")
  } finally {
    refresh()
  }
}

export async function addCollectionAction(input: { title: string; description: string }) {
  const parsed = z.object({ title, description }).safeParse(input)
  if (!parsed.success) return fail(parsed.error.issues[0].message)
  return change(async (creds, token) => {
    const c = parsed.data
    if ((await fetchCollections(creds, token)).some((x) => x.title.toLowerCase() === c.title.toLowerCase())) {
      return fail("You already have a collection with this name.")
    }
    const made = await createCollection(creds, token, { title: c.title, descriptionHtml: textToHtml(c.description) })
    return { ok: true, message: `Added ${c.title} in Shopify. Now add its products.`, id: made }
  })
}

const detailsSchema = z.object({
  id,
  title,
  /** null: not changed, so Shopify's own formatting stays. */
  description: description.nullable(),
  sort: z.enum(COLLECTION_SORTS.map((s) => s.value) as [CollectionSort, ...CollectionSort[]]),
  online: z.boolean(),
  wasOnline: z.boolean(),
})

export async function saveCollectionAction(input: z.input<typeof detailsSchema>) {
  const parsed = detailsSchema.safeParse(input)
  if (!parsed.success) return fail(parsed.error.issues[0].message)
  const c = parsed.data
  return change(async (creds, token) => {
    await updateCollection(creds, token, c.id, {
      title: c.title,
      sortOrder: c.sort,
      ...(c.description === null ? {} : { descriptionHtml: textToHtml(c.description) }),
    })
    if (c.online !== c.wasOnline) await setCollectionOnline(creds, token, c.id, c.online)
    return { ok: true, message: "Saved in Shopify." }
  })
}

const productsSchema = z.object({ id, products: z.array(id).min(1).max(200) })

export async function addToCollectionAction(collectionId: number, products: number[]) {
  const parsed = productsSchema.safeParse({ id: collectionId, products })
  if (!parsed.success) return fail("Pick 1 to 200 products.")
  return change(async (creds, token) => {
    await changeCollectionProducts(creds, token, parsed.data.id, { add: parsed.data.products })
    return { ok: true, message: `${products.length} product${products.length === 1 ? "" : "s"} added.` }
  })
}

export async function removeFromCollectionAction(collectionId: number, products: number[]) {
  const parsed = productsSchema.safeParse({ id: collectionId, products })
  if (!parsed.success) return fail("Pick 1 to 200 products.")
  return change(async (creds, token) => {
    await changeCollectionProducts(creds, token, parsed.data.id, { remove: parsed.data.products })
    return { ok: true, message: "Taken out of the collection. The product itself stays." }
  })
}

export async function moveProductAction(collectionId: number, product: number, position: number) {
  const parsed = z.object({ id, product: id, position: z.number().int().min(0) }).safeParse({ id: collectionId, product, position })
  if (!parsed.success) return fail("Reload the page and try again.")
  return change(async (creds, token) => {
    await moveInCollection(creds, token, parsed.data.id, parsed.data.product, parsed.data.position)
    return { ok: true, message: "Moved." }
  })
}

export async function deleteCollectionAction(collectionId: number) {
  const parsed = id.safeParse(collectionId)
  if (!parsed.success) return fail("Collection not found.")
  return change(async (creds, token) => {
    await deleteCollection(creds, token, parsed.data)
    return { ok: true, message: "The collection was deleted in Shopify. Its products stay." }
  })
}
