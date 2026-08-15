import type { MetadataRoute } from "next";
import { missingPublicConfig, publicConfig } from "./lib/public-config";

export default function robots(): MetadataRoute.Robots {
  const ready = missingPublicConfig().length === 0;
  return {
    rules: ready ? { userAgent:"*", allow:"/" } : { userAgent:"*", disallow:"/" },
    sitemap: ready ? `${publicConfig.siteUrl.replace(/\/$/, "")}/sitemap.xml` : undefined,
  };
}
