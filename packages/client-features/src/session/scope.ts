/** Authenticated account and API server whose records a cached read belongs to. */
export type ClientSessionScope = Readonly<{ accountId: string; origin: string }>;

/** Returns null until both the signed-in account and the server origin are known. */
export function clientSessionScope(input: {
  accountId: string | null | undefined;
  origin: string | null | undefined;
}): ClientSessionScope | null {
  if (!input.accountId || !input.origin) return null;
  return { accountId: input.accountId, origin: new URL(input.origin).origin };
}

export function sameClientSessionScope(
  left: ClientSessionScope | null | undefined,
  right: ClientSessionScope | null | undefined,
): boolean {
  return !!left && !!right && left.accountId === right.accountId && left.origin === right.origin;
}

/** True for a plain `{ accountId, origin }` value as stored inside a scoped query key. */
export function isClientSessionScope(value: unknown): value is ClientSessionScope {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return (
    Object.keys(record).length === 2 &&
    typeof record.accountId === "string" &&
    typeof record.origin === "string"
  );
}

/** Raised when a response returns after its account or server stopped being current. */
export class ClientScopeChangedError extends Error {
  public constructor(message = "Your account changed before this loaded.") {
    super(message);
    this.name = "ClientScopeChangedError";
  }
}
