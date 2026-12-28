// @vitest-environment jsdom
import { ApiClientError } from "@personal-os/api-client";
import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { type PropsWithChildren, type ReactNode, useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MobileDataProvider } from "../tasks/data";
import { AgentPolicyScreen } from "./agent-policy";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
const h = vi.hoisted(() => ({
  api: {} as Record<string, unknown>,
  policy: vi.fn(),
  apps: [] as object[],
  update: vi.fn(),
  confirm: vi.fn(),
  push: vi.fn(),
  workspaces: undefined as string[] | undefined,
  error: vi.fn(),
  loading: vi.fn(() => "policy-toast"),
  success: vi.fn(),
  dismiss: vi.fn(),
}));
vi.mock("../auth/context", () => ({
  useAuth: () => ({
    state: { user: { id: "fixture", workspaces: h.workspaces } },
    session: { epoch: () => 1, api: () => h.api },
  }),
}));
vi.mock("sonner-native", () => ({
  toast: { error: h.error, loading: h.loading, success: h.success, dismiss: h.dismiss },
}));
vi.mock("react-native", () => ({
  useWindowDimensions: () => ({ width: 390, height: 844, fontScale: 1, scale: 3 }),
  Text: ({ children }: PropsWithChildren) => <span>{children}</span>,
  View: ({ children, style }: PropsWithChildren<{ style?: object }>) => (
    <div style={style}>{children}</div>
  ),
}));
vi.mock("expo-router", () => ({ router: { push: h.push } }));
vi.mock("../../components/forms/use-dirty-dismiss", () => ({ useDirtyDismiss: () => () => {} }));
vi.mock("../../theme", () => ({
  useTheme: () => ({}),
  spacing: { xs: 4, md: 12, lg: 16 },
  workspaceColor: () => "#123456",
}));
vi.mock("../tasks/ui", () => ({ confirm: h.confirm }));
vi.mock("../tasks/page-parts", () => ({
  PageTitle: ({ title }: { title: string }) => <h1>{title}</h1>,
  SectionTitle: ({ title }: { title: string }) => <h2>{title}</h2>,
  RowGroup: ({ children }: PropsWithChildren) => <div>{children}</div>,
  PageRow: ({
    title,
    detail,
    onPress,
  }: {
    title: string;
    detail?: string;
    onPress?: () => void;
  }) => (
    <button type="button" aria-label={title} onClick={onPress}>
      {detail}
    </button>
  ),
}));
vi.mock("../../components/forms/row-look", () => ({ RowTile: () => null, rowTone: {} }));
vi.mock("./access-row", () => ({ accessAreas: { mail: { label: "Mail" } } }));
vi.mock("./app-tile", () => ({ AppTile: () => null }));
vi.mock("./phone-page", () => ({
  PageBar: () => null,
  PageNote: ({ text }: { text: string }) => <p>{text}</p>,
  PhonePage: ({ children, footer }: PropsWithChildren<{ footer?: ReactNode }>) => (
    <main>
      {children}
      {footer}
    </main>
  ),
  PageButton: ({ label, disabled, onPress }: PageButtonProps) => (
    <button type="button" disabled={disabled} onClick={onPress}>
      {label}
    </button>
  ),
  LoadState: ({ query }: { query: { isError: boolean; refetch: () => void } }) =>
    query.isError ? (
      <button type="button" onClick={query.refetch}>
        Try again
      </button>
    ) : null,
}));
type PageButtonProps = { label: string; disabled?: boolean; onPress: () => void };
vi.mock("../../components/forms/form-rows", () => ({
  ToggleRow: ({
    label,
    detail,
    value,
    disabled,
    onChange,
  }: {
    label: string;
    detail?: string;
    value: boolean;
    disabled?: boolean;
    onChange: (next: boolean) => void;
  }) => (
    <>
      <input
        type="checkbox"
        aria-label={label}
        checked={value}
        disabled={disabled}
        onChange={() => onChange(!value)}
      />
      {detail && <p>{detail}</p>}
    </>
  ),
}));
afterEach(cleanup);
beforeEach(() => {
  vi.clearAllMocks();
  h.apps = [];
  h.workspaces = undefined;
  h.policy.mockReset();
  h.update.mockReset();
  h.api = {
    getExecutionPolicySettings: h.policy,
    updateExecutionPolicySettings: h.update,
    listConnectedApps: async () => h.apps,
  };
});
let client: QueryClient | undefined;
function CaptureClient() {
  client = useQueryClient();
  return null;
}
const show = () =>
  render(
    <MobileDataProvider>
      <CaptureClient />
      <AgentPolicyScreen />
    </MobileDataProvider>,
  );
const label = "Ask me first";
it("reports a first read that failed once, and reads it again", async () => {
  h.policy
    .mockRejectedValueOnce(new Error("Offline"))
    .mockResolvedValueOnce({ version: 9, reviewBypassEnabled: false });
  show();
  await waitFor(() => expect(h.error).toHaveBeenCalledOnce());
  expect(h.error.mock.calls[0]).toHaveLength(1);
  expect(h.loading).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
  expect(await screen.findByLabelText(label)).toBeChecked();
  expect(h.error).toHaveBeenCalledOnce();
});
it("reports a later background read failure once while keeping the cached policy on screen", async () => {
  h.policy
    .mockResolvedValueOnce({ version: 9, reviewBypassEnabled: true })
    .mockRejectedValueOnce(new Error("Offline"));
  show();
  await screen.findByLabelText(label);
  expect(h.error).not.toHaveBeenCalled();
  await act(async () => {
    await client?.refetchQueries();
  });
  await waitFor(() => expect(h.error).toHaveBeenCalledOnce());
  // Reported by the screen itself: no loading toast and no toast id to update.
  expect(h.error.mock.calls[0]).toHaveLength(1);
  expect(h.loading).not.toHaveBeenCalled();
  expect(screen.getByLabelText(label)).not.toBeChecked();
});
it("says what waits for the person, and which apps could act alone", async () => {
  h.policy.mockResolvedValue({ version: 9, reviewBypassEnabled: true });
  h.apps = [
    { id: "a", name: "Claude", live: true, actsAlone: ["mail"] },
    { id: "b", name: "Codex", live: true, actsAlone: [] },
    { id: "c", name: "Old Claude", live: false, actsAlone: ["mail"] },
  ];
  show();
  expect(
    await screen.findByRole("heading", { name: "Some agents act without asking" }),
  ).toBeVisible();
  expect(screen.getByRole("button", { name: "Sending email" })).toBeVisible();
  fireEvent.click(await screen.findByRole("button", { name: "Claude" }));
  expect(h.push).toHaveBeenCalledWith("/settings/agents/app?id=a");
  expect(screen.queryByRole("button", { name: "Codex" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Old Claude" })).toBeNull();
});
it("says when no app could act alone, and leaves out mail for a Finances-only account", async () => {
  h.workspaces = ["finances"];
  h.policy.mockResolvedValue({ version: 9, reviewBypassEnabled: true });
  show();
  expect(await screen.findByText(/^None of your apps has permission/)).toBeVisible();
  expect(screen.getByRole("button", { name: "Money approvals" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Sending email" })).toBeNull();
});
const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};
const flipAndConfirm = async () => {
  fireEvent.click(screen.getByLabelText(label));
  await act(async () => {
    await h.confirm.mock.calls.at(-1)?.[2]();
  });
};
it("shows the saved policy after a save without reading it a second time", async () => {
  h.policy.mockResolvedValue({ version: 9, reviewBypassEnabled: false });
  h.update.mockResolvedValue({ version: 10, reviewBypassEnabled: true });
  show();
  await screen.findByLabelText(label);
  await flipAndConfirm();
  expect(h.update).toHaveBeenCalledWith({ expectedVersion: 9, reviewBypassEnabled: true });
  await waitFor(() => expect(screen.getByLabelText(label)).not.toBeChecked());
  expect(screen.getByLabelText(label)).toBeEnabled();
  expect(h.policy).toHaveBeenCalledOnce();
  expect(h.success).toHaveBeenCalledWith("They act without asking now", { id: "policy-toast" });
  // The next save uses the accepted version, not the one read before the save.
  h.update.mockResolvedValue({ version: 11, reviewBypassEnabled: false });
  await flipAndConfirm();
  expect(h.update).toHaveBeenLastCalledWith({ expectedVersion: 10, reviewBypassEnabled: false });
});
it("does not let a read that started before the save overwrite the saved policy", async () => {
  h.policy.mockResolvedValueOnce({ version: 9, reviewBypassEnabled: false });
  show();
  await screen.findByLabelText(label);
  const save = deferred<{ version: number; reviewBypassEnabled: boolean }>();
  h.update.mockReturnValue(save.promise);
  fireEvent.click(screen.getByLabelText(label));
  let saving!: Promise<unknown>;
  act(() => {
    saving = h.confirm.mock.calls.at(-1)?.[2]();
  });
  // A background read starts while the save is in flight and answers with the old policy.
  const staleRead = deferred<{ version: number; reviewBypassEnabled: boolean }>();
  h.policy.mockReturnValueOnce(staleRead.promise);
  let reading!: Promise<unknown>;
  act(() => {
    reading = client?.refetchQueries() ?? Promise.resolve();
  });
  await waitFor(() => expect(h.policy).toHaveBeenCalledTimes(2));
  // While a read is in flight the switch cannot start another change.
  expect(screen.getByLabelText(label)).toBeDisabled();
  await act(async () => {
    save.resolve({ version: 10, reviewBypassEnabled: true });
    await saving;
  });
  await act(async () => {
    staleRead.resolve({ version: 9, reviewBypassEnabled: false });
    await reading.catch(() => {});
  });
  await waitFor(() => expect(screen.getByLabelText(label)).toBeEnabled());
  expect(screen.getByLabelText(label)).not.toBeChecked();
  h.update.mockResolvedValue({ version: 11, reviewBypassEnabled: false });
  await flipAndConfirm();
  expect(h.update).toHaveBeenLastCalledWith({ expectedVersion: 10, reviewBypassEnabled: false });
});
it("re-reads and stays blocked when the screen is reopened after an uncertain save", async () => {
  let setOpen!: (open: boolean) => void;
  function Reopenable() {
    const [open, set] = useState(true);
    setOpen = set;
    return open ? <AgentPolicyScreen /> : null;
  }
  h.policy.mockResolvedValue({ version: 9, reviewBypassEnabled: false });
  h.update.mockRejectedValue(new Error("Network request timed out"));
  render(
    <MobileDataProvider>
      <Reopenable />
    </MobileDataProvider>,
  );
  await screen.findByLabelText(label);
  await flipAndConfirm();
  await waitFor(() => expect(screen.getByLabelText(label)).toBeDisabled());
  expect(screen.getByLabelText(label)).not.toBeChecked();
  expect(h.policy).toHaveBeenCalledOnce();
  act(() => setOpen(false));
  expect(screen.queryByLabelText(label)).not.toBeInTheDocument();
  // Reopened: the cached "off" is not presented as the saved policy, and it is read again.
  // The server did apply the timed-out save.
  h.policy.mockResolvedValue({ version: 10, reviewBypassEnabled: true });
  act(() => setOpen(true));
  expect(screen.getByLabelText(label)).not.toBeChecked();
  expect(screen.getByLabelText(label)).toBeDisabled();
  expect(screen.getByText(/^The connection dropped/)).toBeVisible();
  await waitFor(() => expect(h.policy).toHaveBeenCalledTimes(2));
  expect(screen.getByLabelText(label)).toBeDisabled();
  await act(async () =>
    fireEvent.click(screen.getByRole("button", { name: "Check what is saved" })),
  );
  await waitFor(() => expect(screen.getByLabelText(label)).toBeEnabled());
  expect(screen.getByLabelText(label)).not.toBeChecked();
  expect(screen.queryByText(/^The connection dropped/)).not.toBeInTheDocument();
});
it("asks before changing it either way, and sends the version on screen", async () => {
  h.policy.mockResolvedValue({ version: 12, reviewBypassEnabled: true });
  h.update.mockResolvedValue({ version: 13, reviewBypassEnabled: false });
  show();
  fireEvent.click(await screen.findByLabelText(label));
  expect(h.update).not.toHaveBeenCalled();
  expect(h.confirm.mock.calls.at(-1)?.[0]).toBe("Ask you first again?");
  await act(async () => h.confirm.mock.calls.at(-1)?.[2]());
  expect(h.update).toHaveBeenCalledWith({ expectedVersion: 12, reviewBypassEnabled: false });
  await waitFor(() => expect(screen.getByLabelText(label)).toBeChecked());
  fireEvent.click(screen.getByLabelText(label));
  expect(h.confirm.mock.calls.at(-1)?.[0]).toBe("Let them act without asking?");
});
const rejection = (status: number) =>
  new ApiClientError({ code: "rejected", status, message: `Rejected ${status}` });
it.each([
  [409, 2],
  [403, 1],
  [422, 1],
])("stays on the saved policy after a definite %i rejection", async (status, reads) => {
  h.policy.mockResolvedValue({ version: 9, reviewBypassEnabled: false });
  h.update.mockRejectedValue(rejection(status));
  show();
  await screen.findByLabelText(label);
  await flipAndConfirm();
  // Nothing was written. Only a conflict means the policy on screen is out of date.
  await waitFor(() => expect(screen.getByLabelText(label)).toBeEnabled());
  expect(screen.getByLabelText(label)).toBeChecked();
  expect(h.policy).toHaveBeenCalledTimes(reads);
  expect(screen.queryByText(/^The connection dropped/)).toBeNull();
});
it.each([503, 408])("treats a %i as uncertain until a check succeeds", async (status) => {
  h.policy.mockResolvedValueOnce({ version: 9, reviewBypassEnabled: false });
  h.update.mockRejectedValue(rejection(status));
  show();
  await screen.findByLabelText(label);
  await flipAndConfirm();
  await waitFor(() => expect(screen.getByLabelText(label)).toBeDisabled());
  expect(screen.getByText(/^The connection dropped/)).toBeVisible();
  // A failed check does not unblock it.
  h.policy.mockRejectedValueOnce(new Error("Offline"));
  await act(async () =>
    fireEvent.click(screen.getByRole("button", { name: "Check what is saved" })),
  );
  expect(screen.getByLabelText(label)).toBeDisabled();
  h.policy.mockResolvedValueOnce({ version: 9, reviewBypassEnabled: false });
  await act(async () =>
    fireEvent.click(screen.getByRole("button", { name: "Check what is saved" })),
  );
  await waitFor(() => expect(screen.getByLabelText(label)).toBeEnabled());
  expect(screen.getByLabelText(label)).toBeChecked();
});
