// @vitest-environment jsdom
import { type AllWorkspaceAlerts, defaultWorkspaceAlerts } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { onAlertChoices } from "./events";
import { WorkspaceAlertRows, WorkspaceAlertsScreen } from "./workspace-alerts";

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
const h = vi.hoisted(() => ({
  workspace: "mail" as string | undefined,
  own: [] as string[],
  grants: ["mail", "tasks", "calendar", "finances"],
  push: vi.fn(),
  error: vi.fn(),
  title: "",
  get: vi.fn(),
  update: vi.fn(),
}));
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  Platform: { OS: "ios" },
}));
vi.mock("expo-router", () => ({
  router: { push: h.push },
  useLocalSearchParams: () => ({ workspace: h.workspace }),
  Stack: {
    Screen: ({ options }: { options: { title: string } }) => {
      h.title = options.title;
      return null;
    },
  },
}));
const session = {
  epoch: () => 1,
  api: () => ({ getWorkspaceAlerts: h.get, updateWorkspaceAlerts: h.update }),
};
vi.mock("../auth/context", () => ({
  useOptionalAuth: () => null,
  useAuth: () => ({ state: { user: { id: "owner", workspaces: h.grants } }, session }),
}));
vi.mock("./own-apps", () => ({ useOwnApps: () => h.own }));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../../components/forms/details-body", () => ({
  DetailsBody: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("../../components/forms/enum-choice", () => ({
  EnumChoice: (props: {
    label: string;
    value: string;
    options: { value: string; label: string }[];
    onChange: (value: string) => void;
  }) => (
    <select
      aria-label={props.label}
      value={props.value}
      onChange={(event) => props.onChange(event.target.value)}
    >
      {props.options.map(({ value, label }) => (
        <option key={value} value={value}>
          {label}
        </option>
      ))}
    </select>
  ),
}));
vi.mock("sonner-native", () => ({
  toast: { error: h.error, success: vi.fn(), loading: vi.fn(), dismiss: vi.fn() },
}));

const all = (): AllWorkspaceAlerts => ({
  workspaces: {
    mail: defaultWorkspaceAlerts("mail"),
    tasks: defaultWorkspaceAlerts("tasks"),
    calendar: defaultWorkspaceAlerts("calendar"),
    finances: defaultWorkspaceAlerts("finances"),
    notes: defaultWorkspaceAlerts("notes"),
  },
});
const show = (page: React.ReactNode) =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { mutations: { retry: false } } })}
    >
      {page}
    </QueryClientProvider>,
  );
beforeEach(() => {
  vi.clearAllMocks();
  h.workspace = "mail";
  h.own = [];
  h.grants = ["mail", "tasks", "calendar", "finances"];
  h.get.mockResolvedValue(all());
  h.update.mockResolvedValue({});
});
afterEach(cleanup);

it("saves each choice as it is made, and tells the icon", async () => {
  const told = vi.fn();
  const stop = onAlertChoices(told);
  show(<WorkspaceAlertsScreen />);
  const pace = await screen.findByLabelText("New decisions");
  expect(h.title).toBe("Mail notifications");
  expect(pace).toHaveValue("daily");
  expect(screen.queryByLabelText("Before an event")).toBeNull();
  expect(screen.queryByRole("switch", { name: "Agent replies" })).toBeNull();
  fireEvent.change(pace, { target: { value: "soon" } });
  await waitFor(() => expect(h.update).toHaveBeenCalledWith("mail", { decisions: "soon" }));
  expect(pace).toHaveValue("soon");
  fireEvent.click(screen.getByRole("switch", { name: "Count waiting decisions" }));
  await waitFor(() => expect(h.update).toHaveBeenLastCalledWith("mail", { badge: false }));
  await waitFor(() => expect(told).toHaveBeenCalledTimes(2));
  expect(h.error).not.toHaveBeenCalled();
  stop();
});

it("puts a choice that couldn't be saved back, and says so", async () => {
  h.workspace = "finances";
  h.update.mockRejectedValue(new Error("Offline"));
  show(<WorkspaceAlertsScreen />);
  const replies = await screen.findByRole("switch", { name: "Agent replies" });
  await act(async () => fireEvent.click(replies));
  await waitFor(() => expect(h.error).toHaveBeenCalledOnce());
  await waitFor(() => expect(h.get).toHaveBeenCalledTimes(2));
  expect(replies).toHaveAttribute("aria-checked", "true");
});

it("offers alerts before events only where noCalendar can show them", async () => {
  h.workspace = "calendar";
  const { unmount } = show(<WorkspaceAlertsScreen />);
  await screen.findByLabelText("New decisions");
  expect(screen.queryByLabelText("Before an event")).toBeNull();
  unmount();
  h.own = ["calendar"];
  show(<WorkspaceAlertsScreen />);
  const before = await screen.findByLabelText("Before an event");
  expect(before).toHaveValue("10");
  fireEvent.change(before, { target: { value: "never" } });
  await waitFor(() => expect(h.update).toHaveBeenCalledWith("calendar", { eventMinutes: null }));
});

it("lists the workspaces this account opens, by the app that alerts for each", async () => {
  h.own = ["mail"];
  show(<WorkspaceAlertRows />);
  fireEvent.click(await screen.findByRole("button", { name: "noMail, Once a day" }));
  expect(h.push).toHaveBeenCalledWith({
    pathname: "/settings/notifications/alerts",
    params: { workspace: "mail" },
  });
  expect(screen.getByRole("button", { name: "Finances, As they come" })).toBeVisible();
  expect(screen.getByRole("button", { name: /^Notes/ })).toBeVisible();
  cleanup();
  h.grants = ["finances"];
  show(<WorkspaceAlertRows />);
  await screen.findByRole("button", { name: /^Finances/ });
  expect(screen.getAllByRole("button")).toHaveLength(1);
});

it("says when a link names no workspace", () => {
  h.workspace = "today";
  show(<WorkspaceAlertsScreen />);
  expect(screen.getByText("These notifications are no longer available.")).toBeVisible();
});
