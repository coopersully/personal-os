// @vitest-environment jsdom
import type { CalendarAccount } from "@personal-os/api-client";
import { ApiClientError } from "@personal-os/api-client";
import type { User } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { type PropsWithChildren, useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Setup, type SetupHost } from "./setup";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
type Copy = {
  copy: { status: string; done?: number; total?: number };
  start: () => void;
} | null;
const h = vi.hoisted(() => ({
  user: {} as User,
  accept: undefined as undefined | ((user: User) => void),
  active: undefined as undefined | ((state: string) => void),
  session: {} as object,
  pending: { notifications: true, location: true },
  reminders: null as Copy,
  bank: { pending: false, start: vi.fn(async () => {}) },
  canBank: true,
  push: null as null | object,
  due: null as null | object,
  askAlerts: vi.fn(),
  askPlace: vi.fn(),
  coordinates: vi.fn(),
  openGoogle: vi.fn(),
  openApple: vi.fn(),
  settings: vi.fn(async () => {}),
  briefing: vi.fn(),
  ritual: vi.fn(async (..._: unknown[]) => {}),
  toast: Object.assign(vi.fn(), {
    loading: vi.fn(() => "toast"),
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    dismiss: vi.fn(),
  }),
  api: {
    confirmEmailCode: vi.fn(),
    resendEmailVerification: vi.fn(),
    getTextingConnection: vi.fn(),
    startTextingVerification: vi.fn(),
    checkTextingVerification: vi.fn(),
    listConnectors: vi.fn(),
    getFinanceOverview: vi.fn(),
    getGoogleAuthorizationUrl: vi.fn(),
    connectICloud: vi.fn(),
    getWeather: vi.fn(),
    searchWeatherLocations: vi.fn(),
    updateUser: vi.fn(),
  },
}));
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  Linking: { openSettings: h.settings },
  AppState: {
    addEventListener: (_: string, listener: (state: string) => void) => {
      h.active = listener;
      return { remove: () => {} };
    },
  },
}));
vi.mock("react-native-svg", () => import("../../../test/svg"));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 59, bottom: 34, left: 0, right: 0 }),
}));
vi.mock("expo-linear-gradient", () => ({
  LinearGradient: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("expo-router", () => ({ router: {}, Redirect: () => null }));
vi.mock("sonner-native", () => ({ toast: h.toast }));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("./documents", () => ({ openDocument: vi.fn() }));
vi.mock("./open-provider", () => ({ openGoogle: h.openGoogle, openAppleAccount: h.openApple }));
vi.mock("./reminders", () => ({ useRemindersCopy: () => h.reminders }));
vi.mock("../finances/bank-link", () => ({ useBankLink: () => h.bank }));
vi.mock("../finances/plaid-link", () => ({ canLinkBank: () => h.canBank }));
vi.mock("../settings/provider-mark", () => ({
  ProviderMark: () => null,
}));
vi.mock("../notifications/events", () => ({ alertPermissionChanged: vi.fn() }));
vi.mock("../notifications/finance-push-provider", () => ({ useFinancePush: () => h.push }));
vi.mock("../notifications/provider", () => ({ useDueAlerts: () => h.due }));
vi.mock("../permissions/device", () => ({
  pendingPermissions: async () => h.pending,
  requestNotifications: h.askAlerts,
  requestLocation: h.askPlace,
}));
vi.mock("../permissions/prompt", () => ({ rememberAsked: async () => {} }));
vi.mock("../briefing/sky-location", () => ({ readSkyLocation: h.coordinates }));
vi.mock("../briefing/setup-data", () => ({
  todaySetupAvailable: () => true,
  useTodaySetup: () => ({ data: { morningBriefing: { enabled: true, minute: 450 } } }),
  useMorningBriefingChange: () => ({ mutate: h.briefing }),
  turnOnRitual: h.ritual,
}));
vi.mock("../auth/context", () => ({
  useAuth: () => ({ state: { status: "signedIn", user: h.user }, session: h.session }),
}));
Object.assign(h.session, {
  api: () => h.api,
  epoch: () => 1,
  acceptUserUpdate: (user: User) => {
    h.accept?.(user);
    return true;
  },
});

const person = (change: Partial<User> = {}) =>
  ({
    id: "owner",
    displayName: "Sam Reed",
    email: "sam@example.test",
    emailVerified: false,
    planningTimezone: "UTC",
    homeLocation: null,
    setup: { status: "in_progress", currentStep: "welcome", selectedWorkspaces: [] },
    ...change,
  }) as User;
const host = { onAnswer: vi.fn(), onOpen: vi.fn(), onAgent: vi.fn(), onWidgets: vi.fn() };
function Host({ initial, ...props }: { initial: User } & Partial<SetupHost>) {
  const [user, setUser] = useState(initial);
  const [client] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: false } } }),
  );
  h.accept = setUser;
  h.user = user;
  return (
    <QueryClientProvider client={client}>
      <Setup
        user={user}
        startAt={initial.setup.currentStep}
        openLabel="Open Today"
        {...host}
        {...props}
      />
    </QueryClientProvider>
  );
}
const start = async (change: Partial<User> = {}, props: Partial<SetupHost> = {}) => {
  const view = render(<Host initial={person(change)} {...props} />);
  // What iOS has asked and whether nohmi can text are both read first.
  await act(async () => {});
  await act(async () => {});
  return view;
};
const at = (currentStep: User["setup"]["currentStep"], workspaces = ["mail", "tasks"]) => ({
  emailVerified: true,
  setup: { status: "in_progress", currentStep, selectedWorkspaces: workspaces } as User["setup"],
});
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const page = (name: string) => screen.findByRole("heading", { name });
const account = (change: Partial<CalendarAccount>) =>
  ({
    id: "account",
    provider: "google",
    label: "Google",
    email: "sam@example.test",
    mailEnabled: true,
    calendarEnabled: true,
    lastSyncedAt: null,
    ...change,
  }) as CalendarAccount;
const refuse = (status: number, message: string) =>
  new ApiClientError({ code: "invalid_request", status, message });

beforeEach(() => {
  vi.resetAllMocks();
  h.toast.loading.mockReturnValue("toast");
  h.pending = { notifications: true, location: true };
  h.reminders = null;
  h.canBank = true;
  h.bank = { pending: false, start: vi.fn(async () => {}) };
  h.push = { mailEnabled: true, enabled: true, pending: false, change: vi.fn() };
  h.due = { enabled: true, pending: false, setEnabled: vi.fn() };
  h.askAlerts.mockResolvedValue(true);
  h.askPlace.mockResolvedValue(true);
  h.coordinates.mockResolvedValue({ coordinates: { latitude: 1, longitude: 2 } });
  h.ritual.mockResolvedValue(undefined);
  h.settings.mockResolvedValue(undefined);
  h.api.confirmEmailCode.mockImplementation(async () => person({ emailVerified: true }));
  h.api.getTextingConnection.mockResolvedValue({ providerReady: true, state: "none" });
  h.api.listConnectors.mockResolvedValue([]);
  h.api.getFinanceOverview.mockResolvedValue({ accounts: [] });
  h.api.getWeather.mockResolvedValue({
    temperatureF: 61.4,
    condition: "Clear",
    location: { shortLabel: "Portland" },
  });
});
afterEach(cleanup);

it("takes a new iPhone account from the code to Today, one question at a time", async () => {
  await start({}, { before: 3 });
  expect(screen.getByRole("heading", { name: "Type the code we sent" })).toBeVisible();
  // Three questions were answered before there was an account.
  expect(screen.getByLabelText("Setup progress")).toBeInTheDocument();
  // The code confirms itself once it is whole.
  type("Code", "123 456");
  await page("Want to answer by text?");
  expect(h.api.confirmEmailCode).toHaveBeenCalledExactlyOnceWith({ code: "123456" });
  press("Skip");
  expect(host.onAnswer).toHaveBeenLastCalledWith("workspaces", [
    "mail",
    "calendar",
    "tasks",
    "finances",
  ]);

  await page("What should nohmi look after?");
  fireEvent.click(screen.getByRole("checkbox", { name: /^Calendar/ }));
  expect(screen.getByRole("checkbox", { name: /^Calendar/ })).not.toBeChecked();
  press("Continue");
  expect(host.onAnswer).toHaveBeenLastCalledWith("google", ["mail", "tasks", "finances"]);

  await page("Bring your things in");
  press("Continue");
  expect(host.onAnswer).toHaveBeenLastCalledWith("ready", ["mail", "tasks", "finances"]);

  await page("Hear only what needs you");
  // Only iOS can take the answer, so the page before its question has one button.
  expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
  press("Continue");
  await page("Notifications are on");
  fireEvent.click(screen.getByRole("switch", { name: "Finances" }));
  expect((h.push as { change: unknown }).change).toHaveBeenCalledWith(false, "finance");
  fireEvent.click(screen.getByRole("switch", { name: "Tasks" }));
  expect((h.due as { setEnabled: unknown }).setEnabled).toHaveBeenCalledWith(false);
  press("Continue");

  await page("Put your weather on Today");
  expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
  press("Continue");
  expect(await screen.findByText("61° in Portland. Clear.")).toBeVisible();
  press("Continue");

  await page("When does your day start?");
  fireEvent.click(screen.getByRole("switch", { name: "Evening check-in" }));
  press("Continue");
  expect(h.briefing).toHaveBeenCalledExactlyOnceWith({ enabled: true, minute: 450 });
  await waitFor(() => expect(h.ritual).toHaveBeenCalledOnce());
  expect(h.ritual).toHaveBeenCalledWith(h.api, "night", "UTC");

  await page("Have your own Claude or Codex?");
  press("Not now");
  await page("You’re set up, Sam");
  expect(screen.getByText("First briefing tomorrow at 7:30 AM.")).toBeVisible();
  press("Add widgets");
  expect(host.onWidgets).toHaveBeenCalledOnce();
  press("Open Today");
  expect(host.onOpen).toHaveBeenCalledOnce();
  expect(host.onAgent).not.toHaveBeenCalled();
});

it("moves on by itself when the email's link was opened somewhere else", async () => {
  await start();
  act(() => h.accept?.(person({ emailVerified: true })));
  await page("Want to answer by text?");
  // Nothing is left to confirm, so there is no way back to it.
  expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
});

it("says what is wrong with an email code under it, and sends a new one", async () => {
  await start();
  h.api.confirmEmailCode.mockRejectedValueOnce(
    refuse(400, "That code didn’t work. Check it or get a new one."),
  );
  type("Code", "111111");
  expect(
    await screen.findByText("That code didn’t work. Check it or get a new one."),
  ).toBeVisible();
  h.api.confirmEmailCode.mockRejectedValueOnce(refuse(429, "Slow down"));
  press("Continue");
  expect(await screen.findByText(/Wait half an hour/)).toBeVisible();
  press("Send a new code");
  await waitFor(() => expect(screen.getByLabelText("Code")).toHaveValue(""));
  h.api.resendEmailVerification.mockRejectedValueOnce(new TypeError("offline"));
  press("Send a new code");
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("Couldn’t send a code", expect.anything()),
  );
  press("Later");
  await page("Want to answer by text?");
});

it("turns texting on with the person's own consent", async () => {
  await start(at("welcome", []));
  await page("Want to answer by text?");
  type("Phone number", "555");
  press("Text me a code");
  expect(screen.getByText(/US or Canadian mobile number/)).toBeVisible();
  type("Phone number", "(202) 555-0123");
  press("Text me a code");
  expect(await screen.findByText(/Turn on “Allow agent text messages”/)).toBeVisible();
  expect(h.api.startTextingVerification).not.toHaveBeenCalled();
  h.api.startTextingVerification.mockResolvedValue({ id: "challenge" });
  fireEvent.click(screen.getByRole("switch", { name: "Allow agent text messages" }));
  press("Text me a code");
  await screen.findByLabelText("Code");
  expect(h.api.startTextingVerification).toHaveBeenCalledWith(
    expect.objectContaining({ country: "US", consentAccepted: true }),
  );
  type("Code", "12");
  press("Continue");
  expect(screen.getByText("Type the code from the text.")).toBeVisible();
  h.api.checkTextingVerification.mockRejectedValueOnce(new TypeError("offline"));
  type("Code", "1234");
  press("Continue");
  expect(await screen.findByText("Couldn’t check the code")).toBeVisible();
  h.api.checkTextingVerification.mockResolvedValueOnce({ state: "none" });
  press("Continue");
  expect(await screen.findByText("Texting isn’t on")).toBeVisible();
  h.api.checkTextingVerification.mockResolvedValueOnce({ state: "active" });
  press("Continue");
  await page("What should nohmi look after?");
});

it("doesn't ask for a phone when nohmi can't text or already does", async () => {
  h.api.getTextingConnection.mockResolvedValue({ providerReady: false, state: "none" });
  await start(at("welcome", []));
  await page("What should nohmi look after?");
});

it("needs one workspace, and goes straight on when nothing can be brought in", async () => {
  await start(at("workspaces", ["tasks"]));
  fireEvent.click(await screen.findByRole("checkbox", { name: /^Tasks/ }));
  expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
  expect(screen.getByText("Keep at least one to go on.")).toBeVisible();
  fireEvent.click(screen.getByRole("checkbox", { name: /^Tasks/ }));
  press("Continue");
  await page("Hear only what needs you");
});

it("brings in each source by itself and says how far it is", async () => {
  const copy = vi.fn();
  h.reminders = { copy: { status: "idle" }, start: copy };
  const adjust = vi.fn();
  h.api.listConnectors.mockResolvedValueOnce([]);
  await start(at("google", ["mail", "tasks", "finances"]), { onAdjust: adjust });
  await page("Bring your things in");
  h.api.getGoogleAuthorizationUrl.mockResolvedValue("https://accounts.google.test/o");
  h.openGoogle.mockImplementation(async (authorize: (to: string) => Promise<string>) => {
    await authorize("/setup");
  });
  const row = (name: RegExp) => screen.getByRole("button", { name });
  await waitFor(() => expect(row(/^Google/)).toBeEnabled());
  fireEvent.click(row(/^Google/));
  await waitFor(() =>
    expect(h.api.getGoogleAuthorizationUrl).toHaveBeenCalledWith({
      returnTo: "/setup",
      services: ["mail"],
    }),
  );
  h.openGoogle.mockRejectedValueOnce(new TypeError("offline"));
  await waitFor(() => expect(row(/^Google/)).toBeEnabled());
  fireEvent.click(row(/^Google/));
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("Couldn’t open Google", expect.anything()),
  );
  fireEvent.click(row(/^Reminders/));
  expect(copy).toHaveBeenCalledOnce();
  h.api.getFinanceOverview.mockResolvedValue({
    accounts: [{ name: "Checking", institution: "First Bank" }],
  });
  fireEvent.click(row(/^Your bank/));
  expect(await screen.findByText("First Bank, 1 account")).toBeVisible();
  // Google was approved in the browser, so coming back reads again.
  h.api.listConnectors.mockResolvedValue([account({})]);
  act(() => h.active?.("active"));
  expect(await screen.findByText("sam@example.test, loading")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Adjust Google" }));
  expect(adjust).toHaveBeenCalledOnce();
});

it("offers to check again when the accounts can't be read", async () => {
  h.api.listConnectors.mockRejectedValueOnce(new TypeError("offline"));
  await start(at("google", ["mail"]));
  expect(await screen.findByText("Couldn’t check. Try again.")).toBeVisible();
  h.api.listConnectors.mockResolvedValue([account({ lastSyncedAt: "2026-12-30T00:00:00Z" })]);
  press(/^Google/);
  expect(await screen.findByText("sam@example.test, up to date")).toBeVisible();
});

it("connects iCloud on its own page", async () => {
  await start(at("google", ["mail", "calendar"]));
  await waitFor(() => expect(screen.getByRole("button", { name: /^iCloud/ })).toBeEnabled());
  press(/^iCloud/);
  await page("Connect iCloud");
  press("Connect iCloud");
  expect(screen.getByText("Enter the email of your Apple Account.")).toBeVisible();
  expect(screen.getByLabelText("Apple Account email")).toHaveFocus();
  type("Apple Account email", "sam@icloud.test");
  press("Connect iCloud");
  expect(screen.getByLabelText("App-specific password")).toHaveFocus();
  press("Create one at Apple");
  expect(h.openApple).toHaveBeenCalledOnce();
  type("App-specific password", "xxxx-xxxx-xxxx-xxxx");
  h.api.connectICloud.mockRejectedValueOnce(refuse(400, "no"));
  press("Connect iCloud");
  expect(await screen.findByText(/Check the email and the app-specific password/)).toBeVisible();
  press("Connect iCloud");
  await page("Bring your things in");
  expect(h.api.connectICloud).toHaveBeenLastCalledWith(
    expect.objectContaining({ email: "sam@icloud.test", calendar: true, mail: true }),
  );
});

it("sends someone who skipped the code back to it before Google or iCloud", async () => {
  await start({ ...at("google", ["mail"]), emailVerified: false });
  expect(await screen.findByRole("button", { name: /^Google/ })).toBeDisabled();
  press(/^Confirm your email first/);
  await page("Type the code we sent");
});

it("goes on after a no, and says where it can change", async () => {
  h.askAlerts.mockResolvedValue(false);
  h.askPlace.mockResolvedValue(false);
  await start(at("ready"));
  await page("Hear only what needs you");
  press("Continue");
  await page("Notifications are off");
  press("Open Settings");
  expect(h.settings).toHaveBeenCalledOnce();
  press("Continue");
  await page("Put your weather on Today");
  press("Continue");
  await page("Type a city instead");
  const portland = {
    label: "Portland, Oregon",
    coordinates: { latitude: 45, longitude: -122 },
  };
  h.api.searchWeatherLocations.mockResolvedValue([portland]);
  type("City", "Portl");
  fireEvent.click(await screen.findByRole("radio", { name: "Portland, Oregon" }));
  h.api.updateUser.mockRejectedValueOnce(new TypeError("offline"));
  press("Continue");
  expect(await screen.findByText("Couldn’t save your city")).toBeVisible();
  h.api.updateUser.mockResolvedValue(person(at("ready")));
  press("Continue");
  await page("When does your day start?");
  expect(h.api.updateUser).toHaveBeenLastCalledWith({ homeLocation: portland });
});

it("never holds setup behind a question iOS cannot show", async () => {
  h.askAlerts.mockRejectedValue(new Error("no"));
  h.askPlace.mockRejectedValue(new Error("no"));
  await start(at("ready"));
  await page("Hear only what needs you");
  press("Continue");
  await page("Put your weather on Today");
  press("Continue");
  await page("When does your day start?");
});

it("asks iOS nothing it has already answered", async () => {
  h.pending = { notifications: false, location: false };
  await start(at("ready"));
  await page("When does your day start?");
});

it("says so when a check-in could not be turned on, and goes on anyway", async () => {
  h.pending = { notifications: false, location: false };
  h.ritual.mockRejectedValue(new TypeError("offline"));
  await start(at("ready"));
  await page("When does your day start?");
  fireEvent.click(screen.getByRole("switch", { name: "Morning check-in" }));
  press("Continue");
  await page("Have your own Claude or Codex?");
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith(
      "Couldn’t turn on your check-ins",
      expect.anything(),
    ),
  );
});

it("hands over to the agent that was chosen, with setup on its last page behind it", async () => {
  h.pending = { notifications: false, location: false };
  await start(at("ready"));
  await page("When does your day start?");
  press("Continue");
  await page("Have your own Claude or Codex?");
  fireEvent.click(screen.getByRole("radio", { name: /^Codex/ }));
  press("Use Codex");
  expect(host.onAgent).toHaveBeenCalledExactlyOnceWith("codex");
  await page("You’re set up, Sam");
});

it("gives an account with only Finances its own short setup", async () => {
  h.pending = { notifications: false, location: false };
  h.api.getTextingConnection.mockResolvedValue({ providerReady: false, state: "none" });
  await start({ ...at("welcome", []), workspaces: ["finances"] } as Partial<User>, {
    openLabel: "Open Finances",
  });
  await page("Bring your things in");
  expect(within(document.body).queryByRole("button", { name: /^Google/ })).toBeNull();
  press("Continue");
  await page("You’re set up, Sam");
  expect(screen.getByRole("button", { name: "Open Finances" })).toBeVisible();
});

it("follows the Reminders copy, and sends a refusal to iOS Settings", async () => {
  const start_ = vi.fn();
  const open = async (copy: NonNullable<Copy>["copy"]) => {
    h.reminders = { copy, start: start_ };
    await start(at("google", ["tasks"]));
    await page("Bring your things in");
  };
  await open({ status: "denied" });
  press(/^Reminders.*Settings$/);
  expect(h.settings).toHaveBeenCalledOnce();
  expect(start_).not.toHaveBeenCalled();
  cleanup();
  await open({ status: "failed", done: 2, total: 5 });
  press(/^Reminders.*Try again$/);
  expect(start_).toHaveBeenCalledOnce();
  cleanup();
  await open({ status: "copying", done: 2, total: 5 });
  expect(screen.getByText("2 of 5 copied")).toBeVisible();
  // Nothing to press while it runs, or once it is done.
  expect(screen.queryByRole("button", { name: /^Reminders/ })).toBeNull();
  cleanup();
  await open({ status: "copied", total: 5 });
  expect(screen.getByText("5 to-dos in Tasks")).toBeVisible();
  expect(screen.queryByRole("button", { name: /^Reminders/ })).toBeNull();
});

it("shows a connected iCloud account and every bank account, and says where a bank connects", async () => {
  h.api.listConnectors.mockResolvedValue([
    account({ provider: "icloud", email: null, label: "iCloud" }),
  ]);
  h.api.getFinanceOverview.mockResolvedValue({
    accounts: [{ name: "Checking", institution: null }, { name: "Savings" }],
  });
  await start(at("google", ["mail", "finances"]));
  expect(await screen.findByText("iCloud, loading")).toBeVisible();
  expect(await screen.findByText("Checking, 2 accounts")).toBeVisible();
  cleanup();
  h.canBank = false;
  await start(at("google", ["mail", "finances"]));
  expect(await screen.findByText("Your bank connects in nohmi on your iPhone.")).toBeVisible();
});

it("says when a city can't be found or looked up, and goes on without one", async () => {
  h.pending = { notifications: false, location: true };
  h.askPlace.mockResolvedValue(false);
  await start(at("ready"));
  await page("Put your weather on Today");
  press("Continue");
  await page("Type a city instead");
  h.api.searchWeatherLocations.mockResolvedValueOnce([]);
  type("City", "Portlnad");
  expect(await screen.findByText("No city by that name. Try another spelling.")).toBeVisible();
  h.api.searchWeatherLocations.mockRejectedValueOnce(new TypeError("offline"));
  type("City", "Portla");
  expect(await screen.findByText("Couldn’t look that up. Check your connection.")).toBeVisible();
  press("Continue");
  await page("When does your day start?");
  expect(h.api.updateUser).not.toHaveBeenCalled();
});
