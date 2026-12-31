// @vitest-environment jsdom

import { workspacePreferenceSchemas } from "@personal-os/domain";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import LegacyWorkspaceRoute from "../../app/settings/workspaces";
import {
  CalendarSettingsScreen,
  CalendarSourceSettingsScreen,
  FinanceSettingsScreen,
  GuidanceSettingsScreen,
  MailRuleSettingsScreen,
  MailSettingsScreen,
  TaskSettingsScreen,
} from "./workspaces";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({
  confirm: vi.fn(),
  error: vi.fn(),
  write: vi.fn(),
  reload: vi.fn(),
  saveGuidance: vi.fn(),
  api: {},
  guidance: null as unknown,
  blocked: false,
  domain: "mail",
  recordId: undefined as string | undefined,
  publish: vi.fn(),
  resources: {} as Record<string, unknown>,
  errors: new Set<string>(),
  pending: new Set<string>(),
  refetch: vi.fn(),
  recover: vi.fn(),
  push: vi.fn(),
  back: vi.fn(),
  success: vi.fn(),
  dismiss: undefined as undefined | (() => void),
  allowDismiss: vi.fn(),
}));
vi.mock("../../components/forms/details-body", () => ({
  DetailsBody: ({ children }: PropsWithChildren) => <div data-scroll>{children}</div>,
}));
vi.mock("sonner-native", () => ({
  toast: { error: h.error, success: h.success, loading: () => "toast-id", dismiss: () => {} },
}));
vi.mock("../calendar/calendars-page", () => ({ CalendarsPage: () => null }));
vi.mock("../../components/picture-chrome", () => ({ hasPictures: false }));
vi.mock("react-native", () => ({
  Platform: { OS: "ios" },
  Text: ({ children }: PropsWithChildren) => <span>{children}</span>,
  View: ({ children, testID }: PropsWithChildren<{ testID?: string }>) => (
    <div data-testid={testID}>{children}</div>
  ),
}));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("expo-router", () => ({
  Redirect: ({ href }: { href: string }) => <a href={href}>Continue to Settings</a>,
  router: { push: h.push, back: h.back },
  Stack: { Screen: () => null },
  useLocalSearchParams: () => ({ domain: h.domain, id: h.recordId }),
}));
vi.mock("../../components/editor-header", () => ({
  editorDismissOptions: ({ onPress }: { onPress: () => void }) => {
    h.dismiss = onPress;
    return {};
  },
}));
vi.mock("../../components/forms/use-dirty-dismiss", () => ({
  useDirtyDismiss: () => h.allowDismiss,
}));
vi.mock("../../components/forms/form-save", () => ({
  FormSaveSpace: ({ always }: { always?: boolean }) =>
    always ? <div data-testid="add-button-room" /> : null,
  FloatingAdd: ({ label, onPress }: { label: string; onPress: () => void }) => (
    <button type="button" onClick={onPress}>
      {label}
    </button>
  ),
  FormSave: ({ disabled, onPress }: { disabled: boolean; onPress: () => void }) => (
    <button
      type="button"
      aria-label="Save changes"
      data-floating-save
      disabled={disabled}
      onClick={onPress}
    />
  ),
}));
vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({
    invalidateQueries: vi.fn(),
    cancelQueries: vi.fn(async () => {}),
    setQueryData: h.publish,
  }),
}));
vi.mock("../../theme", () => ({
  mixed: (color: string) => color,
  withAlpha: (color: string) => color,
  spacing: { xs: 4, sm: 8, md: 12, lg: 16, page: 20 },
  useTheme: () => ({}),
}));
vi.mock("./finance-settings", () => ({
  FinanceConfigurationSettings: () => null,
  requireCompletedFinanceResult: (result: { data: unknown }) => result.data,
}));
vi.mock("../tasks/preferences", () => ({
  TaskPreferencesScreen: ({ relatedSettings }: { relatedSettings?: import("react").ReactNode }) => (
    <section aria-label="Task preferences editor">{relatedSettings}</section>
  ),
}));
vi.mock("./settings-row", () => ({
  SettingsRow: ({
    label,
    value,
    onPress,
  }: {
    label: string;
    value?: string;
    onPress: () => void;
  }) => (
    <button type="button" aria-label={value ? `${label}, ${value}` : label} onClick={onPress}>
      {label}
    </button>
  ),
  SettingsActionRow: ({
    label,
    onPress,
    disabled,
  }: {
    label: string;
    onPress: () => void;
    disabled?: boolean;
  }) => (
    <button type="button" disabled={disabled} onClick={onPress}>
      {label}
    </button>
  ),
  SettingsDetailRow: ({ label, value }: { label: string; value: string }) => (
    <span>
      {label}: {value}
    </span>
  ),
}));
vi.mock("./preferences-hook", () => ({
  useWorkspacePreferenceQueue: (initial: { preferences: object }) => ({
    blocked: h.blocked,
    current: initial,
    save: h.write,
    recover: h.recover,
  }),
}));
vi.mock("../auth/context", () => ({
  useAuth: () => ({
    state: { user: { id: "fixture", planningTimezone: "America/New_York" } },
    session: { epoch: () => 1 },
  }),
}));
vi.mock("./data", () => ({
  useSettingsListPublisher: (name: string) => async (update: (records: unknown[]) => unknown[]) => {
    h.publish(["settings", "fixture", 1, name], update);
    return true;
  },
  useSettingsResource: (key: string) => ({
    data: key.startsWith("guidance-") ? h.guidance : h.resources[key],
    isPending: h.pending.has(key),
    isError: h.errors.has(key),
    refetch: () => h.refetch(key),
  }),
  useSettingsAction: () => ({
    pending: false,
    run: async (action: (api: unknown) => Promise<unknown>, success?: string) => {
      try {
        const value = await action(h.api);
        if (success) h.success(success);
        return { ok: true, value };
      } catch (error) {
        h.error(error);
        return { ok: false };
      }
    },
  }),
}));
vi.mock("../tasks/ui", () => ({
  NavigationRow: ({ label, onPress }: { label: string; onPress: () => void }) => (
    <button type="button" onClick={onPress}>
      {label}
    </button>
  ),
  Section: ({ children, title }: PropsWithChildren<{ title?: string }>) => (
    <section aria-label={title}>{children}</section>
  ),
  FormBody: ({ children }: PropsWithChildren) => <div data-scroll>{children}</div>,
  State: ({ loading, retry, empty }: { loading?: boolean; retry?: () => void; empty?: string }) =>
    loading ? (
      <span role="progressbar" />
    ) : retry ? (
      <button type="button" onClick={retry}>
        Retry loading
      </button>
    ) : (
      <span>{empty}</span>
    ),
  Choice: ({
    label,
    value,
    options,
    onChange,
    disabled,
  }: {
    label: string;
    value: string;
    options: { label: string; value: string }[];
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
  ToggleRow: ({
    label,
    value,
    onChange,
    disabled,
  }: {
    label: string;
    value: boolean;
    onChange: (value: boolean) => void;
    disabled?: boolean;
  }) => (
    <input
      type="checkbox"
      aria-label={label}
      checked={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.checked)}
    />
  ),
  confirm: h.confirm,
  Field: ({
    label,
    value,
    onChangeText,
    onEndEditing,
    editable,
    multiline,
  }: {
    label: string;
    value: string;
    onChangeText: (value: string) => void;
    onEndEditing?: () => void;
    editable: boolean;
    multiline?: boolean;
  }) =>
    multiline ? (
      <textarea
        aria-label={label}
        value={value}
        onChange={(event) => onChangeText(event.target.value)}
        disabled={!editable}
      />
    ) : (
      <input
        aria-label={label}
        value={value}
        onChange={(event) => onChangeText(event.target.value)}
        onBlur={onEndEditing}
        disabled={!editable}
      />
    ),
  Action: ({
    label,
    onPress,
    disabled,
  }: {
    label: string;
    onPress: () => void;
    disabled?: boolean;
  }) => (
    <button type="button" onClick={onPress} disabled={disabled}>
      {label}
    </button>
  ),
}));
afterEach(cleanup);
beforeEach(() => {
  vi.clearAllMocks();
  h.guidance = null;
  h.blocked = false;
  h.domain = "mail";
  h.recordId = undefined;
  h.errors.clear();
  h.pending.clear();
  h.dismiss = undefined;
  h.resources = {
    "workspace-mail": {
      workspace: "mail",
      revision: 1,
      preferences: workspacePreferenceSchemas.mail.parse({}),
    },
    "workspace-calendar": {
      workspace: "calendar",
      revision: 1,
      preferences: workspacePreferenceSchemas.calendar.parse({}),
    },
    "workspace-finances": {
      workspace: "finances",
      revision: 1,
      preferences: workspacePreferenceSchemas.finances.parse({}),
    },
    "mail-rules": [],
    "calendar-sources": [],
  };
  h.write.mockReset().mockResolvedValue({ revision: 2 });
  h.refetch.mockReset().mockImplementation(async (key) => ({ data: h.resources[key] }));
  h.api = { getWorkspaceSettings: h.reload, upsertDomainProfile: h.saveGuidance };
  h.publish.mockImplementation((key: string[], update: (records: unknown[]) => unknown[]) => {
    const name = String(key.at(-1));
    const records = h.resources[name];
    if (!Array.isArray(records)) return undefined;
    h.resources[name] = update(records);
    return h.resources[name];
  });
});
it("shows what each choice does above it and drops the choices that did nothing", async () => {
  const { rerender } = render(<MailSettingsScreen />);
  const list = within(screen.getByRole("region", { name: "Your list" }));
  const layout = within(screen.getByRole("region", { name: "Mac and web" }));
  expect(list.getByTestId("settings-preview")).toBeInTheDocument();
  expect(layout.getByTestId("settings-preview")).toBeInTheDocument();
  expect(list.getByLabelText("Row size")).toBeVisible();
  expect(layout.getByLabelText("List width")).toBeVisible();
  // One email at a time has no list beside it to size.
  await act(async () =>
    fireEvent.change(layout.getByLabelText("Open mail"), { target: { value: "single" } }),
  );
  expect(h.write).toHaveBeenLastCalledWith({ mailConversationLayout: "single" });
  expect(screen.queryByLabelText("List width")).not.toBeInTheDocument();
  h.domain = "calendar";
  rerender(<CalendarSettingsScreen />);
  expect(screen.queryByLabelText(/snap/i)).not.toBeInTheDocument();
  h.domain = "finances";
  rerender(<FinanceSettingsScreen />);
  expect(screen.queryByLabelText(/transaction/i)).not.toBeInTheDocument();
});
it("offers no week for Spending on iPhone, where a saved week shows the month", () => {
  h.domain = "finances";
  render(<FinanceSettingsScreen />);
  const period = screen.getByLabelText("Opens on");
  expect(period).toHaveValue("month");
  expect(within(period).queryByRole("option", { name: /week/i })).toBeNull();
});
it("autosaves what happens when a month ends and the day the week starts", async () => {
  h.domain = "finances";
  render(<FinanceSettingsScreen />);
  const rollover = within(screen.getByRole("region", { name: "When a month ends" }));
  expect(rollover.getByLabelText("Flexible")).toHaveValue("reset");
  expect(rollover.getByLabelText("Goals")).toHaveValue("carry_over");
  expect(rollover.getByLabelText("Set-asides")).toHaveValue("carry_over");
  expect(rollover.getByLabelText("The rest goes to")).toHaveValue("savings");
  expect(rollover.getByLabelText("Over budget")).toHaveValue("lowest_priority_first");
  await act(async () =>
    fireEvent.change(rollover.getByLabelText("Flexible"), { target: { value: "carry_over" } }),
  );
  expect(h.write).toHaveBeenLastCalledWith({ financeRolloverFlexible: "carry_over" });
  const pace = within(screen.getByRole("region", { name: "Weekly pace" }));
  await act(async () =>
    fireEvent.change(pace.getByLabelText("Week starts"), { target: { value: "monday" } }),
  );
  expect(h.write).toHaveBeenLastCalledWith({ financeCheckInDay: "monday" });
  expect(h.error).not.toHaveBeenCalled();
});
it("sends leftover to a chosen goal and shows a goal that's gone as savings for now", async () => {
  h.domain = "finances";
  const trip = "22222222-2222-4222-8222-222222222222";
  const gone = "33333333-3333-4333-8333-333333333333";
  h.resources["finance-goals"] = [
    { id: trip, name: "Trip", status: "active" },
    { id: gone, name: "Old car", status: "removed" },
  ];
  render(<FinanceSettingsScreen />);
  const leftover = screen.getByLabelText("The rest goes to");
  expect(within(leftover).queryByText("Old car")).not.toBeInTheDocument();
  await act(async () => fireEvent.change(leftover, { target: { value: trip } }));
  expect(h.write).toHaveBeenLastCalledWith({
    financeRolloverLeftover: "goal",
    financeRolloverLeftoverGoalId: trip,
  });
  expect(leftover).toHaveValue(trip);
  cleanup();
  h.resources["workspace-finances"] = {
    workspace: "finances",
    revision: 1,
    preferences: workspacePreferenceSchemas.finances.parse({
      financeRolloverLeftover: "goal",
      financeRolloverLeftoverGoalId: gone,
    }),
  };
  render(<FinanceSettingsScreen />);
  expect(screen.getByLabelText("The rest goes to")).toHaveValue(gone);
  expect(screen.getByText("A goal that’s gone · savings for now")).toBeInTheDocument();
  await act(async () =>
    fireEvent.change(screen.getByLabelText("The rest goes to"), {
      target: { value: "savings" },
    }),
  );
  expect(h.write).toHaveBeenLastCalledWith({
    financeRolloverLeftover: "savings",
    financeRolloverLeftoverGoalId: null,
  });
});
it("reports a failed rollover save with Sonner only", async () => {
  h.domain = "finances";
  h.write.mockRejectedValue(new Error("Choose one of your active goals for leftover."));
  render(<FinanceSettingsScreen />);
  await act(async () =>
    fireEvent.change(screen.getByLabelText("Over budget"), {
      target: { value: "protect_goals" },
    }),
  );
  expect(h.error).toHaveBeenCalledOnce();
  expect(screen.queryByText(/active goals for leftover/)).not.toBeInTheDocument();
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Reload and review preferences" })).toBeVisible();
});
it("keeps the choices only a wide calendar has apart from the week every device shares", () => {
  h.domain = "calendar";
  render(<CalendarSettingsScreen />);
  const week = within(screen.getByRole("region", { name: "Your week" }));
  expect(week.getByLabelText("Week starts")).toBeVisible();
  const wide = within(screen.getByRole("region", { name: "Mac and web" }));
  expect(wide.getByLabelText("Weekends")).toBeVisible();
});
it("resets rejected numeric text only after reviewed reload and does not replay it on blur", async () => {
  h.domain = "calendar";
  h.reload.mockResolvedValue({
    workspace: "calendar",
    revision: 2,
    preferences: workspacePreferenceSchemas.calendar.parse({ defaultEventDurationMinutes: 45 }),
  });
  h.write.mockRejectedValueOnce(new Error("Denied"));
  render(<CalendarSettingsScreen />);
  fireEvent.change(screen.getByLabelText("New events last (minutes)"), { target: { value: "50" } });
  await act(async () => fireEvent.blur(screen.getByLabelText("New events last (minutes)")));
  expect(screen.getByLabelText("New events last (minutes)")).toHaveValue("50");
  expect(h.error).toHaveBeenCalledOnce();
  expect(h.write).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("button", { name: "Reload and review preferences" }));
  await act(async () => h.confirm.mock.calls.at(-1)?.[2]());
  expect(screen.getByLabelText("New events last (minutes)")).toHaveValue("45");
  expect(screen.getByLabelText("New events last (minutes)")).toBeEnabled();
  await act(async () => fireEvent.blur(screen.getByLabelText("New events last (minutes)")));
  expect(h.error).toHaveBeenCalledOnce();
  expect(h.write).toHaveBeenCalledOnce();
});
it("says which numbers fit and leaves the page usable after a mistyped one", async () => {
  h.domain = "calendar";
  render(<CalendarSettingsScreen />);
  const width = screen.getByLabelText("New events last (minutes)");
  const type = async (value: string) => {
    fireEvent.change(width, { target: { value } });
    await act(async () => fireEvent.blur(width));
  };
  await type("9000");
  expect(h.error).toHaveBeenLastCalledWith("New events last (minutes) must be 1440 or less.");
  await type("");
  expect(h.error).toHaveBeenLastCalledWith("New events last (minutes) must be 5 or more.");
  await type("4o");
  expect(h.error).toHaveBeenLastCalledWith("Enter a whole number for New events last (minutes).");
  expect(h.write).not.toHaveBeenCalled();
  expect(width).toBeEnabled();
  expect(screen.getByLabelText("Week starts")).toBeEnabled();
  expect(
    screen.queryByRole("button", { name: "Reload and review preferences" }),
  ).not.toBeInTheDocument();
  await type("40");
  expect(h.write).toHaveBeenLastCalledWith({ defaultEventDurationMinutes: 40 });
  expect(h.error).toHaveBeenCalledTimes(3);
});
it("keeps guidance Save floating outside the scroll body and retains a rejected draft", async () => {
  h.guidance = {
    id: "11111111-1111-4111-8111-111111111111",
    domain: "mail",
    version: 4,
    categories: [],
    instructions: [],
    objective: "Existing",
    preferences: {},
    sourceContexts: [],
    status: "draft",
    summary: "Existing",
  };
  h.saveGuidance.mockRejectedValue(new Error("Conflict"));
  render(<GuidanceSettingsScreen />);
  const save = screen.getByRole("button", { name: "Save changes" });
  expect(save.closest("[data-scroll]")).toBeNull();
  expect(save).toBeDisabled();
  fireEvent.change(screen.getByLabelText("What matters most"), {
    target: { value: "Updated objective" },
  });
  expect(save).toBeEnabled();
  fireEvent.click(save);
  await act(async () => h.confirm.mock.calls.at(-1)?.[2]());
  expect(h.saveGuidance).toHaveBeenCalledWith(
    expect.objectContaining({ expectedVersion: 4, objective: "Updated objective" }),
  );
  expect(screen.getByLabelText("What matters most")).toHaveValue("Updated objective");
  expect(h.error).toHaveBeenCalledOnce();
  expect(screen.queryByText("Conflict")).not.toBeInTheDocument();
});

it("surfaces a reopened blocked queue before allowing another edit", () => {
  h.blocked = true;
  render(<MailSettingsScreen />);
  expect(screen.getByLabelText("List width")).toBeDisabled();
  expect(screen.getByRole("button", { name: "Reload and review preferences" })).toBeEnabled();
  expect(h.write).not.toHaveBeenCalled();
});

const identifier = (n: number) => `22222222-2222-4222-8222-${String(n).padStart(12, "0")}`;
function mailGuidance() {
  return {
    id: identifier(1),
    domain: "mail",
    version: 5,
    categories: [{ key: "important", label: "Important", description: "Keep", examples: [] }],
    instructions: ["Keep existing"],
    objective: "Protect attention",
    preferences: {
      hiddenPolicy: "preserve",
      inboxStyle: "conservative",
      importantEmailHandling: "inbox_and_attention",
      noiseDisposition: "review_only",
      noiseRetentionDays: null,
    },
    sourceContexts: [],
    status: "active",
    summary: "Existing summary",
  };
}
const edit = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const approve = async () => {
  await act(async () => h.confirm.mock.calls.at(-1)?.[2]());
};
it("autosaves independent workspace choices as partial writes and retains a rejected toggle until reviewed reload", async () => {
  render(<MailSettingsScreen />);
  await act(async () => edit("Row size", "compact"));
  expect(h.write).toHaveBeenLastCalledWith({ mailListDensity: "compact" });
  h.write.mockRejectedValueOnce(new Error("Denied"));
  await act(async () => fireEvent.click(screen.getByLabelText("Include archived")));
  expect(screen.getByLabelText("Include archived")).not.toBeChecked();
  expect(screen.getByLabelText("Row size")).toBeDisabled();
  expect(h.error).toHaveBeenCalledWith(expect.objectContaining({ message: "Denied" }));
  h.reload.mockResolvedValue({
    revision: 3,
    preferences: workspacePreferenceSchemas.mail.parse({ mailListDensity: "expanded" }),
  });
  fireEvent.click(screen.getByRole("button", { name: "Reload and review preferences" }));
  await approve();
  expect(screen.getByLabelText("Row size")).toHaveValue("expanded");
  expect(screen.getByLabelText("Include archived")).toBeChecked();
  expect(h.recover).toHaveBeenCalledWith(expect.objectContaining({ revision: 3 }));
});
it("saves Mail policy with explicit destructive consequences and preserves hidden guidance", async () => {
  h.guidance = mailGuidance();
  h.saveGuidance.mockImplementation(async (input) => ({ ...input, id: identifier(1), version: 6 }));
  render(<GuidanceSettingsScreen />);
  edit("Keep in the inbox", "balanced");
  edit("Important email", "inbox_only");
  edit("Newsletters and ads", "archive_after_days");
  edit("Days to wait", "14");
  edit("What matters most", "New objective");
  edit("Notes, one per line", "One\nTwo");
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  expect(h.confirm).toHaveBeenLastCalledWith(
    "Save for your agent?",
    expect.stringContaining("archive after 14 days"),
    expect.any(Function),
  );
  await approve();
  expect(h.saveGuidance).toHaveBeenCalledWith(
    expect.objectContaining({
      expectedVersion: 5,
      categories: mailGuidance().categories,
      summary: "Existing summary",
      instructions: ["One", "Two"],
      preferences: expect.objectContaining({
        hiddenPolicy: "preserve",
        noiseDisposition: "archive_after_days",
        noiseRetentionDays: 14,
        inboxStyle: "balanced",
        importantEmailHandling: "inbox_only",
      }),
    }),
  );
  expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();
  expect(h.success).toHaveBeenCalledWith("Saved for your agent");
});
it("says what to correct in guidance before asking to save it", () => {
  h.guidance = { ...mailGuidance(), preferences: { noiseDisposition: "archive_after_days" } };
  const view = render(<GuidanceSettingsScreen />);
  const problem = (label: string, value: string) => {
    edit(label, value);
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    return h.error.mock.calls.at(-1)?.[0];
  };
  expect(problem("What matters most", " ")).toBe("Say what matters most before saving.");
  edit("What matters most", "Protect attention");
  expect(problem("Days to wait", "")).toBe("Days to wait must be 1 or more.");
  expect(problem("Days to wait", "900")).toBe("Days to wait must be 365 or less.");
  view.unmount();
  h.domain = "calendar";
  h.guidance = calendarGuidance();
  render(<GuidanceSettingsScreen />);
  expect(problem("Minutes before", "2000")).toBe("Minutes before must be 1440 or less.");
  expect(h.confirm).not.toHaveBeenCalled();
  expect(h.saveGuidance).not.toHaveBeenCalled();
});
it("reloads conflicting guidance explicitly, retains failed reload drafts and guards both clean and dirty Back", async () => {
  h.guidance = mailGuidance();
  render(<GuidanceSettingsScreen />);
  act(() => h.dismiss?.());
  expect(h.back).toHaveBeenCalledOnce();
  edit("What matters most", "Local objective");
  act(() => h.dismiss?.());
  expect(h.back).toHaveBeenCalledOnce();
  expect(h.confirm).toHaveBeenLastCalledWith(
    "Discard changes?",
    expect.any(String),
    expect.any(Function),
    true,
  );
  await approve();
  expect(h.allowDismiss).toHaveBeenCalledOnce();
  expect(h.back).toHaveBeenCalledTimes(2);
  const read = vi
    .fn()
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce({
      ...mailGuidance(),
      version: 9,
      objective: "Remote objective",
      preferences: { ...mailGuidance().preferences, hiddenPolicy: "remote" },
    });
  h.api = { getDomainProfile: read };
  fireEvent.click(screen.getByRole("button", { name: "Reload saved notes" }));
  await approve();
  expect(screen.getByLabelText("What matters most")).toHaveValue("Local objective");
  expect(h.error).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("button", { name: "Reload saved notes" }));
  await approve();
  expect(screen.getByLabelText("What matters most")).toHaveValue("Remote objective");
  expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();
});
function calendarGuidance() {
  return {
    ...mailGuidance(),
    domain: "calendar",
    preferences: {
      hiddenPolicy: "keep",
      defaultCalendarId: identifier(99),
      defaultTimezone: "America/New_York",
      beforeBufferMinutes: 0,
      afterBufferMinutes: 0,
      busyBlockPrivacy: "busy",
      automaticEventCreation: false,
      automaticEventEvidence: [],
    },
    sourceContexts: [
      { sourceId: identifier(2), sourceLabel: "Work", purpose: "Meetings", notes: null },
    ],
  };
}
it("restricts Calendar default selection to writable configured sources and persists reviewed automation evidence", async () => {
  h.domain = "calendar";
  h.guidance = calendarGuidance();
  h.resources["calendar-sources"] = [
    { id: identifier(2), name: "Work", isWritable: true },
    { id: identifier(3), name: "Read-only source", isWritable: false },
    { id: identifier(4), name: "Unconfigured source", isWritable: true },
  ];
  h.saveGuidance.mockImplementation(async (input) => ({ ...input, id: identifier(1), version: 6 }));
  render(<GuidanceSettingsScreen />);
  expect(
    within(screen.getByLabelText("Go to")).queryByRole("option", {
      name: "Read-only source",
    }),
  ).not.toBeInTheDocument();
  expect(
    within(screen.getByLabelText("Go to")).queryByRole("option", {
      name: "Unconfigured source",
    }),
  ).not.toBeInTheDocument();
  edit("Go to", identifier(2));
  fireEvent.click(screen.getByLabelText("Add them for me"));
  fireEvent.click(screen.getByLabelText("Bookings"));
  edit("Minutes before", "10");
  edit("Minutes after", "20");
  edit("Others see", "details");
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  expect(h.confirm).toHaveBeenLastCalledWith(
    "Save for your agent?",
    expect.stringContaining("add events without asking"),
    expect.any(Function),
  );
  await approve();
  expect(h.saveGuidance).toHaveBeenCalledWith(
    expect.objectContaining({
      expectedVersion: 5,
      sourceContexts: calendarGuidance().sourceContexts,
      preferences: expect.objectContaining({
        defaultCalendarId: identifier(2),
        hiddenPolicy: "keep",
        automaticEventEvidence: ["booking"],
        automaticEventCreation: true,
        beforeBufferMinutes: 10,
        afterBufferMinutes: 20,
        busyBlockPrivacy: "details",
      }),
    }),
  );
});
it("rejects a chosen Calendar source that disappears before Save and exposes a retry when source reads fail", async () => {
  h.domain = "calendar";
  h.guidance = calendarGuidance();
  h.resources["calendar-sources"] = [{ id: identifier(2), name: "Work", isWritable: true }];
  const { rerender } = render(<GuidanceSettingsScreen />);
  edit("Go to", identifier(2));
  h.resources["calendar-sources"] = [];
  rerender(<GuidanceSettingsScreen />);
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await approve();
  expect(h.saveGuidance).not.toHaveBeenCalled();
  expect(h.error).toHaveBeenCalledWith("Pick a calendar you can add events to.");
  h.resources["calendar-sources"] = undefined;
  h.errors.add("calendar-sources");
  rerender(<GuidanceSettingsScreen />);
  fireEvent.click(screen.getByRole("button", { name: "Retry loading" }));
  expect(h.refetch).toHaveBeenCalledWith("calendar-sources");
});
it("configures Calendar visibility and local deletion, opening creation without writing", async () => {
  h.domain = "calendar";
  h.resources["calendar-sources"] = [
    { id: identifier(2), name: "Work", isWritable: true, isSelected: true, provider: "local" },
    {
      id: identifier(3),
      name: "Subscribed",
      isWritable: false,
      isSelected: false,
      provider: "google",
      source: { accountLabel: "Fixture account" },
    },
  ];
  const create = vi
    .fn()
    .mockRejectedValueOnce(new Error("Rejected"))
    .mockResolvedValueOnce({ id: identifier(5) });
  const remove = vi.fn().mockResolvedValue(undefined);
  const select = vi.fn().mockResolvedValue({
    id: identifier(2),
    name: "Work",
    isWritable: true,
    isSelected: false,
    provider: "local",
  });
  h.api = { createCalendar: create, deleteCalendar: remove, setCalendarSelected: select };
  const { rerender } = render(<CalendarSettingsScreen />);
  // The page ends above its round +, so the button never covers the last switches.
  expect(screen.getByTestId("add-button-room")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Delete Subscribed" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Add calendar" }));
  expect(h.push).toHaveBeenLastCalledWith("/settings/calendar/new");
  expect(create).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: /^Work,/ }));
  expect(h.push).toHaveBeenLastCalledWith({
    pathname: "/settings/calendar/source",
    params: { id: identifier(2) },
  });
  h.recordId = identifier(2);
  rerender(<CalendarSourceSettingsScreen />);
  await act(async () => fireEvent.click(screen.getByLabelText("Show Work")));
  expect(select).toHaveBeenCalledWith(identifier(2), false);
  rerender(<CalendarSourceSettingsScreen />);
  expect(screen.getByLabelText("Show Work")).not.toBeChecked();
  fireEvent.click(screen.getByRole("button", { name: "Delete Work" }));
  expect(remove).not.toHaveBeenCalled();
  expect(h.confirm).toHaveBeenLastCalledWith(
    "Delete Work?",
    expect.stringContaining("permanently deletes"),
    expect.any(Function),
    true,
  );
  await approve();
  expect(remove).toHaveBeenCalledWith(identifier(2));
  expect(h.resources["calendar-sources"]).toHaveLength(1);
  expect(h.back).toHaveBeenCalledOnce();
});
it("opens actual related native settings and disables a named Mail rule only after confirmation", async () => {
  h.guidance = mailGuidance();
  h.resources["mail-rules"] = [
    {
      id: identifier(6),
      name: "Old rule",
      version: 8,
      enabled: true,
      policy: "approved_rule",
      condition: { field: "sender", operator: "contains", value: "old@example.com" },
      actions: [{ type: "archive", afterDays: 0, mailboxId: null }],
    },
  ];
  const disable = vi.fn().mockResolvedValue({
    id: identifier(6),
    name: "Old rule",
    version: 9,
    enabled: false,
    policy: "approved_rule",
    condition: { field: "sender", operator: "contains", value: "old@example.com" },
    actions: [{ type: "archive", afterDays: 0, mailboxId: null }],
  });
  h.api = { updateMailRule: disable };
  const { rerender } = render(<MailSettingsScreen />);
  fireEvent.click(screen.getByRole("button", { name: "What it should know" }));
  expect(h.push).toHaveBeenCalledWith({
    pathname: "/settings/guidance",
    params: { domain: "mail" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Notifications" }));
  expect(h.push).toHaveBeenCalledWith("/settings/notifications");
  fireEvent.click(screen.getByRole("button", { name: "Connections" }));
  expect(h.push).toHaveBeenCalledWith("/settings/connections");
  fireEvent.click(screen.getByRole("button", { name: /^Old rule,/ }));
  expect(h.push).toHaveBeenLastCalledWith({
    pathname: "/settings/mail/rule",
    params: { id: identifier(6) },
  });
  h.recordId = identifier(6);
  rerender(<MailRuleSettingsScreen />);
  fireEvent.click(screen.getByRole("button", { name: "Disable Old rule" }));
  expect(disable).not.toHaveBeenCalled();
  await approve();
  expect(disable).toHaveBeenCalledWith(identifier(6), { enabled: false, expectedVersion: 8 });
  rerender(<MailRuleSettingsScreen />);
  expect(screen.queryByRole("button", { name: "Disable Old rule" })).not.toBeInTheDocument();
  expect(screen.getByText("Status: Disabled")).toBeVisible();
});
it("preserves honest unavailable reads and exposes retry/setup paths across workspace entry points", () => {
  h.resources["workspace-mail"] = undefined;
  h.errors.add("workspace-mail");
  const { rerender } = render(<MailSettingsScreen />);
  fireEvent.click(screen.getByRole("button", { name: "Retry loading" }));
  expect(h.refetch).toHaveBeenCalledWith("workspace-mail");
  fireEvent.click(screen.getByRole("button", { name: "Set up an agent" }));
  expect(h.push).toHaveBeenCalledWith("/settings/agents");
  h.domain = "tasks";
  h.guidance = mailGuidance();
  rerender(<TaskSettingsScreen />);
  expect(screen.getByRole("region", { name: "Task preferences editor" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Task preferences" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "What it should know" }));
  expect(h.push).toHaveBeenCalledWith({
    pathname: "/settings/guidance",
    params: { domain: "tasks" },
  });
  h.domain = "finances";
  rerender(<FinanceSettingsScreen />);
  expect(screen.getByRole("button", { name: "Notifications" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Connections" })).not.toBeInTheDocument();
});

it.each([
  ["Mail settings guidance", MailSettingsScreen, "guidance-mail", "mail"],
  ["Task settings guidance", TaskSettingsScreen, "guidance-tasks", "tasks"],
  ["Guidance editor", GuidanceSettingsScreen, "guidance-mail", "mail"],
  ["Mail rule list", MailSettingsScreen, "mail-rules", "mail"],
  ["Mail rule detail", MailRuleSettingsScreen, "mail-rules", "mail"],
  ["Calendar list", CalendarSettingsScreen, "calendar-sources", "calendar"],
  ["Calendar detail", CalendarSourceSettingsScreen, "calendar-sources", "calendar"],
] as const)(
  "%s preserves unavailable read and wires explicit retry to its owning resource",
  (_name, Page, key, domain) => {
    h.domain = domain;
    h.recordId = identifier(2);
    h.errors.add(key);
    if (!key.startsWith("guidance-")) h.resources[key] = undefined;
    render(<Page />);
    fireEvent.click(screen.getByRole("button", { name: "Retry loading" }));
    expect(h.refetch).toHaveBeenCalledExactlyOnceWith(key);
    expect(h.write).not.toHaveBeenCalled();
    expect(h.saveGuidance).not.toHaveBeenCalled();
  },
);
it("Task workspace with no guidance offers the actual agent setup route without inventing a profile", () => {
  render(<TaskSettingsScreen />);
  fireEvent.click(screen.getByRole("button", { name: "Set up an agent" }));
  expect(h.push).toHaveBeenCalledWith("/settings/agents");
  expect(h.saveGuidance).not.toHaveBeenCalled();
});

it("lets an older Calendar draft with absent preferences choose reviewed defaults and toggle evidence without granting authority", () => {
  h.domain = "calendar";
  h.guidance = { ...calendarGuidance(), status: "draft", preferences: {} };
  h.resources["calendar-sources"] = [
    {
      id: identifier(2),
      name: "Work",
      isWritable: true,
      source: { accountLabel: "Fixture provider" },
    },
  ];
  render(<GuidanceSettingsScreen />);
  expect(screen.getByLabelText("Minutes before")).toHaveValue("0");
  expect(screen.getByLabelText("Minutes after")).toHaveValue("0");
  expect(screen.getByLabelText("Others see")).toHaveValue("busy");
  expect(
    within(screen.getByLabelText("Go to")).getByRole("option", {
      name: "Work · Fixture provider",
    }),
  ).toBeTruthy();
  // Which emails count is asked only once events are added without asking.
  expect(screen.queryByLabelText("Bookings")).not.toBeInTheDocument();
  fireEvent.click(screen.getByLabelText("Add them for me"));
  fireEvent.click(screen.getByLabelText("Bookings"));
  expect(screen.getByLabelText("Bookings")).toBeChecked();
  fireEvent.click(screen.getByLabelText("Bookings"));
  expect(screen.getByLabelText("Bookings")).not.toBeChecked();
  expect(h.saveGuidance).not.toHaveBeenCalled();
});

it("redirects the obsolete workspace settings entry to the current native Settings root", () => {
  render(<LegacyWorkspaceRoute />);
  expect(screen.getByRole("link", { name: "Continue to Settings" })).toHaveAttribute(
    "href",
    "/settings",
  );
});
