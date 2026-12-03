"use client"

import { CheckCircle2Icon, CircleDashedIcon, ExternalLinkIcon } from "lucide-react"
import { useActionState, useEffect, useRef, type ReactNode } from "react"
import { toast } from "sonner"

import { FormError, FormField } from "@/components/form-field"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import type { FormState } from "@/lib/validation"

import {
  saveShopifyAction,
  saveSteadfastAction,
  updateBusinessAction,
  updateOwnerAction,
  updatePasswordAction,
} from "./actions"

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
}

type Action = (prev: FormState, formData: FormData) => Promise<FormState>

/** A card with its own form, inline errors and a success toast. */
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
    <Card>
      <form ref={formRef} action={formAction} className="grid gap-6">
        <CardHeader>
          <div className="flex items-start justify-between gap-3">
            <CardTitle>{title}</CardTitle>
            {badge}
          </div>
          <CardDescription>{description}</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <FormError message={state.error} />
          {children(state)}
        </CardContent>
        <CardFooter className="justify-end">
          <Button type="submit" disabled={pending}>
            {pending ? "Saving…" : submitLabel}
          </Button>
        </CardFooter>
      </form>
    </Card>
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

export function SettingsForms({ business }: { business: SettingsData }) {
  return (
    <div className="grid gap-6">
      <SettingsCard
        title="Business info"
        description="The website and footer are printed on your invoices."
        action={updateBusinessAction}
        submitLabel="Save"
      >
        {(s) => (
          <>
            <FormField id="name" label="Company name" defaultValue={business.name} required maxLength={120} error={s.fieldErrors?.name} />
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

      <SettingsCard
        title="Owner info"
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
    </div>
  )
}
