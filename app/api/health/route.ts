import { ensureSchema, getD1 } from "../../../db";
import { decodeSnapshot } from "../../lib/snapshot-codec";
import { missingPublicConfig } from "../../lib/public-config";

export const dynamic = "force-dynamic";

type HealthSnapshot = {
  jobs: unknown[];
  sources: Array<{
    name:string;
    ok:boolean;
    count:number;
    stale?:boolean;
    truncated?:boolean;
    attemptedAt?:string;
    lastSuccessfulAt?:string | null;
    dataAsOf?:string | null;
  }>;
  generatedAt: string;
  dataAsOf?: string;
};

export function assessCatalogHealth(snapshot: HealthSnapshot, generatedAt: string, now = Date.now(), maxAgeSeconds = 600) {
  const generatedTime = Date.parse(generatedAt);
  const ageSeconds = Number.isFinite(generatedTime)
    ? Math.max(0, Math.round((now - generatedTime) / 1000))
    : Number.POSITIVE_INFINITY;
  const healthySources = snapshot.sources.filter((source) => source.ok === true && source.stale !== true).length;
  const staleSources = snapshot.sources.filter((source) => source.stale === true).length;
  const unhealthySources = snapshot.sources
    .filter((source) => source.ok !== true || source.stale === true || source.truncated === true)
    .map((source) => source.name);
  const noFreshSources = snapshot.sources.length === 0 || healthySources === 0;
  return {
    ageSeconds,
    healthySources,
    staleSources,
    unhealthySources,
    allSourcesStale: snapshot.sources.length > 0 && staleSources === snapshot.sources.length,
    catalogReady: ageSeconds < maxAgeSeconds && snapshot.jobs.length > 0 && !noFreshSources,
  };
}

export async function GET() {
  const checkedAt = new Date().toISOString();
  try {
    await ensureSchema();
    const missingConfig = missingPublicConfig();
    const row = await getD1().prepare("SELECT payload, generated_at, lease_until, last_error FROM job_catalog_snapshots WHERE id = ?1")
      .bind("global").first<{ payload:string; generated_at:string; lease_until:string; last_error:string | null }>();
    if (!row?.payload || !row.generated_at) {
      return Response.json({ status:"warming", checkedAt, database:"ok", deploymentConfig:{ ready:missingConfig.length === 0, missing:missingConfig }, jobCatalog:"empty" }, { status:503, headers:{ "cache-control":"private, no-store" } });
    }
    const snapshot = await decodeSnapshot<HealthSnapshot>(row.payload);
    const assessment = assessCatalogHealth(snapshot, row.generated_at);
    const ready = assessment.catalogReady && missingConfig.length === 0 && !row.last_error;
    const status = ready && assessment.unhealthySources.length === 0 ? "ok" : "degraded";
    return Response.json({
      status,
      checkedAt,
      database:"ok",
      deploymentConfig:{ ready:missingConfig.length === 0, missing:missingConfig },
      jobCatalog:{
        generatedAt:row.generated_at,
        dataAsOf:snapshot.dataAsOf ?? row.generated_at,
        ageSeconds:assessment.ageSeconds,
        jobs:snapshot.jobs.length,
        sources:snapshot.sources.length,
        healthySources:assessment.healthySources,
        staleSources:assessment.staleSources,
        allSourcesStale:assessment.allSourcesStale,
        unhealthySources:assessment.unhealthySources,
        refreshLeaseActive:Boolean(row.lease_until && row.lease_until > checkedAt),
        lastError:row.last_error,
      },
    }, { status:ready ? 200 : 503, headers:{ "cache-control":"private, no-store" } });
  } catch (error) {
    console.error(JSON.stringify({ event:"health_check_failed", error:error instanceof Error ? error.message : "unknown" }));
    return Response.json({ status:"down", checkedAt, database:"unavailable" }, { status:503, headers:{ "cache-control":"private, no-store" } });
  }
}
