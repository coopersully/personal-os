/*
 * Client capability states (NOH-75). Every route or action a renderer exposes declares
 * exactly one of these per platform; there is no sixth state and no implicit default.
 *
 * - native: complete in this renderer, reads and writes.
 * - read-only: this renderer shows the data but sends changes elsewhere.
 * - web-handoff: this renderer opens the browser experience for the whole flow.
 * - deferred: planned for this renderer, not yet available; say so, do not hide it.
 * - unsupported: will not exist in this renderer by design.
 */
export const CLIENT_CAPABILITY_STATES = [
  "native",
  "read-only",
  "web-handoff",
  "deferred",
  "unsupported",
] as const;
export type ClientCapabilityState = (typeof CLIENT_CAPABILITY_STATES)[number];

export const CLIENT_PLATFORMS = ["web", "ios", "mac"] as const;
export type ClientPlatform = (typeof CLIENT_PLATFORMS)[number];

export function isClientCapabilityState(value: unknown): value is ClientCapabilityState {
  return (CLIENT_CAPABILITY_STATES as readonly unknown[]).includes(value);
}

/** Parses an untrusted state, such as a server-declared capability, or throws. */
export function parseClientCapabilityState(value: unknown): ClientCapabilityState {
  if (!isClientCapabilityState(value)) {
    throw new TypeError(`Unknown client capability state: ${String(value)}.`);
  }
  return value;
}

export type CapabilityMatrix = Readonly<Record<ClientPlatform, ClientCapabilityState>>;

/** Validates that a capability names a known state for every platform. */
export function defineCapability(matrix: Record<ClientPlatform, unknown>): CapabilityMatrix {
  const entries = CLIENT_PLATFORMS.map(
    (platform) => [platform, parseClientCapabilityState(matrix[platform])] as const,
  );
  return Object.freeze(
    Object.fromEntries(entries) as Record<ClientPlatform, ClientCapabilityState>,
  );
}

export type CapabilityPresentation =
  | { kind: "available"; canRead: true; canWrite: boolean }
  | { kind: "handoff" }
  | { kind: "unavailable"; reason: "deferred" | "unsupported" };

/** What a renderer may do with a capability in `state`. */
export function capabilityPresentation(state: ClientCapabilityState): CapabilityPresentation {
  switch (state) {
    case "native":
      return { kind: "available", canRead: true, canWrite: true };
    case "read-only":
      return { kind: "available", canRead: true, canWrite: false };
    case "web-handoff":
      return { kind: "handoff" };
    case "deferred":
    case "unsupported":
      return { kind: "unavailable", reason: state };
  }
}
