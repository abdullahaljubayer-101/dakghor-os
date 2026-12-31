import "server-only"

import { redirect } from "next/navigation"
import { connection } from "next/server"
import { cache } from "react"

import { decryptSecret } from "@/lib/crypto"
import { createClient } from "@/lib/supabase/server"

/**
 * The signed-in user and their business. Redirects to /login when signed out. Cached for the request,
 * so the layout (logo, name, account) and the page share one lookup.
 */
export const requireBusiness = cache(async function requireBusiness() {
  // Session data is per request: tell Next.js not to try to prerender anything below this point.
  await connection()
  const supabase = await createClient()
  const { data: userData } = await supabase.auth.getUser()
  const user = userData.user
  if (!user) redirect("/login")

  const { data: business, error } = await supabase
    .from("businesses")
    .select("*")
    .eq("owner_id", user.id)
    .single()
  if (error || !business) throw new Error("Could not load your business. Please sign in again.")

  return { supabase, user, business }
})

export type SessionContext = Awaited<ReturnType<typeof requireBusiness>>

/** What the shared code needs: a signed-in owner's context, or a background job's (src/lib/jobs/context.ts). */
export type BusinessContext = Pick<SessionContext, "supabase" | "business">

export interface ShopifyCredentials {
  storeDomain: string
  clientId: string
  clientSecret: string
}

export interface SteadfastCredentials {
  apiKey: string
  secretKey: string
}

async function loadSecrets(ctx: BusinessContext) {
  const { data } = await ctx.supabase
    .from("business_secrets")
    .select("*")
    .eq("business_id", ctx.business.id)
    .maybeSingle()
  return data
}

export async function getShopifyCredentials(ctx: BusinessContext): Promise<ShopifyCredentials | null> {
  const { shopify_store_domain, shopify_client_id } = ctx.business
  const secrets = await loadSecrets(ctx)
  if (!shopify_store_domain || !shopify_client_id || !secrets?.shopify_client_secret) return null
  return {
    storeDomain: shopify_store_domain,
    clientId: shopify_client_id,
    clientSecret: decryptSecret(secrets.shopify_client_secret),
  }
}

export async function getSteadfastCredentials(ctx: BusinessContext): Promise<SteadfastCredentials | null> {
  const secrets = await loadSecrets(ctx)
  if (!secrets?.steadfast_api_key || !secrets?.steadfast_secret_key) return null
  return {
    apiKey: decryptSecret(secrets.steadfast_api_key),
    secretKey: decryptSecret(secrets.steadfast_secret_key),
  }
}

/** Resend's key and the address order emails come from. Null until Resend is connected in Settings. */
export async function getResendCredentials(ctx: BusinessContext): Promise<{ apiKey: string; from: string } | null> {
  const secrets = await loadSecrets(ctx)
  if (!secrets?.resend_api_key || !ctx.business.order_email_from) return null
  return { apiKey: decryptSecret(secrets.resend_api_key), from: ctx.business.order_email_from }
}

/** Signs Resend's delivery reports. */
export async function getResendWebhookSecret(ctx: BusinessContext): Promise<string | null> {
  const secrets = await loadSecrets(ctx)
  return secrets?.resend_webhook_secret ? decryptSecret(secrets.resend_webhook_secret) : null
}

/** Green Web's token, for SMS. Null until it's connected in Settings. */
export async function getGreenWebToken(ctx: BusinessContext): Promise<string | null> {
  const secrets = await loadSecrets(ctx)
  return secrets?.greenweb_token ? decryptSecret(secrets.greenweb_token) : null
}

/** Brevo's key and the address marketing emails come from. Null until Brevo is connected in Settings. */
export async function getBrevoCredentials(ctx: BusinessContext): Promise<{ apiKey: string; from: string } | null> {
  const secrets = await loadSecrets(ctx)
  if (!secrets?.brevo_api_key || !ctx.business.marketing_email_from) return null
  return { apiKey: decryptSecret(secrets.brevo_api_key), from: ctx.business.marketing_email_from }
}

/** Brevo sends this along with every report, so nobody else can send one. */
export async function getBrevoWebhookToken(ctx: BusinessContext): Promise<string | null> {
  const secrets = await loadSecrets(ctx)
  return secrets?.brevo_webhook_token ? decryptSecret(secrets.brevo_webhook_token) : null
}
