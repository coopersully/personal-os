// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { type PropsWithChildren, useEffect } from "react";
import { AccessibilityInfo, Platform } from "react-native";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ShownPage } from "../navigation/shown";
import { actionToast, dismissToast } from "./action-toast";
import { Announcements, FormFeedback, PageProblems, shortWork } from "./feedback-places";
import { keepPress, partingMs, resetFeedback } from "./feedback-store";
import { Action, Actions, Field } from "./forms/form-rows";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({
  focused: true,
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), dismiss: vi.fn() },
}));
vi.unmock("./action-toast");
vi.unmock("./page-focus");
vi.mock("sonner-native", () => ({ toast: h.toast }));
vi.mock("react-native", () => import("../../test/native"));
vi.mock("expo-router", () => ({ useIsFocused: () => h.focused }));
vi.mock("./icons", () => ({ Icon: () => null }));
vi.mock("./keyboard-scroll-view", () => ({
  KeyboardScrollView: ({ children }: PropsWithChildren) => children,
}));

beforeEach(() => {
  vi.clearAllMocks();
  resetFeedback();
  h.focused = true;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
const button = (name: string) => screen.getByRole("button", { name });

it("says “Saving…” on the button that was pressed and nowhere else", () => {
  let id: string | number = "";
  render(
    <Actions>
      <Action label="Delete" onPress={() => {}} />
      <Action label="Save" onPress={() => (id = actionToast("Saving goal…").loading())} />
    </Actions>,
  );
  fireEvent.click(button("Save"));
  expect(button("Save")).toBeDisabled();
  expect(button("Save")).toHaveTextContent("Saving…");
  expect(button("Delete")).toBeEnabled();
  act(() => void actionToast("Goal saved").success({ id }));
  expect(button("Save")).toBeEnabled();
  expect(button("Save")).toHaveTextContent("Save");
  expect(h.toast.success).not.toHaveBeenCalled();
  expect(shortWork("Syncing")).toBe("Syncing…");
});

it("shows the work on the button that asked, after a confirmation too", () => {
  let agree = () => {};
  const work = () => void actionToast("Deleting goal…").loading();
  render(
    <Actions>
      <Action label="Delete" onPress={() => (agree = keepPress(work))} />
    </Actions>,
  );
  fireEvent.click(button("Delete"));
  expect(button("Delete")).toBeEnabled();
  act(() => agree());
  expect(button("Delete")).toHaveTextContent("Deleting…");
});

it("keeps a failed save above the button until the person types", () => {
  const change = vi.fn();
  render(
    <>
      <Field label="Name" value="" onChangeText={change} />
      <Actions>
        <Action
          label="Save"
          onPress={() => void actionToast("Couldn’t save this goal").error("You’re offline.")}
        />
      </Actions>
    </>,
  );
  fireEvent.click(button("Save"));
  expect(screen.getByRole("alert")).toHaveTextContent("Couldn’t save this goalYou’re offline.");
  expect(h.toast.error).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Trip" } });
  expect(change).toHaveBeenCalledWith("Trip");
  expect(screen.queryByRole("alert")).toBeNull();
});

it("puts what is wrong with one field under that field", () => {
  render(
    <>
      <Field label="Email" value="" onChangeText={() => {}} />
      <Actions>
        <Action
          label="Save"
          onPress={() => actionToast("Enter a valid email address.").field("Email")}
        />
      </Actions>
    </>,
  );
  fireEvent.click(button("Save"));
  expect(screen.getAllByRole("alert")).toHaveLength(1);
  expect(screen.getByRole("alert")).toHaveTextContent("Enter a valid email address.");
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "a" } });
  expect(screen.queryByRole("alert")).toBeNull();
});

it("offers a form problem's own action", () => {
  const retry = vi.fn();
  render(
    <FormFeedback solid>
      <Action
        label="Save"
        onPress={() =>
          void actionToast("Couldn’t save").error({ action: { label: "Retry", onClick: retry } })
        }
      />
    </FormFeedback>,
  );
  fireEvent.click(button("Save"));
  fireEvent.click(button("Retry"));
  expect(retry).toHaveBeenCalledOnce();
});

it("moves a form's last words to a toast when the form closes with them", () => {
  vi.useFakeTimers();
  const form = () => (
    <Actions>
      <Action label="Save" onPress={() => void actionToast("Not saved").error()} />
    </Actions>
  );
  const first = render(form());
  fireEvent.click(button("Save"));
  first.unmount();
  expect(h.toast.error).toHaveBeenCalledExactlyOnceWith("Not saved", expect.any(Object));
  const second = render(form());
  fireEvent.click(button("Save"));
  vi.advanceTimersByTime(partingMs);
  second.unmount();
  expect(h.toast.error).toHaveBeenCalledOnce();
});

function Broken({ id, retry }: { id: string; retry: () => void }) {
  useEffect(() => {
    actionToast("Couldn’t load mail").problem({ id, action: { label: "Retry", onClick: retry } });
  }, [id, retry]);
  return null;
}

it("shows reads that failed together as one alert with one Retry, until they recover", () => {
  const retry = vi.fn();
  const showing = vi.fn();
  render(
    <>
      <PageProblems onChange={showing} />
      <Broken id="a" retry={retry} />
      <Broken id="b" retry={retry} />
    </>,
  );
  expect(screen.getAllByRole("alert")).toHaveLength(1);
  expect(h.toast.error).not.toHaveBeenCalled();
  expect(showing).toHaveBeenLastCalledWith(true);
  fireEvent.click(button("Retry"));
  expect(retry).toHaveBeenCalledTimes(2);
  act(() => void dismissToast("a"));
  expect(screen.getByRole("alert")).toBeVisible();
  act(() => void dismissToast("b"));
  expect(screen.queryByRole("alert")).toBeNull();
});

it("dismisses a page's alert, and hides it while another page is on top", () => {
  const page = () => (
    <>
      <PageProblems />
      <Broken id="a" retry={() => {}} />
    </>
  );
  const { rerender } = render(page());
  h.focused = false;
  rerender(page());
  expect(screen.queryByRole("alert")).toBeNull();
  h.focused = true;
  rerender(page());
  fireEvent.click(button("Dismiss"));
  expect(screen.queryByRole("alert")).toBeNull();
});

it("reads results and problems out on a phone", () => {
  const announce = vi.spyOn(AccessibilityInfo, "announceForAccessibility");
  Platform.OS = "ios";
  render(<Announcements />);
  act(() => void actionToast("Goal saved").success());
  act(() => void actionToast("Goal saved").success());
  Platform.OS = "web";
  expect(announce.mock.calls).toEqual([["Goal saved"], ["Goal saved"]]);
});

it("tells a screen reader in the browser what only sight would show", () => {
  render(<Announcements />);
  act(() => void actionToast("Goal saved").success());
  expect(screen.getByText("Goal saved")).toBeTruthy();
});

it("keeps a problem off the workspace being left", () => {
  const Page = ({ name, shown }: { name: string; shown: boolean }) => (
    <section data-testid={name}>
      <ShownPage shown={shown}>
        <PageProblems />
      </ShownPage>
    </section>
  );
  // Both have the system's focus for a moment while one fades into the other.
  render(
    <>
      <Page name="open" shown />
      <Page name="left" shown={false} />
    </>,
  );
  act(() => void actionToast("Couldn’t load mail.").problem({ id: "mail" }));
  expect(screen.getByTestId("open")).toHaveTextContent("Couldn’t load mail.");
  expect(screen.getByTestId("left")).toBeEmptyDOMElement();
});
