// @vitest-environment jsdom

import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { leaveEditor, useLeaveGuard } from "./leave-guard";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});

afterEach(cleanup);

function Editor(props: { unsaved: boolean; confirm: (proceed: () => void) => void }) {
  useLeaveGuard(props.unsaved, props.confirm);
  return null;
}

it("leaves at once with no editor or no unsaved edits", () => {
  const proceed = vi.fn();
  leaveEditor(proceed);
  expect(proceed).toHaveBeenCalledTimes(1);
  const confirm = vi.fn();
  render(<Editor unsaved={false} confirm={confirm} />);
  leaveEditor(proceed);
  expect(proceed).toHaveBeenCalledTimes(2);
  expect(confirm).not.toHaveBeenCalled();
});

it("asks the editor to confirm unsaved edits, and forgets it once closed", () => {
  const proceed = vi.fn();
  let accept = () => {};
  const confirm = vi.fn((next: () => void) => {
    accept = next;
  });
  const view = render(<Editor unsaved={false} confirm={confirm} />);
  view.rerender(<Editor unsaved confirm={confirm} />);
  leaveEditor(proceed);
  expect(proceed).not.toHaveBeenCalled();
  accept();
  expect(proceed).toHaveBeenCalledTimes(1);
  view.unmount();
  leaveEditor(proceed);
  expect(proceed).toHaveBeenCalledTimes(2);
  expect(confirm).toHaveBeenCalledTimes(1);
});

it("asks only the forms with unsaved edits, however many are open", () => {
  const proceed = vi.fn();
  const clean = vi.fn();
  const older = vi.fn((next: () => void) => next());
  const newer = vi.fn((next: () => void) => next());
  render(
    <>
      <Editor unsaved confirm={older} />
      <Editor unsaved confirm={newer} />
      <Editor unsaved={false} confirm={clean} />
    </>,
  );
  leaveEditor(proceed);
  expect(newer.mock.invocationCallOrder[0]).toBeLessThan(older.mock.invocationCallOrder[0] ?? 0);
  expect(clean).not.toHaveBeenCalled();
  expect(proceed).toHaveBeenCalledOnce();
});
