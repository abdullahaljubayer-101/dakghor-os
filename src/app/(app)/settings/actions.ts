"use server"

import { headers } from "next/headers"
import { refresh } from "next/cache"
import { z } from "zod"

import { encryptSecret } from "@/lib/crypto"
import { getShopifyCredentials, getSteadfastCredentials, requireBusiness } from "@/lib/dal"
import { getShopName, normalizeStoreDomain, ShopifyError } from "@/lib/integrations/shopify"
import { getBalance, SteadfastError } from "@/lib/integrations/steadfast"
import { fieldErrors, passwordSchema, type FormState } from "@/lib/validation"

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use at most ${max} characters.`)
    .transform((v) => v || null)

// ---------- Business info ----------

const businessSchema = z.object({
  name: z.string().trim().min(1, "Enter your company name.").max(120),
  website: optionalText(200),
  invoiceFooter: optionalText(200),
})

export async function updateBusinessAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = businessSchema.safeParse(Object.fromEntries(formData))
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error) }
  const ctx = await requireBusiness()
  const { error } = await ctx.supabase
    .from("businesses")
    .update({ name: parsed.data.name, website: parsed.data.website, invoice_footer: parsed.data.invoiceFooter })
    .eq("id", ctx.business.id)
  if (error) return { error: error.message }
  refresh()
  return { success: "Business info saved." }
}

// ---------- Owner info ----------

const ownerSchema = z.object({
  ownerName: z.string().trim().min(1, "Enter your name.").max(120),
  email: z.email("Enter a valid email address.").trim().toLowerCase(),
})

export async function updateOwnerAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = ownerSchema.safeParse(Object.fromEntries(formData))
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error) }
  const ctx = await requireBusiness()

  const { error } = await ctx.supabase
    .from("businesses")
    .update({ owner_name: parsed.data.ownerName })
    .eq("id", ctx.business.id)
  if (error) return { error: error.message }

  let emailNote = ""
  if (parsed.data.email !== ctx.user.email) {
    const h = await headers()
    const host = h.get("x-forwarded-host") ?? h.get("host")
    const proto = h.get("x-forwarded-proto") ?? "https"
    const { error: emailError } = await ctx.supabase.auth.updateUser(
      { email: parsed.data.email },
      { emailRedirectTo: `${proto}://${host}/auth/confirm?next=/settings` },
    )
    if (emailError) return { error: emailError.message }
    emailNote = ` To change your email, open the confirmation links sent to both your old and new addresses.`
  }
  refresh()
  return { success: "Owner info saved." + emailNote }
}

// ---------- Password ----------

const passwordFormSchema = z
  .object({ password: passwordSchema, confirmPassword: z.string() })
  .refine((v) => v.password === v.confirmPassword, { path: ["confirmPassword"], message: "Passwords do not match." })

export async function updatePasswordAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = passwordFormSchema.safeParse(Object.fromEntries(formData))
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error) }
  const ctx = await requireBusiness()
  const { error } = await ctx.supabase.auth.updateUser({ password: parsed.data.password })
  if (error) return { error: error.message }
  return { success: "Password changed." }
}

// ---------- Shopify ----------

const shopifySchema = z.object({
  storeDomain: z.string().trim().min(1, "Enter your store's myshopify.com domain."),
  clientId: z.string().trim().min(1, "Enter the Client ID.").max(200),
  clientSecret: z.string().trim().max(500),
})

export async function saveShopifyAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = shopifySchema.safeParse(Object.fromEntries(formData))
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error) }
  const storeDomain = normalizeStoreDomain(parsed.data.storeDomain)
  if (!storeDomain) return { fieldErrors: { storeDomain: "Use the store's .myshopify.com domain, e.g. lumpybumpy.myshopify.com." } }

  const ctx = await requireBusiness()
  // An empty secret means "keep the saved one".
  const saved = parsed.data.clientSecret ? null : await getShopifyCredentials(ctx)
  const clientSecret = parsed.data.clientSecret || saved?.clientSecret
  if (!clientSecret) return { fieldErrors: { clientSecret: "Enter the Client Secret." } }

  let shopName: string
  try {
    shopName = await getShopName({ storeDomain, clientId: parsed.data.clientId, clientSecret })
  } catch (e) {
    return { error: e instanceof ShopifyError ? e.message : "Could not connect to Shopify." }
  }

  const { error: secretError } = await ctx.supabase
    .from("business_secrets")
    .upsert({ business_id: ctx.business.id, shopify_client_secret: encryptSecret(clientSecret) })
  if (secretError) return { error: secretError.message }
  const { error } = await ctx.supabase
    .from("businesses")
    .update({ shopify_store_domain: storeDomain, shopify_client_id: parsed.data.clientId, shopify_connected: true })
    .eq("id", ctx.business.id)
  if (error) return { error: error.message }

  refresh()
  return { success: `Connected to ${shopName}.` }
}

// ---------- Steadfast ----------

const steadfastSchema = z.object({
  apiKey: z.string().trim().max(200),
  secretKey: z.string().trim().max(200),
})

export async function saveSteadfastAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = steadfastSchema.safeParse(Object.fromEntries(formData))
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error) }

  const ctx = await requireBusiness()
  const saved = parsed.data.apiKey && parsed.data.secretKey ? null : await getSteadfastCredentials(ctx)
  const apiKey = parsed.data.apiKey || saved?.apiKey
  const secretKey = parsed.data.secretKey || saved?.secretKey
  if (!apiKey) return { fieldErrors: { apiKey: "Enter the API key." } }
  if (!secretKey) return { fieldErrors: { secretKey: "Enter the secret key." } }

  let balance: number
  try {
    balance = await getBalance({ apiKey, secretKey })
  } catch (e) {
    return { error: e instanceof SteadfastError ? e.message : "Could not connect to Steadfast." }
  }

  const { error: secretError } = await ctx.supabase.from("business_secrets").upsert({
    business_id: ctx.business.id,
    steadfast_api_key: encryptSecret(apiKey),
    steadfast_secret_key: encryptSecret(secretKey),
  })
  if (secretError) return { error: secretError.message }
  const { error } = await ctx.supabase
    .from("businesses")
    .update({ steadfast_connected: true })
    .eq("id", ctx.business.id)
  if (error) return { error: error.message }

  refresh()
  return { success: `Connected to Steadfast. Current balance: Tk ${balance.toLocaleString("en-US")}.` }
}
