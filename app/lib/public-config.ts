export const publicConfig = {
  operatorName: process.env.NEXT_PUBLIC_OPERATOR_NAME?.trim() ?? "",
  privacyContact: process.env.NEXT_PUBLIC_PRIVACY_CONTACT?.trim() ?? "",
  siteUrl: process.env.NEXT_PUBLIC_SITE_URL?.trim() ?? "",
};

export function missingPublicConfig() {
  const issues = Object.entries(publicConfig).filter(([,value]) => !value).map(([key]) => key);
  if (publicConfig.siteUrl) {
    try {
      const url = new URL(publicConfig.siteUrl);
      if (url.protocol !== "https:") issues.push("siteUrlMustUseHttps");
    } catch { issues.push("siteUrlInvalid"); }
  }
  return issues;
}

export function publicBaseUrl() {
  try { return new URL(publicConfig.siteUrl); }
  catch { return new URL("http://localhost:3000"); }
}
