import "server-only"

import type { ShopifyCredentials } from "@/lib/dal"

import { graphql, ShopifyError, userErrors } from "./shopify"
import { collectionGid } from "./shopify-collections"

const productGid = (id: number) => `gid://shopify/Product/${id}`
const variantGid = (id: number) => `gid://shopify/ProductVariant/${id}`
const itemGid = (id: number) => `gid://shopify/InventoryItem/${id}`

/** Every product of the shop is sold under this name. */
const VENDOR = "Lumpy Bumpy"

/** One product as DakghorOS saves it. The names match what sync_products() in the database reads. */
export interface ProductSnapshot {
  shopify_product_id: number
  shopify_variant_id: number
  inventory_item_id: number
  title: string
  variant_title: string | null
  product_type: string
  status: string
  price: number
  compare_at_price: number | null
  cost: number | null
  available: number
  committed: number
  image_url: string | null
  handle: string
  tags: string[]
  description: string
  shopify_created_at: string
}

export interface StockLevel {
  inventory_item_id: number
  available: number
  committed: number
}

const LEVELS = /* GraphQL */ `
  inventoryLevels(first: 1) {
    nodes { location { id } quantities(names: ["available", "committed"]) { name quantity } }
  }
`

const VARIANT = /* GraphQL */ `
  legacyResourceId
  title
  price
  compareAtPrice
  inventoryItem { legacyResourceId unitCost { amount } ${LEVELS} }
`

const PRODUCT = /* GraphQL */ `
  legacyResourceId
  title
  handle
  productType
  status
  tags
  descriptionHtml
  createdAt
  featuredMedia { preview { image { url } } }
`

interface LevelNode {
  inventoryLevels: { nodes: { location: { id: string }; quantities: { name: string; quantity: number }[] }[] }
}
interface VariantNode {
  legacyResourceId: string
  title: string
  price: string
  compareAtPrice: string | null
  inventoryItem: LevelNode & { legacyResourceId: string; unitCost: { amount: string } | null }
}
interface ProductNode {
  legacyResourceId: string
  title: string
  handle: string
  productType: string
  status: string
  tags: string[]
  descriptionHtml: string
  createdAt: string
  featuredMedia: { preview: { image: { url: string } | null } | null } | null
}

const quantity = (item: LevelNode, name: string) =>
  item.inventoryLevels.nodes[0]?.quantities.find((q) => q.name === name)?.quantity ?? 0

function snapshot(product: ProductNode, variant: VariantNode): ProductSnapshot {
  return {
    shopify_product_id: Number(product.legacyResourceId),
    shopify_variant_id: Number(variant.legacyResourceId),
    inventory_item_id: Number(variant.inventoryItem.legacyResourceId),
    title: product.title,
    variant_title: variant.title === "Default Title" ? null : variant.title,
    product_type: product.productType,
    status: product.status.toLowerCase(),
    price: Number(variant.price),
    compare_at_price: variant.compareAtPrice === null ? null : Number(variant.compareAtPrice),
    cost: variant.inventoryItem.unitCost ? Number(variant.inventoryItem.unitCost.amount) : null,
    available: quantity(variant.inventoryItem, "available"),
    committed: quantity(variant.inventoryItem, "committed"),
    image_url: product.featuredMedia?.preview?.image?.url ?? null,
    handle: product.handle,
    tags: product.tags,
    description: product.descriptionHtml,
    shopify_created_at: product.createdAt,
  }
}

/** Every product in the shop, archived ones too. */
export async function fetchAllProducts(creds: ShopifyCredentials, token: string): Promise<ProductSnapshot[]> {
  const all: ProductSnapshot[] = []
  let after: string | null = null
  do {
    const data: {
      productVariants: {
        pageInfo: { hasNextPage: boolean; endCursor: string | null }
        nodes: (VariantNode & { product: ProductNode })[]
      }
    } = await graphql(
      creds,
      token,
      `query Products($after: String) {
        productVariants(first: 75, after: $after) {
          pageInfo { hasNextPage endCursor }
          nodes { ${VARIANT} product { ${PRODUCT} } }
        }
      }`,
      { after },
    )
    all.push(...data.productVariants.nodes.map((v) => snapshot(v.product, v)))
    after = data.productVariants.pageInfo.hasNextPage ? data.productVariants.pageInfo.endCursor : null
  } while (after)
  return all
}

/** One product as it is in Shopify now. Empty when it was deleted there. */
export async function fetchProduct(creds: ShopifyCredentials, token: string, productId: number): Promise<ProductSnapshot[]> {
  const data = await graphql<{ product: (ProductNode & { variants: { nodes: VariantNode[] } }) | null }>(
    creds,
    token,
    `query Product($id: ID!) { product(id: $id) { ${PRODUCT} variants(first: 50) { nodes { ${VARIANT} } } } }`,
    { id: productGid(productId) },
  )
  return data.product ? data.product.variants.nodes.map((v) => snapshot(data.product!, v)) : []
}

export async function fetchLevels(
  creds: ShopifyCredentials,
  token: string,
  inventoryItemIds: number[],
): Promise<(StockLevel & { location: string | null })[]> {
  const out: (StockLevel & { location: string | null })[] = []
  for (let i = 0; i < inventoryItemIds.length; i += 100) {
    const data = await graphql<{ nodes: ((LevelNode & { legacyResourceId: string }) | null)[] }>(
      creds,
      token,
      `query Levels($ids: [ID!]!) { nodes(ids: $ids) { ... on InventoryItem { legacyResourceId ${LEVELS} } } }`,
      { ids: inventoryItemIds.slice(i, i + 100).map(itemGid) },
    )
    for (const item of data.nodes) {
      if (!item) continue
      out.push({
        inventory_item_id: Number(item.legacyResourceId),
        available: quantity(item, "available"),
        committed: quantity(item, "committed"),
        location: item.inventoryLevels.nodes[0]?.location.id ?? null,
      })
    }
  }
  return out
}

export type StockReason = "received" | "restock" | "damaged" | "shrinkage" | "correction"

/**
 * Adds or takes away stock in Shopify, all of it or none. The same `key` never counts twice, so a lost answer is
 * safe to ask for again.
 */
export async function adjustStock(
  creds: ShopifyCredentials,
  token: string,
  changes: { inventoryItemId: number; delta: number }[],
  reason: StockReason,
  key: string,
): Promise<void> {
  if (!changes.length) return
  for (let attempt = 0; ; attempt++) {
    const levels = new Map((await fetchLevels(creds, token, changes.map((c) => c.inventoryItemId))).map((l) => [l.inventory_item_id, l]))
    const input = {
      name: "available",
      reason,
      referenceDocumentUri: `dakghoros://stock/${key}`,
      changes: changes.map((c) => {
        const level = levels.get(c.inventoryItemId)
        if (!level?.location) throw new ShopifyError("one of these products is no longer in Shopify's stock list.")
        return {
          inventoryItemId: itemGid(c.inventoryItemId),
          locationId: level.location,
          delta: c.delta,
          changeFromQuantity: level.available,
        }
      }),
    }
    const run = () =>
      graphql<{ inventoryAdjustQuantities: { userErrors: { message: string; code: string | null }[] } }>(
        creds,
        token,
        /* GraphQL */ `
          mutation Adjust($input: InventoryAdjustQuantitiesInput!, $key: String!) {
            inventoryAdjustQuantities(input: $input) @idempotent(key: $key) {
              userErrors { message code }
            }
          }
        `,
        { input, key: `${key}-${attempt}` },
      )
    // No answer at all (not a refusal): ask once more with the same key.
    const data = await run().catch((e) => {
      if (e instanceof ShopifyError) throw e
      return run()
    })
    const errors = data.inventoryAdjustQuantities.userErrors
    // An order came in between reading and changing: read again.
    if (errors.some((e) => e.code === "CHANGE_FROM_QUANTITY_STALE") && attempt < 4) continue
    userErrors(errors)
    return
  }
}

export interface VariantChange {
  price?: number
  compareAtPrice?: number | null
  cost?: number | null
}

export async function updateVariant(
  creds: ShopifyCredentials,
  token: string,
  productId: number,
  variantId: number,
  change: VariantChange,
): Promise<void> {
  const data = await graphql<{ productVariantsBulkUpdate: { userErrors: { message: string }[] } }>(
    creds,
    token,
    /* GraphQL */ `
      mutation Variant($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
        productVariantsBulkUpdate(productId: $productId, variants: $variants) {
          userErrors { message }
        }
      }
    `,
    {
      productId: productGid(productId),
      variants: [
        {
          id: variantGid(variantId),
          ...(change.price === undefined ? {} : { price: change.price.toFixed(2) }),
          ...(change.compareAtPrice === undefined ? {} : { compareAtPrice: change.compareAtPrice?.toFixed(2) ?? null }),
          ...(change.cost === undefined ? {} : { inventoryItem: { cost: change.cost?.toFixed(2) ?? null } }),
        },
      ],
    },
  )
  userErrors(data.productVariantsBulkUpdate.userErrors)
}

export interface ProductChange {
  title?: string
  productType?: string
  tags?: string[]
  descriptionHtml?: string
  status?: "ACTIVE" | "DRAFT" | "ARCHIVED"
  collectionsToJoin?: string[]
  collectionsToLeave?: string[]
}

/** Changes a product and adds new photos. Returns the IDs of all its photos, in Shopify's order. */
export async function updateProduct(
  creds: ShopifyCredentials,
  token: string,
  productId: number,
  change: ProductChange,
  newPhotos: string[] = [],
): Promise<string[]> {
  const data = await graphql<{
    productUpdate: { product: { media: { nodes: { id: string }[] } } | null; userErrors: { message: string }[] }
  }>(
    creds,
    token,
    /* GraphQL */ `
      mutation UpdateProduct($product: ProductUpdateInput!, $media: [CreateMediaInput!]) {
        productUpdate(product: $product, media: $media) {
          product { media(first: 50) { nodes { id } } }
          userErrors { message }
        }
      }
    `,
    {
      product: { id: productGid(productId), ...change },
      media: newPhotos.map((originalSource) => ({ originalSource, mediaContentType: "IMAGE", alt: change.title })),
    },
  )
  userErrors(data.productUpdate.userErrors)
  return data.productUpdate.product?.media.nodes.map((m) => m.id) ?? []
}

export interface NewProduct {
  title: string
  productType: string
  tags: string[]
  /** Shopify collection IDs. */
  collections: number[]
  descriptionHtml: string
  active: boolean
  price: number
  compareAtPrice: number | null
  cost: number | null
  stock: number
  photos: string[]
}

/** Adds a product set up like the others: tracked stock, no overselling, and shown on every sales channel. */
export async function createProduct(creds: ShopifyCredentials, token: string, p: NewProduct): Promise<number> {
  const shop = await graphql<{
    location: { id: string } | null
    publications: { nodes: { id: string }[] }
    products: { nodes: { category: { id: string } | null }[] }
  }>(
    creds,
    token,
    /* GraphQL */ `
      query Setup($sameType: String) {
        location { id }
        publications(first: 20) { nodes { id } }
        products(first: 1, query: $sameType) { nodes { category { id } } }
      }
    `,
    { sameType: `product_type:'${p.productType.replace(/['\\]/g, "")}'` },
  )
  if (!shop.location) throw new ShopifyError("Shopify has no stock location.")
  const category = shop.products.nodes[0]?.category?.id

  const data = await graphql<{
    productSet: { product: { legacyResourceId: string; id: string } | null; userErrors: { message: string }[] }
  }>(
    creds,
    token,
    /* GraphQL */ `
      mutation AddProduct($input: ProductSetInput!) {
        productSet(input: $input, synchronous: true) {
          product { id legacyResourceId }
          userErrors { message }
        }
      }
    `,
    {
      input: {
        title: p.title,
        productType: p.productType,
        tags: p.tags,
        ...(p.collections.length ? { collections: p.collections.map(collectionGid) } : {}),
        descriptionHtml: p.descriptionHtml,
        vendor: VENDOR,
        status: p.active ? "ACTIVE" : "DRAFT",
        ...(category ? { category } : {}),
        files: p.photos.map((originalSource) => ({ originalSource, contentType: "IMAGE", alt: p.title })),
        productOptions: [{ name: "Title", values: [{ name: "Default Title" }] }],
        variants: [
          {
            optionValues: [{ optionName: "Title", name: "Default Title" }],
            price: p.price.toFixed(2),
            compareAtPrice: p.compareAtPrice?.toFixed(2) ?? null,
            inventoryPolicy: "DENY",
            taxable: false,
            inventoryItem: { tracked: true, requiresShipping: true, ...(p.cost === null ? {} : { cost: p.cost.toFixed(2) }) },
            inventoryQuantities: [{ locationId: shop.location.id, name: "available", quantity: p.stock }],
          },
        ],
      },
    },
  )
  userErrors(data.productSet.userErrors)
  const product = data.productSet.product
  if (!product) throw new ShopifyError("Shopify did not add the product.")

  const published = await graphql<{ publishablePublish: { userErrors: { message: string }[] } }>(
    creds,
    token,
    /* GraphQL */ `
      mutation Publish($id: ID!, $input: [PublicationInput!]!) {
        publishablePublish(id: $id, input: $input) { userErrors { message } }
      }
    `,
    { id: product.id, input: shop.publications.nodes.map((n) => ({ publicationId: n.id })) },
  ).catch((e) => (console.error("[publish product]", e), null))
  if (published?.publishablePublish.userErrors.length) console.error("[publish product]", published.publishablePublish.userErrors)
  return Number(product.legacyResourceId)
}

export interface ProductPhoto {
  id: string
  url: string
}

export async function fetchPhotos(creds: ShopifyCredentials, token: string, productId: number): Promise<ProductPhoto[]> {
  const data = await graphql<{
    product: { media: { nodes: { id: string; preview: { image: { url: string } | null } | null }[] } } | null
  }>(
    creds,
    token,
    `query Photos($id: ID!) { product(id: $id) { media(first: 50) { nodes { id preview { image { url } } } } } }`,
    { id: productGid(productId) },
  )
  return (data.product?.media.nodes ?? []).flatMap((m) => (m.preview?.image ? [{ id: m.id, url: m.preview.image.url }] : []))
}

/** Takes photos off a product. The files stay in Shopify under Content > Files. */
export async function removePhotos(creds: ShopifyCredentials, token: string, productId: number, photoIds: string[]) {
  const data = await graphql<{ fileUpdate: { userErrors: { message: string }[] } }>(
    creds,
    token,
    `mutation RemovePhotos($files: [FileUpdateInput!]!) { fileUpdate(files: $files) { userErrors { message } } }`,
    { files: photoIds.map((id) => ({ id, referencesToRemove: [productGid(productId)] })) },
  )
  userErrors(data.fileUpdate.userErrors)
}

export async function orderPhotos(creds: ShopifyCredentials, token: string, productId: number, photoIds: string[]) {
  const data = await graphql<{ productReorderMedia: { mediaUserErrors: { message: string }[] } }>(
    creds,
    token,
    `mutation OrderPhotos($id: ID!, $moves: [MoveInput!]!) { productReorderMedia(id: $id, moves: $moves) { mediaUserErrors { message } } }`,
    { id: productGid(productId), moves: photoIds.map((id, i) => ({ id, newPosition: String(i) })) },
  )
  userErrors(data.productReorderMedia.mediaUserErrors)
}

/** Where Shopify keeps a photo until it's added to a product. */
export const STAGED_PHOTO = /^https:\/\/shopify-staged-uploads\.storage\.googleapis\.com\//

/** Hands a photo to Shopify and returns the address to add it to a product with. */
export async function uploadPhoto(creds: ShopifyCredentials, token: string, file: File): Promise<string> {
  const data = await graphql<{
    stagedUploadsCreate: {
      stagedTargets: { url: string; resourceUrl: string; parameters: { name: string; value: string }[] }[] | null
      userErrors: { message: string }[]
    }
  }>(
    creds,
    token,
    /* GraphQL */ `
      mutation Upload($input: [StagedUploadInput!]!) {
        stagedUploadsCreate(input: $input) {
          stagedTargets { url resourceUrl parameters { name value } }
          userErrors { message }
        }
      }
    `,
    { input: [{ filename: file.name, mimeType: file.type, resource: "IMAGE", httpMethod: "POST", fileSize: String(file.size) }] },
  )
  userErrors(data.stagedUploadsCreate.userErrors)
  const target = data.stagedUploadsCreate.stagedTargets?.[0]
  if (!target) throw new ShopifyError("Shopify did not accept the photo.")
  const form = new FormData()
  for (const p of target.parameters) form.append(p.name, p.value)
  form.append("file", file)
  const res = await fetch(target.url, { method: "POST", body: form })
  if (!res.ok) throw new ShopifyError(`Shopify did not accept the photo (${res.status}).`)
  return target.resourceUrl
}

/** Which product each line of these orders is, by the line's name. */
export async function fetchOrderVariants(
  creds: ShopifyCredentials,
  token: string,
  orderIds: number[],
): Promise<Map<number, Map<string, number>>> {
  const data = await graphql<{
    nodes: ({ legacyResourceId: string; lineItems: { nodes: { name: string; variant: { legacyResourceId: string } | null }[] } } | null)[]
  }>(
    creds,
    token,
    `query OrderVariants($ids: [ID!]!) {
      nodes(ids: $ids) { ... on Order { legacyResourceId lineItems(first: 50) { nodes { name variant { legacyResourceId } } } } }
    }`,
    { ids: orderIds.map((id) => `gid://shopify/Order/${id}`) },
  )
  return new Map(
    data.nodes.flatMap((o) =>
      o
        ? [[
            Number(o.legacyResourceId),
            new Map(o.lineItems.nodes.flatMap((l) => (l.variant ? [[l.name, Number(l.variant.legacyResourceId)] as const] : []))),
          ] as const]
        : [],
    ),
  )
}

