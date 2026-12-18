/**
 * The public site that serves nohmi's static documents (policies, docs, support). They are not
 * part of the app bundle, so a development server or another app origin links here for them.
 */
export const publicSiteOrigin = "https://nohmi.coopersully.me";

/** The public address of a static document such as `privacy` or `/docs/guide/`. */
export function publicDocumentUrl(path: string): string {
  const trimmed = path.replace(/^\/+|\/+$/g, "");
  return `${publicSiteOrigin}/${trimmed}/`;
}
