// @vitest-environment jsdom
import { ApiClientError } from "@personal-os/api-client";
import type { TaskList, TaskProject } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useRecordLook } from "./data";
import { standardColor, unusedColor } from "./look-colors";
import { LookButton, LookRow } from "./look-editor";
import { containerLook, lookIcon, recordLook } from "./record-icon";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-native", async () => import("../../../test/native"));
vi.mock("react-native-safe-area-context", () => ({
  SafeAreaView: ({ children }: PropsWithChildren) => <div>{children}</div>,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock("../../components/icons", () => ({
  Icon: ({ name }: { name: string }) => <span data-icon={name} />,
}));
vi.mock("../../components/glass-surface", () => ({
  GlassSurface: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
const h = vi.hoisted(() => ({
  list: vi.fn(),
  set: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}));
vi.mock("../auth/context", () => ({
  useAuth: () => ({
    state: { user: { id: "owner" } },
    session: { api: () => ({ listAppearances: h.list, setAppearance: h.set }) },
  }),
}));
vi.mock("../../components/action-toast", () => ({
  actionToast: (message: string) => ({
    loading: () => "toast",
    success: () => h.success(message),
    error: () => h.error(message),
  }),
  partingToast: () => {},
}));
const none = { icon: null, color: null, description: null };
const saved = { kind: "habit", recordId: "walk", ...none, icon: "sun", updatedAt: "" };

function Editor({ id, row = false }: { id?: string; row?: boolean }) {
  const record = useRecordLook("habit", id);
  const Control = row ? LookRow : LookButton;
  return (
    <>
      <Control record={record} name="Morning walk" fallback="refresh" describe="Any pace." />
      <button type="button" onClick={() => void record.saveFor("made")}>
        Create
      </button>
    </>
  );
}
const show = (id?: string, row?: boolean) =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <Editor id={id} row={row} />
    </QueryClientProvider>,
  );
const icons = () =>
  [...document.querySelectorAll("[data-icon]")].map((e) => e.getAttribute("data-icon"));

beforeEach(() => {
  h.list.mockResolvedValue([saved]);
  h.set.mockImplementation(async (kind, recordId, input) => {
    const next = { ...saved, kind, recordId, ...input };
    h.list.mockResolvedValue([next]);
    return next;
  });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it("saves only what changed, and reports it in a toast", async () => {
  show("walk", true);
  await waitFor(() => expect(icons()).toEqual(["today"]));
  fireEvent.click(screen.getByRole("button", { name: "Icon and color" }));
  fireEvent.click(screen.getByRole("radio", { name: "Blue" }));
  fireEvent.change(screen.getByLabelText("Description"), {
    target: { value: " Around the park " },
  });
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  await waitFor(() => expect(screen.queryByLabelText("Search icons")).toBeNull());
  expect(h.set).toHaveBeenCalledWith("habit", "walk", {
    color: "#005be6",
    description: "Around the park",
  });
  expect(h.success).toHaveBeenCalledWith("Look saved");
  expect(screen.queryByText("Look saved")).toBeNull();
  expect(screen.getByText("Around the park")).toBeVisible();
});

it("keeps the sheet open when the save fails, and changes nothing on Cancel or an unchanged Done", async () => {
  h.set.mockRejectedValueOnce(new Error("offline"));
  show("walk");
  await waitFor(() => expect(icons()).toEqual(["today"]));
  fireEvent.click(screen.getByRole("button", { name: "Choose icon and color" }));
  fireEvent.click(screen.getByRole("radio", { name: "Moon" }));
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  await waitFor(() => expect(h.error).toHaveBeenCalledWith("Couldn’t save the look. Try again."));
  expect(screen.getByRole("radio", { name: "Moon" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(icons()).toEqual(["today"]);
  fireEvent.click(screen.getByRole("button", { name: "Choose icon and color" }));
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  await waitFor(() => expect(screen.queryByLabelText("Search icons")).toBeNull());
  expect(h.set).toHaveBeenCalledOnce();
});

it("puts the suggested icon first and finds others by meaning", () => {
  show();
  // The name suggests walking before anyone chooses.
  expect(icons()).toEqual(["walking"]);
  fireEvent.click(screen.getByRole("button", { name: "Choose icon and color" }));
  const first = screen
    .getAllByRole("radio")
    .find(
      (e) =>
        !/color|Orange|Amber|Green|Teal|Blue|Purple|Pink|Gray/.test(
          e.getAttribute("aria-label") ?? "",
        ),
    );
  expect(first).toHaveAccessibleName("Walking");
  fireEvent.change(screen.getByLabelText("Search icons"), { target: { value: "doctor" } });
  expect(screen.getByRole("radio", { name: "Health" })).toBeVisible();
  expect(screen.queryByRole("radio", { name: "Walking" })).toBeNull();
  fireEvent.change(screen.getByLabelText("Search icons"), { target: { value: "zzz" } });
  expect(screen.getByText("No icon matches “zzz”.")).toBeVisible();
});

it("holds a new record's look until it exists, and says so if that save fails", async () => {
  show();
  fireEvent.click(screen.getByRole("button", { name: "Create" }));
  expect(h.set).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Choose icon and color" }));
  fireEvent.click(screen.getByRole("radio", { name: "Sun" }));
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  await waitFor(() => expect(icons()).toEqual(["today"]));
  expect(h.set).not.toHaveBeenCalled();
  h.set.mockRejectedValueOnce(new Error("offline"));
  fireEvent.click(screen.getByRole("button", { name: "Create" }));
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(
      "Saved, but without the icon and color you chose. Open it to choose them again.",
    ),
  );
  expect(h.set).toHaveBeenCalledWith("habit", "made", { icon: "sun" });
});

it.each([
  new ApiClientError({ code: "not_found", message: "Not found", status: 404 }),
  new Error("offline"),
])("keeps standard icons when looks cannot be read", async (error) => {
  h.list.mockRejectedValue(error);
  show("walk");
  await waitFor(() => expect(h.list).toHaveBeenCalled());
  expect(icons()).toEqual(["walking"]);
  expect(h.error).not.toHaveBeenCalled();
});

it("prefers a chosen icon, then the list's own, then one from the name", () => {
  const list = {
    id: "garden",
    name: "Garden",
    kind: "standard",
    icon: "star",
    color: "blue",
  } as TaskList;
  expect(containerLook("list", list, none)).toEqual({ icon: "star", color: "#3b82f6" });
  expect(containerLook("list", list, { ...none, icon: "tree", color: "#22c55e" })).toEqual({
    icon: "tree",
    color: "#22c55e",
  });
  expect(containerLook("list", { ...list, icon: "list", color: null }, none).icon).toBe("plant");
  expect(containerLook("list", { ...list, kind: "inbox" }, none).icon).toBe("inbox");
  expect(containerLook("project", { id: "zed", name: "Zed" } as TaskProject, none).icon).toBe(
    "project",
  );
  // An icon added after this version shipped.
  expect(lookIcon({ ...none, icon: "rocketship" }, "Zed", "target")).toBe("target");
});

it("gives a record without a chosen color one of its own, always the same", () => {
  const ids = Array.from({ length: 70 }, (_, index) => `${index}-record`);
  const colors = ids.map(standardColor);
  expect(ids.map(standardColor)).toEqual(colors);
  expect(new Set(colors).size).toBe(7);
  const project = { id: ids[0], name: "Zed" } as TaskProject;
  expect(containerLook("project", project, none).color).toBe(colors[0]);
  expect(containerLook("project", project, { ...none, color: "#007f3d" }).color).toBe("#007f3d");
  const inbox = { id: ids[0], name: "Inbox", kind: "inbox" } as TaskList;
  expect(containerLook("list", inbox, none).color).toBeNull();
  for (const kind of ["habit", "goal"] as const)
    expect(recordLook(kind, { id: ids[1] }, () => none).color).toBe(colors[1]);
  // A new record starts with a color the others don't have.
  expect(unusedColor("#d4005a", [])).toBe("#d4005a");
  expect(unusedColor("#d4005a", ["#d4005a"])).toBe("#b8480b");
});
