import { beforeEach, expect, it, vi } from "vitest";
import {
  actionToast,
  confirmWithUndo,
  dismissToast,
  openingPageMs,
  unseenWorkMs,
} from "./action-toast";
import {
  forgetPage,
  lastAnnouncement,
  mountField,
  mountPage,
  mountPlace,
  type Place,
  pressing,
  problemsOn,
  resetFeedback,
  runningWork,
  showInField,
} from "./feedback-store";
import { showInvalid } from "./forms/show-invalid";

const h = vi.hoisted(() => {
  const show = Object.assign(
    vi.fn((_title: string, _options?: unknown) => "message-id"),
    {
      success: vi.fn((_title: string, _options?: unknown) => "success-id"),
      info: vi.fn((_title: string, _options?: unknown) => "info-id"),
      error: vi.fn((_title: string, _options?: unknown) => "error-id"),
      loading: vi.fn((_title: string, _options?: unknown) => "loading-id"),
      dismiss: vi.fn(),
    },
  );
  return { toast: show };
});
vi.mock("sonner-native", () => ({ toast: h.toast }));
vi.unmock("./action-toast");

beforeEach(() => {
  vi.clearAllMocks();
  resetFeedback();
});

type Undoable = { action: { label: string; onClick(): void } };
const undoAction = () => h.toast.success.mock.calls.at(-1)?.[1] as Undoable;

it("shows nothing while work runs or when the page already shows that it worked", () => {
  const id = actionToast("Saving note…").loading();
  expect(runningWork()).toEqual(["Saving note…"]);
  actionToast("Note saved").success({ id });
  expect(runningWork()).toEqual([]);
  expect(lastAnnouncement().text).toBe("Note saved");
  expect(h.toast).not.toHaveBeenCalled();
  expect(h.toast.success).not.toHaveBeenCalled();
  // A result without earlier work is still only heard.
  expect(actionToast("Note saved").success()).toBeUndefined();
  expect(h.toast.success).not.toHaveBeenCalled();
});

it("says work that no button shows once it takes a while", () => {
  vi.useFakeTimers();
  try {
    const button: Place = { kind: "button" };
    const unmount = mountPlace(button, vi.fn());
    pressing({ button, form: null }, () => void actionToast("Saving note…").loading({ id: "b" }));
    actionToast("Archiving…").loading({ id: "quick" });
    actionToast("Archived").success({ id: "quick" });
    actionToast("Marking as read…").loading({ id: "menu" });
    vi.advanceTimersByTime(unseenWorkMs);
    // The button says its own work, and work that has ended says nothing.
    expect(h.toast.loading.mock.calls).toEqual([["Marking as read…", { id: "menu" }]]);
    actionToast("Marked as read").success({ id: "menu" });
    expect(h.toast.dismiss).toHaveBeenLastCalledWith("menu");
    unmount();
  } finally {
    vi.useRealTimers();
  }
});

it("shows a toast for what can be undone or happened out of sight", () => {
  const action = { label: "Undo", onClick: vi.fn() };
  actionToast("Message archived").success({ id: "a", action });
  expect(h.toast.success).toHaveBeenCalledWith("Message archived", { id: "a", action });
  actionToast("Invite link copied").unseen();
  expect(h.toast.success).toHaveBeenLastCalledWith("Invite link copied");
  actionToast("Heads up").info("Later.");
  expect(h.toast.info).toHaveBeenCalledWith("Heads up", { description: "Later." });
  expect(actionToast("Latest loaded").message()).toBe("message-id");
  const undo = vi.fn();
  expect(actionToast("Note updated").undoable({ id: "b" }, undo)).toBe("b");
  expect(actionToast("Note updated").undoable("Saved.", undo)).toBe("success-id");
  expect(undoAction()).not.toHaveProperty("duration");
  undoAction().action.onClick();
  expect(undo).toHaveBeenCalledOnce();
});

it("ends the work and takes the notice back when dismissed", () => {
  const id = actionToast("Opening…").loading();
  dismissToast(id);
  expect(runningWork()).toEqual([]);
  expect(h.toast.dismiss).toHaveBeenCalledWith(id);
});

it("says a failure in the form that asked, and in a toast once that form has gone", () => {
  const form: Place = { kind: "form" };
  const close = mountPlace(form, () => {});
  let id: string | number = "";
  pressing({ button: { kind: "button" }, form }, () => {
    id = actionToast("Saving goal…").loading();
  });
  actionToast("Couldn’t save this goal").error({ id, description: "Try again." });
  expect(h.toast.error).not.toHaveBeenCalled();
  pressing({ button: { kind: "button" }, form }, () => {
    id = actionToast("Saving goal…").loading();
  });
  close();
  actionToast("Couldn’t save this goal").error({ id });
  expect(h.toast.error).toHaveBeenCalledWith("Couldn’t save this goal", { id });
});

it("says what is wrong under the field it names, or as an error when no such field is shown", () => {
  const gone = mountField("Email");
  showInvalid(
    { issues: [{ message: "Enter a valid email address.", path: ["email"] }] },
    { email: "Email" },
    "Check the form.",
  );
  expect(h.toast.error).not.toHaveBeenCalled();
  gone();
  expect(showInField("Email", "Again")).toBe(false);
  actionToast("Enter a valid email address.").field("Email");
  expect(h.toast.error).toHaveBeenCalledWith("Enter a valid email address.");
  showInvalid({ issues: [] }, {}, "Check the form.");
  expect(h.toast.error).toHaveBeenLastCalledWith("Check the form.");
});

it("keeps a lasting problem on its page until it is over", () => {
  const problem = { id: "read", action: { label: "Retry", onClick: vi.fn() } };
  const page: Place = { kind: "page" };
  const leave = mountPage(page);
  actionToast("Couldn’t load mail").problem(problem);
  expect(problemsOn(page)).toMatchObject([{ title: "Couldn’t load mail", action: problem.action }]);
  // Another page on top never shows it, and trying again leaves it where it is.
  const above: Place = { kind: "page" };
  const closeAbove = mountPage(above);
  actionToast("Loading mail…").loading({ id: "read" });
  actionToast("Couldn’t load mail").problem(problem);
  expect(problemsOn(above)).toEqual([]);
  expect(problemsOn(page)).toHaveLength(1);
  closeAbove();
  actionToast("Mail loaded").success({ id: "read" });
  expect(problemsOn(page)).toEqual([]);
  actionToast("Couldn’t load mail").problem(problem);
  leave();
  forgetPage(page);
  expect(problemsOn(page)).toEqual([]);
  expect(h.toast.error).not.toHaveBeenCalled();
});

it("waits for a page that is still opening, and is a toast when none opens", () => {
  vi.useFakeTimers();
  try {
    const problem = { id: "read" };
    actionToast("Couldn’t load mail").problem(problem);
    const page: Place = { kind: "page" };
    const leave = mountPage(page);
    expect(problemsOn(page)).toMatchObject([{ title: "Couldn’t load mail" }]);
    leave();
    forgetPage(page);
    actionToast("Couldn’t load tasks").problem({ id: "over" });
    dismissToast("over");
    actionToast("Couldn’t reconnect").problem({ id: "nowhere" });
    vi.advanceTimersByTime(openingPageMs);
    expect(h.toast.error.mock.calls).toEqual([["Couldn’t reconnect", { id: "nowhere" }]]);
  } finally {
    vi.useRealTimers();
  }
});

it("never lets an earlier wait speak for later work or a later problem with the same name", () => {
  vi.useFakeTimers();
  try {
    actionToast("Couldn’t load mail").problem({ id: "read" });
    actionToast("Loading mail…").loading({ id: "work" });
    vi.advanceTimersByTime(openingPageMs / 2);
    actionToast("Couldn’t load mail again").problem({ id: "read" });
    dismissToast("work");
    h.toast.loading.mockClear();
    actionToast("Loading more…").loading({ id: "work" });
    vi.advanceTimersByTime(openingPageMs / 2);
    expect(h.toast.error).not.toHaveBeenCalled();
    expect(h.toast.loading).not.toHaveBeenCalled();
    vi.advanceTimersByTime(openingPageMs / 2);
    expect(h.toast.error.mock.calls).toEqual([["Couldn’t load mail again", { id: "read" }]]);
    expect(h.toast.loading.mock.calls).toEqual([["Loading more…", { id: "work" }]]);
  } finally {
    vi.useRealTimers();
  }
});

it("undoes once, and says nothing when the page shows the old value again", async () => {
  const revert = vi.fn(async () => "undone" as const);
  confirmWithUndo("Note updated", { id: "note" }, { revert, current: () => true });
  const { action } = undoAction();
  action.onClick();
  action.onClick();
  expect(runningWork()).toEqual(["Undoing…"]);
  await vi.waitFor(() => expect(lastAnnouncement().text).toBe("Change undone"));
  expect(revert).toHaveBeenCalledOnce();
  expect(h.toast.success).toHaveBeenCalledOnce();
});

it.each([
  ["refused", "This change couldn’t be undone. Nothing was changed."],
  ["changed", "It changed again since. Nothing was undone."],
  ["failed", "Couldn’t confirm the undo. Check it before trying again."],
] as const)("reports an Undo that was %s in a toast", async (outcome, title) => {
  const revert = async () => {
    if (outcome === "failed") throw new Error("offline");
    return outcome;
  };
  confirmWithUndo("Note updated", { id: "note" }, { revert, current: () => true });
  undoAction().action.onClick();
  // Sonner merges updates into the toast, so the spent Undo button is cleared explicitly.
  await vi.waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith(title, { id: "note", action: undefined }),
  );
});

it("writes nothing for a session that changed, and drops a result that arrives after one", async () => {
  let current = false;
  const revert = vi.fn(async () => "undone" as const);
  confirmWithUndo("Note updated", { id: "id" }, { revert, current: () => current });
  undoAction().action.onClick();
  expect(revert).not.toHaveBeenCalled();
  current = true;
  let finish: (value: "undone") => void = () => undefined;
  revert.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
  undoAction().action.onClick();
  current = false;
  h.toast.dismiss.mockClear();
  finish("undone");
  await vi.waitFor(() => expect(h.toast.dismiss).toHaveBeenCalledWith("id"));
  expect(lastAnnouncement().text).toBe("");
});
