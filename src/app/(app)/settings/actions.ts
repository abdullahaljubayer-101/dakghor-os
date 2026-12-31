"use server"

import { headers } from "next/headers"
import { refresh } from "next/cache"
import { createClient as createSupabaseClient } from "@supabase/supabase-js"
import { randomBytes } from "node:crypto"
import { z } from "zod"

import { encryptSecret } from "@/lib/crypto"
import {
  getBrevoCredentials,
  getGreenWebToken,
  getResendCredentials,
  getResendWebhookSecret,
  getShopifyCredentials,
  getSteadfastCredentials,
  requireBusiness,
} from "@/lib/dal"
import { BrevoError, checkBrevo, connectBrevoReports } from "@/lib/integrations/brevo"
import { getSmsBalance, GreenWebError } from "@/lib/integrations/greenweb"
import { checkSender, connectReports, ResendError } from "@/lib/integrations/resend"
import { getShopName, normalizeStoreDomain, ShopifyError } from "@/lib/integrations/shopify"
import { getBalance, SteadfastError } from "@/lib/integrations/steadfast"
import { runBackup } from "@/lib/jobs/backup"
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
  .object({
    currentPassword: z.string().min(1, "Enter your current password."),
    password: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((v) => v.password === v.confirmPassword, { path: ["confirmPassword"], message: "Passwords do not match." })
  .refine((v) => v.password !== v.currentPassword, {
    path: ["password"],
    message: "Use a different password from your current one.",
  })

/** True when `password` is the account's current password. Uses a throwaway client so the session is untouched. */
async function passwordMatches(email: string, password: string): Promise<boolean> {
  const check = createSupabaseClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { error } = await check.auth.signInWithPassword({ email, password })
  if (error) return false
  await check.auth.signOut({ scope: "local" })
  return true
}

export async function updatePasswordAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = passwordFormSchema.safeParse(Object.fromEntries(formData))
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error) }
  const ctx = await requireBusiness()
  if (!ctx.user.email || !(await passwordMatches(ctx.user.email, parsed.data.currentPassword))) {
    return { fieldErrors: { currentPassword: "That's not your current password." } }
  }
  const { error } = await ctx.supabase.auth.updateUser({ password: parsed.data.password })
  if (error) return { error: error.message }
  return { success: "Password changed." }
}

/** "Forgot your current password?" from Settings: emails a reset link to the signed-in account. */
export async function sendPasswordResetAction(): Promise<{ ok: boolean; message: string }> {
  const ctx = await requireBusiness()
  if (!ctx.user.email) return { ok: false, message: "Your account has no email address." }
  const h = await headers()
  const host = h.get("x-forwarded-host") ?? h.get("host")
  const proto = h.get("x-forwarded-proto") ?? "https"
  const { error } = await ctx.supabase.auth.resetPasswordForEmail(ctx.user.email, {
    redirectTo: `${proto}://${host}/auth/confirm?next=/reset-password`,
  })
  if (error) {
    return {
      ok: false,
      message:
        error.status === 429 ? "Too many emails were sent just now. Wait a few minutes, then try again." : error.message,
    }
  }
  return { ok: true, message: `We emailed a link to ${ctx.user.email}. Open it in this browser to set a new password.` }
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

// ---------- Resend ----------

const resendSchema = z.object({
  resendKey: z.string().trim().max(200),
  orderEmailFrom: z.email("Enter a valid email address.").trim().toLowerCase(),
})

export async function saveResendAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = resendSchema.safeParse(Object.fromEntries(formData))
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error) }

  const ctx = await requireBusiness()
  const apiKey = parsed.data.resendKey || (await getResendCredentials(ctx))?.apiKey
  if (!apiKey) return { fieldErrors: { resendKey: "Enter the API key." } }

  // Resend can only report to the live app, so a copy on your own computer leaves the reports alone.
  const host = process.env.VERCEL_ENV === "production" ? process.env.VERCEL_PROJECT_PRODUCTION_URL : null
  let webhookSecret: string | null = null
  try {
    await checkSender(apiKey, parsed.data.orderEmailFrom)
    if (host) {
      const hasSecret = Boolean(await getResendWebhookSecret(ctx))
      webhookSecret = await connectReports(apiKey, `https://${host}/api/webhooks/resend`, hasSecret)
    }
  } catch (e) {
    return { error: e instanceof ResendError ? e.message : "Could not connect to Resend." }
  }

  const { error: secretError } = await ctx.supabase.from("business_secrets").upsert({
    business_id: ctx.business.id,
    resend_api_key: encryptSecret(apiKey),
    ...(webhookSecret ? { resend_webhook_secret: encryptSecret(webhookSecret) } : {}),
  })
  if (secretError) return { error: secretError.message }
  const { error } = await ctx.supabase
    .from("businesses")
    .update({ resend_connected: true, order_email_from: parsed.data.orderEmailFrom })
    .eq("id", ctx.business.id)
  if (error) return { error: error.message }

  refresh()
  return { success: `Connected to Resend. Order emails come from ${parsed.data.orderEmailFrom}.` }
}

// ---------- Brevo ----------

const brevoSchema = z.object({
  brevoKey: z.string().trim().max(200),
  marketingEmailFrom: z.email("Enter a valid email address.").trim().toLowerCase(),
})

export async function saveBrevoAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = brevoSchema.safeParse(Object.fromEntries(formData))
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error) }

  const ctx = await requireBusiness()
  const apiKey = parsed.data.brevoKey || (await getBrevoCredentials(ctx))?.apiKey
  if (!apiKey) return { fieldErrors: { brevoKey: "Enter the API key." } }
  // The key for sending through a mail program looks alike, but the API refuses it.
  if (/^xsmtpsib-/.test(apiKey)) return { fieldErrors: { brevoKey: "This is an SMTP key. Copy one from the API keys tab, it starts with xkeysib." } }

  // Brevo can only report to the live app, so a copy on your own computer leaves the reports alone.
  const host = process.env.VERCEL_ENV === "production" ? process.env.VERCEL_PROJECT_PRODUCTION_URL : null
  const webhookToken = host ? randomBytes(32).toString("hex") : null
  let left: number | null
  try {
    ;({ left } = await checkBrevo(apiKey, parsed.data.marketingEmailFrom))
    // Saved before Brevo starts using it, so no report is refused.
    const { error: secretError } = await ctx.supabase.from("business_secrets").upsert({
      business_id: ctx.business.id,
      brevo_api_key: encryptSecret(apiKey),
      ...(webhookToken ? { brevo_webhook_token: encryptSecret(webhookToken) } : {}),
    })
    if (secretError) return { error: secretError.message }
    if (host && webhookToken) await connectBrevoReports(apiKey, `https://${host}/api/webhooks/brevo`, webhookToken)
  } catch (e) {
    return { error: e instanceof BrevoError ? e.message : "Could not connect to Brevo." }
  }
  const { error } = await ctx.supabase
    .from("businesses")
    .update({ brevo_connected: true, marketing_email_from: parsed.data.marketingEmailFrom })
    .eq("id", ctx.business.id)
  if (error) return { error: error.message }

  refresh()
  return {
    success: `Connected to Brevo. Marketing emails come from ${parsed.data.marketingEmailFrom}.` + (left === null ? "" : ` ${left} free emails left today.`),
  }
}

// ---------- Green Web ----------

const greenWebSchema = z.object({ greenWebToken: z.string().trim().max(200) })

export async function saveGreenWebAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = greenWebSchema.safeParse(Object.fromEntries(formData))
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error) }

  const ctx = await requireBusiness()
  const token = parsed.data.greenWebToken || (await getGreenWebToken(ctx))
  if (!token) return { fieldErrors: { greenWebToken: "Enter the token." } }

  let balance: number | null
  try {
    ;({ balance } = await getSmsBalance(token))
  } catch (e) {
    return { error: e instanceof GreenWebError ? e.message : "Could not connect to Green Web." }
  }

  const { error: secretError } = await ctx.supabase
    .from("business_secrets")
    .upsert({ business_id: ctx.business.id, greenweb_token: encryptSecret(token) })
  if (secretError) return { error: secretError.message }
  const { error } = await ctx.supabase.from("businesses").update({ greenweb_connected: true }).eq("id", ctx.business.id)
  if (error) return { error: error.message }

  refresh()
  return { success: "Connected to Green Web." + (balance === null ? "" : ` SMS balance: Tk ${balance.toLocaleString("en-US")}.`) }
}

// ---------- Profile picture and business logo ----------

const BRANDING_BUCKET = "branding"
const IMAGE_TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" }
const MAX_IMAGE_BYTES = 2 * 1024 * 1024
const brandingKind = z.enum(["logo", "avatar"])

/** Deletes every stored file of this kind for the business except `keep` (old uploads, failed removals). */
async function clearOldBranding(ctx: Awaited<ReturnType<typeof requireBusiness>>, kind: "logo" | "avatar", keep?: string) {
  const bucket = ctx.supabase.storage.from(BRANDING_BUCKET)
  const { data } = await bucket.list(ctx.business.id, { limit: 100 })
  const stale = (data ?? [])
    .map((f) => `${ctx.business.id}/${f.name}`)
    .filter((path) => path.split("/")[1]?.startsWith(`${kind}-`) && path !== keep)
  if (stale.length) await bucket.remove(stale)
}

export type BrandingResult = { ok: true; url: string | null; message: string } | { ok: false; message: string }

/** Saves a new business logo or profile picture (already resized in the browser). */
export async function uploadBrandingAction(kind: string, formData: FormData): Promise<BrandingResult> {
  const which = brandingKind.safeParse(kind)
  if (!which.success) return { ok: false, message: "Unknown image." }
  const file = formData.get("file")
  if (!(file instanceof File) || file.size === 0) return { ok: false, message: "Choose an image first." }
  const ext = IMAGE_TYPES[file.type]
  if (!ext) return { ok: false, message: "Use a PNG, JPG or WebP image." }
  if (file.size > MAX_IMAGE_BYTES) return { ok: false, message: "That image is too big. Use one under 2 MB." }

  const ctx = await requireBusiness()
  const path = `${ctx.business.id}/${which.data}-${Date.now()}.${ext}`
  const bucket = ctx.supabase.storage.from(BRANDING_BUCKET)
  const { error: uploadError } = await bucket.upload(path, file, { contentType: file.type, cacheControl: "31536000" })
  if (uploadError) return { ok: false, message: `Could not upload: ${uploadError.message}` }
  const url = bucket.getPublicUrl(path).data.publicUrl

  const change = which.data === "logo" ? { logo_url: url } : { owner_avatar_url: url }
  const { error } = await ctx.supabase.from("businesses").update(change).eq("id", ctx.business.id)
  if (error) {
    await bucket.remove([path])
    return { ok: false, message: error.message }
  }
  // Each upload gets a new file name (so browsers never show a cached old picture); drop the old ones.
  await clearOldBranding(ctx, which.data, path)
  refresh()
  return { ok: true, url, message: which.data === "logo" ? "Logo updated." : "Profile picture updated." }
}

export async function removeBrandingAction(kind: string): Promise<BrandingResult> {
  const which = brandingKind.safeParse(kind)
  if (!which.success) return { ok: false, message: "Unknown image." }
  const ctx = await requireBusiness()
  const change = which.data === "logo" ? { logo_url: null } : { owner_avatar_url: null }
  const { error } = await ctx.supabase.from("businesses").update(change).eq("id", ctx.business.id)
  if (error) return { ok: false, message: error.message }
  await clearOldBranding(ctx, which.data)
  refresh()
  return { ok: true, url: null, message: which.data === "logo" ? "Logo removed." : "Profile picture removed." }
}

// ---------- Backups ----------

export async function backupNowAction(): Promise<{ ok: boolean; message: string }> {
  await requireBusiness()
  const result = await runBackup()
  refresh()
  return result
}
