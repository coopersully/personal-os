// @vitest-environment jsdom
/** The person's computers: the list, one computer, its files, who can use it and adding one. */
import type { Computer, ComputerOverview, ConnectedApp } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { type PropsWithChildren, type ReactElement, type ReactNode, useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mountPage, problemsOn, resetFeedback } from "../../components/feedback-store";
import {
  answerWords,
  computerLine,
  computerPlaces,
  computerVitals,
  shorten,
  storageHill,
  updatesWords,
  uptimeWords,
} from "./computers-look";
import { DeviceScreen } from "./device";
import { DeviceAccessScreen, whoCanUse } from "./device-access";
import { DeviceAddScreen } from "./device-add";
import { DeviceFilesScreen } from "./device-files";
import { DevicesScreen } from "./devices";

vi.mock("../../components/dropdown", () => import("../../../test/dropdown"));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
type Action = { id: string; label: string; onPress: () => void };
const h = vi.hoisted(() => ({
  api: {} as Record<string, ReturnType<typeof vi.fn>>,
  signedIn: true,
  pictures: false,
  params: {} as Record<string, string>,
  menu: [] as { id: string; label: string; onPress: () => void }[],
  dirty: false,
  router: { push: vi.fn(), back: vi.fn(), replace: vi.fn(), canGoBack: vi.fn(() => true) },
  toast: { loading: vi.fn(() => "toast"), success: vi.fn(), error: vi.fn(), dismiss: vi.fn() },
  copy: vi.fn(async (_text: string) => true),
  confirm: vi.fn(),
}));
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  Platform: { OS: "ios" },
}));
vi.mock("expo-clipboard", () => ({ setStringAsync: h.copy }));
vi.mock("expo-router", () => ({
  router: h.router,
  useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
  useLocalSearchParams: () => h.params,
  Redirect: ({ href }: { href: string }) => <a href={href}>Elsewhere</a>,
  Stack: { Screen: () => null },
}));
vi.mock("react-native-svg", () => import("../../../test/svg"));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 47, bottom: 34, left: 0, right: 0 }),
}));
vi.mock("sonner-native", () => ({ toast: h.toast }));
vi.mock("../auth/context", () => {
  const session = { epoch: () => 1, api: () => h.api };
  return {
    useOptionalAuth: () => null,
    useAuth: () => ({
      state: {
        user: h.signedIn ? { id: "owner", planningTimezone: "UTC" } : null,
      },
      session,
    }),
  };
});
vi.mock("../../components/icons", () => ({ icons: {}, Icon: () => null }));
vi.mock("../../components/screen", () => ({
  Screen: ({ children }: PropsWithChildren) => <main>{children}</main>,
}));
vi.mock("../../components/keyboard-avoiding-page", () => ({
  KeyboardAvoidingPage: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("../../components/editor-header", () => ({
  editorActionsOptions: (_label: string, actions: Action[]) => {
    h.menu = actions;
    return {};
  },
}));
vi.mock("../../components/picture-screen", () => ({
  get hasPictures() {
    return h.pictures;
  },
  PictureScreen: ({
    picture,
    children,
  }: PropsWithChildren<{ picture: { title: string; art?: ReactNode; artLabel?: string } }>) => (
    <main>
      <h1>{picture.title}</h1>
      <div role="img" aria-label={picture.artLabel}>
        {picture.art}
      </div>
      {children}
    </main>
  ),
}));
vi.mock("../../components/workspace-chrome", () => ({ WorkspaceChrome: () => null }));
vi.mock("../../components/header-page", () => ({ useWorkspaceHeader: () => {} }));
vi.mock("../../components/forms/use-dirty-dismiss", () => ({
  useDirtyDismiss: (dirty: boolean) => {
    h.dirty = dirty;
  },
}));
vi.mock("../../components/page-focus", () => ({ usePageFocused: () => true }));
vi.mock("../tasks/data", () => ({ errorMessage: (error: Error) => error.message }));
vi.mock("../tasks/ui", () => ({ confirm: h.confirm, Choice: () => null }));

const gb = 1_000_000_000;
const now = new Date(2026, 6, 14, 13, 10);
const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000).toISOString();
const dayAgo = (days: number) => {
  const at = new Date(Date.UTC(2026, 6, 14) - days * 86_400_000);
  return at.toISOString().slice(0, 10);
};
const mini: Computer = {
  id: "mini",
  name: "Mac Mini",
  platform: "macos",
  kind: "mini",
  alwaysOn: true,
  on: true,
  lastSeenAt: ago(2),
  reading: {
    osVersion: "26.6",
    uptimeSeconds: 12 * 86_400,
    processorPercent: 4,
    memory: { usedBytes: 9 * 1024 ** 3, totalBytes: 16 * 1024 ** 3, tight: false },
    disk: { totalBytes: 256 * gb, freeBytes: 35 * gb },
    heat: "normal",
    battery: null,
    updates: ["macOS 26.7"],
    copy: { set: false, lastAt: null },
    nohmi: { backupAt: ago(120) },
  },
  room: {
    usedBytes: 221 * gb,
    freeBytes: 35 * gb,
    totalBytes: 256 * gb,
    low: false,
    fullOn: "2026-08-20",
    tightOn: "2026-08-10",
    lasting: false,
  },
  storage: {
    measuredAt: ago(300),
    items: [
      { name: "nohmi", bytes: 52 * gb },
      { name: "Apps and macOS", bytes: 78 * gb },
      { name: "Crumbs", bytes: 1_000 },
    ],
  },
  cleanup: null,
  can: ["restart_nohmi", "restart", "clear"],
  wokenBy: null,
  days: [20, 10, 0].map((days) => ({
    day: dayAgo(days),
    usedBytes: (221 - days) * gb,
    totalBytes: 256 * gb,
  })),
  actions: [],
  access: [],
};
const pc: Computer = {
  ...mini,
  id: "pc",
  name: "Windows PC",
  platform: "windows",
  kind: "desktop",
  alwaysOn: false,
  on: false,
  lastSeenAt: ago(6 * 1440),
  days: [],
  can: ["wake"],
  wokenBy: "Mac Mini",
  reading: mini.reading && { ...mini.reading, nohmi: null, copy: null },
};
const cleanupList = {
  digest: "a".repeat(64),
  label: "old game backups",
  keeps: "Your world stays.",
  bytes: 23 * gb,
  files: [{ name: "one.tar", bytes: 12 * gb, changedAt: ago(5000) }],
};
const question = {
  kind: "clear" as const,
  id: "clear:mini:a",
  computerId: "mini",
  computerName: "Mac Mini",
  title: "Clear 23 GB of old game backups?",
  detail: "12 GB is left.",
  yes: "Clear 23 GB",
  no: "Keep them",
  files: true,
};
const action = (over: Partial<Computer["actions"][number]>) => ({
  id: "action",
  computerId: "pc",
  kind: "wake" as const,
  status: "waiting" as const,
  askedBy: null,
  label: null,
  bytes: null,
  reason: null,
  askedAt: ago(1),
  finishedAt: null,
  ...over,
});
const overview = (over: Partial<ComputerOverview> = {}): ComputerOverview => ({
  computers: [mini, pc],
  question: null,
  lately: [
    {
      id: "event",
      computerId: "mini",
      kind: "action",
      title: "Cleared 23 GB on the Mac Mini",
      detail: "You said yes",
      at: ago(60),
    },
  ],
  asOf: now.toISOString(),
  ...over,
});
const claude = {
  id: "claude",
  kind: "app",
  name: "Claude",
  returnsTo: "claude.ai",
  live: true,
} as ConnectedApp;

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["Date"], now });
  Object.assign(h, { signedIn: true, pictures: true, params: { id: "mini" }, menu: [] });
  h.api = {
    listComputers: vi.fn(async () => overview()),
    listConnectedApps: vi.fn(async () => [claude, { ...claude, id: "gone", live: false }]),
    startComputerPairing: vi.fn(async () => ({
      id: "added-line",
      expiresAt: ago(-30),
      commands: { macos: "curl mac", windows: "irm windows" },
    })),
    updateComputer: vi.fn(async () => overview()),
    removeComputer: vi.fn(async () => overview({ computers: [pc] })),
    setComputerAccess: vi.fn(async () => overview()),
    runComputerAction: vi.fn(async () => action({})),
    answerComputerQuestion: vi.fn(async () => overview()),
  };
});
afterEach(() => {
  cleanup();
  resetFeedback();
  vi.useRealTimers();
});

const show = (page: ReactElement) =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      {page}
    </QueryClientProvider>,
  );
const button = (name: string | RegExp) => screen.findByRole("button", { name });
const only = (computer: Computer, over: Partial<ComputerOverview> = {}) =>
  h.api.listComputers?.mockResolvedValue(overview({ computers: [computer], ...over }));
const choose = (label: string) => act(() => h.menu.find((item) => item.label === label)?.onPress());
/** Says yes to the last question asked. */
const agree = () => act(async () => h.confirm.mock.lastCall?.[2]());

it("draws nothing once the person has signed out", () => {
  h.signedIn = false;
  for (const Page of [
    DevicesScreen,
    DeviceScreen,
    DeviceFilesScreen,
    DeviceAccessScreen,
    DeviceAddScreen,
  ]) {
    expect(show(<Page />).container).toBeEmptyDOMElement();
    cleanup();
  }
});

describe.each([true, false])("Every computer, with a drawing on iPhone: %s", (pictures) => {
  beforeEach(() => {
    h.pictures = pictures;
  });
  it("says what is fine and what it can't know", async () => {
    show(<DevicesScreen />);
    expect(await screen.findByText("The Mac Mini is fine")).toBeInTheDocument();
    expect(screen.getAllByText("Lately")).toHaveLength(1);
    expect(screen.getByText("You said yes. Today at 12:10 PM")).toBeInTheDocument();
  });
  it("offers to add the first one", async () => {
    h.api.listComputers?.mockResolvedValue(overview({ computers: [], lately: [] }));
    show(<DevicesScreen />);
    expect(await screen.findByText("Add your computers")).toBeInTheDocument();
    expect(screen.queryByText("Lately")).toBeNull();
    fireEvent.click(await button("Add a computer"));
    expect(h.router.push).toHaveBeenLastCalledWith("/settings/devices/add");
  });
  it("offers another try when the list can't load", async () => {
    h.api.listComputers?.mockRejectedValue(new Error("No connection"));
    show(<DevicesScreen />);
    expect(await button("Try again")).toBeInTheDocument();
  });
});

it("says so when it can no longer reach nohmi, and keeps the last numbers with their time", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <DevicesScreen />
    </QueryClientProvider>,
  );
  expect(await screen.findByText("The Mac Mini is fine")).toBeInTheDocument();
  expect(h.toast.error).not.toHaveBeenCalled();
  h.api.listComputers?.mockRejectedValue(new Error("No connection"));
  await act(() => client.refetchQueries());
  // No page is mounted around it here, so the alert falls back to a toast.
  await waitFor(
    () =>
      expect(h.toast.error).toHaveBeenCalledWith(
        "Couldn’t reach nohmi",
        expect.objectContaining({ description: "These numbers are from today at 1:10 PM." }),
      ),
    { timeout: 3_000 },
  );
  expect(screen.getByText("The Mac Mini is fine")).toBeInTheDocument();
});

it("keeps the alert on the list after a computer opened from it is closed", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const pages = (computer: boolean) => (
    <QueryClientProvider client={client}>
      <List />
      {computer && <DeviceScreen />}
    </QueryClientProvider>
  );
  // What the list's own page would show.
  const page = { kind: "page" } as const;
  const List = () => {
    useEffect(() => mountPage(page), []);
    return <DevicesScreen />;
  };
  const view = render(pages(false));
  await screen.findByText("The Mac Mini is fine");
  h.api.listComputers?.mockRejectedValue(new Error("No connection"));
  await act(() => client.refetchQueries());
  await waitFor(() =>
    expect(problemsOn(page).map(({ title }) => title)).toEqual(["Couldn’t reach nohmi"]),
  );
  view.rerender(pages(true));
  await screen.findByRole("heading", { name: "35 GB free" });
  view.rerender(pages(false));
  expect(problemsOn(page)).toHaveLength(1);
});

it("never says that nothing needs the person right above a question", async () => {
  only(mini, { question });
  h.pictures = false;
  show(<DevicesScreen />);
  expect(await screen.findByText("One thing to decide.")).toBeInTheDocument();
  expect(screen.queryByText("Nothing needs you.")).toBeNull();
});

it("opens a computer from its row, which says how old its numbers are", async () => {
  show(<DevicesScreen />);
  expect(await screen.findByText("Runs nohmi. Checked 2 min ago")).toBeInTheDocument();
  expect(screen.getByText("Last heard from July 8")).toBeInTheDocument();
  fireEvent.click(await button("Windows PC"));
  expect(h.router.push).toHaveBeenLastCalledWith("/settings/devices/computer?id=pc");
});

it("answers the question about a computer in place", async () => {
  h.api.listComputers?.mockResolvedValue(overview({ question }));
  show(<DevicesScreen />);
  fireEvent.click(await button(/See the files$/));
  expect(h.router.push).toHaveBeenLastCalledWith("/settings/devices/files?id=mini");
  fireEvent.click(await button(/^Clear 23 GB:/));
  await waitFor(() =>
    expect(h.api.answerComputerQuestion).toHaveBeenCalledWith({ id: question.id, answer: "yes" }),
  );
  await waitFor(() => expect(screen.queryByText(question.title)).toBeNull());
});

describe("One computer", () => {
  it.each([true, false])("shows room, vitals and safety, drawing: %s", async (pictures) => {
    h.pictures = pictures;
    show(<DeviceScreen />);
    expect(await screen.findByRole("heading", { name: "35 GB free" })).toBeInTheDocument();
    for (const text of [
      "Quiet",
      "9 of 16 GB",
      "Normal",
      "12 days",
      "2h ago",
      "1 waiting",
      "None yet",
    ])
      expect(screen.getByText(text)).toBeInTheDocument();
    expect(screen.getByLabelText("Apps and macOS, 78 GB")).toBeInTheDocument();
    expect(screen.queryByText("Crumbs")).toBeNull();
    expect(
      screen.getByLabelText("Storage in use over the last 20 days, against 256 GB."),
    ).toBeInTheDocument();
  });

  it("restarts only after a yes, and shows it on the row", async () => {
    show(<DeviceScreen />);
    fireEvent.click(await button("Restart the Mac Mini"));
    expect(h.confirm.mock.lastCall?.[1]).toBe("nohmi goes with it for a few minutes.");
    expect(h.api.runComputerAction).not.toHaveBeenCalled();
    only({ ...mini, actions: [action({ computerId: "mini", kind: "restart" })] });
    await agree();
    expect(h.api.runComputerAction).toHaveBeenCalledWith("mini", { kind: "restart" });
    expect(await screen.findByText("Restarting…")).toBeInTheDocument();
  });

  it("says Waking until the computer answers", async () => {
    h.params = { id: "pc" };
    show(<DeviceScreen />);
    expect(await screen.findByText("The Windows PC is off")).toBeInTheDocument();
    expect(screen.getByText(/^The Mac Mini sends the wake-up/)).toBeInTheDocument();
    only({ ...pc, actions: [action({})] });
    fireEvent.click(await button("Wake it up"));
    expect(await button("Waking…")).toBeDisabled();
    expect(h.api.runComputerAction).toHaveBeenCalledWith("pc", { kind: "wake" });
  });

  it("gives the likely reasons when it doesn't wake", async () => {
    h.params = { id: "pc" };
    only({ ...pc, actions: [action({ status: "failed", finishedAt: ago(1) })] });
    show(<DeviceScreen />);
    expect(await screen.findByText("It didn’t wake up")).toBeInTheDocument();
    expect(screen.getByText("It’s shut down, not asleep")).toBeInTheDocument();
    expect(await button("Try again")).toBeEnabled();
  });

  it("doesn't blame an old try once the computer was on again since", async () => {
    h.params = { id: "pc" };
    only({ ...pc, actions: [action({ status: "failed", finishedAt: ago(8 * 1440) })] });
    show(<DeviceScreen />);
    expect(await screen.findByText("The Windows PC is off")).toBeInTheDocument();
    expect(screen.queryByText("It’s shut down, not asleep")).toBeNull();
  });

  it("counts only apps that are still connected, and says when a restart failed", async () => {
    const access = ["claude", "gone"].map((connectionId) => ({
      connectionId,
      level: "look" as const,
    }));
    const failed = action({ computerId: "mini", kind: "restart", status: "failed" });
    only({ ...mini, access, actions: [failed] });
    show(<DeviceScreen />);
    expect(await screen.findByText("1 app")).toBeInTheDocument();
    expect(screen.getByText("It didn’t restart last time")).toBeInTheDocument();
  });

  it("says so when nothing can wake it, and when it never reported", async () => {
    h.params = { id: "pc" };
    only({ ...pc, can: [], wokenBy: null });
    show(<DeviceScreen />);
    expect(await screen.findByText(/^nohmi can’t wake it yet/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Wake it up" })).toBeNull();
    cleanup();
    only({ ...pc, lastSeenAt: null, reading: null, room: null, storage: null });
    show(<DeviceScreen />);
    expect(await screen.findByText("Waiting to hear from it")).toBeInTheDocument();
  });

  it("renames and removes it", async () => {
    show(<DeviceScreen />);
    await screen.findByText("35 GB free");
    await choose("Rename");
    const field = screen.getByLabelText("Name");
    expect(await button("Save")).toBeDisabled();
    fireEvent.change(field, { target: { value: " Atlas " } });
    fireEvent.click(await button("Save"));
    await waitFor(() =>
      expect(h.api.updateComputer).toHaveBeenCalledWith("mini", { name: "Atlas" }),
    );
    await screen.findByText("35 GB free");
    await choose("Remove");
    await agree();
    expect(h.api.removeComputer).toHaveBeenCalledWith("mini");
    expect(h.router.back).toHaveBeenCalled();
  });

  it("goes back to the list when the computer is gone", async () => {
    h.params = { id: "elsewhere" };
    show(<DeviceScreen />);
    expect(await screen.findByText("Elsewhere")).toHaveAttribute("href", "/settings/devices");
  });
});

describe("The files", () => {
  it("clears exactly the list shown", async () => {
    only({ ...mini, cleanup: cleanupList });
    show(<DeviceFilesScreen />);
    expect(await screen.findByText("one.tar")).toBeInTheDocument();
    fireEvent.click(await button("Clear 23 GB"));
    await waitFor(() =>
      expect(h.api.runComputerAction).toHaveBeenCalledWith("mini", {
        kind: "clear",
        digest: cleanupList.digest,
      }),
    );
    await waitFor(() => expect(h.router.back).toHaveBeenCalled());
  });
  it("can't clear on a computer that is off, and says when there is nothing", async () => {
    only({ ...mini, on: false, cleanup: cleanupList });
    show(<DeviceFilesScreen />);
    expect(await button("Clear 23 GB")).toBeDisabled();
    cleanup();
    only(mini);
    show(<DeviceFilesScreen />);
    expect(await screen.findByText("Nothing to clear")).toBeInTheDocument();
  });
});

describe("Who can use it", () => {
  it("starts every app at Off and saves a choice in place", async () => {
    show(<DeviceAccessScreen />);
    expect(await screen.findByRole("radio", { name: "Claude: Off" })).toBeChecked();
    expect(screen.getAllByRole("radiogroup")).toHaveLength(1);
    const saved = { ...mini, access: [{ connectionId: "claude", level: "run" as const }] };
    // Another app's save was on its way too, so this answer doesn't speak for it.
    const other = { connectionId: "other", level: "look" as const };
    h.api.setComputerAccess?.mockImplementation(async () => {
      only({ ...saved, access: [...saved.access, other] });
      return overview({ computers: [{ ...saved, name: "Old name" }] });
    });
    fireEvent.click(screen.getByRole("radio", { name: "Claude: Run" }));
    expect(await screen.findByText("Claude can run things on the Mac Mini")).toBeInTheDocument();
    expect(h.api.setComputerAccess).toHaveBeenCalledWith("mini", {
      connectionId: "claude",
      level: "run",
    });
  });
  it("claims nothing about who can use it before it knows", async () => {
    only({ ...mini, access: [{ connectionId: "claude", level: "run" }] });
    h.api.listConnectedApps?.mockRejectedValue(new Error("No connection"));
    show(<DeviceAccessScreen />);
    expect(await button("Try again")).toBeInTheDocument();
    expect(screen.getByText("Who can use the Mac Mini")).toBeInTheDocument();
    expect(screen.queryByText(/^Only you/)).toBeNull();
  });
  it("puts the most an app can do in the title", () => {
    expect(whoCanUse("Atlas", [{ name: "Claude", level: "off" }])).toBe("Only you can use Atlas");
    expect(
      whoCanUse("MacBook", [
        { name: "Claude", level: "look" },
        { name: "Codex", level: "look" },
      ]),
    ).toBe("Claude and Codex can look at the MacBook");
  });
});

describe("Adding one", () => {
  const added = (computerId: string, minutes: number, id = "added-line") => ({
    id,
    computerId,
    kind: "added" as const,
    title: "Added",
    detail: null,
    at: ago(minutes),
  });
  it("gives a line for each kind and moves on once the computer is in, even without numbers", async () => {
    // Added with a line from another page, so it isn't the one this page waits for.
    const before = overview({ lately: [added("mini", -1, "another-line")] });
    h.api.listComputers?.mockResolvedValueOnce(before);
    h.api.listComputers?.mockResolvedValue({
      ...before,
      lately: [added("pc", -1), ...before.lately],
    });
    show(<DeviceAddScreen />);
    expect(await screen.findByText("curl mac")).toBeInTheDocument();
    expect(h.api.startComputerPairing).toHaveBeenCalledTimes(1);
    expect(await screen.findByText("Windows PC is in", {}, { timeout: 6_000 })).toBeInTheDocument();
    expect(screen.getByText("Waiting for its first numbers")).toBeInTheDocument();
    fireEvent.click(await button("See how it’s doing"));
    expect(h.router.replace).toHaveBeenLastCalledWith("/settings/devices/computer?id=pc");
  }, 10_000);
  it("moves on for a computer that was already there and is set up again", async () => {
    only(mini, { lately: [added("mini", -1)] });
    show(<DeviceAddScreen />);
    expect(await screen.findByText("Mac Mini is in")).toBeInTheDocument();
    expect(screen.getByText("Its first numbers are here")).toBeInTheDocument();
  });
});

describe("Words and drawings", () => {
  const room = mini.room as NonNullable<Computer["room"]>;
  const size = { width: 390, height: 208 };
  it("draws the hill from real readings and carries on at the same pace", () => {
    const hill = storageHill(mini.days, room, dayAgo(0), size);
    expect(hill).toMatchObject({ now: 300, sinceDays: 20, sinceLabel: "20 days ago" });
    expect(hill?.outline.startsWith("M0 ")).toBe(true);
    expect(hill?.ahead?.x).toBe(390);
    expect(hill?.ahead?.y).toBeLessThan(hill?.dotY ?? 0);
    expect(storageHill(mini.days, { ...room, fullOn: null }, dayAgo(0), size)?.ahead).toBeNull();
    expect(storageHill(mini.days.slice(1), room, dayAgo(0), size)).toBeNull();
    // It stops at the line when the disk fills up inside the drawing.
    const soon = storageHill(mini.days, { ...room, fullOn: "2026-07-16" }, dayAgo(0), size);
    expect(soon?.ahead?.y).toBe(soon?.capY);
  });
  it("fits up to four computers", () => {
    expect(computerPlaces(3, 390, 1)).toMatchObject({ shown: 3, x: [65, 195, 325] });
    expect(computerPlaces(9, 390, 1).shown).toBe(4);
    expect(computerPlaces(1, 390, 1.7).scale).toBe(1.7);
    expect(shorten("Cooper’s old desktop", 10)).toBe("Cooper’s…");
  });
  it("says vitals as words", () => {
    const reading = mini.reading as NonNullable<Computer["reading"]>;
    const vitals = (over: Partial<typeof reading>) =>
      computerVitals({ reading: { ...reading, ...over } });
    expect(vitals({ processorPercent: 50 })?.processor).toBe("Working");
    expect(vitals({ processorPercent: 90 })?.processor).toBe("Busy");
    expect(vitals({ processorPercent: null, memory: null, heat: null })).toMatchObject({
      processor: null,
      memory: null,
      heat: null,
    });
    expect(vitals({ battery: { percent: 61.4, onPower: false, healthPercent: 71 } })).toMatchObject(
      {
        battery: "61%",
        batteryNote: "On battery, holds 71% of what it did when new",
      },
    );
    expect(computerVitals({ reading: null })).toBeNull();
    expect([90, 3_600, 90_000].map(uptimeWords)).toEqual(["Under an hour", "1 hour", "1 day"]);
    expect([null, [], ["a"]].map(updatesWords)).toEqual([null, "Up to date", "1 waiting"]);
  });
  it("says one line for each computer", () => {
    const reading = mini.reading as NonNullable<Computer["reading"]>;
    const line = (over: Partial<Computer>) => computerLine({ ...mini, ...over }, () => "now");
    expect(line({ lastSeenAt: null })).toBe("Waiting to hear from it");
    expect(line({ reading: { ...reading, nohmi: null } })).toBe("On. Checked now");
    const battery = { percent: 64, onPower: false, healthPercent: null };
    expect(line({ reading: { ...reading, nohmi: null, battery } })).toBe("Awake, 64% battery");
  });
  it("names what an answer did, by what was asked and not by its button", () => {
    const words = (side: "yes" | "no") =>
      (["clear", "restart", "restart_nohmi", "update", "quiet"] as const).map((kind) =>
        answerWords({ ...question, kind }, side),
      );
    expect(words("yes")).toEqual([
      "Clearing on Mac Mini",
      "Restarting Mac Mini",
      "Restarting nohmi",
      "Added to your tasks",
      "Mac Mini removed",
    ]);
    expect(words("no")).toEqual([
      "Kept",
      "Okay, not now",
      "Okay, not now",
      "Skipped this update",
      "Kept Mac Mini",
    ]);
  });
});
