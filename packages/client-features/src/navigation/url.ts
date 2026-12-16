import { idSchema } from "@personal-os/domain";

/** The route families the inventory (NOH-141) assigns a typed destination. */
export type NavigationFamily =
  | "tasks"
  | "calendar"
  | "mail"
  | "finances"
  | "today"
  | "settings"
  | "shell";

export type NavigationInvalidReason =
  /** Another origin, a protocol-relative URL or credentials in the URL. */
  | "foreign-origin"
  /** A record id that is not a nohmi id. */
  | "malformed-id"
  /** A value outside the key's accepted set, or an impossible date. */
  | "malformed-value"
  /** A key that may appear once appears more than once. */
  | "ambiguous-parameter"
  /** A Settings page that does not exist. */
  | "unknown-section"
  /** Task record reasons from the pilot contract (`tasks/destination.ts`). */
  | "unsupported-path"
  | "missing-record"
  | "ambiguous-record"
  | "malformed-origin";

/** Where a person lands, and the Sonner notice they see, when a destination cannot open. */
export type NavigationRecovery = { href: string; notice: string };

/**
 * What a family parser concluded about a path it recognizes.
 * - `valid`: every key is modeled. `hold` marks a written form an adapter keeps in place even
 *   though its canonical href differs: `screen` is an Expo screen address (for example
 *   `/task-editor`) that only the Expo host serves, and `presentation` is a record link that also
 *   carries workspace view state (filters, sort) the typed destination does not model.
 * - `invalid`: a modeled key has a value the contract rejects.
 * - `unmodeled`: the path belongs to the family, but a key or subpath is not part of the typed
 *   contract. The URL is kept as written and the compatibility renderer handles it.
 */
export type FamilyParse<D> =
  | { status: "valid"; destination: D; hold?: "screen" | "presentation" }
  | { status: "invalid"; reason: NavigationInvalidReason }
  | { status: "unmodeled" };

export const placeholderOrigin = "https://nohmi.invalid";
export const unavailableLinkNotice = "This link can’t be opened in nohmi.";

export const valid = <D>(destination: D): FamilyParse<D> => ({ status: "valid", destination });
export const invalid = <D>(reason: NavigationInvalidReason): FamilyParse<D> => ({
  status: "invalid",
  reason,
});
export const unmodeled = <D>(): FamilyParse<D> => ({ status: "unmodeled" });

export const isId = (value: string) => idSchema.safeParse(value).success;

/**
 * An opaque review or decision token such as `open` or `finance-review:<id>`. A token of only dots
 * is a path segment, so it is never accepted.
 */
const token = /^(?!\.+$)[\w.:-]{1,200}$/;
export const isToken = (value: string) => token.test(value);

/** A real calendar day written as `YYYY-MM-DD`. */
export function isLocalDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T12:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function resolveUrl(input: string | URL, origin: string): URL | null {
  if (typeof input !== "string") return new URL(input.href);
  // A backslash or control character can turn a path into another host in some URL parsers.
  if (input.includes("\\") || Array.from(input).some((c) => c.charCodeAt(0) < 32)) return null;
  try {
    return new URL(input, origin);
  } catch {
    return null;
  }
}

/** Strips trailing slashes in linear time (a `/\/+$/` regex backtracks on long slash runs). */
export function trimTrailingSlashes(path: string): string {
  let end = path.length;
  while (end > 0 && path.charCodeAt(end - 1) === 47) end -= 1;
  return path.slice(0, end);
}

export const normalizedPath = (pathname: string) => trimTrailingSlashes(pathname) || "/";

/**
 * Reads the keys a shape models. Returns `"unmodeled"` when any other key is present and
 * `"ambiguous"` when a single-value key repeats. Repeatable keys are returned through `all`.
 */
export function readKeys<K extends string>(
  params: URLSearchParams,
  keys: readonly K[],
  repeatable: readonly K[] = [],
):
  | { one: Partial<Record<K, string>>; all: Partial<Record<K, string[]>> }
  | "unmodeled"
  | "ambiguous" {
  const accepted = new Set<string>(keys);
  if ([...params.keys()].some((key) => !accepted.has(key))) return "unmodeled";
  const one: Partial<Record<K, string>> = {};
  const all: Partial<Record<K, string[]>> = {};
  for (const key of keys) {
    const values = params.getAll(key);
    if (values.length === 0) continue;
    if (repeatable.includes(key)) all[key] = values;
    else if (values.length > 1) return "ambiguous";
    else one[key] = values[0];
  }
  return { one, all };
}

/** Builds `path?query` from ordered entries, leaving out absent values. */
export function href(path: string, entries: Array<[string, string | undefined]>): string {
  const params = new URLSearchParams();
  for (const [key, value] of entries) if (value !== undefined) params.append(key, value);
  return params.size ? `${path}?${params}` : path;
}

/**
 * The review item a legacy `/{workspace}/review` link names, with the same precedence the web
 * redirect uses (`apps/web/src/app.tsx`, `LegacyReviewRedirect`).
 */
function legacyReviewToken(
  params: URLSearchParams,
  workspace: "calendar" | "mail" | "finances",
): string {
  const item = params.get("item") ?? params.get("case");
  const question = params.get("question");
  const approval = params.get("approval");
  const contextual = params.get("contextualQuestion");
  if (item) return `finance-review:${item}`;
  if (contextual) return `finance-contextual:${contextual}`;
  if (question) return `${workspace === "mail" ? "mail-question" : "finance-question"}:${question}`;
  if (approval) return `finance-approval:${approval}`;
  return "open";
}

const legacyReviewKeys = ["item", "case", "question", "approval", "contextualQuestion"] as const;

/** Reads a legacy `/{workspace}/review` query into its review token, or why it cannot. */
export function parseLegacyReview<D>(
  params: URLSearchParams,
  workspace: "calendar" | "mail" | "finances",
  build: (review: string) => D,
): FamilyParse<D> {
  const read = readKeys(params, legacyReviewKeys);
  if (read === "unmodeled") return unmodeled();
  if (read === "ambiguous") return invalid("ambiguous-parameter");
  if (![...params.values()].every(isToken)) return invalid("malformed-id");
  return valid(build(legacyReviewToken(params, workspace)));
}
