import "server-only"

import { del, get, list, put } from "@vercel/blob"
import { gzipSync } from "node:zlib"

import type { BusinessContext } from "@/lib/dal"

import { jobContext, recordRun } from "./context"

const FOLDER = "backups/"
const KEEP_DAYS = 30
const PAGE = 1000
export const BACKUP_FILE = /^dakghor-\d{4}-\d{2}-\d{2}-\d{6}\.json\.gz$/

/** Reads every row of every table, and fails if any table comes back short of its row count. */
async function readEverything({ supabase }: BusinessContext) {
  const { data: tables, error } = await supabase.rpc("backup_tables")
  if (error) throw error
  const out: Record<string, unknown[]> = {}
  let rows = 0
  for (const { table_name, key_column, row_count } of tables) {
    const all: unknown[] = []
    for (let from = 0; ; from += PAGE) {
      const { data, error: readError } = await supabase
        .from(table_name as "orders")
        .select("*")
        .order(key_column as "id")
        .range(from, from + PAGE - 1)
      if (readError) throw new Error(`${table_name}: ${readError.message}`)
      all.push(...data)
      if (data.length < PAGE) break
    }
    // The count was taken first and rows are only ever added, so fewer rows means something is missing.
    if (all.length < Number(row_count)) {
      throw new Error(`${table_name}: read ${all.length} of ${row_count} rows, so this backup is not complete.`)
    }
    out[table_name] = all
    rows += all.length
  }
  return { tables: out, rows }
}

/** Keeps the last 30 days, plus the first backup of every month. */
async function removeOld() {
  const { blobs } = await list({ prefix: FOLDER, limit: 1000 })
  const cutoff = Date.now() - KEEP_DAYS * 24 * 60 * 60 * 1000
  const seenMonths = new Set<string>()
  const old: string[] = []
  for (const blob of blobs.sort((a, b) => a.pathname.localeCompare(b.pathname))) {
    const month = blob.pathname.slice(`${FOLDER}dakghor-`.length, `${FOLDER}dakghor-`.length + 7)
    const firstOfMonth = !seenMonths.has(month)
    seenMonths.add(month)
    if (!firstOfMonth && blob.uploadedAt.getTime() < cutoff) old.push(blob.url)
  }
  if (old.length) await del(old)
}

/** Saves the whole database as one compressed file in private storage. Saved API secrets stay encrypted in it. */
export async function runBackup(): Promise<{ ok: boolean; message: string }> {
  const ctx = await jobContext()
  try {
    const createdAt = new Date().toISOString()
    const { tables, rows } = await readEverything(ctx)
    const body = gzipSync(JSON.stringify({ app: "dakghor-os", version: 1, createdAt, tables }))
    const file = `dakghor-${createdAt.slice(0, 10)}-${createdAt.slice(11, 19).replaceAll(":", "")}.json.gz`
    await put(FOLDER + file, body, { access: "private", contentType: "application/gzip", addRandomSuffix: false })
    const message = `Saved ${rows.toLocaleString("en-US")} rows from ${Object.keys(tables).length} tables.`
    await recordRun(ctx, { job: "backup", ok: true, message, file, file_bytes: body.length })
    await removeOld().catch((e) => console.error("[backup] could not remove old files", e))
    return { ok: true, message }
  } catch (e) {
    console.error("[backup]", e)
    const message = e instanceof Error ? e.message : ((e as { message?: string })?.message ?? "Unknown error")
    await recordRun(ctx, { job: "backup", ok: false, message })
    return { ok: false, message }
  }
}

export async function openBackup(file: string) {
  if (!BACKUP_FILE.test(file)) return null
  const result = await get(FOLDER + file, { access: "private" })
  return result?.statusCode === 200 ? result.stream : null
}
