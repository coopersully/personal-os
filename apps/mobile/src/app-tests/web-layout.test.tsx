// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { Unmatched } from "expo-router";
import type { PropsWithChildren } from "react";
import { afterEach, expect, it, vi } from "vitest";
import WebRootLayout from "../app/_layout.web";
import NativeNotFound from "../app/+not-found";
import WebNotFound from "../app/+not-found.web";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("expo-router", () => ({
  Navigator: ({ children }: PropsWithChildren) => (
    <div data-testid="expo-navigator">{children}</div>
  ),
  Unmatched: () => <p>unmatched</p>,
  usePathname: () => "/tasks",
  Slot: () => null,
}));
vi.mock("react-native-gesture-handler", () => ({ GestureHandlerRootView: () => null }));
vi.mock("../components/app-toaster", () => ({ AppToaster: () => null }));
vi.mock("../features/auth/context", () => ({ SessionContext: {} }));
vi.mock("../features/tasks/data", () => ({ createMobileQueryClient: vi.fn() }));
vi.mock("../features/manager/conversation", () => ({ ManagerConversation: () => null }));
vi.mock("@personal-os/web/expo-host", () => ({ ExpoWebHost: () => <main>shared web ui</main> }));

afterEach(cleanup);

it("keeps the shared web shell inside the Expo navigator", () => {
  render(<WebRootLayout />);
  expect(within(screen.getByTestId("expo-navigator")).getByRole("main")).toHaveTextContent(
    "shared web ui",
  );
});

it("leaves unmatched web paths to the shared web UI", () => {
  const { container } = render(<WebNotFound />);
  expect(container.innerHTML).toBe("");
});

it("keeps Expo Router's unmatched screen on native", () => {
  expect(NativeNotFound).toBe(Unmatched);
});
