import { pathToFileURL } from "node:url";

export function isLaunchHealthReady(health) {
  const catalog = health?.jobCatalog;
  return Boolean(
    health
    && health.status !== "down"
    && health.deploymentConfig?.ready === true
    && catalog
    && Number(catalog.jobs) > 0
    && Number(catalog.sources) > 0
    && Number(catalog.healthySources) > 0
    && catalog.allSourcesStale !== true
    && !catalog.lastError
  );
}

export async function runLaunchCheck() {
  const required = ["NEXT_PUBLIC_OPERATOR_NAME", "NEXT_PUBLIC_PRIVACY_CONTACT", "NEXT_PUBLIC_SITE_URL"];
  const missing = required.filter((name) => !process.env[name]?.trim());

  if (missing.length) {
    console.error(`Launch blocked: missing ${missing.join(", ")}`);
    return 1;
  }

  let site;
  try { site = new URL(process.env.NEXT_PUBLIC_SITE_URL); }
  catch {
    console.error("Launch blocked: NEXT_PUBLIC_SITE_URL is not a valid URL.");
    return 1;
  }
  if (site.protocol !== "https:") {
    console.error("Launch blocked: NEXT_PUBLIC_SITE_URL must use HTTPS.");
    return 1;
  }

  const checkUrl = process.env.LAUNCH_CHECK_URL?.trim();
  if (!checkUrl) {
    console.log("Deployment configuration is complete. Set LAUNCH_CHECK_URL after deployment to verify live routes.");
    return 0;
  }

  const origin = new URL(checkUrl).origin;
  const checks = [
    { path:"/", type:"text/html" },
    { path:"/case-study", type:"text/html" },
    { path:"/privacy", type:"text/html" },
    { path:"/terms", type:"text/html" },
    { path:"/sources", type:"text/html" },
    { path:"/api/health", type:"application/json" },
  ];

  for (const check of checks) {
    const response = await fetch(new URL(check.path, origin), { redirect:"error" });
    const contentType = response.headers.get("content-type") ?? "";
    if (!response.ok || !contentType.includes(check.type)) {
      console.error(`Launch blocked: ${check.path} returned ${response.status} ${contentType}`);
      return 1;
    }
    if (!response.headers.get("content-security-policy")) {
      console.error(`Launch blocked: ${check.path} has no Content-Security-Policy header.`);
      return 1;
    }
    if (!response.headers.get("strict-transport-security")) {
      console.error(`Launch blocked: ${check.path} has no Strict-Transport-Security header.`);
      return 1;
    }
    if (check.path === "/api/health") {
      const health = await response.json();
      if (!isLaunchHealthReady(health)) {
        console.error(`Launch blocked: health check is not ready: ${JSON.stringify(health)}`);
        return 1;
      }
    }
  }

  console.log(`Launch verification passed for ${origin}`);
  return 0;
}

const entryPath = process.argv[1] ? pathToFileURL(process.argv[1]).href : "";
if (import.meta.url === entryPath) process.exitCode = await runLaunchCheck();
