/** Public origin of this app. No trailing slash. Tracking and unsubscribe links are built from it. */
export function siteUrl(): string {
  const url = process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || `http://localhost:${process.env.PORT || 3000}`
  return url.replace(/\/+$/, "")
}

export function siteName(): string {
  return process.env.NEXT_PUBLIC_SITE_NAME || "Outflow"
}
