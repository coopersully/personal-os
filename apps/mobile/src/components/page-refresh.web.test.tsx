// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { PageRefreshControl } from "./page-refresh";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-native", () => ({ Platform: { OS: "web" }, RefreshControl: () => null }));
vi.mock("./action-toast", () => import("../../test/action-toast"));
vi.mock("sonner-native", () => ({ toast: { error: vi.fn() } }));
vi.mock("../theme", () => ({ useTheme: () => ({ ink: "black" }) }));

it("keeps the scrollable content React Native Web passes through its refresh control", () => {
  render(
    <PageRefreshControl>
      <section aria-label="Conversations">Inbox</section>
    </PageRefreshControl>,
  );
  expect(screen.getByRole("region", { name: "Conversations" }).textContent).toBe("Inbox");
});
