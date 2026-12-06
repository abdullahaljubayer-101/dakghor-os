"use client"

import {
  BuildingIcon,
  CheckCircle2Icon,
  CircleDashedIcon,
  ExternalLinkIcon,
  Loader2Icon,
  PlugIcon,
  ShieldIcon,
  UserIcon,
} from "lucide-react"
import { useActionState, useEffect, useRef, useState, type ReactNode } from "react"
import { toast } from "sonner"

import { FormError, FormField } from "@/components/form-field"
import { Button } from "@/components/ui/button"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import type { FormState } from "@/lib/validation"

import {
  saveShopifyAction,
  saveSteadfastAction,
  updateBusinessAction,
  updateOwnerAction,
  updatePasswordAction,
} from "./actions"
import { ImageUpload } from "./image-upload"

interface SettingsData {
  name: string
  website: string
  invoiceFooter: string
  ownerName: string
  email: string
  pendingEmail: string | null
  shopifyStoreDomain: string
  shopifyClientId: string
  shopifyConnected: boolean
  steadfastConnected: boolean
  hasShopifySecret: boolean
  hasSteadfastKeys: boolean
  logoUrl: string | null
  avatarUrl: string | null
}

export const SETTINGS_TABS = ["profile", "business", "integrations", "security"] as const
export type SettingsTab = (typeof SETTINGS_TABS)[number]

type Action = (prev: FormState, formData: FormData) => Promise<FormState>

/** Title and description on the left, the form on the right (stacked on phones). */
function Section({
  title,
  description,
  badge,
  children,
}: {
  title: string
  description?: ReactNode
  badge?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="grid gap-4 border-b py-8 first:pt-2 last:border-b-0 md:grid-cols-[minmax(0,15rem)_1fr] md:gap-10">
      <div className="grid content-start gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-semibold">{title}</h2>
          {badge}
        </div>
        {description && <div className="text-sm text-muted-foreground">{description}</div>}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  )
}

/** A section with its own form, inline errors and a success toast. */
function SettingsCard({
  title,
  description,
  action,
  submitLabel,
  badge,
  resetOnSuccess,
  children,
}: {
  title: string
  description: ReactNode
  action: Action
  submitLabel: string
  badge?: ReactNode
  resetOnSuccess?: boolean
  children: (state: FormState) => ReactNode
}) {
  const [state, formAction, pending] = useActionState(action, {})
  const formRef = useRef<HTMLFormElement>(null)

  useEffect(() => {
    if (state.success) {
      toast.success(state.success)
      if (resetOnSuccess) formRef.current?.reset()
    }
  }, [state, resetOnSuccess])

  return (
    <Section title={title} description={description} badge={badge}>
      <form ref={formRef} action={formAction} className="grid max-w-xl gap-4">
        <FormError message={state.error} />
        {children(state)}
        <div className="flex justify-end pt-1">
          <Button type="submit" disabled={pending}>
            {pending && <Loader2Icon className="animate-spin" />}
            {pending ? "Saving…" : submitLabel}
          </Button>
        </div>
      </form>
    </Section>
  )
}

function ConnectionBadge({ connected }: { connected: boolean }) {
  return connected ? (
    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700 ring-1 ring-emerald-600/20 ring-inset">
      <CheckCircle2Icon className="size-3.5" />
      Connected
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
      <CircleDashedIcon className="size-3.5" />
      Not connected
    </span>
  )
}

const TAB_META: Record<SettingsTab, { label: string; icon: typeof UserIcon }> = {
  profile: { label: "Profile", icon: UserIcon },
  business: { label: "Business", icon: BuildingIcon },
  integrations: { label: "Integrations", icon: PlugIcon },
  security: { label: "Security", icon: ShieldIcon },
}

export function SettingsForms({ business, initialTab }: { business: SettingsData; initialTab: SettingsTab }) {
  const [tab, setTab] = useState<SettingsTab>(initialTab)
  function choose(value: unknown) {
    if (!SETTINGS_TABS.includes(value as SettingsTab)) return
    setTab(value as SettingsTab)
    // Keep the tab in the address so a reload or a shared link opens it.
    const url = new URL(location.href)
    url.searchParams.set("tab", value as string)
    history.replaceState(null, "", url)
  }

  return (
    <Tabs value={tab} onValueChange={choose} className="gap-0">
      <TabsList variant="line" className="h-auto w-full justify-start gap-4 overflow-x-auto border-b px-0 pb-0">
        {SETTINGS_TABS.map((value) => {
          const { label, icon: Icon } = TAB_META[value]
          return (
            <TabsTrigger
              key={value}
              value={value}
              className="flex-none rounded-none border-0 border-b-2 border-transparent px-1 pb-2.5 data-active:border-foreground"
            >
              <Icon />
              {label}
            </TabsTrigger>
          )
        })}
      </TabsList>

      <TabsContent value="profile" className="pt-4">
        <Section title="Profile picture" description="Shown next to your name in the sidebar.">
          <ImageUpload
            kind="avatar"
            url={business.avatarUrl}
            fallback={business.ownerName || business.email}
            hint="PNG, JPG or WebP. It's cropped to a square."
          />
        </Section>
        {ownerSection(business)}
      </TabsContent>

      <TabsContent value="business" className="pt-4">
        <Section title="Logo" description="Shown at the top of the sidebar and on the phone menu.">
          <ImageUpload
            kind="logo"
            url={business.logoUrl}
            fallback={business.name}
            hint="PNG, JPG or WebP. A square logo looks best."
          />
        </Section>
        {businessSection(business)}
      </TabsContent>

      <TabsContent value="integrations" className="pt-4">
        {integrationSections(business)}
      </TabsContent>

      <TabsContent value="security" className="pt-4">
        {passwordSection()}
      </TabsContent>
    </Tabs>
  )
}

function businessSection(business: SettingsData) {
  return (
    <SettingsCard
      title="Business info"
      description="The website and footer are printed on your invoices."
      action={updateBusinessAction}
      submitLabel="Save"
    >
      {(s) => (
        <>
          <FormField
            id="name"
            label="Company name"
            defaultValue={business.name}
            required
            maxLength={120}
            error={s.fieldErrors?.name}
          />
          <FormField
            id="website"
            label="Website (optional)"
            placeholder="e.g. lumpybumpy.shop"
            defaultValue={business.website}
            maxLength={200}
            error={s.fieldErrors?.website}
          />
          <FormField
            id="invoiceFooter"
            label="Invoice footer (optional)"
            placeholder="e.g. Thank you for shopping with us!"
            defaultValue={business.invoiceFooter}
            maxLength={200}
            error={s.fieldErrors?.invoiceFooter}
          />
        </>
      )}
    </SettingsCard>
  )
}

function ownerSection(business: SettingsData) {
  return (
    <SettingsCard
      title="Your info"
      description="Changing your email sends confirmation links to both addresses."
      action={updateOwnerAction}
      submitLabel="Save"
    >
      {(s) => (
        <>
          <FormField
            id="ownerName"
            label="Your name"
            defaultValue={business.ownerName}
            required
            maxLength={120}
            error={s.fieldErrors?.ownerName}
          />
          <FormField
            id="email"
            label="Email"
            type="email"
            defaultValue={business.email}
            required
            error={s.fieldErrors?.email}
            hint={business.pendingEmail ? `Waiting for confirmation of ${business.pendingEmail}.` : undefined}
          />
        </>
      )}
    </SettingsCard>
  )
}

function passwordSection() {
  return (
    <SettingsCard
      title="Password"
      description="Use at least 8 characters."
      action={updatePasswordAction}
      submitLabel="Change password"
      resetOnSuccess
    >
      {(s) => (
        <>
          <FormField
            id="password"
            label="New password"
            type="password"
            autoComplete="new-password"
            required
            minLength={8}
            maxLength={72}
            error={s.fieldErrors?.password}
          />
          <FormField
            id="confirmPassword"
            label="Confirm new password"
            type="password"
            autoComplete="new-password"
            required
            error={s.fieldErrors?.confirmPassword}
          />
        </>
      )}
    </SettingsCard>
  )
}

function integrationSections(business: SettingsData) {
  return (
    <>
      <SettingsCard
        title="Shopify"
        badge={<ConnectionBadge connected={business.shopifyConnected} />}
        description={
          <>
            From your app in the Shopify Dev Dashboard (Settings → Credentials). The app needs the scopes{" "}
            <code className="text-xs">
              read_orders, read_all_orders, write_orders, write_order_edits, read_fulfillments, write_fulfillments,
              read_merchant_managed_fulfillment_orders, write_merchant_managed_fulfillment_orders
            </code>{" "}
            and protected customer data (name, email, phone, address).{" "}
            <a
              href="https://shopify.dev/docs/apps/build/authentication-authorization/client-credentials-grant"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-0.5 underline underline-offset-4"
            >
              Guide
              <ExternalLinkIcon className="size-3" />
            </a>
          </>
        }
        action={saveShopifyAction}
        submitLabel={business.shopifyConnected ? "Save and test" : "Connect"}
        resetOnSuccess={false}
      >
        {(s) => (
          <>
            <FormField
              id="storeDomain"
              label="Store domain"
              placeholder="yourstore.myshopify.com"
              defaultValue={business.shopifyStoreDomain}
              required
              autoComplete="off"
              error={s.fieldErrors?.storeDomain}
            />
            <FormField
              id="clientId"
              label="Client ID"
              defaultValue={business.shopifyClientId}
              required
              autoComplete="off"
              error={s.fieldErrors?.clientId}
            />
            <FormField
              id="clientSecret"
              label="Client Secret"
              type="password"
              autoComplete="off"
              placeholder={business.hasShopifySecret ? "Saved. Leave empty to keep it." : ""}
              required={!business.hasShopifySecret}
              error={s.fieldErrors?.clientSecret}
            />
          </>
        )}
      </SettingsCard>

      <SettingsCard
        title="Steadfast"
        badge={<ConnectionBadge connected={business.steadfastConnected} />}
        description={
          <>
            From your Steadfast merchant dashboard →{" "}
            <a
              href="https://steadfast.com.bd/user/api"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-0.5 underline underline-offset-4"
            >
              API
              <ExternalLinkIcon className="size-3" />
            </a>
            . Keys are encrypted before they are saved.
          </>
        }
        action={saveSteadfastAction}
        submitLabel={business.steadfastConnected ? "Save and test" : "Connect"}
      >
        {(s) => (
          <>
            <FormField
              id="apiKey"
              label="API key"
              type="password"
              autoComplete="off"
              placeholder={business.hasSteadfastKeys ? "Saved. Leave empty to keep it." : ""}
              required={!business.hasSteadfastKeys}
              error={s.fieldErrors?.apiKey}
            />
            <FormField
              id="secretKey"
              label="Secret key"
              type="password"
              autoComplete="off"
              placeholder={business.hasSteadfastKeys ? "Saved. Leave empty to keep it." : ""}
              required={!business.hasSteadfastKeys}
              error={s.fieldErrors?.secretKey}
            />
          </>
        )}
      </SettingsCard>
    </>
  )
}
