import { env } from "cloudflare:workers";
import { drizzle } from "drizzle-orm/d1";
import * as schema from "./schema";

export function getDb() {
  if (!env.DB) {
    throw new Error(
      "Cloudflare D1 binding `DB` is unavailable. Set the `d1` field in .openai/hosting.json to `DB` or let your control plane inject the real binding values before using the database."
    );
  }

  return drizzle(env.DB, { schema });
}

export function getD1() {
  if (!env.DB) throw new Error("Cloudflare D1 binding `DB` is unavailable.");
  return env.DB;
}

let schemaReady: Promise<void> | null = null;

export async function ensureSchema() {
  if (!schemaReady) {
    schemaReady = (async () => {
      const d1 = getD1();
      await d1.batch([
        d1.prepare(`CREATE TABLE IF NOT EXISTS job_catalog_snapshots (
          id TEXT PRIMARY KEY NOT NULL,
          payload TEXT NOT NULL DEFAULT '',
          generated_at TEXT NOT NULL DEFAULT '',
          lease_token TEXT,
          lease_until TEXT NOT NULL DEFAULT '',
          last_error TEXT,
          updated_at TEXT NOT NULL
        )`),
      ]);
    })().catch((error) => {
      schemaReady = null;
      throw error;
    });
  }
  await schemaReady;
}
