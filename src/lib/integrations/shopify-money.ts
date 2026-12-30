import "server-only"

import type { ShopifyCredentials } from "@/lib/dal"

import { graphql, userErrors } from "./shopify"

const NAMESPACE = "dakghoros"

/** The amounts on an order in Shopify. Customers never see them, not on the website and not in their account. */
const FIELDS = {
  courier_fee: { name: "Courier fee", description: "What the courier charged: delivery and COD fee together" },
  cod_fee: { name: "COD fee", description: "The part of the courier fee for collecting the money" },
  received: { name: "Received from courier", description: "Collected from the customer, less the courier fee" },
  profit: { name: "Profit", description: "What was received, less what the products cost" },
} as const
export type OrderAmounts = Partial<Record<keyof typeof FIELDS, number>>
const KEYS = Object.keys(FIELDS) as (keyof typeof FIELDS)[]

/** Shopify shows a value on the order's page only after its field is defined once. */
async function defineFields(creds: ShopifyCredentials, token: string) {
  const { metafieldDefinitions } = await graphql<{ metafieldDefinitions: { nodes: { key: string }[] } }>(
    creds,
    token,
    `query Fields($namespace: String!) { metafieldDefinitions(first: 50, ownerType: ORDER, namespace: $namespace) { nodes { key } } }`,
    { namespace: NAMESPACE },
  )
  for (const key of KEYS.filter((k) => !metafieldDefinitions.nodes.some((n) => n.key === k))) {
    const { metafieldDefinitionCreate: made } = await graphql<{ metafieldDefinitionCreate: { userErrors: { message: string }[] } }>(
      creds,
      token,
      `mutation Define($definition: MetafieldDefinitionInput!) {
        metafieldDefinitionCreate(definition: $definition) { userErrors { message } }
      }`,
      {
        definition: {
          ...FIELDS[key],
          key,
          namespace: NAMESPACE,
          ownerType: "ORDER",
          type: "money",
          pin: true,
          access: { storefront: "NONE", customerAccount: "NONE" },
        },
      },
    )
    userErrors(made.userErrors)
  }
}

/** Writes the amounts to orders, and takes away the ones an order no longer has. */
export async function writeOrderAmounts(
  creds: ShopifyCredentials,
  token: string,
  orders: { shopifyId: number; amounts: OrderAmounts; before: OrderAmounts }[],
  onDone: (shopifyIds: number[]) => Promise<void>,
) {
  if (!orders.length) return
  await defineFields(creds, token)
  // Shopify takes 25 values at a time, and there are at most 4 to an order. One after the other: more at once
  // uses up what Shopify allows, and new orders would have to wait.
  for (let i = 0; i < orders.length; i += 6) {
    const part = orders.slice(i, i + 6)
    const field = (shopifyId: number, key: string) => ({ ownerId: `gid://shopify/Order/${shopifyId}`, namespace: NAMESPACE, key })
    const set = part.flatMap((o) =>
      KEYS.filter((k) => o.amounts[k] != null).map((k) => ({
        ...field(o.shopifyId, k),
        type: "money",
        value: JSON.stringify({ amount: o.amounts[k]!.toFixed(2), currency_code: "BDT" }),
      })),
    )
    const gone = part.flatMap((o) => KEYS.filter((k) => o.amounts[k] == null && o.before[k] != null).map((k) => field(o.shopifyId, k)))
    if (set.length) {
      const { metafieldsSet: r } = await graphql<{ metafieldsSet: { userErrors: { message: string }[] } }>(
        creds,
        token,
        `mutation SetAmounts($metafields: [MetafieldsSetInput!]!) { metafieldsSet(metafields: $metafields) { userErrors { message } } }`,
        { metafields: set },
      )
      userErrors(r.userErrors)
    }
    if (gone.length) {
      const { metafieldsDelete: r } = await graphql<{ metafieldsDelete: { userErrors: { message: string }[] } }>(
        creds,
        token,
        `mutation RemoveAmounts($metafields: [MetafieldIdentifierInput!]!) { metafieldsDelete(metafields: $metafields) { userErrors { message } } }`,
        { metafields: gone },
      )
      userErrors(r.userErrors)
    }
    await onDone(part.map((o) => o.shopifyId))
  }
}
