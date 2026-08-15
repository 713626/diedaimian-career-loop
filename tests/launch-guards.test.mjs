import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("job catalog uses persistent D1 snapshots and a global refresh lease", async () => {
  const [route, schema] = await Promise.all([read("app/api/jobs/route.ts"), read("db/schema.ts")]);
  assert.match(route, /acquireRefreshLease/);
  assert.match(route, /persistSnapshot/);
  assert.match(route, /ensureSchema/);
  assert.match(schema, /jobCatalogSnapshots/);
});

test("public launch surfaces and runtime security controls exist", async () => {
  const [worker, health, privacy, terms, sources, robots] = await Promise.all([
    read("worker/index.ts"), read("app/api/health/route.ts"), read("app/privacy/page.tsx"),
    read("app/terms/page.tsx"), read("app/sources/page.tsx"), read("app/robots.ts"),
  ]);
  assert.match(worker, /content-security-policy/);
  assert.match(worker, /strict-transport-security/);
  assert.match(health, /deploymentConfig/);
  assert.match(privacy, /不会把这些求职数据上传到服务端/);
  assert.match(terms, /不构成承诺/);
  assert.match(sources, /全站共享一份持久化职位快照/);
  assert.match(robots, /disallow/);
});

test("public baseline migration contains no removed account workspace", async () => {
  const migration = await read("drizzle/0000_job_catalog_baseline.sql");
  assert.match(migration, /job_catalog_snapshots/);
  assert.doesNotMatch(migration, /career_workspaces|api_rate_limits|user_id/);
});
