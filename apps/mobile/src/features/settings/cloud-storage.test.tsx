// @vitest-environment jsdom
/** Cloud storage: every account at a glance, one account, adding one, files and agent access. */
import type { CloudAccount, CloudChange, CloudQuestion, CloudStorage } from "@personal-os/domain";
import { cloudName } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { type PropsWithChildren, type ReactElement, type ReactNode, useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CloudAccessScreen } from "./cloud-access";
import { CloudAccountScreen } from "./cloud-account";
import { CloudAddScreen } from "./cloud-add";
import { CloudChangeScreen } from "./cloud-change";
import { CloudFilesScreen } from "./cloud-files";
import {
  changeLine,
  cloudHill,
  cloudLine,
  cloudPriceLong,
  cloudReachOf,
  cloudRoomLine,
  cloudSentence,
  cloudShare,
  cloudTone,
  folderOf,
  wholeDate,
} from "./cloud-look";
import { CloudReachScreen } from "./cloud-reach";
import { CloudStorageScreen } from "./cloud-storage";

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
  router: {
    push: vi.fn(),
    setParams: vi.fn(),
    back: vi.fn(),
    replace: vi.fn(),
    canGoBack: vi.fn(() => true),
  },
  toast: {
    loading: vi.fn(() => "toast"),
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    dismiss: vi.fn(),
  },
  openURL: vi.fn(async (_url: string) => true),
  confirm: vi.fn(),
}));
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  Platform: { OS: "ios" },
  Linking: { openURL: h.openURL },
}));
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
        user: h.signedIn ? { id: "owner" } : null,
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
    onRefresh,
  }: PropsWithChildren<{
    picture: { title: string; art?: ReactNode; artLabel?: string };
    onRefresh: () => Promise<unknown>;
  }>) => (
    <main>
      <button type="button" onClick={() => void onRefresh()}>
        Pull
      </button>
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
vi.mock("../tasks/data", () => ({ errorMessage: (error: Error) => error.message }));
vi.mock("../tasks/ui", () => ({ confirm: h.confirm, Choice: () => null }));

const GB = 1024 ** 3;
const today = new Date().toLocaleDateString("en-CA");
const dayFrom = (days: number) =>
  new Date(Date.now() + days * 86_400_000).toLocaleDateString("en-CA");
const longFrom = (days: number) =>
  new Date(`${dayFrom(days)}T12:00:00Z`).toLocaleDateString("en-US", {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  });
const account = (over: Partial<CloudAccount> = {}): CloudAccount => ({
  id: "dropbox-1",
  provider: "dropbox",
  label: "sam@example.test",
  detail: "files",
  agentAccess: "read",
  grantedAccess: "change",
  status: "ready",
  readAt: new Date(Date.now() - 120_000).toISOString(),
  readBy: null,
  names: null,
  totalBytes: 2048 * GB,
  totalIsGuess: false,
  usedBytes: 60 * GB,
  freeBytes: 1988 * GB,
  parts: [{ kind: "drive", bytes: 60 * GB }],
  outlook: { state: "roomy", fillsOn: null },
  history: [29, 15, 0].map((ago) => ({ day: dayFrom(-ago), usedBytes: 60 * GB })),
  lastChangedOn: today,
  cost: { amountCents: 1199, currency: "USD", cadence: "monthly" },
  ...over,
});
const google = account({
  id: "google-1",
  provider: "google",
  agentAccess: "off",
  grantedAccess: "off",
  detail: "totals",
  totalBytes: 200 * GB,
  usedBytes: 189 * GB,
  freeBytes: 11 * GB,
  parts: [
    { kind: "drive", bytes: 81 * GB },
    { kind: "other", bytes: 99 * GB },
    { kind: "trash", bytes: 9 * GB },
  ],
  outlook: { state: "filling", fillsOn: dayFrom(11) },
  cost: null,
});
const icloud = account({
  id: "icloud-1",
  provider: "icloud",
  label: null,
  detail: "totals",
  agentAccess: "off",
  grantedAccess: "off",
  readBy: "MacBook",
  totalIsGuess: true,
  usedBytes: 736 * GB,
  freeBytes: 1312 * GB,
  parts: [{ kind: "other", bytes: 736 * GB }],
  lastChangedOn: null,
  cost: { amountCents: 999, currency: "USD", cadence: "monthly" },
});
const change = (over: Partial<CloudChange> = {}): CloudChange => ({
  id: "batch-1",
  accountId: "dropbox-1",
  provider: "dropbox",
  askedBy: "Claude",
  reason: "Sort loose files.",
  status: "done",
  canUndo: true,
  bytes: 2 * GB,
  createdAt: new Date(Date.now() - 3_600_000).toISOString(),
  files: [
    {
      name: "take.wav",
      size: GB,
      from: "/take.wav",
      to: "/Music/take.wav",
      status: "done",
      problem: null,
    },
  ],
  ...over,
});
const trash = change({
  id: "batch-2",
  status: "asked",
  canUndo: false,
  reason: "Exact copies.",
  files: ["a.pdf", "b.pdf"].map((name) => ({
    name,
    size: GB,
    from: `/Old/${name}`,
    to: null,
    status: "asked",
    problem: null,
  })),
});
const question = (over: Partial<CloudQuestion> = {}): CloudQuestion => ({
  accountId: "google-1",
  kind: "empty_trash",
  provider: "google",
  title: "Empty 9 GB of trash?",
  reason: "Files you already deleted still take up room.",
  yesLabel: "Open the trash",
  noLabel: "Leave it",
  url: "https://drive.google.com/drive/trash",
  batchId: null,
  ...over,
});
const storage = (over: Partial<CloudStorage> = {}): CloudStorage => ({
  accounts: [icloud, google, account()],
  questions: [],
  changes: [],
  available: ["icloud", "google", "dropbox"],
  googleAddresses: [],
  ...over,
});
const file = {
  id: "file-1",
  accountId: "dropbox-1",
  provider: "dropbox" as const,
  name: "Tour footage.zip",
  folder: "Video/2024",
  size: 18 * GB,
  modifiedAt: "2025-03-02T10:00:00.000Z",
  openedAt: null,
  url: "https://www.dropbox.com/preview/x",
};

function show(element: ReactElement, data: CloudStorage | Error = storage()) {
  h.api.getCloudStorage = vi.fn(async () => {
    if (data instanceof Error) throw data;
    return data;
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}>{element}</QueryClientProvider>);
  return client;
}
const press = async (name: string | RegExp, role = "button") => {
  const target = await screen.findByRole(role, { name });
  await act(async () => {
    fireEvent.click(target);
  });
};
const fromMenu = (id: string) => act(async () => h.menu.find((row) => row.id === id)?.onPress());

beforeEach(() => {
  vi.clearAllMocks();
  h.signedIn = true;
  h.pictures = true;
  h.params = {};
  h.menu = [];
  h.router.canGoBack.mockReturnValue(true);
  h.api = {
    listComputers: vi.fn(async () => ({
      computers: [{ platform: "macos", actions: [] }],
      question: null,
      lately: [],
    })),
    searchCloudFiles: vi.fn(async () => ({ files: [file], more: false, reading: [] })),
    connectCloud: vi.fn(async () => "https://www.dropbox.com/oauth2/authorize"),
    addICloud: vi.fn(async () => storage()),
    updateCloudAccount: vi.fn(async () => storage()),
    disconnectCloud: vi.fn(async () => storage({ accounts: [] })),
    answerCloudQuestion: vi.fn(async () => storage()),
    takeBackCloudAnswer: vi.fn(async () => storage()),
    answerCloudChange: vi.fn(async () => storage()),
    undoCloudChange: vi.fn(async () => change({ status: "undoing" })),
  };
});
afterEach(cleanup);

describe("what an account says", () => {
  it("names two accounts at one provider by address", () => {
    const other = account({ id: "dropbox-2", label: "work@example.test" });
    expect(cloudName(account(), [account(), google])).toBe("Dropbox");
    expect(cloudName(account(), [account(), other])).toBe("sam@example.test");
    expect(cloudName(account({ label: null }), [account(), other])).toBe("Dropbox");
  });
  it("puts what needs the person before everything else", () => {
    const line = (over: Partial<CloudAccount>) => cloudLine(account(over), today);
    expect(line({ status: "waiting" })).toBe("Reading it");
    expect(cloudLine({ ...icloud, status: "waiting" }, today)).toBe(
      "Waiting for your Mac to read it",
    );
    expect(line({ status: "reconnect" })).toBe("Sign in again");
    expect(line({ status: "unreachable" })).toBe("Didn’t answer. nohmi keeps trying");
    expect(line({ readAt: new Date(Date.now() - 9 * 86_400_000).toISOString() })).toMatch(
      /^Last read /,
    );
    expect(cloudLine(google, today)).toBe(`Fills up ${longFrom(11)}`);
    expect(line({ lastChangedOn: dayFrom(-200) })).toBe(`Nothing new since ${longFrom(-200)}`);
    expect(cloudLine(icloud, today)).toBe("Read by MacBook");
    expect(cloudLine({ ...icloud, readBy: null }, today)).toBe("Read by your Mac");
    expect(line({})).toBe("sam@example.test");
    expect(line({ label: null })).toBe("Files");
    expect(
      cloudLine({ ...google, label: null, outlook: { state: "roomy", fillsOn: null } }, today),
    ).toBe("Drive, Gmail and Photos");
  });
  it("says one sentence about how full it is", () => {
    const said = (over: Partial<CloudAccount>, of = account()) =>
      cloudSentence({ ...of, ...over }, today, "Dropbox");
    expect(said({})).toEqual({ title: "1.9 TB free", detail: "Room for more than a year." });
    expect(said({ outlook: { state: "unknown", fillsOn: null } }).detail).toBe("Of 2 TB.");
    expect(said({ outlook: { state: "filling", fillsOn: dayFrom(100) } }).detail).toBe(
      `At this pace it fills up ${longFrom(100)}.`,
    );
    expect(said({ outlook: { state: "full", fillsOn: null } })).toEqual({
      title: "Dropbox is full",
      detail: "New files stop syncing.",
    });
    expect(said({ totalBytes: null, freeBytes: null })).toEqual({
      title: "60 GB used",
      detail: "This plan has no set limit.",
    });
    expect(said({ status: "unreachable", readAt: null, usedBytes: null, freeBytes: null })).toEqual(
      {
        title: "Couldn’t read Dropbox yet",
        detail: "It didn’t answer. nohmi keeps trying.",
      },
    );
    const old = said({
      readAt: new Date(Date.now() - 9 * 86_400_000).toISOString(),
      outlook: { state: "filling", fillsOn: dayFrom(-3) },
    });
    expect(old.title).toMatch(/^Last read /);
    expect(old.detail).toBe("It had 1.9 TB free then.");
    expect(
      said({
        readAt: new Date(Date.now() - 9 * 86_400_000).toISOString(),
        freeBytes: null,
        totalBytes: null,
      }).detail,
    ).toBe("It had 60 GB in it then.");
    expect(said({ status: "waiting" }).detail).toBe("This takes a minute.");
    expect(said({ status: "waiting" }, icloud).detail).toContain("Your Mac reads it");
    expect(said({ status: "reconnect" }).title).toBe("Sign in again");
  });
  it("says a yearly price, and draws no hill without numbers", () => {
    expect(cloudPriceLong({ amountCents: 9999, currency: "USD", cadence: "yearly" })).toBe(
      "$99.99 a year",
    );
    const size = { width: 300, height: 100 };
    expect(cloudHill(account({ totalBytes: null }), today, size)).toBeNull();
    expect(cloudHill(account({ usedBytes: null }), today, size)).toBeNull();
  });
  it("keeps small things right", () => {
    expect(cloudRoomLine(account({ freeBytes: null }))).toBe("60 GB used");
    expect(cloudRoomLine(account({ freeBytes: null, usedBytes: null }))).toBe("Reading it");
    expect(
      cloudRoomLine(account({ freeBytes: null, usedBytes: null, status: "unreachable" })),
    ).toBe("Not read yet");
    expect(cloudRoomLine(account({ status: "reconnect" }))).toBe("Signed out");
    expect(cloudShare(account({ usedBytes: 1 }))).toBe(0.03);
    expect(cloudShare(account({ usedBytes: null }))).toBe(0);
    expect(cloudTone(google, today)).toBe("tight");
    expect(cloudReachOf(google)).toBe("totals");
    expect(cloudReachOf(account())).toBe("change");
    expect(wholeDate("Google fills up January 5")).toBe("Google fills up January\u00a05");
    expect(folderOf("/Taxes/2026/w2.pdf")).toBe("Taxes/2026");
    expect(folderOf("/w2.pdf")).toBe("The top folder");
    expect(changeLine(change({ askedBy: null }))).toBe("You: Sort loose files");
    expect(changeLine(change({ status: "failed" }))).toBe("Nothing happened to the files");
    const stuck = change();
    const [file] = stuck.files;
    if (file) file.problem = "Another file has its name now.";
    expect(changeLine(stuck)).toBe("Couldn’t undo it. Another file has its name now");
  });
});

describe("Cloud storage", () => {
  it("shows every account, its room and its price", async () => {
    show(<CloudStorageScreen />);
    expect(await screen.findByRole("heading", { name: /^Google fills up/, level: 1 })).toBeTruthy();
    expect(
      screen.getByRole("img", {
        name: "iCloud, 1.3 TB free. Google, 11 GB free. Dropbox, 1.9 TB free",
      }),
    ).toBeTruthy();
    await press("iCloud");
    expect(h.router.push).toHaveBeenCalledWith("/settings/cloud-storage/account?id=icloud-1");
    await press("Find a file");
    expect(h.router.push).toHaveBeenLastCalledWith("/settings/cloud-storage/files");
    await fromMenu("add");
    expect(h.router.push).toHaveBeenLastCalledWith("/settings/cloud-storage/add");
  });
  it("draws one column for each account beside the sidebar", async () => {
    h.pictures = false;
    show(<CloudStorageScreen />, storage({ questions: [question()], changes: [change()] }));
    expect(await screen.findByText("Gmail and Photos")).toBeTruthy();
    expect(screen.getByText("Everything in iCloud")).toBeTruthy();
    expect(screen.getByText("$11.99 a month")).toBeTruthy();
    expect(screen.getByText("Empty 9 GB of trash?")).toBeTruthy();
    await press("Add storage");
    expect(h.router.push).toHaveBeenLastCalledWith("/settings/cloud-storage/add");
  });
  it.each([true, false])("asks for the first account when there is none (phone %s)", async (on) => {
    h.pictures = on;
    show(<CloudStorageScreen />, storage({ accounts: [] }));
    expect(await screen.findByRole("heading", { name: "Add your cloud storage" })).toBeTruthy();
    expect(screen.getByText(/It sees file names only if you say so/)).toBeTruthy();
    await press("Add storage");
    expect(h.router.push).toHaveBeenCalledWith("/settings/cloud-storage/add");
  });
  it.each([true, false])("offers another try when it can’t load (phone %s)", async (on) => {
    h.pictures = on;
    show(<CloudStorageScreen />, new Error("down"));
    await press("Try again");
    expect(h.api.getCloudStorage).toHaveBeenCalledTimes(2);
  });
  it("asks the providers again on a pull, then shows what they said", async () => {
    h.api.refreshCloudStorage = vi.fn(async () => undefined);
    show(<CloudStorageScreen />);
    await screen.findByRole("button", { name: "iCloud" });
    vi.useFakeTimers();
    fireEvent.click(screen.getByRole("button", { name: "Pull" }));
    await act(async () => vi.advanceTimersByTimeAsync(2_500));
    vi.useRealTimers();
    expect(h.api.refreshCloudStorage).toHaveBeenCalledOnce();
    expect(h.api.getCloudStorage).toHaveBeenCalledTimes(2);
  });
  it("says so on the page when newer numbers can’t be read", async () => {
    h.api.refreshCloudStorage = vi.fn(async () => undefined);
    const client = show(<CloudStorageScreen />);
    await screen.findByRole("button", { name: "iCloud" });
    h.api.getCloudStorage?.mockRejectedValue(new Error("down"));
    await act(async () => {
      await client.refetchQueries();
    });
    await waitFor(() =>
      expect(h.toast.error).toHaveBeenCalledWith(
        "Couldn’t reach nohmi",
        expect.objectContaining({ description: expect.stringMatching(/^These numbers are from/) }),
      ),
    );
    expect(screen.getByRole("button", { name: "iCloud" })).toBeTruthy();
  });
  it("shows nothing when signed out", () => {
    h.signedIn = false;
    show(<CloudStorageScreen />);
    expect(screen.queryByRole("main")).toBeNull();
  });
  it.each([
    ["expired", "That sign-in took too long. Try again."],
    ["odd", "The sign-in didn’t finish. Try again."],
  ])("says once why a sign-in came back empty: %s", async (problem, message) => {
    h.params = { problem };
    show(<CloudStorageScreen />);
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledWith(message));
    expect(h.router.setParams).toHaveBeenCalledWith({ problem: undefined });
  });
  it("says nothing about a sign-in the person cancelled", async () => {
    h.params = { problem: "cancelled" };
    show(<CloudStorageScreen />);
    await screen.findByRole("button", { name: "iCloud" });
    expect(h.toast.error).not.toHaveBeenCalled();
  });
  it("opens the provider’s page on yes and remembers it", async () => {
    show(<CloudStorageScreen />, storage({ questions: [question()] }));
    await press(/^Open the trash/);
    expect(h.openURL).toHaveBeenCalledWith("https://drive.google.com/drive/trash");
    await waitFor(() =>
      expect(h.api.answerCloudQuestion).toHaveBeenCalledWith("google-1", {
        kind: "empty_trash",
        yes: true,
      }),
    );
  });
  it("only remembers a no", async () => {
    show(
      <CloudStorageScreen />,
      storage({ questions: [question({ kind: "stop_paying", noLabel: "Keep it" })] }),
    );
    await press(/^Keep it/);
    await waitFor(() => expect(h.api.answerCloudQuestion).toHaveBeenCalled());
    expect(h.openURL).not.toHaveBeenCalled();
  });
  it("takes an answer back", async () => {
    show(<CloudStorageScreen />, storage({ questions: [question()] }));
    await press(/^Leave it/);
    await waitFor(() => expect(h.toast.success).toHaveBeenCalledWith("Left it", expect.anything()));
    const [, shown] = h.toast.success.mock.calls.at(-1) ?? [];
    await act(async () => shown.action.onClick());
    expect(h.api.takeBackCloudAnswer).toHaveBeenCalledWith("google-1", "empty_trash");
  });
  it.each([
    [409, "info"],
    [500, "error"],
  ] as const)("brings the question back when an answer fails with %s", async (status, said) => {
    h.api.answerCloudQuestion = vi.fn(async () => {
      throw Object.assign(new Error("no"), { status });
    });
    show(<CloudStorageScreen />, storage({ questions: [question()] }));
    await press(/^Leave it/);
    await waitFor(() => expect(h.toast[said]).toHaveBeenCalled());
    expect(h.api.getCloudStorage).toHaveBeenCalledTimes(2);
  });
  it("never opens an address that isn’t a secure page", async () => {
    show(
      <CloudStorageScreen />,
      storage({ questions: [question({ url: "http://drive.google.com/drive/trash" })] }),
    );
    await press(/^Open the trash/);
    await waitFor(() => expect(h.toast.error).toHaveBeenCalled());
    expect(h.openURL).not.toHaveBeenCalled();
    expect(h.api.answerCloudQuestion).not.toHaveBeenCalled();
  });
  it("answers an agent’s request and shows its files first", async () => {
    const asked = question({
      accountId: "dropbox-1",
      kind: "clean_up",
      provider: "dropbox",
      yesLabel: "Put in the trash",
      noLabel: "Keep",
      url: null,
      batchId: "batch-2",
    });
    show(<CloudStorageScreen />, storage({ questions: [asked], changes: [trash] }));
    await press(/See the files$/);
    expect(h.router.push).toHaveBeenCalledWith("/settings/cloud-storage/change?id=batch-2");
    expect(screen.queryByText("Lately")).toBeNull();
    await press(/^Put in the trash/);
    await waitFor(() => expect(h.api.answerCloudChange).toHaveBeenCalledWith("batch-2", true));
  });
  it("puts a request back when what it asked about is gone", async () => {
    const asked = question({
      accountId: "dropbox-1",
      kind: "clean_up",
      provider: "dropbox",
      yesLabel: "Put in the trash",
      noLabel: "Keep",
      url: null,
      batchId: null,
    });
    show(<CloudStorageScreen />, storage({ questions: [asked] }));
    await press(/^Keep/);
    await waitFor(() => expect(h.toast.info).toHaveBeenCalled());
    expect(h.api.answerCloudChange).not.toHaveBeenCalled();
  });
  it("undoes what an agent did", async () => {
    show(<CloudStorageScreen />, storage({ changes: [change()] }));
    await press("Undo: Moved take.wav in Dropbox");
    await waitFor(() => expect(h.api.undoCloudChange).toHaveBeenCalledWith("batch-1"));
  });
});

describe("one account", () => {
  it.each([true, false])("draws its month and what fills it (phone %s)", async (on) => {
    h.pictures = on;
    h.params = { id: "google-1" };
    show(<CloudAccountScreen />, storage({ questions: [question()] }));
    expect(await screen.findByRole("heading", { name: /^Google fills up/ })).toBeTruthy();
    expect(
      screen.getByLabelText("Storage in use over the last 29 days, against 200 GB."),
    ).toBeTruthy();
    expect(
      screen.getByText("Google only gives other apps the sum of Gmail and Photos."),
    ).toBeTruthy();
    expect(screen.getByText("Empty 9 GB of trash?")).toBeTruthy();
    await press("What nohmi sees");
    expect(h.router.push).toHaveBeenLastCalledWith(
      "/settings/cloud-storage/reach?provider=google&id=google-1&address=sam%40example.test",
    );
    await press("What agents can do");
    expect(h.router.push).toHaveBeenLastCalledWith("/settings/cloud-storage/access?id=google-1");
  });
  it("lists the biggest files and opens one at its provider", async () => {
    h.params = { id: "dropbox-1" };
    show(<CloudAccountScreen />);
    await press("Tour footage.zip");
    expect(h.api.searchCloudFiles).toHaveBeenCalledWith({
      accountId: "dropbox-1",
      sort: "largest",
      limit: 5,
    });
    expect(h.openURL).toHaveBeenCalledWith(file.url);
    await press("See all files");
    expect(h.router.push).toHaveBeenLastCalledWith(
      "/settings/cloud-storage/files?account=dropbox-1&sort=largest",
    );
  });
  it("says when file names are still on their way", async () => {
    h.api.searchCloudFiles = vi.fn(async () => ({
      files: [],
      more: false,
      reading: ["dropbox-1"],
    }));
    h.params = { id: "dropbox-1" };
    show(<CloudAccountScreen />);
    expect(await screen.findByText(/Reading file names/)).toBeTruthy();
  });
  it("says a guessed iCloud plan is a guess", async () => {
    h.params = { id: "icloud-1" };
    show(<CloudAccountScreen />);
    expect(await screen.findByText(/Apple doesn’t say which plan you have/)).toBeTruthy();
    expect(screen.getByText("MacBook")).toBeTruthy();
    expect(screen.queryByText(/reads the file names/)).toBeNull();
  });
  it.each([
    ["waiting", /reads the file names once it’s awake/],
    ["blocked", /macOS doesn’t let nohmi see the file names/],
  ] as const)("says what iCloud’s file names wait for: %s", async (names, text) => {
    h.params = { id: "icloud-1" };
    show(<CloudAccountScreen />, storage({ accounts: [{ ...icloud, detail: "files", names }] }));
    expect(await screen.findByText(text)).toBeTruthy();
  });
  it("lets the person correct a guessed plan", async () => {
    h.params = { id: "icloud-1" };
    h.api.updateCloudAccount = vi.fn(async () => storage());
    show(<CloudAccountScreen />);
    await screen.findByText(/Apple doesn’t say which plan you have/);
    await press(/^Your plan/);
    fireEvent.click(await screen.findByRole("radio", { name: /^6 TB/ }));
    await waitFor(() =>
      expect(h.api.updateCloudAccount).toHaveBeenCalledWith("icloud-1", {
        totalBytes: 6 * 1024 * GB,
      }),
    );
  });
  it("explains the wait for a Mac", async () => {
    h.params = { id: "icloud-1" };
    show(
      <CloudAccountScreen />,
      storage({
        accounts: [{ ...icloud, status: "waiting", readAt: null, usedBytes: null, parts: [] }],
      }),
    );
    expect(await screen.findByText(/nohmi never asks for your Apple password/)).toBeTruthy();
  });
  it.each([
    [google, { provider: "google", reach: "totals", address: "sam@example.test" }],
    [account(), { provider: "dropbox", reach: "change" }],
  ])("signs in again with the reach it had", async (item, input) => {
    h.params = { id: item.id };
    show(<CloudAccountScreen />, storage({ accounts: [{ ...item, status: "reconnect" }] }));
    await press("Sign in again");
    await waitFor(() => expect(h.api.connectCloud).toHaveBeenCalledWith(input));
    expect(h.openURL).toHaveBeenCalledWith("https://www.dropbox.com/oauth2/authorize");
  });
  it("says its numbers are old when the provider doesn’t answer", async () => {
    h.params = { id: "dropbox-1" };
    show(<CloudAccountScreen />, storage({ accounts: [account({ status: "unreachable" })] }));
    expect(await screen.findByText(/These are the last numbers nohmi read/)).toBeTruthy();
  });
  it("says when a Mac last read iCloud, once that is days ago", async () => {
    h.params = { id: "icloud-1" };
    const readAt = new Date(Date.now() - 9 * 86_400_000).toISOString();
    show(<CloudAccountScreen />, storage({ accounts: [{ ...icloud, readAt }] }));
    expect(await screen.findByText(/^Your Mac last read this on /)).toBeTruthy();
  });
  it("disconnects after one question", async () => {
    h.params = { id: "dropbox-1" };
    show(<CloudAccountScreen />);
    await screen.findByText("Biggest files");
    await fromMenu("disconnect");
    expect(h.confirm).toHaveBeenCalledWith(
      "Disconnect Dropbox?",
      expect.stringContaining("Your files stay where they are"),
      expect.any(Function),
      true,
    );
    await act(async () => h.confirm.mock.calls[0]?.[2]());
    expect(h.api.disconnectCloud).toHaveBeenCalledWith("dropbox-1");
    expect(h.router.back).toHaveBeenCalled();
  });
  it("goes back to the list when the account is gone", async () => {
    h.params = { id: "gone" };
    show(<CloudAccountScreen />);
    expect((await screen.findByRole("link")).getAttribute("href")).toBe("/settings/cloud-storage");
  });
});

describe("adding storage", () => {
  it("offers the Google address nohmi already knows", async () => {
    show(<CloudAddScreen />, storage({ accounts: [], googleAddresses: ["sam@example.test"] }));
    await press("sam@example.test");
    expect(h.router.push).toHaveBeenLastCalledWith(
      "/settings/cloud-storage/reach?provider=google&address=sam%40example.test",
    );
    await press("Dropbox");
    expect(h.router.push).toHaveBeenLastCalledWith(
      "/settings/cloud-storage/reach?provider=dropbox",
    );
  });
  it("adds iCloud at once when a Mac is linked", async () => {
    show(<CloudAddScreen />, storage({ accounts: [] }));
    await screen.findByText("Your Mac reads it. Nothing to sign in to");
    await press("iCloud");
    await waitFor(() => expect(h.router.back).toHaveBeenCalled());
    expect(h.api.addICloud).toHaveBeenCalledOnce();
  });
  it("asks for a Mac first when there is none", async () => {
    h.api.listComputers = vi.fn(async () => ({ computers: [], question: null, lately: [] }));
    show(<CloudAddScreen />, storage({ accounts: [] }));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "iCloud" })).toHaveProperty("disabled", false),
    );
    await press("iCloud");
    expect(h.router.push).toHaveBeenCalledWith("/settings/devices/add");
    expect(h.api.addICloud).not.toHaveBeenCalled();
  });
  it("leaves out what this server can’t connect", async () => {
    show(<CloudAddScreen />, storage({ available: ["icloud", "google"] }));
    expect(await screen.findByRole("button", { name: "Another Google account" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Dropbox|iCloud/ })).toBeNull();
  });
  it("asks how much to see before the provider does", async () => {
    h.params = { provider: "google", address: "sam@example.test" };
    show(<CloudReachScreen />, storage({ accounts: [] }));
    await press("File names and sizes too", "radio");
    await press("Continue to Google");
    await waitFor(() =>
      expect(h.api.connectCloud).toHaveBeenCalledWith({
        provider: "google",
        reach: "files",
        address: "sam@example.test",
      }),
    );
  });
  it("starts from what an account has and warns about agents", async () => {
    h.params = { provider: "dropbox", id: "dropbox-1" };
    show(<CloudReachScreen />);
    expect(await screen.findByText(/turns agents off for this account/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Continue to Dropbox" })).toHaveProperty(
      "disabled",
      true,
    );
    await press("Only how full it is", "radio");
    await press("Continue to Dropbox");
    await waitFor(() =>
      expect(h.api.connectCloud).toHaveBeenCalledWith({ provider: "dropbox", reach: "totals" }),
    );
  });
  it("saves iCloud’s file names without a sign-in, and says macOS will ask", async () => {
    h.params = { provider: "icloud", id: "icloud-1" };
    show(<CloudReachScreen />);
    await press("File names and sizes too", "radio");
    expect(screen.getByText(/macOS asks you there, one time/)).toBeTruthy();
    await press("Save");
    await waitFor(() =>
      expect(h.api.updateCloudAccount).toHaveBeenCalledWith("icloud-1", { detail: "files" }),
    );
    expect(h.api.connectCloud).not.toHaveBeenCalled();
  });
  it("doesn’t save iCloud’s reach before it knows what it is now", async () => {
    h.params = { provider: "icloud", id: "icloud-1" };
    show(<CloudReachScreen />, storage({ accounts: [] }));
    await press("Only how full it is", "radio");
    expect(screen.getByRole("button", { name: "Save" })).toHaveProperty("disabled", true);
  });
  it("refuses a provider it doesn’t know", () => {
    h.params = { provider: "icloud" };
    show(<CloudReachScreen />);
    expect(screen.getByRole("link").getAttribute("href")).toBe("/settings/cloud-storage");
  });
});

describe("files", () => {
  it("searches every account by name and by size", async () => {
    show(<CloudFilesScreen />);
    expect(await screen.findByText("Video/2024, Mar 2, 2025")).toBeTruthy();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: " lease " } });
    await waitFor(() =>
      expect(h.api.searchCloudFiles).toHaveBeenLastCalledWith({
        q: "lease",
        sort: "best",
        offset: 0,
        limit: 50,
      }),
    );
    await press("Biggest");
    await waitFor(() =>
      expect(h.api.searchCloudFiles).toHaveBeenLastCalledWith(
        expect.objectContaining({ q: "lease", sort: "largest" }),
      ),
    );
  });
  it("shows more of one account and says when names are missing", async () => {
    h.params = { account: "dropbox-1", sort: "largest" };
    h.api.searchCloudFiles = vi.fn(async ({ offset }) => ({
      files: [{ ...file, id: `file-${offset}`, name: `File ${offset}` }],
      more: offset === 0,
      reading: ["dropbox-1"],
    }));
    show(<CloudFilesScreen />);
    expect(await screen.findByRole("heading", { name: "Files in Dropbox" })).toBeTruthy();
    expect(screen.getByText(/still reading file names/)).toBeTruthy();
    await press("Show more");
    expect(await screen.findByText("File 50")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
  });
  it("says when no name matches", async () => {
    h.api.searchCloudFiles = vi.fn(async () => ({ files: [], more: false, reading: [] }));
    show(<CloudFilesScreen />);
    expect(await screen.findByText("No files yet.")).toBeTruthy();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "lease" } });
    expect(await screen.findByText("No file is called “lease”.")).toBeTruthy();
  });
  it.each([
    ["Put in the trash", true],
    ["Keep", false],
  ])("lists every file before a yes: %s", async (label, yes) => {
    h.params = { id: "batch-2" };
    show(<CloudChangeScreen />, storage({ changes: [trash] }));
    expect(await screen.findByRole("heading", { name: "Put 2 files in the trash?" })).toBeTruthy();
    expect(screen.getAllByText("Old")).toHaveLength(2);
    await press(label);
    await waitFor(() => expect(h.api.answerCloudChange).toHaveBeenCalledWith("batch-2", yes));
    expect(h.router.back).toHaveBeenCalled();
  });
  it("undoes a change from its own page", async () => {
    h.params = { id: "batch-1" };
    show(<CloudChangeScreen />, storage({ changes: [change()] }));
    expect(await screen.findByText("The top folder to Music")).toBeTruthy();
    await press("Undo");
    await waitFor(() => expect(h.api.undoCloudChange).toHaveBeenCalledWith("batch-1"));
  });
  it("shows a new name, a failure, and no Undo once it is too late", async () => {
    h.params = { id: "batch-1" };
    const [moved] = change().files;
    if (!moved) throw new Error("A file is needed.");
    show(
      <CloudChangeScreen />,
      storage({
        changes: [
          change({
            canUndo: false,
            askedBy: null,
            files: [
              { ...moved, to: "/best take.wav" },
              { ...moved, from: "/b.wav", status: "failed", problem: "It changed since." },
            ],
          }),
        ],
      }),
    );
    expect(await screen.findByText("Now best take.wav")).toBeTruthy();
    expect(screen.getByText("It changed since.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });
  it("goes back when the change is gone", async () => {
    h.params = { id: "gone" };
    show(<CloudChangeScreen />);
    expect((await screen.findByRole("link")).getAttribute("href")).toBe("/settings/cloud-storage");
  });
});

describe("what agents can do", () => {
  it("lowers access at once", async () => {
    h.params = { id: "dropbox-1" };
    show(<CloudAccessScreen />);
    expect(
      await screen.findByRole("heading", { name: "Agents can read your Dropbox files" }),
    ).toBeTruthy();
    await press("Agents: Read", "radio");
    expect(h.api.updateCloudAccount).not.toHaveBeenCalled();
    await press("Agents: Off", "radio");
    await waitFor(() =>
      expect(h.api.updateCloudAccount).toHaveBeenCalledWith("dropbox-1", { agentAccess: "off" }),
    );
    expect(h.api.connectCloud).not.toHaveBeenCalled();
  });
  it("signs in again for more than the last sign-in allowed", async () => {
    h.params = { id: "dropbox-1" };
    show(<CloudAccessScreen />, storage({ accounts: [account({ grantedAccess: "read" })] }));
    await press("Agents: Change", "radio");
    await waitFor(() =>
      expect(h.api.connectCloud).toHaveBeenCalledWith({ provider: "dropbox", reach: "change" }),
    );
    expect(h.api.updateCloudAccount).not.toHaveBeenCalled();
  });
  it("says that agents wait for the Mac, and that more access brings file names", async () => {
    h.params = { id: "icloud-1" };
    show(
      <CloudAccessScreen />,
      storage({
        accounts: [{ ...icloud, detail: "files", grantedAccess: "change", agentAccess: "read" }],
      }),
    );
    expect(await screen.findByText(/Your Mac makes the changes, so they wait/)).toBeTruthy();
    cleanup();
    h.params = { id: "dropbox-1" };
    show(
      <CloudAccessScreen />,
      storage({
        accounts: [account({ detail: "totals", grantedAccess: "off", agentAccess: "off" })],
      }),
    );
    expect(await screen.findByText(/nohmi then reads file names too/)).toBeTruthy();
  });
  it("offers no choice where there is none", async () => {
    h.params = { id: "google-1" };
    show(<CloudAccessScreen />);
    expect(
      await screen.findByRole("heading", { name: "Agents can’t use Google files yet" }),
    ).toBeTruthy();
    expect(screen.queryByRole("radio")).toBeNull();
  });
  it("asks about iCloud’s file names before letting agents in", async () => {
    h.params = { id: "icloud-1" };
    show(<CloudAccessScreen />);
    await press("Agents: Read", "radio");
    expect(h.router.push).toHaveBeenCalledWith(
      "/settings/cloud-storage/reach?provider=icloud&id=icloud-1",
    );
    expect(h.api.connectCloud).not.toHaveBeenCalled();
    expect(h.api.updateCloudAccount).not.toHaveBeenCalled();
  });
});
