import "server-only"

import type { ShopifyCredentials } from "@/lib/dal"
import { thumb } from "@/lib/inventory"
import { normalizeBdPhone } from "@/lib/orders"

import { graphql, NO_CITY } from "./shopify"

/** A checkout someone filled in on the website without ordering. */
export interface AbandonedCheckout {
  id: number
  createdAt: string
  name: string
  phone: string | null
  email: string | null
  address: string
  city: string
  customerId: number | null
  items: { variantId: number | null; name: string; quantity: number; image: string | null; total: number }[]
  codes: string[]
  discount: number
  total: number
  /** Opens the same cart again on the website. */
  url: string
}

type Money = { shopMoney: { amount: string } }
interface Address {
  name: string | null
  address1: string | null
  address2: string | null
  city: string | null
  phone: string | null
}
interface CheckoutNode {
  id: string
  createdAt: string
  abandonedCheckoutUrl: string
  discountCodes: string[]
  totalPriceSet: Money
  totalDiscountSet: Money
  shippingAddress: Address | null
  billingAddress: Address | null
  customer: {
    legacyResourceId: string
    displayName: string
    defaultEmailAddress: { emailAddress: string } | null
    defaultPhoneNumber: { phoneNumber: string } | null
  } | null
  lineItems: {
    nodes: {
      title: string | null
      variantTitle: string | null
      quantity: number
      image: { url: string } | null
      variant: { legacyResourceId: string } | null
      discountedTotalPriceSet: Money
    }[]
  }
}

const ADDRESS = "{ name address1 address2 city phone }"
const CHECKOUT = /* GraphQL */ `
  id createdAt abandonedCheckoutUrl discountCodes
  totalPriceSet { shopMoney { amount } }
  totalDiscountSet { shopMoney { amount } }
  shippingAddress ${ADDRESS}
  billingAddress ${ADDRESS}
  customer { legacyResourceId displayName defaultEmailAddress { emailAddress } defaultPhoneNumber { phoneNumber } }
  lineItems(first: 50) {
    nodes { title variantTitle quantity image { url } variant { legacyResourceId } discountedTotalPriceSet { shopMoney { amount } } }
  }
`

function toCheckout(c: CheckoutNode): AbandonedCheckout {
  const address = c.shippingAddress ?? c.billingAddress
  const phone = address?.phone || c.customer?.defaultPhoneNumber?.phoneNumber || null
  const email = c.customer?.defaultEmailAddress?.emailAddress ?? null
  return {
    id: Number(c.id.split("/").pop()),
    createdAt: c.createdAt,
    // Shopify shows the phone number or email of a customer without a name.
    name: address?.name || (/@|^[+\d\s()-]+$/.test(c.customer?.displayName ?? "") ? "" : c.customer?.displayName) || "",
    phone: normalizeBdPhone(phone) ?? phone,
    email,
    address: [address?.address1, address?.address2].filter(Boolean).join(", "),
    city: address?.city && address.city !== NO_CITY ? address.city : "",
    customerId: c.customer ? Number(c.customer.legacyResourceId) : null,
    items: c.lineItems.nodes.map((l) => ({
      variantId: l.variant ? Number(l.variant.legacyResourceId) : null,
      name: [l.title, l.variantTitle !== "Default Title" && l.variantTitle].filter(Boolean).join(" - "),
      quantity: l.quantity,
      image: l.image && thumb(l.image.url),
      total: Number(l.discountedTotalPriceSet.shopMoney.amount),
    })),
    codes: c.discountCodes,
    discount: Number(c.totalDiscountSet.shopMoney.amount),
    total: Number(c.totalPriceSet.shopMoney.amount),
    url: c.abandonedCheckoutUrl,
  }
}

/** Every abandoned checkout Shopify still has, newest first. Shopify itself forgets them after some months. */
export async function fetchCheckouts(creds: ShopifyCredentials, token: string): Promise<AbandonedCheckout[]> {
  const all: AbandonedCheckout[] = []
  for (let after: string | null = null; ; ) {
    const data: { abandonedCheckouts: { nodes: CheckoutNode[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } } } = await graphql(
      creds,
      token,
      `query Checkouts($after: String) {
        abandonedCheckouts(first: 50, after: $after, sortKey: CREATED_AT, reverse: true) {
          pageInfo { hasNextPage endCursor }
          nodes { ${CHECKOUT} }
        }
      }`,
      { after },
    )
    all.push(...data.abandonedCheckouts.nodes.map(toCheckout))
    if (!data.abandonedCheckouts.pageInfo.hasNextPage) return all
    after = data.abandonedCheckouts.pageInfo.endCursor
  }
}

export async function fetchCheckout(creds: ShopifyCredentials, token: string, id: number): Promise<AbandonedCheckout | null> {
  const data = await graphql<{ node: CheckoutNode | Record<string, never> | null }>(
    creds,
    token,
    `query Checkout($id: ID!) { node(id: $id) { ... on AbandonedCheckout { ${CHECKOUT} } } }`,
    { id: `gid://shopify/AbandonedCheckout/${id}` },
  )
  return data.node && "createdAt" in data.node ? toCheckout(data.node as CheckoutNode) : null
}
