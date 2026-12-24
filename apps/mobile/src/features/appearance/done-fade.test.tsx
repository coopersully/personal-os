// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DoneFade as BrowserFade } from "./done-fade";
import { DoneFade } from "./done-fade.native";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-native", () => import("../../../test/native"));
vi.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 34 }) }));
vi.mock("../../components/glass-button", () => ({ glassButtonSize: { floating: 56 } }));
vi.mock("../../components/page-bar-backdrop", () => ({
  PageBarBackdrop: ({ overlap }: { overlap: number }) => <span>fade {overlap}</span>,
}));
afterEach(cleanup);

it("fades the icons out before Done on a phone, and not in a browser", () => {
  render(<DoneFade />);
  expect(screen.getByTestId("done-fade")).toHaveTextContent("fade 44");
  cleanup();
  expect(render(<BrowserFade />).container).toBeEmptyDOMElement();
});
