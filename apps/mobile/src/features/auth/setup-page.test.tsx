// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { SetupPage, SetupRow, SetupRows } from "./setup-page";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-native", () => import("../../../test/native"));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 59, bottom: 0, left: 0, right: 0 }),
}));
vi.mock("../../components/icons", () => ({ Icon: ({ name }: { name: string }) => <i>{name}</i> }));
afterEach(cleanup);

const row = { icon: "mail", color: "#1f5fc4", title: "Google" } as const;

it("has a way back only where there is one", () => {
  const back = vi.fn();
  const view = render(
    <SetupPage title="Connect" detail="One at a time." foot={<b>foot</b>} onBack={back}>
      body
    </SetupPage>,
  );
  expect(screen.getByRole("heading", { name: "Connect" })).toBeVisible();
  expect(screen.getByText("One at a time.")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  expect(back).toHaveBeenCalledOnce();
  view.rerender(<SetupPage title="Connect" foot={<b>foot</b>} />);
  expect(screen.queryByRole("button")).toBeNull();
});

it("is a button while it can act, and only words once it is connected", () => {
  const press = vi.fn();
  const view = render(<SetupRow {...row} detail="Mail" value="Connect" onPress={press} />);
  fireEvent.click(screen.getByRole("button", { name: "Google, Mail, Connect" }));
  expect(press).toHaveBeenCalledOnce();
  view.rerender(<SetupRow {...row} value="Connect" disabled onPress={press} />);
  expect(screen.getByRole("button", { name: "Google, Connect" })).toBeDisabled();
  view.rerender(<SetupRow {...row} value="Connect" connected onPress={press} />);
  expect(screen.queryByRole("button")).toBeNull();
  expect(screen.getByText("Connected")).toBeVisible();
  view.rerender(<SetupRow {...row} />);
  expect(screen.queryByRole("button")).toBeNull();
});

it("says which of several is chosen", () => {
  const press = vi.fn();
  render(
    <SetupRows>
      <SetupRow key="google" {...row} chosen onPress={press} />
      <SetupRow {...row} title="iCloud" chosen={false} onPress={press} />
    </SetupRows>,
  );
  expect(screen.getByRole("radio", { name: "Google" })).toHaveTextContent("save");
  expect(screen.getByRole("radio", { name: "iCloud" })).not.toHaveTextContent("save");
});
