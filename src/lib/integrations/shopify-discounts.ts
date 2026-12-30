import "server-only"

import type { ShopifyCredentials } from "@/lib/dal"
import type { Discount, DiscountCode } from "@/lib/discounts"

import { graphql, ShopifyError, userErrors } from "./shopify"
import { collectionGid } from "./shopify-collections"

// Shopify's discounts: which ones there are, changing them, and what a code takes off an order.

type Money = { shopMoney: { amount: string } }
const round2 = (n: number) => Math.round(n * 100) / 100
const taka = (amount: number) => ({ amount: amount.toFixed(2), currencyCode: "BDT" })

type Combines = { orderDiscounts: boolean; productDiscounts: boolean; shippingDiscounts: boolean }
interface DiscountNode {
  __typename: string
  title: string
  status: "ACTIVE" | "EXPIRED" | "SCHEDULED"
  /** Shopify's own words for what it does. Discounts made by an app have none. */
  summary?: string
  startsAt: string
  endsAt: string | null
  usageLimit?: number | null
  asyncUsageCount: number
  appliesOncePerCustomer?: boolean
  combinesWith: Combines
  codes?: { nodes: { code: string }[] }
  appDiscountType?: { app: { title: string } }
  context?: { __typename: string }
  minimumRequirement?: { greaterThanOrEqualToSubtotal?: { amount: string }; greaterThanOrEqualToQuantity?: string } | null
  maximumShippingPrice?: { amount: string } | null
  destinationSelection?: { __typename: string }
  customerGets?: {
    value: { percentage?: number; amount?: { amount: string }; appliesOnEachItem?: boolean }
    items: { allItems?: boolean; collections?: { nodes: { legacyResourceId: string; title: string }[]; pageInfo: { hasNextPage: boolean } } }
  }
}

const COMMON = "title status startsAt endsAt asyncUsageCount combinesWith { orderDiscounts productDiscounts shippingDiscounts }"
const CODE = "usageLimit appliesOncePerCustomer codes(first: 10) { nodes { code } }"
const RULES = `summary context { __typename }
  minimumRequirement {
    ... on DiscountMinimumSubtotal { greaterThanOrEqualToSubtotal { amount } }
    ... on DiscountMinimumQuantity { greaterThanOrEqualToQuantity }
  }`
const GETS = `customerGets {
  value { ... on DiscountPercentage { percentage } ... on DiscountAmount { amount { amount } appliesOnEachItem } }
  items {
    ... on AllDiscountItems { allItems }
    ... on DiscountCollections { collections(first: 50) { nodes { legacyResourceId title } pageInfo { hasNextPage } } }
  }
}`
const DELIVERY = "maximumShippingPrice { amount } destinationSelection { __typename }"
const APP = "appDiscountType { app { title } }"

/** Every discount in Shopify, newest first: codes, automatic ones and ones made by an app. */
export async function fetchDiscounts(creds: ShopifyCredentials, token: string, onlyCodes = false): Promise<Discount[]> {
  const all: Discount[] = []
  for (let after: string | null = null; ; ) {
    const data: { discountNodes: { nodes: { id: string; discount: DiscountNode }[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } } } =
      await graphql(
        creds,
        token,
        `query Discounts($after: String, $query: String) {
          discountNodes(first: 25, after: $after, query: $query, sortKey: CREATED_AT, reverse: true) {
            pageInfo { hasNextPage endCursor }
            nodes {
              id
              discount {
                __typename
                ... on DiscountCodeBasic { ${COMMON} ${CODE} ${RULES} ${GETS} }
                ... on DiscountCodeFreeShipping { ${COMMON} ${CODE} ${RULES} ${DELIVERY} }
                ... on DiscountCodeBxgy { ${COMMON} ${CODE} summary }
                ... on DiscountCodeApp { ${COMMON} ${CODE} ${APP} }
                ... on DiscountAutomaticBasic { ${COMMON} ${RULES} ${GETS} }
                ... on DiscountAutomaticFreeShipping { ${COMMON} ${RULES} ${DELIVERY} }
                ... on DiscountAutomaticBxgy { ${COMMON} summary }
                ... on DiscountAutomaticApp { ${COMMON} ${APP} }
              }
            }
          }
        }`,
        { after, query: onlyCodes ? "method:code" : null },
      )
    all.push(...data.discountNodes.nodes.map(({ id, discount }) => toDiscount(id, discount)))
    if (!data.discountNodes.pageInfo.hasNextPage) return all
    after = data.discountNodes.pageInfo.endCursor
  }
}

function toDiscount(id: string, d: DiscountNode): Discount {
  const usedUp = Boolean(d.usageLimit) && d.asyncUsageCount >= d.usageLimit!
  const name = d.__typename
  const type = name.endsWith("Basic") ? "amount" : name.endsWith("FreeShipping") ? "delivery" : name.endsWith("Bxgy") ? "bxgy" : "app"
  const { value, items } = d.customerGets ?? {}
  const min = d.minimumRequirement
  return {
    id,
    title: d.title,
    automatic: name.startsWith("DiscountAutomatic"),
    type,
    app: d.appDiscountType?.app.title ?? null,
    codes: d.codes?.nodes.map((c) => c.code) ?? [],
    status: d.status === "ACTIVE" ? (usedUp ? "used_up" : "active") : d.status === "SCHEDULED" ? "scheduled" : "expired",
    summary: d.summary || null,
    startsAt: d.startsAt,
    endsAt: d.endsAt,
    used: d.asyncUsageCount,
    usageLimit: d.usageLimit ?? null,
    oncePerCustomer: d.appliesOncePerCustomer ?? false,
    percent: value?.percentage === undefined ? null : round2(value.percentage * 100),
    amount: value?.amount ? Number(value.amount.amount) : null,
    minAmount: min?.greaterThanOrEqualToSubtotal ? Number(min.greaterThanOrEqualToSubtotal.amount) : null,
    minQuantity: min?.greaterThanOrEqualToQuantity ? Number(min.greaterThanOrEqualToQuantity) : null,
    combines: { order: d.combinesWith.orderDiscounts, product: d.combinesWith.productDiscounts, delivery: d.combinesWith.shippingDiscounts },
    collections: items?.collections?.nodes.map((c) => ({ id: Number(c.legacyResourceId), title: c.title })) ?? [],
    special:
      type === "app" ||
      type === "bxgy" ||
      (d.context !== undefined && d.context.__typename !== "DiscountBuyerSelectionAll") ||
      (d.codes?.nodes.length ?? 1) !== 1 ||
      Boolean(d.maximumShippingPrice) ||
      (d.destinationSelection !== undefined && d.destinationSelection.__typename !== "DiscountCountryAll") ||
      (type === "amount" && !items?.allItems && (!items?.collections || items.collections.pageInfo.hasNextPage)) ||
      (type === "amount" && value?.percentage === undefined && (!value?.amount || Boolean(value.appliesOnEachItem))),
  }
}

/** Every discount code, the ones that can be used first. */
export async function fetchDiscountCodes(creds: ShopifyCredentials, token: string): Promise<DiscountCode[]> {
  const codes = (await fetchDiscounts(creds, token, true)).flatMap(({ codes, status, summary, startsAt, endsAt }) =>
    codes.map((code) => ({ code, status, summary, startsAt, endsAt })),
  )
  return codes.sort((a, b) => Number(b.status === "active") - Number(a.status === "active"))
}

/** What the form can set. The rest of a discount stays as it is. */
export interface DiscountInput {
  automatic: boolean
  /** The code, or the name of an automatic discount. */
  name: string
  kind: "percent" | "amount" | "delivery"
  /** The percentage or the taka it takes off. */
  value: number
  minAmount: number | null
  minQuantity: number | null
  usageLimit: number | null
  oncePerCustomer: boolean
  startsAt: string
  endsAt: string | null
  combines: Discount["combines"]
  /** Empty: all products. */
  collectionIds: number[]
}

/** Adds a discount, or changes `old`. */
export async function saveDiscount(creds: ShopifyCredentials, token: string, input: DiscountInput, old: Discount | null): Promise<void> {
  const free = input.kind === "delivery"
  const gone = old?.collections.filter((c) => !input.collectionIds.includes(c.id)).map((c) => collectionGid(c.id)) ?? []
  // Shopify keeps an earlier minimum until it's cleared by name.
  const min = {
    ...(input.minAmount || old?.minAmount ? { subtotal: { greaterThanOrEqualToSubtotal: input.minAmount?.toFixed(2) ?? null } } : {}),
    ...(input.minQuantity || old?.minQuantity ? { quantity: { greaterThanOrEqualToQuantity: input.minQuantity ? String(input.minQuantity) : null } } : {}),
  }
  const discount = {
    title: old && !old.automatic && old.title !== old.codes[0] ? old.title : input.name,
    startsAt: input.startsAt,
    endsAt: input.endsAt,
    ...(Object.keys(min).length ? { minimumRequirement: min } : {}),
    combinesWith: {
      orderDiscounts: input.combines.order,
      productDiscounts: input.combines.product,
      shippingDiscounts: !free && input.combines.delivery,
    },
    ...(old ? {} : { context: { all: "ALL" } }),
    ...(input.automatic ? {} : { code: input.name, usageLimit: input.usageLimit, appliesOncePerCustomer: input.oncePerCustomer }),
    ...(free
      ? old
        ? {}
        : { destination: { all: true } }
      : {
          customerGets: {
            value:
              input.kind === "percent"
                ? { percentage: input.value / 100 }
                : { discountAmount: { amount: input.value.toFixed(2), appliesOnEachItem: false } },
            items: input.collectionIds.length
              ? { collections: { add: input.collectionIds.map(collectionGid), ...(gone.length ? { remove: gone } : {}) } }
              : { all: true },
          },
        }),
  }
  const what = `${input.automatic ? "Automatic" : "Code"}${free ? "FreeShipping" : "Basic"}`
  const argument = `${free ? "freeShipping" : "basic"}${input.automatic ? "Automatic" : "Code"}Discount`
  // Automatic ones are named the other way round: automaticBasicDiscount, but freeShippingAutomaticDiscount.
  const name = input.automatic && !free ? "automaticBasicDiscount" : argument
  const data = await graphql<{ saved: { userErrors: { message: string }[] } }>(
    creds,
    token,
    `mutation SaveDiscount($discount: Discount${what}Input!${old ? ", $id: ID!" : ""}) {
      saved: discount${what}${old ? "Update" : "Create"}(${old ? "id: $id, " : ""}${name}: $discount) { userErrors { message } }
    }`,
    { discount, ...(old ? { id: old.id } : {}) },
  )
  userErrors(data.saved.userErrors)
}

/** Turns a discount on (from now, without an end) or off (it ends now), or deletes it. */
export async function changeDiscount(creds: ShopifyCredentials, token: string, id: string, what: "Activate" | "Deactivate" | "Delete") {
  const kind = id.includes("DiscountAutomaticNode") ? "Automatic" : "Code"
  const data = await graphql<{ done: { userErrors: { message: string }[] } }>(
    creds,
    token,
    `mutation ChangeDiscount($id: ID!) { done: discount${kind}${what}(id: $id) { userErrors { message } } }`,
    { id },
  )
  userErrors(data.done.userErrors)
}

export interface CodeResult {
  code: string
  /** What the code takes off the products, and off the delivery. */
  itemsOff: number
  deliveryOff: number
  /** Set when it is a plain percentage of all products, so products added later get the same % off. */
  percent: number | null
  /** The order's total with the code. */
  total: number
}

interface Calculated {
  calculatedDraftOrder: {
    totalPriceSet: Money
    platformDiscounts: { code: string | null; discountClasses: string[]; totalAmount: { amount: string } }[]
    warnings: { message: string }[]
  } | null
  userErrors: { message: string }[]
}

/**
 * What a code takes off an order. Shopify works it out itself, so limits, minimums and codes made by an app (30% off,
 * at most Tk 500) come out the same as on the website. Nothing is made in Shopify by this.
 */
export async function calculateCode(
  creds: ShopifyCredentials,
  token: string,
  code: string,
  order: { lines: { variantId: number; quantity: number }[]; deliveryTitle: string; deliveryCharge: number },
): Promise<CodeResult> {
  const fields = `{
    calculatedDraftOrder {
      totalPriceSet { shopMoney { amount } }
      platformDiscounts { code discountClasses totalAmount { amount } }
      warnings { message }
    }
    userErrors { message }
  }`
  const base = { discountCodes: [code], acceptAutomaticDiscounts: false, taxExempt: true }
  const data = await graphql<{ order: Calculated; probe: Calculated }>(
    creds,
    token,
    `mutation Code($order: DraftOrderInput!, $probe: DraftOrderInput!) {
      order: draftOrderCalculate(input: $order) ${fields}
      probe: draftOrderCalculate(input: $probe) ${fields}
    }`,
    {
      order: {
        ...base,
        lineItems: order.lines.map((l) => ({ variantId: `gid://shopify/ProductVariant/${l.variantId}`, quantity: l.quantity })),
        shippingLine: { title: order.deliveryTitle, priceWithCurrency: taka(order.deliveryCharge) },
      },
      // The same code on a Tk 100 order: the same share off means a percentage, not a fixed amount or a limit.
      probe: { ...base, lineItems: [{ title: "Tk 100", quantity: 1, originalUnitPriceWithCurrency: taka(100) }] },
    },
  )
  userErrors(data.order.userErrors)
  const calc = data.order.calculatedDraftOrder
  if (!calc) throw new ShopifyError("Shopify could not work out the discount.")
  const off = (result: NonNullable<Calculated["calculatedDraftOrder"]>, delivery: boolean) =>
    round2(
      result.platformDiscounts
        .filter((d) => d.code?.toLowerCase() === code.toLowerCase() && d.discountClasses.includes("SHIPPING") === delivery)
        .reduce((t, d) => t + Number(d.totalAmount.amount), 0),
    )
  const itemsOff = off(calc, false)
  const deliveryOff = off(calc, true)
  if (itemsOff + deliveryOff <= 0) {
    throw new ShopifyError(calc.warnings[0] ? `Shopify: ${calc.warnings[0].message}.` : `${code} can't be used for this order.`)
  }
  const total = Number(calc.totalPriceSet.shopMoney.amount)
  const products = total - order.deliveryCharge + deliveryOff + itemsOff
  const share = data.probe.calculatedDraftOrder ? off(data.probe.calculatedDraftOrder, false) : 0
  const percent = share > 0 && Math.abs((products * share) / 100 - itemsOff) <= 0.05 ? share : null
  return { code, itemsOff, deliveryOff, percent, total }
}
