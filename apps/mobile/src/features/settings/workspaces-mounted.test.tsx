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
  View: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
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
it("groups shared presentation choices and disables snap sensitivity when following snap is off", async () => {
  const { rerender } = render(<MailSettingsScreen />);
  const search = within(screen.getByRole("region", { name: "Search" }));
  const layout = within(screen.getByRole("region", { name: "Mail layout on web and desktop" }));
  expect(search.getByLabelText("Include archived in search")).toBeVisible();
  expect(search.queryByLabelText("List density")).not.toBeInTheDocument();
  expect(layout.getByLabelText("List density")).toBeVisible();
  expect(layout.getByText(/iPhone keeps its native Mail layout/)).toBeVisible();
  h.domain = "calendar";
  rerender(<CalendarSettingsScreen />);
  const following = within(
    screen.getByRole("region", { name: "Following today on web and desktop" }),
  );
  expect(following.getByLabelText("Snap sensitivity")).toBeEnabled();
  await act(async () => fireEvent.click(following.getByLabelText("Snap to today")));
  expect(following.getByLabelText("Snap sensitivity")).toBeDisabled();
  expect(h.write).toHaveBeenLastCalledWith({ snapToFollow: false });
});
it("presents the Spending defaults as applying on iPhone too", () => {
  h.domain = "finances";
  render(<FinanceSettingsScreen />);
  const defaults = within(screen.getByRole("region", { name: "Spending defaults" }));
  expect(defaults.getByText("These apply to Spending on iPhone, web and desktop.")).toBeVisible();
  expect(
    screen.queryByRole("region", { name: "Spending defaults on web and desktop" }),
  ).not.toBeInTheDocument();
  // The layout group says which of its choices the iPhone follows.
  const layout = within(screen.getByRole("region", { name: "Finance layout" }));
  expect(
    layout.getByText(
      "Spending view applies on iPhone, where bubbles opens as the list. Grouping and transaction layout apply on web and desktop.",
    ),
  ).toBeVisible();
  expect(
    screen.queryByRole("region", { name: "Finance layout on web and desktop" }),
  ).not.toBeInTheDocument();
});
it("offers no week for Spending on iPhone, where a saved week shows the month", () => {
  h.domain = "finances";
  render(<FinanceSettingsScreen />);
  const period = screen.getByLabelText("Spending period");
  expect(period).toHaveValue("month");
  expect(within(period).queryByRole("option", { name: /week/i })).toBeNull();
});
it("autosaves budget rollover choices and the weekly check-in day", async () => {
  h.domain = "finances";
  render(<FinanceSettingsScreen />);
  const rollover = within(screen.getByRole("region", { name: "Budget rollover" }));
  expect(rollover.getByText(/never borrows from next month/)).toBeVisible();
  expect(rollover.getByLabelText("Flexible spending left over")).toHaveValue("reset");
  expect(rollover.getByLabelText("Goal money left over")).toHaveValue("carry_over");
  expect(rollover.getByLabelText("Set-asides left over")).toHaveValue("carry_over");
  expect(rollover.getByLabelText("Everything else left over")).toHaveValue("savings");
  expect(rollover.getByLabelText("When a month runs over")).toHaveValue("lowest_priority_first");
  await act(async () =>
    fireEvent.change(rollover.getByLabelText("Flexible spending left over"), {
      target: { value: "carry_over" },
    }),
  );
  expect(h.write).toHaveBeenLastCalledWith({ financeRolloverFlexible: "carry_over" });
  const checkIn = within(screen.getByRole("region", { name: "Weekly check-in" }));
  expect(checkIn.getByText("Your weekly budget pace starts on this day.")).toBeVisible();
  await act(async () =>
    fireEvent.change(checkIn.getByLabelText("Weekly check-in"), { target: { value: "monday" } }),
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
  const leftover = screen.getByLabelText("Everything else left over");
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
  expect(screen.getByLabelText("Everything else left over")).toHaveValue(gone);
  expect(screen.getByText("A goal that’s gone · savings for now")).toBeInTheDocument();
  await act(async () =>
    fireEvent.change(screen.getByLabelText("Everything else left over"), {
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
    fireEvent.change(screen.getByLabelText("When a month runs over"), {
      target: { value: "protect_goals" },
    }),
  );
  expect(h.error).toHaveBeenCalledOnce();
  expect(screen.queryByText(/active goals for leftover/)).not.toBeInTheDocument();
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Reload and review preferences" })).toBeVisible();
});
it("says the week start applies on iPhone while the rest of the calendar layout does not", () => {
  h.domain = "calendar";
  render(<CalendarSettingsScreen />);
  const layout = within(screen.getByRole("region", { name: "Calendar layout" }));
  expect(
    layout.getByText(
      "Calendar view and weekends apply to the web and desktop calendar, not the iPhone agenda. Week start applies on iPhone too: it sets the Calendar week and where This week begins in Spending.",
    ),
  ).toBeVisible();
  expect(layout.getByLabelText("Week starts on")).toBeVisible();
  expect(
    screen.queryByRole("region", { name: "Calendar layout on web and desktop" }),
  ).not.toBeInTheDocument();
});
it("resets rejected numeric text only after reviewed reload and does not replay it on blur", async () => {
  h.reload.mockResolvedValue({
    workspace: "mail",
    revision: 2,
    preferences: {
      includeArchivedInSearch: true,
      mailConversationLayout: "split",
      mailListDensity: "comfortable",
      mailListWidth: 34,
    },
  });
  h.write.mockRejectedValueOnce(new Error("Denied"));
  render(<MailSettingsScreen />);
  fireEvent.change(screen.getByLabelText("List width (%)"), { target: { value: "50" } });
  await act(async () => fireEvent.blur(screen.getByLabelText("List width (%)")));
  expect(screen.getByLabelText("List width (%)")).toHaveValue("50");
  expect(h.error).toHaveBeenCalledOnce();
  expect(h.write).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("button", { name: "Reload and review preferences" }));
  await act(async () => h.confirm.mock.calls.at(-1)?.[2]());
  expect(screen.getByLabelText("List width (%)")).toHaveValue("34");
  expect(screen.getByLabelText("List width (%)")).toBeEnabled();
  await act(async () => fireEvent.blur(screen.getByLabelText("List width (%)")));
  expect(h.error).toHaveBeenCalledOnce();
  expect(h.write).toHaveBeenCalledOnce();
});
it("says which numbers fit and leaves the page usable after a mistyped one", async () => {
  render(<MailSettingsScreen />);
  const width = screen.getByLabelText("List width (%)");
  const type = async (value: string) => {
    fireEvent.change(width, { target: { value } });
    await act(async () => fireEvent.blur(width));
  };
  await type("150");
  expect(h.error).toHaveBeenLastCalledWith("List width (%) must be 95 or less.");
  await type("");
  expect(h.error).toHaveBeenLastCalledWith("List width (%) must be 5 or more.");
  await type("4o");
  expect(h.error).toHaveBeenLastCalledWith("Enter a whole number for List width (%).");
  expect(h.write).not.toHaveBeenCalled();
  expect(width).toBeEnabled();
  expect(screen.getByLabelText("List density")).toBeEnabled();
  expect(
    screen.queryByRole("button", { name: "Reload and review preferences" }),
  ).not.toBeInTheDocument();
  await type("40");
  expect(h.write).toHaveBeenLastCalledWith({ mailListWidth: 40 });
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
  fireEvent.change(screen.getByLabelText("Objective"), { target: { value: "Updated objective" } });
  expect(save).toBeEnabled();
  fireEvent.click(save);
  await act(async () => h.confirm.mock.calls.at(-1)?.[2]());
  expect(h.saveGuidance).toHaveBeenCalledWith(
    expect.objectContaining({ expectedVersion: 4, objective: "Updated objective" }),
  );
  expect(screen.getByLabelText("Objective")).toHaveValue("Updated objective");
  expect(h.error).toHaveBeenCalledOnce();
  expect(screen.queryByText("Conflict")).not.toBeInTheDocument();
});

it("surfaces a reopened blocked queue before allowing another edit", () => {
  h.blocked = true;
  render(<MailSettingsScreen />);
  expect(screen.getByLabelText("List width (%)")).toBeDisabled();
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
  await act(async () => edit("List density", "compact"));
  expect(h.write).toHaveBeenLastCalledWith({ mailListDensity: "compact" });
  h.write.mockRejectedValueOnce(new Error("Denied"));
  await act(async () => fireEvent.click(screen.getByLabelText("Include archived in search")));
  expect(screen.getByLabelText("Include archived in search")).not.toBeChecked();
  expect(screen.getByLabelText("List density")).toBeDisabled();
  expect(h.error).toHaveBeenCalledWith(expect.objectContaining({ message: "Denied" }));
  h.reload.mockResolvedValue({
    revision: 3,
    preferences: workspacePreferenceSchemas.mail.parse({ mailListDensity: "expanded" }),
  });
  fireEvent.click(screen.getByRole("button", { name: "Reload and review preferences" }));
  await approve();
  expect(screen.getByLabelText("List density")).toHaveValue("expanded");
  expect(screen.getByLabelText("Include archived in search")).toBeChecked();
  expect(h.recover).toHaveBeenCalledWith(expect.objectContaining({ revision: 3 }));
});
it("saves Mail policy with explicit destructive consequences and preserves hidden guidance", async () => {
  h.guidance = mailGuidance();
  h.saveGuidance.mockImplementation(async (input) => ({ ...input, id: identifier(1), version: 6 }));
  render(<GuidanceSettingsScreen />);
  edit("Inbox style", "balanced");
  edit("Important email", "inbox_only");
  edit("Noise handling", "archive_after_days");
  edit("Noise retention (days)", "14");
  edit("Objective", "New objective");
  edit("Instructions (one per line)", "One\nTwo");
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  expect(h.confirm).toHaveBeenLastCalledWith(
    "Save workspace guidance?",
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
  expect(h.success).toHaveBeenCalledWith("Guidance saved");
});
it("says what to correct in guidance before asking to save it", () => {
  h.guidance = { ...mailGuidance(), preferences: { noiseDisposition: "archive_after_days" } };
  const view = render(<GuidanceSettingsScreen />);
  const problem = (label: string, value: string) => {
    edit(label, value);
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    return h.error.mock.calls.at(-1)?.[0];
  };
  expect(problem("Objective", " ")).toBe("Add an objective before saving.");
  edit("Objective", "Protect attention");
  expect(problem("Noise retention (days)", "")).toBe("Noise retention (days) must be 1 or more.");
  expect(problem("Noise retention (days)", "900")).toBe(
    "Noise retention (days) must be 365 or less.",
  );
  view.unmount();
  h.domain = "calendar";
  h.guidance = calendarGuidance();
  render(<GuidanceSettingsScreen />);
  expect(problem("Before-event buffer (minutes)", "2000")).toBe(
    "Before-event buffer (minutes) must be 1440 or less.",
  );
  expect(h.confirm).not.toHaveBeenCalled();
  expect(h.saveGuidance).not.toHaveBeenCalled();
});
it("reloads conflicting guidance explicitly, retains failed reload drafts and guards both clean and dirty Back", async () => {
  h.guidance = mailGuidance();
  render(<GuidanceSettingsScreen />);
  act(() => h.dismiss?.());
  expect(h.back).toHaveBeenCalledOnce();
  edit("Objective", "Local objective");
  act(() => h.dismiss?.());
  expect(h.back).toHaveBeenCalledOnce();
  expect(h.confirm).toHaveBeenLastCalledWith(
    "Discard guidance changes?",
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
  fireEvent.click(screen.getByRole("button", { name: "Reload guidance" }));
  await approve();
  expect(screen.getByLabelText("Objective")).toHaveValue("Local objective");
  expect(h.error).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("button", { name: "Reload guidance" }));
  await approve();
  expect(screen.getByLabelText("Objective")).toHaveValue("Remote objective");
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
    within(screen.getByLabelText("Default calendar")).queryByRole("option", {
      name: "Read-only source",
    }),
  ).not.toBeInTheDocument();
  expect(
    within(screen.getByLabelText("Default calendar")).queryByRole("option", {
      name: "Unconfigured source",
    }),
  ).not.toBeInTheDocument();
  edit("Default calendar", identifier(2));
  fireEvent.click(screen.getByLabelText("Create events automatically"));
  fireEvent.click(screen.getByLabelText("Allow evidence: Booking"));
  edit("Before-event buffer (minutes)", "10");
  edit("After-event buffer (minutes)", "20");
  edit("Busy-block privacy", "details");
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  expect(h.confirm).toHaveBeenLastCalledWith(
    "Save workspace guidance?",
    expect.stringContaining("Automatic event creation will be enabled"),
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
  edit("Default calendar", identifier(2));
  h.resources["calendar-sources"] = [];
  rerender(<GuidanceSettingsScreen />);
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await approve();
  expect(h.saveGuidance).not.toHaveBeenCalled();
  expect(h.error).toHaveBeenCalledWith(
    "Choose a writable calendar from the configured guidance sources.",
  );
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
  fireEvent.click(screen.getByRole("button", { name: "Workspace guidance" }));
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
  fireEvent.click(screen.getByRole("button", { name: "Open agent setup" }));
  expect(h.push).toHaveBeenCalledWith("/settings/agents");
  h.domain = "tasks";
  h.guidance = mailGuidance();
  rerender(<TaskSettingsScreen />);
  expect(screen.getByRole("region", { name: "Task preferences editor" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Task preferences" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Workspace guidance" }));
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
  fireEvent.click(screen.getByRole("button", { name: "Set up workspace guidance" }));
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
  expect(screen.getByLabelText("Before-event buffer (minutes)")).toHaveValue("0");
  expect(screen.getByLabelText("After-event buffer (minutes)")).toHaveValue("0");
  expect(screen.getByLabelText("Busy-block privacy")).toHaveValue("busy");
  expect(
    within(screen.getByLabelText("Default calendar")).getByRole("option", {
      name: "Work · Fixture provider",
    }),
  ).toBeTruthy();
  fireEvent.click(screen.getByLabelText("Allow evidence: Booking"));
  expect(screen.getByLabelText("Allow evidence: Booking")).toBeChecked();
  fireEvent.click(screen.getByLabelText("Allow evidence: Booking"));
  expect(screen.getByLabelText("Allow evidence: Booking")).not.toBeChecked();
  expect(h.saveGuidance).not.toHaveBeenCalled();
});

it("redirects the obsolete workspace settings entry to the current native Settings root", () => {
  render(<LegacyWorkspaceRoute />);
  expect(screen.getByRole("link", { name: "Continue to Settings" })).toHaveAttribute(
    "href",
    "/settings",
  );
});
