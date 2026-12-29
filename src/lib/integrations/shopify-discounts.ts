import "server-only"

import type { ShopifyCredentials } from "@/lib/dal"
import type { DiscountCode } from "@/lib/discounts"

import { graphql, ShopifyError, userErrors } from "./shopify"

// Shopify's discount codes: which ones there are, and what one takes off an order.

type Money = { shopMoney: { amount: string } }
const round2 = (n: number) => Math.round(n * 100) / 100
const taka = (amount: number) => ({ amount: amount.toFixed(2), currencyCode: "BDT" })

interface CodeNode {
  status?: "ACTIVE" | "EXPIRED" | "SCHEDULED"
  /** Shopify's own words for what it does. Codes made by an app have none. */
  summary?: string
  startsAt?: string
  endsAt?: string | null
  usageLimit?: number | null
  asyncUsageCount?: number
  codes?: { nodes: { code: string }[] }
}

const CODE_FIELDS = "status startsAt endsAt usageLimit asyncUsageCount codes(first: 10) { nodes { code } }"

/** Every discount code in Shopify, the ones that can be used first. (codeDiscountNodes leaves out codes made by an app.) */
export async function fetchDiscountCodes(creds: ShopifyCredentials, token: string): Promise<DiscountCode[]> {
  const codes: DiscountCode[] = []
  for (let after: string | null = null; ; ) {
    const data: { discountNodes: { nodes: { discount: CodeNode }[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } } } =
      await graphql(
        creds,
        token,
        `query Codes($after: String) {
          discountNodes(first: 25, after: $after, query: "method:code", sortKey: CREATED_AT, reverse: true) {
            pageInfo { hasNextPage endCursor }
            nodes {
              discount {
                ... on DiscountCodeBasic { summary ${CODE_FIELDS} }
                ... on DiscountCodeFreeShipping { summary ${CODE_FIELDS} }
                ... on DiscountCodeBxgy { summary ${CODE_FIELDS} }
                ... on DiscountCodeApp { ${CODE_FIELDS} }
              }
            }
          }
        }`,
        { after },
      )
    for (const { discount: d } of data.discountNodes.nodes) {
      const usedUp = Boolean(d.usageLimit) && (d.asyncUsageCount ?? 0) >= d.usageLimit!
      const status = d.status === "ACTIVE" ? (usedUp ? "used_up" : "active") : d.status === "SCHEDULED" ? "scheduled" : "expired"
      for (const { code } of d.codes?.nodes ?? []) {
        codes.push({ code, status, summary: d.summary || null, startsAt: d.startsAt ?? null, endsAt: d.endsAt ?? null })
      }
    }
    if (!data.discountNodes.pageInfo.hasNextPage) break
    after = data.discountNodes.pageInfo.endCursor
  }
  return codes.sort((a, b) => Number(b.status === "active") - Number(a.status === "active"))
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
