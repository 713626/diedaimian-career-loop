import type { MetadataRoute } from "next";
import { missingPublicConfig, publicConfig } from "./lib/public-config";

export default function sitemap(): MetadataRoute.Sitemap {
  if (missingPublicConfig().length > 0) return [];
  const base = publicConfig.siteUrl.replace(/\/$/, "");
  const modified = new Date();
  return ["", "/case-study", "/privacy", "/terms", "/sources"].map((path) => ({
    url:`${base}${path}`,
    lastModified:modified,
    changeFrequency:path ? "monthly" as const : "daily" as const,
    priority:path ? 0.4 : 1,
  }));
}
