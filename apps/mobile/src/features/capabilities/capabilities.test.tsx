// @vitest-environment jsdom


import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useServerCapability } from "./capabilities";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
const h = vi.hoisted(() => ({
  owner: "owner-a" as string | undefined,
  read: vi.fn(),
}));
vi.mock("../auth/context", () => ({
  useAuth: () => ({
    state: { user: h.owner ? { id: h.owner } : null },
    session: { api: () => ({ getServerCapabilities: h.read }) },
  }),
}));

function wrapper({ children }: PropsWithChildren) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

afterEach(() => {
  h.owner = "owner-a";
  h.read.mockReset();
});

describe("useServerCapability", () => {
  it("answers from the server's feature keys", async () => {
    h.read.mockResolvedValue({ release: { sha: null }, features: ["finance.glance"] });
    const glance = renderHook(() => useServerCapability("finance.glance"), { wrapper });
    expect(glance.result.current).toBeUndefined();
    await waitFor(() => expect(glance.result.current).toBe(true));
    const rollover = renderHook(() => useServerCapability("finance.rollover"), { wrapper });
    await waitFor(() => expect(rollover.result.current).toBe(false));
  });

  it("treats a failed read as no gated features and waits for a signed-in owner", async () => {
    h.read.mockRejectedValue(new Error("offline"));
    const failed = renderHook(() => useServerCapability("finance.glance"), { wrapper });
    await waitFor(() => expect(failed.result.current).toBe(false));
    h.owner = undefined;
    const signedOut = renderHook(() => useServerCapability("finance.glance"), { wrapper });
    expect(signedOut.result.current).toBeUndefined();
  });
});
