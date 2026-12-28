// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { createContext, useContext } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { ShownPage } from "../navigation/shown";
import { KeptRoom } from "./kept-room";
import { WorkspaceClearance } from "./workspace-clearance";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-native", () => ({ Platform: { OS: "ios" } }));
const safe = vi.hoisted(() => ({ context: undefined as unknown }));
vi.mock("react-native-safe-area-context", () => {
  const SafeAreaInsetsContext = createContext({ bottom: 0 });
  safe.context = SafeAreaInsetsContext;
  return { SafeAreaInsetsContext, useSafeAreaInsets: () => useContext(SafeAreaInsetsContext) };
});
afterEach(cleanup);

function Page() {
  const { bottom } = useContext(safe.context as React.Context<{ bottom: number }>);
  return <p>{`${bottom} ${useContext(WorkspaceClearance)}`}</p>;
}
const page = (shown: boolean, bottom: number, clearance: number) => {
  const Insets = safe.context as React.Context<{ bottom: number }>;
  return (
    <Insets.Provider value={{ bottom }}>
      <WorkspaceClearance.Provider value={clearance}>
        <ShownPage shown={shown}>
          <KeptRoom>
            <Page />
          </KeptRoom>
        </ShownPage>
      </WorkspaceClearance.Provider>
    </Insets.Provider>
  );
};

it("keeps a page as long as it was while another page has a different bar", () => {
  const view = render(page(true, 78, 150));
  expect(screen.getByText("78 150")).toBeTruthy();
  view.rerender(page(false, 34, 0));
  expect(screen.getByText("78 150")).toBeTruthy();
  // The screen can have changed meanwhile, so the page follows again once it is open.
  view.rerender(page(true, 65, 137));
  expect(screen.getByText("65 137")).toBeTruthy();
});
