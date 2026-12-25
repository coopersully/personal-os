// @vitest-environment jsdom
import { ApiClientError } from "@personal-os/api-client";
import type { Friend, ProjectInvite, SharedProject, Task } from "@personal-os/domain";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import JoinPage from "../../app/join";
import { DecisionStack, decideOwn } from "../decisions/decision-stack";
import { SharedTaskSection } from "./assign";
import { Avatar, AvatarStack } from "./avatars";
import { inviteUrl, usePeople, useSharedProject, useSharedProjectNames } from "./data";
import { initials, inviteFacts, namesLine } from "./format";
import { FriendSettingsScreen, FriendsSettingsScreen } from "./friends";
import {
  openSharedProject,
  ProjectInviteScreen,
  SharedProjectsSection,
  useInviteDecisions,
} from "./invites";
import { ProjectShareBar } from "./project-bar";
import { ProjectShareScreen } from "./share-screen";

vi.mock("../../components/dropdown", () => import("../../../test/dropdown"));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  Share: { share: (...args: unknown[]) => h.share(...args) },
}));
// The iPhone page has its own tests in share-page.test.tsx.
vi.mock("../../components/picture-chrome", () => ({ hasPictures: false }));
vi.mock("./share-page", () => ({ ProjectSharePage: () => null }));
vi.mock("../../components/icons", () => ({ Icon: () => null }));

const h = vi.hoisted(() => ({
  params: {} as Record<string, string>,
  push: vi.fn(),
  replace: vi.fn(),
  back: vi.fn(),
  dismissAll: vi.fn(),
  redirect: undefined as unknown,
  share: vi.fn(async (..._args: unknown[]) => ({})),
  toasts: [] as string[],
  feedback: [] as string[],
  undo: undefined as undefined | (() => Promise<unknown>),
  api: {} as Record<string, ReturnType<typeof vi.fn>>,
  friends: undefined as
    | undefined
    | { friends: Friend[]; blocked: { displayName: string; userId: string }[] },
  friendsPending: false,
  settingsRuns: [] as string[],
  settingsOk: true,
  canGoBack: true,
  signedIn: true,
  refetch: vi.fn(),
}));
vi.mock("expo-router", () => ({
  router: {
    push: h.push,
    replace: h.replace,
    back: h.back,
    dismissAll: h.dismissAll,
    canGoBack: () => h.canGoBack,
  },
  useLocalSearchParams: () => h.params,
  Stack: { Screen: () => null },
  Redirect: ({ href }: { href: unknown }) => {
    h.redirect = href;
    return null;
  },
}));
vi.mock("sonner-native", () => ({
  toast: Object.assign((message: string) => h.toasts.push(message), {
    success: (message: string) => h.toasts.push(message),
    error: (message: string) => h.toasts.push(`error: ${message}`),
    info: (message: string) => h.toasts.push(message),
    loading: () => "toast",
    dismiss: () => {},
  }),
}));
vi.mock("../auth/context", () => ({
  useOptionalAuth: () => null,
  useAuth: () => ({
    state: h.signedIn ? { status: "signedIn", user: { id: me } } : { status: "signedOut" },
    session: { epoch: () => 1 },
  }),
}));
vi.mock("../auth/origin", () => ({ mobileAppOrigin: "https://nohmi.example" }));
vi.mock("../tasks/data", () => ({
  refreshTaskReads: async () => {},
  useTaskApi: () => h.api,
  useTaskResources: () => ({
    projects: { data: ownProjects, isPending: false, isError: false, refetch: vi.fn() },
  }),
  useTaskAction: () => ({
    pending: false,
    run: async <T,>(
      _label: string,
      action: () => Promise<T>,
      onSuccess?: (value: T) => void,
      onError?: (error: unknown) => void,
      feedback?: (value: T) => { message: string },
      undo?: (value: T) => Promise<unknown>,
    ) => {
      try {
        const value = await action();
        if (feedback) h.feedback.push(feedback(value).message);
        if (undo) h.undo = () => undo(value);
        onSuccess?.(value);
        return true;
      } catch (error) {
        onError?.(error);
        return false;
      }
    },
  }),
}));
vi.mock("../settings/data", () => ({
  useSettingsResource: () => ({
    data: h.friends,
    isPending: h.friendsPending,
    isError: !h.friends && !h.friendsPending,
    refetch: h.refetch,
  }),
  useSettingsAction: () => ({
    pending: false,
    run: async (action: (api: unknown) => Promise<unknown>, success?: string) => {
      await action(h.api);
      if (!h.settingsOk) return { ok: false };
      if (success) h.settingsRuns.push(success);
      return { ok: true, value: undefined };
    },
  }),
}));
vi.mock("../tasks/searchable-choice", () => ({
  SearchableChoice: ({
    label,
    value,
    options,
    onChange,
    disabled,
  }: {
    label: string;
    value: string;
    options: { value: string; label: string }[];
    onChange: (value: string) => void;
    disabled?: boolean;
  }) => (
    <select
      aria-label={label}
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  ),
}));

const me = "00000000-0000-4000-8000-0000000000a1";
const sam = "00000000-0000-4000-8000-0000000000b2";
const priya = "00000000-0000-4000-8000-0000000000c3";
const projectId = "00000000-0000-4000-8000-0000000000d4";
const listId = "00000000-0000-4000-8000-0000000000e5";
let ownProjects: { id: string; name: string }[] = [];
const member = (userId: string, displayName: string, role: "owner" | "member") => ({
  userId,
  displayName,
  role,
  joinedAt: "2026-12-10T15:00:00.000Z",
});
function sharedProject(access: "owner" | "member" = "owner"): SharedProject {
  const avery = member(me, "Avery Jones", access === "owner" ? "owner" : "member");
  const owner = access === "owner" ? avery : member(sam, "Sam Lee", "owner");
  const others = access === "owner" ? [member(sam, "Sam Lee", "member")] : [avery];
  return {
    access,
    assignedToMeCount: 2,
    id: projectId,
    listId,
    members: [owner, ...others],
    name: "Move to the new apartment",
    notes: null,
    openTaskCount: 5,
    owner: { userId: owner.userId, displayName: owner.displayName },
    targetDate: null,
  };
}
const invite: ProjectInvite = {
  expiresAt: "2026-12-17T15:00:00.000Z",
  id: "00000000-0000-4000-8000-0000000000f6",
  invitedBy: { userId: sam, displayName: "Sam Lee" },
  members: [{ userId: sam, displayName: "Sam Lee" }],
  openTaskCount: 1,
  projectId,
  projectName: "Weekend trip",
};
const friend: Friend = {
  userId: sam,
  displayName: "Sam Lee",
  since: "2026-12-10T15:00:00.000Z",
  sharedProjects: [{ id: projectId, name: "Move to the new apartment" }],
};
let client: import("@tanstack/react-query").QueryClient;
async function wrap(node: React.ReactNode) {
  const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const Provider = ({ children }: PropsWithChildren) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return render(<Provider>{node}</Provider>);
}
beforeEach(() => {
  ownProjects = [];
  h.params = {};
  h.toasts = [];
  h.feedback = [];
  h.settingsRuns = [];
  h.undo = undefined;
  h.friends = undefined;
  h.friendsPending = false;
  h.settingsOk = true;
  h.canGoBack = true;
  h.signedIn = true;
  h.api = {
    listSharedProjects: vi.fn(async () => [sharedProject()]),
    listProjectInvites: vi.fn(async () => [invite, { ...invite, id: "second" }]),
    acceptProjectInvite: vi.fn(async () => sharedProject("member")),
    declineProjectInvite: vi.fn(async () => undefined),
    previewProjectInvite: vi.fn(async () => invite),
    listFriends: vi.fn(async () => ({ friends: [friend], blocked: [] })),
    createProjectInviteLink: vi.fn(async () => ({ id: "link", token: "tok_en-1", expiresAt: "" })),
    inviteFriendToProject: vi.fn(async () => invite),
    removeProjectMember: vi.fn(async () => sharedProject()),
    leaveSharedProject: vi.fn(async () => undefined),
    assignTask: vi.fn(async (_id: string, input: { assigneeUserId: string | null }) => ({
      ...task,
      assigneeUserId: input.assigneeUserId,
      revision: task.revision + 1,
    })),
    removeFriend: vi.fn(async () => undefined),
    blockPerson: vi.fn(async () => undefined),
    unblockPerson: vi.fn(async () => undefined),
  };
  vi.spyOn(window, "confirm").mockReturnValue(true);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
const task = {
  id: "00000000-0000-4000-8000-000000000107",
  revision: 3,
  lifecycle: "completed",
  assigneeUserId: null,
  createdByUserId: sam,
  completedByUserId: me,
} as unknown as Task;

it("formats initials, name lines, invite facts and links plainly", () => {
  expect(initials("avery jones")).toBe("AJ");
  expect(initials("  Sam ")).toBe("S");
  expect(initials("")).toBe("?");
  expect(namesLine([])).toBe("");
  expect(namesLine(["Home"])).toBe("Home");
  expect(namesLine(["Home", "Trip"])).toBe("Home and Trip");
  expect(namesLine(["A", "B", "C", "D", "E"])).toBe("A, B and 3 others");
  expect(inviteFacts({ members: [invite.invitedBy], openTaskCount: 1 })).toBe(
    "1 open task · 1 person",
  );
  expect(inviteFacts({ members: [], openTaskCount: 2 })).toBe("2 open tasks · 0 people");
  expect(inviteUrl("a b", "https://x.example")).toBe("https://x.example/join?invite=a%20b");
  expect(inviteUrl("t")).toBe("https://nohmi.example/join?invite=t");
});

it("draws avatars and a capped stack whose names are the accessible label", () => {
  render(
    <AvatarStack
      max={1}
      people={[
        { userId: me, displayName: "Avery Jones" },
        { userId: sam, displayName: "Sam Lee" },
      ]}
    />,
  );
  expect(screen.getByRole("group", { name: "Avery Jones, Sam Lee" })).toBeVisible();
  expect(screen.getByText("AJ")).toBeVisible();
  expect(screen.getByText("+1")).toBeVisible();
  cleanup();
  render(<Avatar person={{ userId: me, displayName: "Priya" }} />);
  expect(screen.getByText("P")).toBeVisible();
});

it("reads shared projects, names and people, ignoring a malformed answer", async () => {
  let read: {
    project?: SharedProject;
    names?: Map<string, string>;
    people?: Map<string, unknown>;
  } = {};
  function Probe({ id }: { id?: string }) {
    read = { project: useSharedProject(id), names: useSharedProjectNames(), people: usePeople() };
    return null;
  }
  await wrap(<Probe id={projectId} />);
  await waitFor(() => expect(read.project?.name).toBe("Move to the new apartment"));
  expect(read.names?.get(projectId)).toBe("Move to the new apartment");
  expect(read.people?.has(sam)).toBe(true);
  cleanup();
  h.api.listSharedProjects = vi.fn(async () => ({ not: "a list" }));
  await wrap(<Probe />);
  await waitFor(() => expect(h.api.listSharedProjects).toHaveBeenCalled());
  expect(read.project).toBeUndefined();
  expect(read.names?.size).toBe(0);
});

function Invites() {
  return <DecisionStack decisions={useInviteDecisions()} decide={decideOwn} />;
}

it("asks about each pending invite in Tasks' one stack, and joins or declines it", async () => {
  await wrap(<Invites />);
  await screen.findByText("Join Weekend trip?");
  expect(screen.getByText("1 of 2")).toBeVisible();
  expect(screen.getByText(/invited you$/)).toBeVisible();
  expect(screen.getByText(/their agents can see these tasks/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Join: Join Weekend trip?" }));
  await waitFor(() =>
    expect(h.api.acceptProjectInvite).toHaveBeenCalledWith({ inviteId: invite.id }),
  );
  await waitFor(() => expect(screen.queryByText("1 of 2")).toBeNull());
  fireEvent.click(screen.getByRole("button", { name: "Not now: Join Weekend trip?" }));
  await waitFor(() => expect(h.api.declineProjectInvite).toHaveBeenCalledWith("second"));
  cleanup();
  h.api.listProjectInvites = vi.fn(async () => []);
  const { container } = await wrap(<Invites />);
  await waitFor(() => expect(h.api.listProjectInvites).toHaveBeenCalled());
  expect(container).toBeEmptyDOMElement();
});

it("says why an invite can't be answered any more, and reads the invites again", async () => {
  h.api.acceptProjectInvite = vi.fn(async () => {
    throw new ApiClientError({
      code: "conflict",
      message: "This invite has expired.",
      status: 409,
    });
  });
  await wrap(<Invites />);
  fireEvent.click(await screen.findByRole("button", { name: "Join: Join Weekend trip?" }));
  await waitFor(() => expect(h.toasts).toContain("This invite has expired."));
  await waitFor(() => expect(h.api.listProjectInvites).toHaveBeenCalledTimes(2));
});

it("opens an invite link as a decision and lands in the joined project", async () => {
  h.params = { token: "tok_en-1" };
  await wrap(<ProjectInviteScreen />);
  await screen.findByText("Join Weekend trip?");
  fireEvent.click(screen.getByRole("button", { name: /^Join: / }));
  await waitFor(() =>
    expect(h.replace).toHaveBeenCalledWith({
      pathname: "/task-browser",
      params: expect.objectContaining({ projectId, listId, title: "Move to the new apartment" }),
    }),
  );
  expect(h.api.acceptProjectInvite).toHaveBeenCalledWith({ token: "tok_en-1" });
  cleanup();
  await wrap(<ProjectInviteScreen />);
  await screen.findByText("Join Weekend trip?");
  fireEvent.click(screen.getByRole("button", { name: /^Not now: / }));
  expect(h.back).toHaveBeenCalled();
  cleanup();
  h.api.previewProjectInvite = vi.fn(async () => {
    throw new ApiClientError({
      status: 404,
      code: "NOT_FOUND",
      message: "This invite has expired. Ask for a new link.",
    });
  });
  await wrap(<ProjectInviteScreen />);
  expect(await screen.findByText("This invite has expired. Ask for a new link.")).toBeVisible();
  cleanup();
  h.params = {};
  await wrap(<ProjectInviteScreen />);
  expect(screen.getByText("This invite link isn’t valid. Ask for a new one.")).toBeVisible();
});

it("calls a cut-short invite link not valid instead of describing the request", async () => {
  h.params = { token: "tok_en-1" };
  h.api.previewProjectInvite = vi.fn(async () => {
    throw new ApiClientError({
      status: 400,
      code: "invalid_request",
      message: "The request did not match the expected shape.",
    });
  });
  await wrap(<ProjectInviteScreen />);
  expect(await screen.findByText("This invite link isn’t valid. Ask for a new one.")).toBeVisible();
  expect(screen.queryByText("The request did not match the expected shape.")).toBeNull();
  expect(screen.queryByRole("button", { name: "Retry loading" })).toBeNull();
});

it("reads an invite link again after a lost connection, without calling the link bad", async () => {
  h.params = { token: "tok_en-1" };
  h.api.previewProjectInvite = vi.fn(async () => {
    throw new TypeError("Failed to fetch");
  });
  await wrap(<ProjectInviteScreen />);
  const retry = await screen.findByRole("button", { name: "Retry loading" });
  expect(screen.queryByText("Failed to fetch")).toBeNull();
  h.api.previewProjectInvite.mockImplementation(async () => invite);
  fireEvent.click(retry);
  expect(await screen.findByRole("button", { name: /^Join: / })).toBeVisible();
});

it("routes a web invite link to the invite screen", () => {
  h.params = { invite: "tok_en-1" };
  render(<JoinPage />);
  expect(h.redirect).toEqual({ pathname: "/project-invite", params: { token: "tok_en-1" } });
  h.params = {};
  render(<JoinPage />);
  expect(h.redirect).toEqual({ pathname: "/project-invite", params: { token: "" } });
});

it("lists shared projects with their people and opens one", async () => {
  await wrap(<SharedProjectsSection />);
  const row = await screen.findByRole("button", { name: "Move to the new apartment" });
  expect(screen.getByText("2 assigned to you")).toBeVisible();
  fireEvent.click(row);
  expect(h.push).toHaveBeenCalledWith(
    expect.objectContaining({
      pathname: "/task-browser",
      params: expect.objectContaining({ projectId }),
    }),
  );
  openSharedProject(sharedProject());
  cleanup();
  h.api.listSharedProjects = vi.fn(async () => []);
  const { container } = await wrap(<SharedProjectsSection />);
  await waitFor(() => expect(h.api.listSharedProjects).toHaveBeenCalled());
  expect(container).toBeEmptyDOMElement();
});

it("adds avatars and a Share pill to a project header", async () => {
  await wrap(<ProjectShareBar projectId={projectId} canShare={false} />);
  fireEvent.click(await screen.findByRole("button", { name: "Share, people in this project" }));
  expect(h.push).toHaveBeenCalledWith({ pathname: "/project-share", params: { id: projectId } });
  cleanup();
  h.api.listSharedProjects = vi.fn(async () => []);
  await wrap(<ProjectShareBar projectId={projectId} canShare />);
  expect(screen.getByText("Only you")).toBeVisible();
  cleanup();
  const { container } = await wrap(<ProjectShareBar projectId={projectId} canShare={false} />);
  await waitFor(() => expect(h.api.listSharedProjects).toHaveBeenCalled());
  expect(container).toBeEmptyDOMElement();
});

it("lets the owner remove members, invite friends and copy a link", async () => {
  const writeText = vi.fn(async () => {});
  Object.assign(navigator, { clipboard: { writeText } });
  h.params = { id: projectId };
  h.api.listFriends = vi.fn(async () => ({
    friends: [friend, { ...friend, userId: priya, displayName: "Priya Rao" }],
    blocked: [],
  }));
  await wrap(<ProjectShareScreen />);
  fireEvent.click(await screen.findByRole("button", { name: "Sam Lee, Member" }));
  await waitFor(() => expect(h.api.removeProjectMember).toHaveBeenCalledWith(projectId, sam));
  fireEvent.click(await screen.findByRole("button", { name: "Invite Priya Rao" }));
  await waitFor(() => expect(h.api.inviteFriendToProject).toHaveBeenCalledWith(projectId, priya));
  fireEvent.click(screen.getByRole("button", { name: "Copy invite link" }));
  await waitFor(() =>
    expect(writeText).toHaveBeenCalledWith("https://nohmi.example/join?invite=tok_en-1"),
  );
  await waitFor(() => expect(h.toasts).toContain("Invite link copied"));
  expect(h.feedback).toEqual([
    "Sam Lee removed",
    "Invite sent to Priya Rao",
    "Invite link ready · works for 7 days",
  ]);
  expect(screen.queryByRole("button", { name: "Leave project" })).not.toBeInTheDocument();
});

it("tells the owner when no friends are left to invite and when copying fails", async () => {
  Object.assign(navigator, {
    clipboard: {
      writeText: vi.fn(async () => {
        throw new Error("denied");
      }),
    },
  });
  h.params = { id: projectId };
  await wrap(<ProjectShareScreen />);
  expect(await screen.findByText("Everyone you know is already here.")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Copy invite link" }));
  await waitFor(() => expect(h.toasts[0]).toMatch(/^error: Couldn’t copy/));
  cleanup();
  h.api.listFriends = vi.fn(async () => ({ friends: [], blocked: [] }));
  await wrap(<ProjectShareScreen />);
  expect(
    await screen.findByText("Friends appear here after they join one of your projects."),
  ).toBeVisible();
});

it("shares an unshared project the person owns, and handles a missing one", async () => {
  ownProjects = [{ id: projectId, name: "Garden" }];
  h.api.listSharedProjects = vi.fn(async () => []);
  h.params = { id: projectId };
  await wrap(<ProjectShareScreen />);
  expect(await screen.findByText("Only you so far")).toBeVisible();
  cleanup();
  ownProjects = [];
  await wrap(<ProjectShareScreen />);
  expect(await screen.findByText("This project isn’t shared with you anymore.")).toBeVisible();
});

it("offers to read a project again when it could not be read, and never calls it gone", async () => {
  h.api.listSharedProjects = vi.fn(async () => {
    throw new Error("offline");
  });
  h.params = { id: projectId };
  await wrap(<ProjectShareScreen />);
  const retry = await screen.findByRole("button", { name: "Retry loading" });
  expect(screen.queryByText("This project isn’t shared with you anymore.")).toBeNull();
  h.api.listSharedProjects.mockImplementation(async () => [sharedProject("member")]);
  fireEvent.click(retry);
  expect(await screen.findByRole("button", { name: "Leave project" })).toBeVisible();
});

it("lets a member see the people and leave", async () => {
  h.api.listSharedProjects = vi.fn(async () => [sharedProject("member")]);
  h.params = { id: projectId };
  await wrap(<ProjectShareScreen />);
  expect(await screen.findByLabelText("Avery Jones (you), Member")).toBeDisabled();
  expect(screen.queryByText("Anyone else")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Leave project" }));
  await waitFor(() => expect(h.api.leaveSharedProject).toHaveBeenCalledWith(projectId));
  expect(h.dismissAll).toHaveBeenCalled();
  expect(h.feedback).toEqual(["You left Move to the new apartment"]);
  expect(h.api.listFriends).not.toHaveBeenCalled();
});

it("assigns a shared task with Undo and credits who added and completed it", async () => {
  const onChange = vi.fn();
  const onError = vi.fn();
  const project = sharedProject();
  render(
    <SharedTaskSection
      task={task}
      project={project}
      disabled={false}
      onChange={onChange}
      onError={onError}
    />,
  );
  expect(screen.getByText("Added by Sam Lee · Completed by you")).toBeVisible();
  const select = screen.getByRole("combobox", { name: "Assigned to" });
  fireEvent.change(select, { target: { value: sam } });
  await waitFor(() =>
    expect(h.api.assignTask).toHaveBeenCalledWith(task.id, {
      assigneeUserId: sam,
      expectedRevision: 3,
    }),
  );
  expect(h.feedback).toEqual(["Assigned to Sam Lee"]);
  await act(async () => {
    await h.undo?.();
  });
  expect(h.api.assignTask).toHaveBeenLastCalledWith(task.id, {
    assigneeUserId: null,
    expectedRevision: 4,
  });
  fireEvent.change(select, { target: { value: me } });
  await waitFor(() => expect(h.feedback).toContain("Assigned to you"));
  cleanup();
  render(
    <SharedTaskSection
      task={{ ...task, assigneeUserId: me, lifecycle: "open", createdByUserId: null } as Task}
      project={project}
      disabled={false}
      onChange={onChange}
      onError={onError}
    />,
  );
  fireEvent.change(screen.getByRole("combobox", { name: "Assigned to" }), {
    target: { value: me },
  });
  fireEvent.change(screen.getByRole("combobox", { name: "Assigned to" }), {
    target: { value: "" },
  });
  await waitFor(() => expect(h.feedback).toContain("Unassigned"));
  h.api.assignTask = vi.fn(async () => {
    throw new Error("nope");
  });
  fireEvent.change(screen.getByRole("combobox", { name: "Assigned to" }), {
    target: { value: priya },
  });
  await waitFor(() => expect(onError).toHaveBeenCalled());
  cleanup();
  render(
    <SharedTaskSection
      task={{ ...task, createdByUserId: priya, completedByUserId: null } as Task}
      project={project}
      disabled
      onChange={onChange}
      onError={onError}
    />,
  );
  expect(screen.getByText("Added by Someone")).toBeVisible();
});

it("lists friends and blocked people, and unblocks", async () => {
  h.friends = {
    friends: [friend, { ...friend, userId: priya, displayName: "Priya Rao", sharedProjects: [] }],
    blocked: [{ userId: "blocked", displayName: "Jordan" }],
  };
  await wrap(<FriendsSettingsScreen />);
  const row = screen.getByRole("button", { name: "Sam Lee" });
  fireEvent.mouseDown(row);
  fireEvent.mouseUp(row);
  fireEvent.mouseDown(screen.getByRole("button", { name: "Jordan, blocked" }));
  fireEvent.click(row);
  expect(h.push).toHaveBeenCalledWith({
    pathname: "/settings/friends/person",
    params: { id: sam },
  });
  expect(screen.getByText("No shared projects right now")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Jordan, blocked" }));
  await waitFor(() => expect(h.api.unblockPerson).toHaveBeenCalledWith("blocked"));
  expect(h.settingsRuns).toEqual(["Jordan unblocked"]);
  cleanup();
  h.friends = { friends: [], blocked: [] };
  await wrap(<FriendsSettingsScreen />);
  expect(screen.getByText(/Everyone who joins becomes your friend here/)).toBeVisible();
  cleanup();
  h.friends = undefined;
  h.friendsPending = true;
  await wrap(<FriendsSettingsScreen />);
  expect(screen.getByRole("progressbar")).toBeInTheDocument();
});

it("removes or blocks one friend from their page", async () => {
  h.friends = { friends: [friend], blocked: [] };
  h.params = { id: sam };
  await wrap(<FriendSettingsScreen />);
  expect(screen.getByText("Move to the new apartment")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Remove friend" }));
  await waitFor(() => expect(h.api.removeFriend).toHaveBeenCalledWith(sam));
  fireEvent.click(screen.getByRole("button", { name: "Block" }));
  await waitFor(() => expect(h.api.blockPerson).toHaveBeenCalledWith(sam));
  expect(h.settingsRuns).toEqual(["Sam Lee removed from friends", "Sam Lee blocked"]);
  expect(h.back).toHaveBeenCalledTimes(2);
  cleanup();
  h.friends = { friends: [{ ...friend, sharedProjects: [] }], blocked: [] };
  await wrap(<FriendSettingsScreen />);
  expect(screen.getByText("None right now.")).toBeVisible();
  cleanup();
  h.params = { id: "gone" };
  await wrap(<FriendSettingsScreen />);
  expect(screen.getByText("You’re not friends with this person anymore.")).toBeVisible();
});

it("marks only friend and shared-task reads stale after a friend change", async () => {
  h.friends = { friends: [friend], blocked: [{ userId: "blocked", displayName: "Jordan" }] };
  await wrap(<FriendsSettingsScreen />);
  const keys = [
    ["settings", me, 1, "friends"],
    ["settings", me, 1, "security"],
    ["tasks", "shared"],
    ["tasks", "invites"],
    ["tasks", "friends"],
    ["tasks", "list"],
    ["mail", "friends"],
  ];
  for (const key of keys) client.setQueryData(key, { cached: true });
  fireEvent.click(screen.getByRole("button", { name: "Jordan, blocked" }));
  await waitFor(() => expect(client.getQueryState(["tasks", "friends"])?.isInvalidated).toBe(true));
  expect(keys.map((key) => client.getQueryState(key)?.isInvalidated)).toEqual([
    true,
    false,
    true,
    true,
    true,
    false,
    false,
  ]);
});

it("stays on a friend's page when removing fails and leaves through Friends without history", async () => {
  h.friends = { friends: [friend], blocked: [] };
  h.params = { id: sam };
  h.settingsOk = false;
  await wrap(<FriendSettingsScreen />);
  fireEvent.click(screen.getByRole("button", { name: "Remove friend" }));
  await waitFor(() => expect(h.api.removeFriend).toHaveBeenCalledWith(sam));
  fireEvent.click(screen.getByRole("button", { name: "Block" }));
  await waitFor(() => expect(h.api.blockPerson).toHaveBeenCalledWith(sam));
  expect(h.back).not.toHaveBeenCalled();
  expect(h.replace).not.toHaveBeenCalled();
  h.settingsOk = true;
  h.canGoBack = false;
  fireEvent.click(screen.getByRole("button", { name: "Block" }));
  await waitFor(() => expect(h.replace).toHaveBeenCalledWith("/settings/friends"));
  expect(h.back).not.toHaveBeenCalled();
});

it("offers a retry when a friend's page could not load, and renders nothing signed out", async () => {
  h.params = { id: sam };
  await wrap(<FriendSettingsScreen />);
  fireEvent.click(screen.getByRole("button", { name: "Retry loading" }));
  expect(h.refetch).toHaveBeenCalledOnce();
  cleanup();
  h.signedIn = false;
  h.friends = { friends: [friend], blocked: [] };
  const friendsView = await wrap(<FriendsSettingsScreen />);
  expect(friendsView.container.textContent).toBe("");
  cleanup();
  const pageView = await wrap(<FriendSettingsScreen />);
  expect(pageView.container.textContent).toBe("");
});
