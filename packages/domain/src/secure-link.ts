/**
 * An https address with a host and no credentials, or null. Join links are opened only through this,
 * including ones an older or cached reply still carries.
 */
export function secureLink(raw: string | null | undefined): string | null {
  const value = raw?.trim();
  if (!value || /\s/.test(value)) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname && !url.username && !url.password
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}
