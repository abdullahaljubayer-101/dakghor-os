import { z } from "zod"

export const passwordSchema = z.string().min(8, "Use at least 8 characters.").max(72, "Use at most 72 characters.")

export interface FormState {
  error?: string
  success?: string
  fieldErrors?: Record<string, string>
}

export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {}
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "form")
    out[key] ??= issue.message
  }
  return out
}
