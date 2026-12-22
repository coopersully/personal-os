import type { User } from "@personal-os/domain";
import { QueryClient } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { nameAccount } from "./account-identity";

afterEach(() => vi.useRealTimers());

it("keeps the signed-in account in the cache for as long as the cache lives", () => {
  vi.useFakeTimers();
  const user = { id: "10000000-0000-4000-8000-000000000001" } as User;
  const client = nameAccount(
    new QueryClient({ defaultOptions: { queries: { gcTime: 300_000 } } }),
    user,
  );
  vi.advanceTimersByTime(24 * 60 * 60_000);
  expect(client.getQueryData(["me"])).toEqual(user);
});
