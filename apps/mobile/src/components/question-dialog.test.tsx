// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

vi.mock("react-native", () => import("../../test/native"));
vi.mock("./modal", () => ({
  Modal: ({ children }: { children: React.ReactNode }) => <div role="dialog">{children}</div>,
}));

import { QuestionDialog } from "./question-dialog";
import { askOnWeb } from "./questions";

const ask = (title: string, answer: (accepted: boolean) => void) =>
  askOnWeb({
    title,
    message: "It can’t be undone.",
    accept: "Disconnect",
    cancel: "Cancel",
    destructive: true,
    answer,
  });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("asks in the app where the web view answers no by itself, one question at a time", async () => {
  // The Mac app's web view: no box appears, and the answer is always no.
  const system = vi.fn(() => false);
  vi.stubGlobal("confirm", system);
  const first = vi.fn();
  const second = vi.fn();
  const view = render(<QuestionDialog />);
  ask("Disconnect Work?", first);
  ask("Disconnect Home?", second);
  expect(await screen.findByText("Disconnect Work?")).toBeTruthy();
  expect(screen.queryByText("Disconnect Home?")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Disconnect" }));
  expect(first).toHaveBeenCalledExactlyOnceWith(true);
  expect(await screen.findByText("Disconnect Home?")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(second).toHaveBeenCalledExactlyOnceWith(false);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(system).not.toHaveBeenCalled();
  // A browser has a working confirmation, and nothing mounts the dialog there.
  view.unmount();
  ask("Disconnect Work?", first);
  expect(system).toHaveBeenCalledOnce();
});
