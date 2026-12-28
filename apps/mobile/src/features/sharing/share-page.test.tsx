// @vitest-environment jsdom
import type { Friend, SharedProject, TaskProject } from "@personal-os/domain";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps, ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { RowAction } from "../../components/row-action-button";
import { ProjectSharePage } from "./share-page";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({
  left: vi.fn(),
  progress: undefined as { done: number; total: number; next?: string } | undefined,
}));
vi.mock("react-native", () => import("../../../test/native"));
vi.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
vi.mock("react-native-svg", () => import("../../../test/svg"));
vi.mock("../../navigation/leave-to", () => ({ leaveTo: h.left }));
vi.mock("expo-router", () => ({
  Stack: {
    Screen: ({
      options,
    }: {
      options: { title: string; onBack: () => void; menu: RowAction[] };
    }) => (
      <header>
        {options.title}
        <button type="button" onClick={options.onBack}>
          Back
        </button>
        {options.menu.map((action) => (
          <button key={action.id} type="button" onClick={action.onPress}>
            {action.label}
          </button>
        ))}
      </header>
    ),
  },
}));
vi.mock("../../components/editor-header", () => ({
  editorDismissOptions: ({ onPress }: { onPress: () => void }) => ({ onBack: onPress }),
  editorActionsOptions: (_label: string, menu: RowAction[]) => ({ menu }),
}));
vi.mock("../../components/screen", () => ({
  Screen: ({ children }: { children: ReactNode }) => <main>{children}</main>,
}));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../appearance/data", () => ({
  useLooks: () => () => ({ icon: null, color: null, description: null }),
}));
vi.mock("../tasks/navigation-counts", () => ({ useProjectProgress: () => h.progress }));

const me = "00000000-0000-4000-8000-0000000000a1";
const sam = "00000000-0000-4000-8000-0000000000b2";
const priya = "00000000-0000-4000-8000-0000000000c3";
const joinedAt = "2026-12-10T15:00:00.000Z";
const people = {
  me: { userId: me, displayName: "Avery Jones", role: "owner" as const, joinedAt },
  sam: { userId: sam, displayName: "Sam Lee", role: "member" as const, joinedAt },
};
const project: SharedProject = {
  access: "owner",
  assignedToMeCount: 0,
  id: "00000000-0000-4000-8000-0000000000d4",
  listId: "00000000-0000-4000-8000-0000000000e5",
  members: [people.me, people.sam],
  name: "Move apartments",
  notes: null,
  openTaskCount: 8,
  owner: { userId: me, displayName: "Avery Jones" },
  targetDate: "2027-01-30",
};
const own = {
  id: project.id,
  name: project.name,
  targetDate: "2027-01-30",
} as unknown as TaskProject;
const friend: Friend = {
  userId: priya,
  displayName: "Priya Shah",
  since: joinedAt,
  sharedProjects: [],
};
const calls = { leave: vi.fn(), remove: vi.fn(), invite: vi.fn(), sendLink: vi.fn() };
const show = (over: Partial<ComponentProps<typeof ProjectSharePage>> = {}) =>
  render(
    <ProjectSharePage
      {...calls}
      project={project}
      own={own}
      members={project.members}
      me={me}
      owner
      full={false}
      friends={[friend]}
      pending={false}
      {...over}
    />,
  );
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

beforeEach(() => {
  h.progress = { done: 6, total: 14, next: "book movers" };
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it("shows the project, who sees it and what is next", () => {
  show();
  expect(screen.getByRole("heading", { name: "Move apartments" })).toBeVisible();
  expect(screen.getByText("With Sam")).toBeVisible();
  expect(screen.getByText("Next: book movers")).toBeVisible();
  expect(screen.getByText(/^6 of 14 · .*30/)).toBeVisible();
  expect(screen.getByText("Sam sees this project and nothing else.")).toBeVisible();
  expect(screen.getByText("Can add and check off tasks")).toBeVisible();
  expect(screen.getByText("Their agents can read it")).toBeVisible();
  press("Back");
  expect(h.left).toHaveBeenCalledWith("/tasks");
});

it("sends a link, or an invite to the friend who is chosen", () => {
  show();
  press("Send invite");
  expect(calls.sendLink).toHaveBeenCalledOnce();
  press("Invite Priya Shah");
  press("Send invite");
  expect(calls.invite).toHaveBeenCalledWith(friend);
  press("Someone else");
  press("Send invite");
  expect(calls.sendLink).toHaveBeenCalledTimes(2);
  press("Remove Sam Lee");
  expect(calls.remove).toHaveBeenCalledWith(people.sam);
});

it("a project nobody has joined yet says who will see it", () => {
  h.progress = undefined;
  show({ project: undefined, members: [], friends: [] });
  expect(screen.getByText("Only you so far")).toBeVisible();
  expect(screen.getByText("Anyone you invite sees this project and nothing else.")).toBeVisible();
  expect(screen.queryByText(/^Next/)).toBeNull();
});

it("a full project stops invites and says how to make room", () => {
  show({ full: true });
  expect(screen.getByText(/Remove someone to invite another/)).toBeVisible();
  expect(screen.queryByRole("button", { name: "Someone else" })).toBeNull();
  expect(screen.getByRole("button", { name: "Send invite" })).toBeDisabled();
});

it("a member sees the same people and can leave", () => {
  show({ owner: false, own: undefined, me: sam, friends: [] });
  expect(screen.getByText("With Avery")).toBeVisible();
  expect(screen.getByText("Owns this project")).toBeVisible();
  expect(screen.getByText(/^8 to do · /)).toBeVisible();
  expect(screen.queryByRole("button", { name: "Send invite" })).toBeNull();
  press("Leave project");
  expect(calls.leave).toHaveBeenCalledWith(project);
});
