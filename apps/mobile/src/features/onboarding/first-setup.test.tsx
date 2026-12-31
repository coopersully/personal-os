// @vitest-environment jsdom
import type { AccountSetupState } from "@personal-os/domain";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { shouldOpenSetup } from "../auth/first-setup-memory";
import { answeredBefore, makingAccount } from "./draft";
import { FirstSetupScreen } from "./first-setup";
import type { SetupHost } from "./setup";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({
  props: undefined as SetupHost | undefined,
  setup: {} as Partial<AccountSetupState>,
  workspaces: undefined as string[] | undefined,
  stored: new Map<string, string>(),
  push: vi.fn(),
  replace: vi.fn(),
  session: {},
  api: { updateAccountSetup: vi.fn(), recordTodaySetupStep: vi.fn(async () => ({})) },
}));
vi.mock("react-native", () => import("../../../test/native"));
vi.mock("expo-secure-store", () => ({
  getItemAsync: async (key: string) => h.stored.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => void h.stored.set(key, value),
}));
vi.mock("expo-router", () => ({
  router: { push: h.push, replace: h.replace },
  Redirect: ({ href }: { href: string }) => <span>Redirect {href}</span>,
}));
vi.mock("./setup", () => ({
  Setup: (props: SetupHost) => {
    h.props = props;
    return <h1>Setup</h1>;
  },
}));
vi.mock("../auth/context", () => ({
  useAuth: () => ({
    state: {
      user: {
        id: "owner",
        workspaces: h.workspaces,
        setup: {
          status: "not_started",
          currentStep: "welcome",
          selectedWorkspaces: [],
          ...h.setup,
        },
      },
    },
    session: h.session,
  }),
}));
Object.assign(h.session, { epoch: () => 1, acceptUserUpdate: () => true, api: () => h.api });
const host = () => h.props as SetupHost;
beforeEach(() => {
  vi.clearAllMocks();
  h.props = undefined;
  h.setup = {};
  h.workspaces = undefined;
  h.stored.clear();
  h.api.updateAccountSetup.mockReset().mockResolvedValue({});
});
afterEach(cleanup);

it("carries on from the account that was just made", () => {
  makingAccount(3);
  render(<FirstSetupScreen />);
  expect(host()).toMatchObject({ before: 3, startAt: "welcome", openLabel: "Open Today" });
  // Its setup is open, so nothing covers the app any more.
  expect(answeredBefore()).toBe(0);
});

it("saves each answer while the person goes on, and opens Today at once", async () => {
  render(<FirstSetupScreen />);
  act(() => host().onAnswer("google", ["mail"]));
  act(() => {
    host().onOpen();
    host().onOpen();
  });
  expect(h.replace).toHaveBeenCalledExactlyOnceWith("/");
  await waitFor(() => expect(h.api.recordTodaySetupStep).toHaveBeenCalledWith("completed"));
  expect(h.api.updateAccountSetup.mock.calls).toEqual([
    [{ action: "progress", currentStep: "google", selectedWorkspaces: ["mail"] }],
    [{ action: "complete" }],
  ]);
});

it("leaves offline too, and tells the account at the next launch", async () => {
  h.api.updateAccountSetup.mockRejectedValue(new TypeError("offline"));
  render(<FirstSetupScreen />);
  act(() => host().onAnswer("google", ["mail", "tasks"]));
  act(() => host().onOpen());
  expect(h.replace).toHaveBeenCalledWith("/");
  await waitFor(() => expect([...h.stored.values()].join()).toContain("mail"));
  h.api.updateAccountSetup.mockReset().mockResolvedValue({});
  expect(await shouldOpenSetup(h.session as never, "owner")).toBe(false);
  await waitFor(() =>
    expect(h.api.updateAccountSetup.mock.calls).toEqual([
      [{ action: "progress", currentStep: "ready", selectedWorkspaces: ["mail", "tasks"] }],
      [{ action: "complete" }],
    ]),
  );
});

it("opens the pages power users can go into, over setup", () => {
  render(<FirstSetupScreen />);
  host().onAgent("codex");
  host().onAdjust?.();
  host().onWidgets?.();
  expect(h.push.mock.calls).toEqual([
    ["/settings/agents/setup?app=codex"],
    ["/settings/connections"],
    ["/today-widgets"],
  ]);
});

it("sends anyone with no setup to do, or no choice of workspaces, home", () => {
  h.setup = { status: "complete" };
  render(<FirstSetupScreen />);
  expect(screen.getByText("Redirect /")).toBeVisible();
  cleanup();
  h.setup = {};
  h.workspaces = ["finances"];
  render(<FirstSetupScreen />);
  expect(screen.getByText("Redirect /")).toBeVisible();
});
