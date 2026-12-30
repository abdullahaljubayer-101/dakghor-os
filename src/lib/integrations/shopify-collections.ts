import "server-only"

import type { CollectionDetail, CollectionSort, CollectionSummary } from "@/lib/collections"
import type { ShopifyCredentials } from "@/lib/dal"

import { graphql, ShopifyError, userErrors } from "./shopify"

// Shopify's collections. They are always read from Shopify, so there is no second copy that could be out of date.

export const collectionGid = (id: number) => `gid://shopify/Collection/${id}`
const productGid = (id: number) => `gid://shopify/Product/${id}`

const SOURCES = /* GraphQL */ `
  sources { __typename ... on CollectionConditionsSource { id inclusion { conditions { __typename } } } }
`
const SUMMARY = /* GraphQL */ `
  legacyResourceId title handle sortOrder
  image { url }
  products(first: 1) { nodes { featuredMedia { preview { image { url } } } } }
  productsCount { count }
  resourcePublications(first: 20) { nodes { isPublished publication { channels(first: 5) { nodes { handle } } } } }
  ${SOURCES}
`

interface SourceNode {
  __typename: string
  id?: string
  inclusion?: { conditions: unknown[] } | null
}
interface CollectionNode {
  legacyResourceId: string
  title: string
  handle: string
  sortOrder: CollectionSort
  image: { url: string } | null
  products: { nodes: { featuredMedia: { preview: { image: { url: string } | null } | null } | null }[] }
  productsCount: { count: number } | null
  resourcePublications: { nodes: { isPublished: boolean; publication: { channels: { nodes: { handle: string }[] } } }[] }
  sources: SourceNode[]
}

const isSmart = (sources: SourceNode[]) =>
  sources.some((s) => s.__typename !== "CollectionConditionsSource" || (s.inclusion?.conditions.length ?? 0) > 0)

const summary = (c: CollectionNode): CollectionSummary => ({
  id: Number(c.legacyResourceId),
  title: c.title,
  handle: c.handle,
  image: c.image?.url ?? c.products.nodes[0]?.featuredMedia?.preview?.image?.url ?? null,
  products: c.productsCount?.count ?? 0,
  online: c.resourcePublications.nodes.some((p) => p.isPublished && p.publication.channels.nodes.some((n) => n.handle === "online_store")),
  smart: isSmart(c.sources),
})

export async function fetchCollections(creds: ShopifyCredentials, token: string): Promise<CollectionSummary[]> {
  const all: CollectionSummary[] = []
  for (let after: string | null = null; ; ) {
    const data: { collections: { nodes: CollectionNode[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } } } = await graphql(
      creds,
      token,
      `query Collections($after: String) {
        collections(first: 50, after: $after, sortKey: TITLE) { pageInfo { hasNextPage endCursor } nodes { ${SUMMARY} } }
      }`,
      { after },
    )
    all.push(...data.collections.nodes.map(summary))
    if (!data.collections.pageInfo.hasNextPage) return all
    after = data.collections.pageInfo.endCursor
  }
}

/** Only the names, for picking a product's collections. `mine`: the ones the product is in now. */
export async function fetchCollectionNames(
  creds: ShopifyCredentials,
  token: string,
  productId: number | null,
): Promise<{ all: { id: number; title: string; smart: boolean }[]; mine: number[] }> {
  const all: { id: number; title: string; smart: boolean }[] = []
  let mine: number[] = []
  for (let after: string | null = null; ; ) {
    const data: {
      collections: { nodes: { legacyResourceId: string; title: string; sources: SourceNode[] }[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } }
      product?: { collections: { nodes: { legacyResourceId: string }[] } } | null
    } = await graphql(
      creds,
      token,
      `query Names($after: String${productId ? ", $id: ID!" : ""}) {
        collections(first: 100, after: $after, sortKey: TITLE) { pageInfo { hasNextPage endCursor } nodes { legacyResourceId title ${SOURCES} } }
        ${productId ? "product(id: $id) { collections(first: 100) { nodes { legacyResourceId } } }" : ""}
      }`,
      { after, ...(productId ? { id: productGid(productId) } : {}) },
    )
    all.push(...data.collections.nodes.map((c) => ({ id: Number(c.legacyResourceId), title: c.title, smart: isSmart(c.sources) })))
    mine = data.product?.collections.nodes.map((c) => Number(c.legacyResourceId)) ?? mine
    if (!data.collections.pageInfo.hasNextPage) return { all, mine }
    after = data.collections.pageInfo.endCursor
  }
}

/** One collection with all its products. Null when it was deleted in Shopify. */
export async function fetchCollection(creds: ShopifyCredentials, token: string, id: number): Promise<CollectionDetail | null> {
  const productIds: number[] = []
  for (let after: string | null = null; ; ) {
    const data: {
      collection:
        | (CollectionNode & {
            descriptionHtml: string
            all: { nodes: { legacyResourceId: string }[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } }
          })
        | null
    } = await graphql(
      creds,
      token,
      `query Collection($id: ID!, $after: String) {
        collection(id: $id) {
          ${SUMMARY} descriptionHtml
          all: products(first: 250, after: $after) { pageInfo { hasNextPage endCursor } nodes { legacyResourceId } }
        }
      }`,
      { id: collectionGid(id), after },
    )
    const c = data.collection
    if (!c) return null
    productIds.push(...c.all.nodes.map((p) => Number(p.legacyResourceId)))
    if (!c.all.pageInfo.hasNextPage) return { ...summary(c), description: c.descriptionHtml, sort: c.sortOrder, productIds }
    after = c.all.pageInfo.endCursor
  }
}

/** Adds an empty collection and shows it on every sales channel, like the ones you have. */
export async function createCollection(creds: ShopifyCredentials, token: string, c: { title: string; descriptionHtml: string }): Promise<number> {
  const data = await graphql<{
    collectionCreate: { collection: { id: string; legacyResourceId: string } | null; userErrors: { message: string }[] }
  }>(
    creds,
    token,
    `mutation AddCollection($collection: CollectionCreateInput!) {
      collectionCreate(collection: $collection) { collection { id legacyResourceId } userErrors { message } }
    }`,
    { collection: { ...c, sortOrder: "MANUAL" } },
  )
  userErrors(data.collectionCreate.userErrors)
  const made = data.collectionCreate.collection
  if (!made) throw new ShopifyError("Shopify did not add the collection.")
  const shop = await graphql<{ publications: { nodes: { id: string }[] } }>(creds, token, `{ publications(first: 20) { nodes { id } } }`, {})
  await setPublished(creds, token, made.id, shop.publications.nodes.map((p) => p.id), true)
  return Number(made.legacyResourceId)
}

async function setPublished(creds: ShopifyCredentials, token: string, id: string, publications: string[], on: boolean) {
  const data = await graphql<{ done: { userErrors: { message: string }[] } }>(
    creds,
    token,
    `mutation Publish($id: ID!, $input: [PublicationInput!]!) {
      done: ${on ? "publishablePublish" : "publishableUnpublish"}(id: $id, input: $input) { userErrors { message } }
    }`,
    { id, input: publications.map((publicationId) => ({ publicationId })) },
  )
  userErrors(data.done.userErrors)
}

/** Shows a collection on the website or hides it there. */
export async function setCollectionOnline(creds: ShopifyCredentials, token: string, id: number, on: boolean) {
  const data = await graphql<{ publications: { nodes: { id: string; channels: { nodes: { handle: string }[] } }[] } }>(
    creds,
    token,
    `{ publications(first: 20) { nodes { id channels(first: 5) { nodes { handle } } } } }`,
    {},
  )
  const store = data.publications.nodes.find((p) => p.channels.nodes.some((c) => c.handle === "online_store"))
  if (!store) throw new ShopifyError("Shopify has no Online Store channel.")
  await setPublished(creds, token, collectionGid(id), [store.id], on)
}

export interface CollectionChange {
  title?: string
  descriptionHtml?: string
  sortOrder?: CollectionSort
}

async function update(creds: ShopifyCredentials, token: string, collection: Record<string, unknown>) {
  const data = await graphql<{ collectionUpdate: { job: { id: string } | null; userErrors: { message: string }[] } }>(
    creds,
    token,
    `mutation ChangeCollection($collection: CollectionUpdateInput!) {
      collectionUpdate(collection: $collection) { job { id } userErrors { message } }
    }`,
    { collection },
  )
  userErrors(data.collectionUpdate.userErrors)
  await finished(creds, token, data.collectionUpdate.job)
}

/** Shopify changes a collection's products in the background; wait, so the page shows the result. */
async function finished(creds: ShopifyCredentials, token: string, job: { id: string } | null) {
  for (let i = 0; job && i < 15; i++) {
    const data = await graphql<{ job: { done: boolean } | null }>(creds, token, `query Job($id: ID!) { job(id: $id) { done } }`, { id: job.id })
    if (!data.job || data.job.done) return
    await new Promise((r) => setTimeout(r, 700))
  }
}

export const updateCollection = (creds: ShopifyCredentials, token: string, id: number, change: CollectionChange) =>
  update(creds, token, { id: collectionGid(id), ...change })

export async function changeCollectionProducts(
  creds: ShopifyCredentials,
  token: string,
  id: number,
  { add = [], remove = [] }: { add?: number[]; remove?: number[] },
) {
  const data = await graphql<{ collection: { sources: SourceNode[] } | null }>(
    creds,
    token,
    `query Sources($id: ID!) { collection(id: $id) { ${SOURCES} } }`,
    { id: collectionGid(id) },
  )
  if (!data.collection) throw new ShopifyError("This collection no longer exists.")
  if (isSmart(data.collection.sources)) throw new ShopifyError("Shopify fills this collection by its rules.")
  const picked = (ids: number[]) => ids.map((p) => ({ productId: productGid(p) }))
  const source = data.collection.sources[0]
  await update(creds, token, {
    id: collectionGid(id),
    ...(source
      ? {
          sourcesToUpdate: [
            {
              condition: {
                id: source.id,
                inclusion: {
                  ...(add.length ? { selectionsToAdd: picked(add) } : {}),
                  ...(remove.length ? { selectionsToRemove: picked(remove) } : {}),
                },
              },
            },
          ],
        }
      : { sourcesToCreate: [{ source: { title: "Products", inclusion: { selections: picked(add) } } }] }),
  })
}

/** Moves one product to a place in the list, counted from 0. */
export async function moveInCollection(creds: ShopifyCredentials, token: string, id: number, productId: number, position: number) {
  const data = await graphql<{ collectionReorderProducts: { job: { id: string } | null; userErrors: { message: string }[] } }>(
    creds,
    token,
    `mutation Move($id: ID!, $moves: [MoveInput!]!) {
      collectionReorderProducts(id: $id, moves: $moves) { job { id } userErrors { message } }
    }`,
    { id: collectionGid(id), moves: [{ id: productGid(productId), newPosition: String(position) }] },
  )
  userErrors(data.collectionReorderProducts.userErrors)
  await finished(creds, token, data.collectionReorderProducts.job)
}

export async function deleteCollection(creds: ShopifyCredentials, token: string, id: number) {
  const data = await graphql<{ collectionDelete: { userErrors: { message: string }[] } }>(
    creds,
    token,
    `mutation DeleteCollection($input: CollectionDeleteInput!) { collectionDelete(input: $input) { userErrors { message } } }`,
    { input: { id: collectionGid(id) } },
  )
  userErrors(data.collectionDelete.userErrors)
}
