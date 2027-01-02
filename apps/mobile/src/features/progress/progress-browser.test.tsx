// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { type PropsWithChildren, useEffect } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { progressFixture } from "./progress-fixture";
import { WorkspaceProgressPage } from "./workspace-page";

vi.mock("../../components/workspace-chrome", () => import("../../../test/workspace-chrome"));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
const h = vi.hoisted(() => ({
  toast: Object.assign(vi.fn(), {
    loading: vi.fn(() => "toast"),
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    dismiss: vi.fn(),
  }),
  width: 1240,
  params: {} as Record<string, string>,
  stored: new Map<string, string>(),
  router: {
    navigate: vi.fn(),
    push: vi.fn(),
    canGoBack: vi.fn(() => true),
    replace: vi.fn(),
    setParams: vi.fn(),
    back: vi.fn(),
  },
  api: {} as Record<string, ReturnType<typeof vi.fn>>,
}));
vi.mock("../../components/header-page", () => ({ useWorkspaceHeader: vi.fn() }));
vi.mock("react-native", async () => {
  const native = await import("../../../test/native");
  // Drawings wait for their width, which the browser stand-in never measures.
  const View = ({
    onLayout,
    ...props
  }: Parameters<typeof native.View>[0] & { onLayout?: (event: unknown) => void }) => {
    // biome-ignore lint/correctness/useExhaustiveDependencies: a view is measured once.
    useEffect(() => {
      onLayout?.({ nativeEvent: { layout: { width: h.width, height: 100 } } });
    }, []);
    return <native.View {...props} />;
  };
  return {
    ...native,
    View,
    Platform: { OS: "web" },
    Alert: { alert: vi.fn() },
    AppState: { currentState: "active", addEventListener: () => ({ remove: vi.fn() }) },
  };
});
vi.mock("react-native-svg", () => ({
  default: "svg",
  Circle: "circle",
  ClipPath: "clipPath",
  Defs: "defs",
  G: "g",
  Line: "line",
  LinearGradient: "linearGradient",
  Path: "path",
  RadialGradient: "radialGradient",
  Rect: "rect",
  Stop: "stop",
  Text: "text",
}));
vi.mock("expo-crypto", () => ({ randomUUID: () => crypto.randomUUID() }));
vi.mock("expo-router", () => ({
  router: h.router,
  useLocalSearchParams: () => h.params,
  useFocusEffect: vi.fn(),
  Stack: { Screen: () => null },
}));
vi.mock("sonner-native", () => ({ toast: h.toast }));
vi.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
vi.mock("../../components/device-storage", () => ({
  getItemAsync: async (key: string) => h.stored.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => void h.stored.set(key, value),
}));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../../components/screen", () => ({
  Screen: ({ children }: PropsWithChildren) => <main>{children}</main>,
}));
vi.mock("../auth/context", () => ({
  useOptionalAuth: () => null,
  useAuth: () => ({
    state: { status: "signedIn", user: { id: "owner", planningTimezone: "America/New_York" } },
    session: { api: () => h.api, epoch: () => 1 },
  }),
}));

beforeEach(() => {
  h.api = { getWorkspaceProgress: vi.fn().mockResolvedValue(progressFixture.tasks) };
});
afterEach(cleanup);
const open = () =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}
    >
      <WorkspaceProgressPage workspace="tasks" />
    </QueryClientProvider>,
  );

it.each([1240, 390])("draws the picture on a card in a window %i wide", async (width) => {
  h.width = width;
  h.params = {};
  open();
  await screen.findByRole("heading", { name: progressFixture.tasks.title });
  expect(screen.getByLabelText(/^Finished\. Nov/)).toBeTruthy();
});
it("shows a page under it without the phone's header", async () => {
  h.params = { view: "habits" };
  open();
  expect(await screen.findByText("Read")).toBeTruthy();
});
