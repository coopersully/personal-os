// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { FinanceGoalEditor } from "./goal-editor";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({ platform: { OS: "web" } }));
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  Platform: h.platform,
}));
vi.mock("expo-crypto", () => ({ randomUUID: () => "id" }));
vi.mock("expo-router", () => ({
  usePreventRemove: () => () => {},
  router: { back: vi.fn() },
  Stack: { Screen: () => null },
  useLocalSearchParams: () => ({}),
}));
vi.mock("../../components/action-toast", () => ({ actionToast: vi.fn(), dismissToast: vi.fn() }));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../../components/forms/form-save", () => ({
  FormSave: () => null,
  FormSaveSpace: () => null,
  useFormKeyboardOffset: () => 0,
}));
vi.mock("../appearance/data", () => ({ useRecordLook: () => ({}) }));
vi.mock("../appearance/look-editor", () => ({ LookButton: () => null }));
vi.mock("../tasks/date-field", () => ({ DateField: () => null }));
vi.mock("../../components/dropdown", () => import("../../../test/dropdown"));
vi.mock("./ui", () => ({
  ReadState: ({ children }: PropsWithChildren) => children,
  FinanceScreen: () => null,
  Copy: () => null,
}));
vi.mock("./data", () => ({
  useFinance: () => ({ api: {}, owner: "owner", timezone: "America/New_York" }),
  useFinanceRead: () => ({ data: { data: [] } }),
  useRefreshFinanceGoals: () => vi.fn(),
}));
afterEach(() => {
  cleanup();
  h.platform.OS = "web";
});
/** Whether the browser would ask before a refresh or a closed tab. */
const asks = () => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));

it("asks before a refresh drops a money goal being written", () => {
  const view = render(<FinanceGoalEditor />);
  expect(asks()).toBe(false);
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "House deposit" } });
  expect(asks()).toBe(true);
  view.unmount();
  expect(asks()).toBe(false);
});
