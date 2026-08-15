import { sqliteTable, text } from "drizzle-orm/sqlite-core";

export const jobCatalogSnapshots = sqliteTable("job_catalog_snapshots", {
  id: text("id").primaryKey(),
  payload: text("payload").notNull().default(""),
  generatedAt: text("generated_at").notNull().default(""),
  leaseToken: text("lease_token"),
  leaseUntil: text("lease_until").notNull().default(""),
  lastError: text("last_error"),
  updatedAt: text("updated_at").notNull(),
});
