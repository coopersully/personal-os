import { beforeEach, expect, it, vi } from "vitest";
import { actionToast, confirmWithUndo, dismissToast, UNDO_WINDOW_MS } from "./action-toast";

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

beforeEach(() => vi.clearAllMocks());

function undoAction() {
  const options = h.toast.success.mock.calls.at(-1)?.[1] as {
    duration: number;
    action: { label: string; onClick(): void };
  };
  return options;
}

it("keeps the title and puts a bare string beneath it as the description", () => {
  expect(actionToast("Save note").error("Check your connection.")).toBe("error-id");
  expect(h.toast.error).toHaveBeenCalledWith("Save note", {
    description: "Check your connection.",
  });
  actionToast("Saving…").loading();
  expect(h.toast.loading).toHaveBeenCalledWith("Saving…");
  expect(h.toast.loading.mock.calls[0]).toHaveLength(1);
  actionToast("Saved").success({ id: "loading-id" });
  expect(h.toast.success).toHaveBeenCalledWith("Saved", { id: "loading-id" });
  actionToast("Heads up").info("Later.");
  expect(h.toast.info).toHaveBeenCalledWith("Heads up", { description: "Later." });
  expect(actionToast("Latest loaded").message()).toBe("message-id");
  expect(h.toast).toHaveBeenCalledWith("Latest loaded");
  dismissToast("loading-id");
  expect(h.toast.dismiss).toHaveBeenCalledWith("loading-id");
});

it("offers Undo for ten seconds and returns the toast it updated", () => {
  const undo = vi.fn();
  expect(actionToast("Note updated").undoable({ id: "loading-id" }, undo)).toBe("loading-id");
  expect(actionToast("Note updated").undoable("Saved.", undo)).toBe("success-id");
  const { duration, action } = undoAction();
  expect(duration).toBe(UNDO_WINDOW_MS);
  expect(action.label).toBe("Undo");
  action.onClick();
  expect(undo).toHaveBeenCalledOnce();
});

it.each([
  ["undone", "success", { description: "Change undone." }],
  ["refused", "error", { description: "This change couldn’t be undone. Nothing was changed." }],
  ["changed", "error", { description: "It changed again since. Nothing was undone." }],
  ["failed", "error", { description: "Couldn’t confirm the undo. Check it before trying again." }],
] as const)("reports an Undo that ended %s on the same toast", async (outcome, kind, detail) => {
  const revert = vi.fn(async () => outcome);
  confirmWithUndo("Note updated", { id: "loading-id" }, { revert, current: () => true });
  const { action } = undoAction();
  action.onClick();
  action.onClick();
  expect(h.toast.loading).toHaveBeenCalledWith("Undo", {
    id: "loading-id",
    action: undefined,
    description: "Restoring the previous version…",
  });
  await vi.waitFor(() =>
    expect(h.toast[kind]).toHaveBeenLastCalledWith("Undo", {
      id: "loading-id",
      action: undefined,
      ...detail,
    }),
  );
  expect(revert).toHaveBeenCalledOnce();
  // Sonner merges updates into the toast, so the spent Undo button is cleared explicitly.
  expect(h.toast.loading.mock.calls.at(-1)?.[1]).toHaveProperty("action", undefined);
});

it("treats a thrown inverse as unconfirmed", async () => {
  confirmWithUndo(
    "Note updated",
    { id: "id" },
    {
      revert: () => Promise.reject(new Error("offline")),
      current: () => true,
    },
  );
  undoAction().action.onClick();
  await vi.waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("Undo", {
      id: "id",
      action: undefined,
      description: "Couldn’t confirm the undo. Check it before trying again.",
    }),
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
  finish("undone");
  await vi.waitFor(() => expect(h.toast.dismiss).toHaveBeenCalledWith("id"));
  expect(h.toast.success).toHaveBeenCalledTimes(1);
});
