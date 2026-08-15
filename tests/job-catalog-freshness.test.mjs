import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { isLaunchHealthReady } from "../scripts/launch-check.mjs";

const healthy = {
  status: "ok",
  deploymentConfig: { ready:true },
  jobCatalog: {
    jobs: 120,
    sources: 9,
    healthySources: 7,
    staleSources: 2,
    allSourcesStale: false,
    lastError: null,
  },
};

test("launch gate requires at least one currently healthy source", () => {
  assert.equal(isLaunchHealthReady(healthy), true);
  assert.equal(isLaunchHealthReady({
    ...healthy,
    status:"degraded",
    jobCatalog:{ ...healthy.jobCatalog, healthySources:0, staleSources:9, allSourcesStale:true },
  }), false);
  assert.equal(isLaunchHealthReady({
    ...healthy,
    jobCatalog:{ ...healthy.jobCatalog, healthySources:0, staleSources:0, allSourcesStale:false },
  }), false);
});

test("launch gate blocks a failed refresh even when an older catalog still contains jobs", () => {
  assert.equal(isLaunchHealthReady({
    ...healthy,
    status:"degraded",
    jobCatalog:{ ...healthy.jobCatalog, lastError:"All 9 job sources failed" },
  }), false);
});

test("job refresh preserves per-source timestamps and cannot publish an all-stale snapshot", async () => {
  const source = await readFile(new URL("../app/api/jobs/route.ts", import.meta.url), "utf8");
  assert.match(source, /lastSuccessfulAt\?: string \| null/);
  assert.match(source, /dataAsOf\?: string \| null/);
  assert.match(source, /ok: false,[\s\S]{0,240}stale: true/);
  assert.match(source, /const healthySources = statuses\.filter\(isHealthySource\)\.length/);
  assert.match(source, /if \(healthySources === 0\)[\s\S]{0,160}throw new AllSourcesFailedError/);
  assert.match(source, /previous\?\.dataAsOf \?\? previous\?\.lastSuccessfulAt/);
  assert.doesNotMatch(source, /statuses\.filter\(\(item\) => item\.ok\)\.length/);
});

test("health response exposes and rejects an all-stale catalog", async () => {
  const source = await readFile(new URL("../app/api/health/route.ts", import.meta.url), "utf8");
  assert.match(source, /source\.ok === true && source\.stale !== true/);
  assert.match(source, /healthySources === 0/);
  assert.match(source, /allSourcesStale/);
  assert.match(source, /assessment\.catalogReady[\s\S]{0,100}!row\.last_error/);
});
