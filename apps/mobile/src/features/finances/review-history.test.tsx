// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { ReviewHistory } from "./review-backlog";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
const h = vi.hoisted(() => ({ api: { listFinanceReviewHistory: vi.fn() } }));
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  useWindowDimensions: () => ({ width: 390, height: 844, fontScale: 1, scale: 3 }),
}));
vi.mock("react-native-svg", () => import("../../../test/svg"));
vi.mock("expo-crypto", () => ({ randomUUID: () => crypto.randomUUID() }));
vi.mock("expo-router", () => ({
  router: {},
  useFocusEffect: vi.fn(),
  Stack: { Screen: () => null },
}));
vi.mock("sonner-native", () => ({ toast: { dismiss: vi.fn(), error: vi.fn() } }));
vi.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
vi.mock("../../components/app-toaster", () => ({ AppToaster: () => null }));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../../components/screen", () => ({
  Screen: ({ children }: PropsWithChildren) => <main>{children}</main>,
}));
vi.mock("../auth/context", () => ({
  useAuth: () => ({
    state: { status: "signedIn", user: { id: "owner", planningTimezone: "America/New_York" } },
    session: { api: () => h.api, epoch: () => 1 },
  }),
}));
afterEach(cleanup);

it("dates an evening review on the person's own day", async () => {
  h.api.listFinanceReviewHistory.mockResolvedValue({
    items: [
      {
        id: "review",
        reason: "uncertain_category",
        status: "resolved",
        firstSeenAt: "2026-11-04T12:00:00.000Z",
        // Nine in the evening on November 5 in New York.
        resolvedAt: "2026-11-06T02:00:00.000Z",
        context: { merchant: "Corner Market" },
      },
    ],
    nextCursor: null,
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ReviewHistory />
    </QueryClientProvider>,
  );
  await screen.findByText("Corner Market");
  expect(screen.getByText(/· Nov 5$/)).toBeTruthy();
});
