/**
 * Validate an external URL before rendering inside an <a href> tag.
 * Only allows http: and https: protocols to block javascript: / data: schemes.
 */
export function safeExternalUrl(raw?: string | null): string | null {
  const s = String(raw ?? "").trim();
  if (!s) return null;
  try {
    const u = new URL(s);
    if (u.protocol === "http:" || u.protocol === "https:") {
      return u.toString();
    }
    return null;
  } catch {
    return null;
  }
}
