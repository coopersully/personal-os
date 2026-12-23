import { ConnectedAccount } from "@/components/connected-account";
import {
  choiceFilter,
  FilterBubble,
  FilterBubbles,
  useDesktopFilters,
} from "@/components/data-view-controls";
import { SidebarCards } from "@/components/sidebar-cards";
import { SidebarCollapseHandle } from "@/components/sidebar-collapse-handle";
import { ChatInfoSlot } from "@/features/agent-chat/chat-info";
import { DemoDecisions } from "@/features/reviews/demo-decisions";
import { settingsPath } from "@/features/settings/settings-routes";
import {
  DemoChatReviews,
  DemoConversation,
  isLocalChatDemo,
} from "@/features/texting/demo-conversation";
import { desktopPageTitle } from "@/navigation/desktop-title";
import { ExpoWorkspaceContext, useExpoWorkspace } from "./components/expo-workspace.js";
import { ActiveCardsSettings } from "./features/active-cards/settings.js";
import {
  DayTimeline,
  formatTimelineClock,
  localDateTimeAt,
  minimumWeekDayWidth,
  positionTimelineEvents,
  TimelineAxis,
  type TimelineEventLayout,
  type TimelinePositionable,
  type TodayTimelineDensity,
  timelineLaneStyle,
} from "./features/calendar/day-timeline.js";
import { calendarEventColorStyle } from "./features/calendar/event-color.js";
import { useCalendarOccurrenceUpdate } from "./features/calendar/occurrence-update.js";
import { hasGlass, onWindowCommand, showGlassMenu } from "./features/desktop/glass.js";
import { managedMailKey } from "./features/mail/managed-navigation";
import { LoginDestination } from "./features/public-site/login-destination";
import { ReminderDialog } from "./features/reminders/reminder-dialog.js";
import { ChatReviews } from "./features/reviews/chat-reviews";
import { GoalProgressEditor } from "./features/settings/goal-progress-editor.js";
import { RecordDateEditor } from "./features/settings/record-date-editor";
import { settingsParents, settingsRoute } from "./features/settings/settings-routes";
import { TaskStack } from "./features/tasks/task-stack";
import { TextConversation } from "./features/texting/conversation.js";
import { MacDashboard, TodayCardHeader } from "./features/today/mac-dashboard";

export {
  positionTimelineEvents,
  todayTimelineDensity,
  todayTimelineItemRange,
  todayTimelineStartMinute,
} from "./features/calendar/day-timeline.js";

import {
  ApiClientError,
  type CalendarAccount,
  type Session,
  type XBookmarkAccount,
} from "@personal-os/api-client";
import {
  calendarDraftDisposition,
  calendarEventRevision,
  calendarOccurrenceReturn,
  calendarOccurrenceTarget,
} from "@personal-os/client-features/calendar";
import {
  calendarDestinationHref,
  parseCalendarDestination,
  type WorkspaceAccess,
  workspaceAccess,
} from "@personal-os/client-features/navigation";
import type {
  Calendar,
  CalendarEvent,
  DailyBrief,
  Goal,
  HomeLocation,
  Invitation,
  LocalDate,
  PinterestPin,
  PinterestWallpaperSettings,
  Reminder,
  Task,
  User,
  WeatherCoordinates,
  WeatherLocationOption,
  WeatherSnapshot,
} from "@personal-os/domain";
import {
  addLocalDays,
  getDefaultWorkspacePreferences,
  localDateAt,
  localDateRange,
  localDateTimeToUtc,
  localDateToIso,
  parseLocalDate,
  sameLocalDate,
  waitlistPhoneSchema,
} from "@personal-os/domain";
import { type UseQueryResult, useQuery, useQueryClient } from "@tanstack/react-query";
import { isTauri } from "@tauri-apps/api/core";
import {
  type ComponentProps,
  type CSSProperties,
  createContext,
  type FormEvent,
  lazy,
  type DragEvent as ReactDragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  Suspense,
  useCallback,
  useContext,
  useDeferredValue,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import {
  Link,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useSearchParams,
} from "react-router-dom";
import { toast } from "sonner";
import {
  AccountSelectionPopoverContent,
  AccountSelectionTrigger,
  reconnectAccountsLabel,
} from "@/components/account-selection-trigger";
import { ActionButton } from "@/components/action-button";
import {
  EmailField,
  InviteCodeField,
  isValidEmailAddress,
  isValidPassword,
  PasswordFields,
  TextField,
} from "@/components/auth-fields";
import { BrandMark, brandTitle, hasBrandMark, PersonalOsBrandMark } from "@/components/brand-marks";
import { BrandPattern } from "@/components/brand-pattern";
import { ConnectionCard } from "@/components/connection-card";
import { DataViewEmpty, DataViewLoading, DataViewRecovery } from "@/components/data-view-state";
import { DateInput } from "@/components/date-input";
import { ErrorPage } from "@/components/error-page";
import {
  EventCard,
  EventCardBody,
  EventCardContent,
  EventCardDescription,
  EventCardPrimaryAction,
  EventCardTitle,
  EventCardTitleMeta,
} from "@/components/event-card";
import {
  ActivityIcon,
  AlertTriangleIcon,
  ArrowRightIcon,
  BankIcon,
  BubblesIcon,
  CalendarIcon,
  CalendarPlusIcon,
  CheckIcon,
  CheckSquareIcon,
  ChevronDownIcon,
  CircleCheckIcon,
  ClockIcon,
  CloudIcon,
  CompassIcon,
  CopyIcon,
  CopyPlusIcon,
  EditIcon,
  ExternalLinkIcon,
  EyeIcon,
  EyeOffIcon,
  FileTextIcon,
  GridIcon,
  HouseIcon,
  type Icon,
  ImageIcon,
  LayersIcon,
  ListChecksIcon,
  LockIcon,
  LogOutIcon,
  MailIcon,
  MapPinIcon,
  MonitorIcon,
  MoonIcon,
  NotificationIcon,
  PanelLeftIcon,
  PauseIcon,
  PlayIcon,
  PlugIcon,
  PlusIcon,
  PulseIcon,
  RefreshIcon,
  ReplyIcon,
  ScissorsIcon,
  SettingsIcon,
  ShieldCheckIcon,
  SparklesIcon,
  SunIcon,
  TargetIcon,
  TrashIcon,
  UserCircleIcon,
  UserIcon,
  UsersIcon,
  WifiOffIcon,
  XIcon,
} from "@/components/icons";
import { LogoMark } from "@/components/logo-mark";
import { LoadingIndicator } from "@/components/material-state";
import { NavigationHighlight } from "@/components/navigation-highlight";
import { OccasionCard } from "@/components/occasion-card";
import { OfflineState } from "@/components/offline-state";
import {
  ResponsiveDialog as Dialog,
  ResponsiveDialogContent as DialogContent,
  ResponsiveDialogDescription as DialogDescription,
  ResponsiveDialogFooter as DialogFooter,
  ResponsiveDialogHeader as DialogHeader,
  ResponsiveDialogTitle as DialogTitle,
  ResponsiveDialogTrigger as DialogTrigger,
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/responsive-dialog";
import { SegmentedControl, SegmentedControlItem } from "@/components/segmented-control";
import {
  Field as ShadcnField,
  FieldContent as ShadcnFieldContent,
  FieldDescription as ShadcnFieldDescription,
  FieldGroup as ShadcnFieldGroup,
  FieldLabel as ShadcnFieldLabel,
  FieldLegend as ShadcnFieldLegend,
  FieldSet as ShadcnFieldSet,
} from "@/components/settings-field";
import { SidebarItemMeta } from "@/components/sidebar-item-meta";
import { TodayWorkspaceIcon, todayWeatherIcon } from "@/components/today-workspace-icon";
import {
  Alert as ShadcnAlert,
  AlertAction as ShadcnAlertAction,
  AlertDescription as ShadcnAlertDescription,
  AlertTitle as ShadcnAlertTitle,
} from "@/components/ui/alert";
import { Badge as ShadcnBadge } from "@/components/ui/badge";
import { Button as ShadcnButton } from "@/components/ui/button";
import { Card as ShadcnCard, CardContent as ShadcnCardContent } from "@/components/ui/card";
import {
  Collapsible as ShadcnCollapsible,
  CollapsibleContent as ShadcnCollapsibleContent,
  CollapsibleTrigger as ShadcnCollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/components/ui/combobox";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input as ShadcnInput } from "@/components/ui/input";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";
import {
  Item as ShadcnItem,
  ItemActions as ShadcnItemActions,
  ItemContent as ShadcnItemContent,
  ItemDescription as ShadcnItemDescription,
  ItemGroup as ShadcnItemGroup,
  ItemMedia as ShadcnItemMedia,
  ItemTitle as ShadcnItemTitle,
} from "@/components/ui/item";
import { Label as ShadcnLabel } from "@/components/ui/label";
import {
  NativeSelectOption,
  NativeSelect as ShadcnNativeSelect,
} from "@/components/ui/native-select";
import {
  Pagination as ShadcnPagination,
  PaginationContent as ShadcnPaginationContent,
  PaginationItem as ShadcnPaginationItem,
  PaginationLink as ShadcnPaginationLink,
  PaginationNext as ShadcnPaginationNext,
  PaginationPrevious as ShadcnPaginationPrevious,
} from "@/components/ui/pagination";
import {
  Popover as ShadcnPopover,
  PopoverContent as ShadcnPopoverContent,
  PopoverDescription as ShadcnPopoverDescription,
  PopoverHeader as ShadcnPopoverHeader,
  PopoverTitle as ShadcnPopoverTitle,
  PopoverTrigger as ShadcnPopoverTrigger,
} from "@/components/ui/popover";
import { ScrollArea as ShadcnScrollArea } from "@/components/ui/scroll-area";
import {
  Sidebar as ShadcnSidebar,
  SidebarContent as ShadcnSidebarContent,
  SidebarGroup as ShadcnSidebarGroup,
  SidebarGroupContent as ShadcnSidebarGroupContent,
  SidebarGroupLabel as ShadcnSidebarGroupLabel,
  SidebarMenu as ShadcnSidebarMenu,
  SidebarMenuButton as ShadcnSidebarMenuButton,
  SidebarMenuItem as ShadcnSidebarMenuItem,
  SidebarProvider as ShadcnSidebarProvider,
} from "@/components/ui/sidebar";
import { Skeleton } from "@/components/ui/skeleton";
import { Slider as ShadcnSlider } from "@/components/ui/slider";
import { Toaster } from "@/components/ui/sonner";
import { Switch as ShadcnSwitch } from "@/components/ui/switch";
import { Textarea as ShadcnTextarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { WorkspaceLayout } from "@/components/workspace-layout";
import { AgentChatPane } from "@/features/agent-chat/agent-chat-pane";
import { ConnectionAuthorizationOutcome } from "@/features/connections/authorization-outcome";
import { embeddedFinanceChatPath } from "@/features/finances/automation-recovery";
import { TaskCreationProgress } from "@/features/tasks/creation-progress";
import { api, isUnauthorized } from "./api.js";
import { minuteToTimelinePixels, scrollTimelineToMinute } from "./calendar-timeline.js";
import { AccountRecoveryDialog } from "./components/account-recovery-dialog.js";
import { AppRecovery } from "./components/app-recovery";
import { InlineError, PageLoading, QueryFeedback } from "./components/async-state.js";
import { AuthFooter } from "./components/auth-footer.js";
import { useConfirmAction } from "./components/confirm-action.js";
import { FeedbackForm } from "./components/feedback-form.js";
import { lazyPage } from "./components/lazy-page.js";
import { MobileWorkspaceDock } from "./components/mobile-workspace-dock.js";
import { MutationFeedback } from "./components/mutation-feedback.js";
import { SettingsRecord, SettingsRecordAction } from "./components/settings-record.js";
import { WorkspaceAppBar } from "./components/workspace-app-bar.js";
import {
  WorkspaceHeaderControls,
  WorkspaceHeaderControlsSlot,
  WorkspaceTitleSentence,
} from "./components/workspace-header-controls.js";
import { WorkspaceIcon, workspaceIdForPath } from "./components/workspace-identity.js";
import {
  useNavigationSection,
  WorkspaceNavigationPage,
} from "./components/workspace-navigation-page";
import {
  WorkspaceSecondaryAppBar,
  WorkspaceSecondaryAppBarContent,
} from "./components/workspace-secondary-app-bar.js";
import type { WorkspaceSkeletonKind } from "./components/workspace-skeleton.js";
import { ActivityPage, ActivityTopbarControls } from "./features/activity/page.js";
import { CalendarFloatingNav } from "./features/calendar/floating-nav.js";
import {
  type CalendarView,
  calendarPeriodDays,
  calendarQueryKeys,
  calendarViewFromSearch,
} from "./features/calendar/page.js";
import { useDefaultCalendarId } from "./features/calendar/preferences";
import { useFollowScroll } from "./features/calendar/use-follow-scroll";
import {
  CalendarAppBarControls,
  CalendarAppBarIdentity,
} from "./features/calendar/workspace-header.js";
import {
  ConnectionCapabilityHealth,
  ConnectionHealthBadge,
  ConnectionHealthDescription,
  connectionHealth,
  visibleConnectorRefreshInterval,
} from "./features/connections/health.js";
import { useDesktopActions } from "./features/desktop/events.js";
import { resetDesktopSession } from "./features/desktop/session.js";
import { FinanceRecoveryReturn } from "./features/finances/finance-recovery-return.js";
import {
  FinanceSidebarNavigation,
  financeSectionFromPath,
} from "./features/finances/navigation.js";
import {
  MailPage as MailFeaturePage,
  MailSidebar as MailFeatureSidebar,
  mailListScopeFromSearch,
} from "./features/mail/mail.js";
import { MailAppBarControls, MailAppBarTitle } from "./features/mail/workspace-header.js";
import { isAuthenticationPath } from "./features/public-site/auth-navigation.js";
import { ProductLanding } from "./features/public-site/landing.js";
import { RemindersCreateButton } from "./features/reminders/page.js";
import { ReviewFlowHost } from "./features/reviews/flow.js";
import { ReviewNavigation, ReviewsInChat } from "./features/reviews/navigation.js";
import { AccountIdentity, AccountOverview } from "./features/settings/account-overview.js";
import {
  AgentSettings,
  ConnectedAgentsSettings,
  useWorkspaceSettingsActions,
  WorkspaceAccessSettings,
  WorkspaceSettings,
  type WorkspaceSettingsActions,
} from "./features/settings/agent-access.js";
import { ImapConnectDialog } from "./features/settings/imap-connect-dialog.js";
import { memorySettingsSection } from "./features/settings/manifest.js";
import { ProfileChoice } from "./features/settings/profile-choice.js";
import { ProfileInlineField } from "./features/settings/profile-inline-field.js";
import { ProfileRow, ProfileSection } from "./features/settings/profile-rows.js";
import { RecordSummaryTrial } from "./features/settings/record-summary-trial.js";
import { RelatedSettings } from "./features/settings/related-settings.js";
import { SettingsPageLayout, SettingsSection } from "./features/settings/settings-layout.js";
import { SettingsSearch, settingsDescriptions } from "./features/settings/settings-search.js";
import { SetupSettings } from "./features/settings/setup-settings.js";
import { useSettingsSidebarCounts } from "./features/settings/sidebar-counts.js";
import { WorkspaceGuidance } from "./features/settings/workspace-guidance";
import { TasksCreateButton, TasksSidebar } from "./features/tasks/page.js";
import { TaskDialog } from "./features/tasks/task-dialog.js";
import { TodayCommitmentRow } from "./features/tasks/today-row";
import { TasksAppBarControls } from "./features/tasks/workspace-header.js";
import { textingSettingsNavigationItem } from "./features/texting/manifest.js";
import { CommitmentControls } from "./features/today/commitment-controls";
import {
  allCommitmentPages,
  type CommitmentPeriod,
  commitmentDate,
  commitmentRange,
  scopedCommitments,
} from "./features/today/commitment-scope";
import { DueRitualCard } from "./features/tracking/due-ritual-card.js";
import type { SearchAction } from "./features/workspace-search/catalog.js";
import { GlobalSearch } from "./features/workspace-search/global-search.js";
import { WorkspaceFinder } from "./features/workspace-search/search.js";
import { useWorkspacePreferences } from "./features/workspace-settings/preferences.js";
import { WorkspacePreferencesSection } from "./features/workspace-settings/section";
import { useFadingScrollbars } from "./hooks/use-fading-scrollbars";
import { useMediaQuery } from "./hooks/use-media-query.js";
import {
  formatCalendarDate,
  formatMaterialDateTime,
  formatOrdinalDate,
} from "./lib/date-format.js";
import { invalidateMaterial } from "./lib/material-queries.js";
import { SettingsFeedbackContext } from "./lib/settings-feedback.js";
import { formatRelativeTime } from "./lib/time-format.js";
import { useFeedbackMutation } from "./lib/use-feedback-mutation.js";
import { useWorkspaceAccess, WorkspaceAccessProvider } from "./navigation/access.js";
import { returnDestination, signInRedirect, webNavigation } from "./navigation/destinations.js";
import {
  navigationOwnerForLocation,
  rendersApplicationShell,
  type WorkspaceDefinition,
  workspaceDefinitions,
  workspaceForLocation,
} from "./navigation/manifest.js";
import { activeWorkspaceSection, workspaceSectionPages } from "./navigation/workspace-sections";
import { timeToMinute } from "./time.js";

type Editor =
  | { kind: "calendar" }
  | {
      draft?: EventDraft;
      event?: CalendarEvent;
      kind: "event";
      mode?: "details" | "edit";
      opener?: HTMLButtonElement;
    }
  | { kind: "reminder"; reminder?: Reminder }
  | { kind: "task"; task?: Task; placement?: { listId: string; projectId: string | null } }
  | null;

type CalendarEventMove = { day: LocalDate; event: CalendarEvent; minute: number };
type CalendarDropPreview = {
  dayKey: string;
  duration: number;
  grabOffsetX: number;
  grabOffsetY: number;
  minute: number;
  pointerX: number;
  pointerY: number;
  color: string;
  column: number;
  width: number;
};
type EventDraft = { endsAt: string; startsAt: string };
type CalendarRangeSelection = {
  active: boolean;
  anchorMinute: number;
  currentMinute: number;
  day: LocalDate;
  originClientY: number;
  pointerId: number | null;
};
type CalendarMap = Map<string, Calendar>;
type ContextSidebarMode = "finances" | "mail" | "settings" | "tasks" | null;

const RichEventNotes = lazy(() => import("./rich-event-notes.js"));
// Page bodies load with the route that renders them. The shell (gates, rail, app bar, docked
// chat) stays in the entry, so an Expo-owned route in the Expo host never fetches them (NOH-144).
const DemoCardDashboard = lazyPage(() =>
  import("@/features/today/demo-card-dashboard").then((module) => module.DemoCardDashboard),
);
const TextingAgentSettings = lazyPage(() =>
  import("./features/texting/agent-settings.js").then((module) => module.TextingAgentSettings),
);
const FinanceConversationPage = lazyPage(() =>
  import("@/features/finances/conversation-page").then((module) => module.FinanceConversationPage),
);
const MailChatPane = lazyPage(() =>
  import("@/features/mail/chat-pane").then((module) => module.MailChatPane),
);
const ManagedMailPage = lazyPage(() =>
  import("@/features/mail/managed-page").then((module) => module.ManagedMailPage),
);
const DesktopDownloads = lazyPage(() =>
  import("./features/desktop/downloads.js").then((module) => module.DesktopDownloads),
);
const FinanceSetupPage = lazyPage<{ embedded: boolean }>(() =>
  import("./features/finances/setup-page.js").then((module) => module.FinanceSetupPage),
);
const FinanceSettings = lazyPage(() =>
  import("./features/finances/settings.js").then((module) => module.FinanceSettings),
);
const MemoryPage = lazyPage(() =>
  import("./features/knowledge/page.js").then((module) => module.MemoryPage),
);
const TasksWorkspacePage = lazyPage(() =>
  import("./features/tasks/workspace-page.js").then((module) => module.TasksWorkspacePage),
);
const TextingSettings = lazyPage(() =>
  import("./features/texting/page.js").then((module) => module.TextingSettings),
);
const RitualSettings = lazyPage(() =>
  import("./features/tracking/ritual-settings.js").then((module) => module.RitualSettings),
);
// Desktop settings only render inside the Tauri shell (every caller checks `isTauri()`).
const DesktopSettingsPanelBody = lazyPage(
  () => import("./features/desktop/settings.js").then((module) => module.DesktopSettingsPanel),
  true,
);
function DesktopSettingsPanel(props: ComponentProps<typeof DesktopSettingsPanelBody>) {
  return (
    <Suspense fallback={null}>
      <DesktopSettingsPanelBody {...props} />
    </Suspense>
  );
}
const FinanceWorkspacePage = lazy(() =>
  import("./features/finances/workspace-page.js").then((module) => ({
    default: module.FinanceWorkspacePage,
  })),
);
const ErrorPagePreview = import.meta.env.DEV
  ? lazy(() => import("./components/error-page-preview.js"))
  : null;
const SetupPage = lazy(() =>
  import("./features/setup/page.js").then((module) => ({ default: module.SetupPage })),
);

const calendarMinutesPerDay = 24 * 60;
const calendarTimelineHeight = minuteToTimelinePixels(1440);
const calendarDragType = "application/x-personal-os-calendar-event";
const calendarDragOffsetType = "application/x-personal-os-calendar-grab-offset-y";
const calendarDragOffsets = new Map<string, number>();
const calendarDragMetrics = new Map<
  string,
  { color: string; grabOffsetX: number; grabOffsetY: number; width: number }
>();

type NavigationItemDefinition = {
  badge?: number | string;
  count?: number | undefined;
  icon: Icon;
  items?: NavigationItemDefinition[];
  label: string;
  path: string;
};

type WorkspaceTransitionDirection = "down" | "none" | "up";

function workspaceLanding(path: string) {
  if (!hasGlass()) return path;
  if (path === "/tasks") return "/tasks?view=today";
  if (path === "/calendar") return "/calendar?view=day&follow=1";
  return path;
}

const workspaceShortcuts: WorkspaceDefinition[] = workspaceDefinitions;

function workspaceForPath(pathname: string): WorkspaceDefinition | undefined {
  return workspaceForLocation(pathname);
}

export function normalizeShellPathname(pathname: string): string {
  return pathname.replace(/\/+$/, "") || "/";
}

function workspaceDirection(
  fromPath: string | null | undefined,
  toPath: string,
): WorkspaceTransitionDirection {
  const fromIndex = workspaceShortcuts.findIndex((workspace) => workspace.path === fromPath);
  const toIndex = workspaceShortcuts.findIndex((workspace) => workspace.path === toPath);
  if (fromIndex < 0 || toIndex < 0 || fromIndex === toIndex) return "none";
  return toIndex > fromIndex ? "down" : "up";
}

export function selectTodayTasks(
  tasks: Task[],
  current: Date,
  timeZone: string,
): { overdue: Task[]; today: Task[] } {
  const today = localDateAt(current, timeZone);
  const overdue: Task[] = [];
  const relevantToday: Task[] = [];
  for (const task of tasks) {
    if (task.lifecycle !== "open" || task.deletedAt !== null) continue;
    if (task.dueAt !== null && new Date(task.dueAt).getTime() < current.getTime()) {
      overdue.push(task);
      continue;
    }
    const dueToday =
      task.dueAt !== null && sameLocalDate(localDateAt(new Date(task.dueAt), timeZone), today);
    const scheduledToday =
      task.scheduledAt !== null &&
      sameLocalDate(localDateAt(new Date(task.scheduledAt), timeZone), today);
    if (dueToday || scheduledToday) relevantToday.push(task);
  }
  return { overdue, today: relevantToday };
}
export function App() {
  useFadingScrollbars();
  const location = useLocation();
  if (location.pathname === "/downloads") {
    return (
      <>
        <Suspense
          fallback={
            <main className="center-screen">
              <LoadingIndicator label="Opening downloads" />
            </main>
          }
        >
          <DesktopDownloads standalone />
        </Suspense>
        <Toaster position="bottom-right" theme="system" />
      </>
    );
  }
  if (ErrorPagePreview && location.pathname === "/dev/errors") {
    return (
      <Suspense
        fallback={
          <main className="center-screen">
            <LoadingIndicator label="Opening preview" />
          </main>
        }
      >
        <ErrorPagePreview />
      </Suspense>
    );
  }
  return <SessionApp />;
}

function SessionApp() {
  const location = useLocation();
  const tokens = new URLSearchParams(location.search);
  const me = useQuery({ queryFn: api.getMe, queryKey: ["me"] });
  return (
    <>
      <Toaster theme={typeof window.matchMedia === "function" ? "system" : "light"} />
      <AppRecovery
        owner={tokens.get("verifyEmail") || tokens.get("resetPassword") ? undefined : me.data?.id}
        access={workspaceAccess(me.data)}
        accountBlocked={!me.isSuccess}
      >
        <AppContent me={me} />
      </AppRecovery>
      <AccountRecoveryDialog
        query={me}
        enabled={
          !isUnauthorized(me.error) &&
          !tokens.get("verifyEmail") &&
          !tokens.get("resetPassword") &&
          (location.pathname !== "/" || isTauri() || Boolean(me.data))
        }
      >
        {isTauri() ? <DesktopSettingsPanel connectionOnly /> : null}
      </AccountRecoveryDialog>
    </>
  );
}

function AppContent({ me }: { me: UseQueryResult<User> }) {
  const location = useLocation();
  const onSignedOut = useContext(ExpoWorkspaceContext)?.onSignedOut;
  const signedOut = me.isError && isUnauthorized(me.error);
  useEffect(() => {
    if (signedOut) onSignedOut?.();
  }, [signedOut, onSignedOut]);
  const tokenQuery = new URLSearchParams(location.search);
  const hasAuthToken = Boolean(tokenQuery.get("verifyEmail") || tokenQuery.get("resetPassword"));
  // The form never mounts on a session redirect or an account recovery link.
  // Do not carry the invitation into a later signup in this tab.
  useEffect(() => {
    if (me.data || hasAuthToken || !/^\/signup\/?$/.test(location.pathname))
      Reflect.deleteProperty(window, "nohmiSignupCode");
  }, [hasAuthToken, location.pathname, me.data]);
  if (hasAuthToken) return <AuthScreen />;
  // The prerendered landing stays on screen while the session check runs, so a visitor never
  // sees it replaced by a spinner.
  if (me.isPending && location.pathname === "/" && !isTauri()) return <ProductLanding />;
  if (me.isPending) {
    return (
      <main className="center-screen">
        <LoadingIndicator label="Opening nohmi" />
      </main>
    );
  }
  if (location.pathname === "/" && !isTauri()) {
    return me.data ? <Navigate replace to="/today" /> : <ProductLanding playIntro={signedOut} />;
  }
  if (signedOut) {
    if (isAuthenticationPath(location.pathname)) return <AuthScreen />;
    return <Navigate replace to={signInRedirect(location)} />;
  }
  if (me.data && isAuthenticationPath(location.pathname)) {
    return <Navigate replace to={returnDestination(location.search)} />;
  }
  if (me.isError && !me.data)
    return (
      <main className="center-screen">
        <LoadingIndicator label="Waiting for account connection" />
      </main>
    );
  return (
    <TooltipProvider>
      <AuthenticatedExperience user={me.data as User} />
    </TooltipProvider>
  );
}

/** Whether `href` names the same location, ignoring only the order of query keys. */
function sameWrittenLocation(
  location: { pathname: string; search: string; hash: string },
  href: string,
): boolean {
  const target = new URL(href, "https://nohmi.invalid");
  const sorted = (search: string) =>
    [...new URLSearchParams(search)]
      .map(([key, value]) => `${key}=${value}`)
      .sort()
      .join("&");
  return (
    target.pathname === location.pathname &&
    target.hash === location.hash &&
    sorted(target.search) === sorted(location.search)
  );
}

function AuthenticatedExperience({ user }: { user: User }) {
  const expo = useContext(ExpoWorkspaceContext);
  useDocumentTheme();
  const location = useLocation();
  // The Expo host normalizes on entry through its own dispatch, which keeps screen addresses
  // such as `/task-editor` that only it serves; the Vite host normalizes here (NOH-156).
  // The replace runs from an effect so the mounted workspace keeps its state across it.
  const navigate = useNavigate();
  const resolution = expo ? null : webNavigation(location);
  const redirect =
    resolution?.action === "redirect" && !sameWrittenLocation(location, resolution.href)
      ? resolution
      : null;
  const redirectHref = redirect?.href;
  const access = useMemo(() => workspaceAccess(user), [user]);
  const notice = redirect?.notice;
  useEffect(() => {
    if (!redirectHref) return;
    navigate(redirectHref, { replace: true });
    if (notice) toast.error(notice, { id: "navigation-recovery" });
  }, [redirectHref, notice, navigate]);
  // Today, another workspace or a saved link the account cannot open lands in its own workspace.
  if (!access.opens(`${location.pathname}${location.search}`))
    return <Navigate replace to={access.home} />;
  // A standalone flow owns the whole viewport and must resolve before the
  // redirect that sends unfinished accounts into it, or the redirect chases
  // its own destination and never renders.
  if (!rendersApplicationShell(navigationOwnerForLocation(location.pathname))) {
    return (
      <Suspense
        fallback={
          <main className="center-screen">
            <LoadingIndicator label="Opening setup" />
          </main>
        }
      >
        <WorkspaceAccessProvider value={access}>
          <SetupPage user={user} />
        </WorkspaceAccessProvider>
      </Suspense>
    );
  }
  if (user.setup.status === "not_started" || user.setup.status === "in_progress") {
    return <Navigate replace to="/setup" />;
  }
  const content = (
    <WorkspaceAccessProvider value={access}>
      <AuthenticatedApp user={user} />
    </WorkspaceAccessProvider>
  );
  return expo ? expo.wrap(user, content) : content;
}

type DeviceWeatherLocation = {
  coordinates: WeatherCoordinates | null;
  status: "pending" | "unavailable" | "ready";
};

function useDeviceWeatherLocation(enabled: boolean): DeviceWeatherLocation {
  const [location, setLocation] = useState<DeviceWeatherLocation>({
    coordinates: null,
    status: "pending",
  });
  // Route changes must not restart a permission request or discard its result.
  // This latch resets with the authenticated shell, never persists coordinates.
  const [requested, setRequested] = useState(false);
  useEffect(() => {
    if (enabled) setRequested(true);
  }, [enabled]);
  useEffect(() => {
    if (!requested) return;
    setLocation({ coordinates: null, status: "pending" });
    if (!("geolocation" in navigator)) {
      setLocation({ coordinates: null, status: "unavailable" });
      return;
    }
    let active = true;
    navigator.geolocation.getCurrentPosition(
      (position) => {
        if (!active) return;
        setLocation({
          coordinates: {
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
          },
          status: "ready",
        });
      },
      () => {
        if (active) setLocation({ coordinates: null, status: "unavailable" });
      },
      { enableHighAccuracy: false, maximumAge: 5 * 60_000, timeout: 10_000 },
    );
    return () => {
      active = false;
    };
  }, [requested]);
  return location;
}

function AuthScreen() {
  useDocumentTheme();
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  const verificationToken = params.get("verifyEmail");
  const passwordResetToken = params.get("resetPassword");
  if (verificationToken) return <EmailVerificationScreen token={verificationToken} />;
  if (passwordResetToken) return <PasswordResetScreen token={passwordResetToken} />;

  return <CredentialsScreen />;
}

function CredentialsScreen() {
  const queryClient = useQueryClient();
  const location = useLocation();
  const navigate = useNavigate();
  const authPath = location.pathname.replace(/\/$/, "");
  const mode =
    authPath === "/signup" ? "register" : authPath === "/forgot-password" ? "recovery" : "login";
  const [inviteBlurred, setInviteBlurred] = useState(false);
  const [phone, setPhone] = useState("");
  const [phoneCode, setPhoneCode] = useState("");
  const [credentials, setCredentials] = useState({
    confirmPassword: "",
    displayName: "",
    email: "",
    inviteCode: "",
    password: "",
  });
  const invitationValidation = useFeedbackMutation({
    feedback: { action: "check this invitation", form: true },
    mutationFn: (inviteCode: string) => api.invitationDetails({ inviteCode }),
  });
  const validateInvite = invitationValidation.mutate;
  const checkedLink = useRef("");
  useEffect(() => {
    if (mode !== "register") return;
    // A missing early script leaves the fragment in the router. Consume it once
    // here too, without creating a history entry or dropping the return target.
    const fragment = new URLSearchParams(location.hash.slice(1));
    const boot = window as Window & { nohmiSignupCode?: string };
    const linkedCode = fragment.get("inviteCode") ?? boot.nohmiSignupCode;
    delete boot.nohmiSignupCode;
    if (fragment.has("inviteCode"))
      navigate({ pathname: location.pathname, search: location.search }, { replace: true });
    if (!linkedCode || !/^[A-Z0-9]{8}$/i.test(linkedCode)) return;
    const inviteCode = linkedCode.toUpperCase();
    if (inviteCode === checkedLink.current) return;
    checkedLink.current = inviteCode;
    setCredentials((current) => ({ ...current, inviteCode }));
    setInviteBlurred(true);
    validateInvite(inviteCode);
  }, [location.hash, location.pathname, location.search, mode, navigate, validateInvite]);
  const waitlistProfile =
    mode === "register" && invitationValidation.variables === credentials.inviteCode
      ? invitationValidation.data?.waitlist
      : undefined;
  const email = waitlistProfile?.email ?? credentials.email;
  const displayName = waitlistProfile?.displayName ?? credentials.displayName;
  const phoneValidation = waitlistPhoneSchema.safeParse(phone);
  const phoneVerification = useFeedbackMutation({
    feedback: {
      action: "send a verification code",
      pending: "Sending code…",
      success: "Code sent",
    },
    mutationFn: (input: { inviteCode: string; phone: string }) =>
      api.startInvitationPhoneVerification(input),
  });
  const phoneChallenge =
    phoneVerification.variables?.inviteCode === credentials.inviteCode &&
    phoneVerification.variables.phone === phoneValidation.data
      ? phoneVerification.data?.challenge
      : undefined;
  const phoneReady = Boolean(phoneChallenge && /^\d{4,10}$/.test(phoneCode));
  const mutation = useFeedbackMutation({
    feedback: {
      action:
        mode === "login"
          ? "sign in"
          : mode === "register"
            ? "create your account"
            : "send a password reset link",
      form: true,
      ...(mode === "recovery"
        ? {
            pending: "Sending reset link…",
            success: "Check your email",
            successDescription:
              "If an account exists for that email, a password-reset link is on its way.",
          }
        : {}),
    },
    mutationFn: async () => {
      if (mode === "login") {
        return api.login({ email: credentials.email, password: credentials.password });
      }
      if (mode === "recovery") {
        await api.requestPasswordReset({ email: credentials.email });
        return null;
      }
      return api.register({
        displayName,
        email,
        ...(waitlistProfile && phoneChallenge ? { phoneChallenge, phoneCode } : {}),
        inviteCode: credentials.inviteCode,
        password: credentials.password,
        planningTimezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      });
    },
    onSuccess: (user) => {
      if (user) queryClient.setQueryData(["me"], user);
    },
  });
  const emailValid = isValidEmailAddress(email);
  const passwordValid = isValidPassword(credentials.password);
  const passwordsMatch =
    credentials.confirmPassword.length > 0 && credentials.password === credentials.confirmPassword;
  const invitationResultIsCurrent =
    invitationValidation.variables === credentials.inviteCode &&
    credentials.inviteCode.length === 8;
  const invitationValid =
    invitationResultIsCurrent &&
    invitationValidation.isSuccess &&
    invitationValidation.data?.valid === true;
  const invitationError = !inviteBlurred
    ? undefined
    : credentials.inviteCode.length !== 8
      ? "Enter all eight characters from your invitation."
      : invitationResultIsCurrent && invitationValidation.isError
        ? "Couldn’t check this invitation. Try again."
        : invitationResultIsCurrent &&
            invitationValidation.isSuccess &&
            invitationValidation.data?.valid === false
          ? "This invitation is invalid or expired."
          : undefined;
  const invitationStatus =
    invitationResultIsCurrent && invitationValidation.isPending
      ? "checking"
      : invitationValid
        ? "valid"
        : "idle";
  const registrationFeedback = useMemo(
    () =>
      invitationError && mode === "register"
        ? {
            kind: "validation" as const,
            message: invitationError,
            persistent: true,
            fields: { inviteCode: invitationError },
          }
        : mutation.feedback,
    [invitationError, mode, mutation.feedback],
  );
  const canSubmit =
    mode === "login"
      ? emailValid && credentials.password.length > 0
      : mode === "recovery"
        ? emailValid
        : emailValid &&
          displayName.trim().length > 0 &&
          (!waitlistProfile || phoneReady) &&
          invitationValid &&
          passwordValid &&
          passwordsMatch;
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canSubmit) return;
    mutation.mutate();
  };
  const selectMode = (nextMode: "login" | "recovery" | "register") => {
    mutation.reset();
    invitationValidation.reset();
    phoneVerification.reset();
    setPhone("");
    setPhoneCode("");
    setInviteBlurred(false);
    setCredentials((current) => ({
      ...current,
      confirmPassword: "",
      inviteCode: "",
      password: "",
    }));
    const path =
      nextMode === "register" ? "/signup" : nextMode === "recovery" ? "/forgot-password" : "/login";
    const params = new URLSearchParams(location.search);
    params.delete("inviteCode");
    navigate({ pathname: path, search: params.toString() });
  };
  return (
    <AuthLayout>
      <FeedbackForm
        feedback={registrationFeedback}
        className="auth-form"
        onSubmit={submit}
        validate={() => {
          const errors: Record<string, string> = {};
          if (!emailValid) errors.email = "Enter an email address in the format name@example.com.";
          if (mode === "register") {
            if (!displayName.trim()) errors.displayName = "Enter your name.";
            if (waitlistProfile && !phoneChallenge)
              errors.phone = "Request a code for your phone number.";
            if (waitlistProfile && phoneChallenge && !phoneReady)
              errors.phoneCode = "Enter the code from your text message.";
            if (!invitationValid && invitationStatus !== "checking")
              errors.inviteCode =
                invitationError ?? "Enter a valid invitation and wait for it to be checked.";
            if (!passwordValid) errors.password = "Meet each password requirement shown below.";
            if (!passwordsMatch) errors.confirmPassword = "Passwords must match.";
          }
          return errors;
        }}
      >
        <div className="auth-form__heading">
          <h2>
            {mode === "login"
              ? "Login"
              : mode === "recovery"
                ? "Reset your password"
                : "Redeem your invite code"}
          </h2>
          {mode !== "login" ? (
            <p>
              {mode === "recovery"
                ? "We’ll send a reset link if this address has an account."
                : "Welcome to the closed alpha. Thanks for trying nohmi—it’s early, experimental, and a little buggy."}
            </p>
          ) : null}
        </div>
        {mode === "login" ? <LoginDestination /> : null}
        {mode === "register" && (
          <>
            <InviteCodeField
              onBlur={() => {
                setInviteBlurred(true);
                if (credentials.inviteCode.length === 8) {
                  if (!invitationResultIsCurrent || invitationValidation.isError)
                    invitationValidation.mutate(credentials.inviteCode);
                } else {
                  invitationValidation.reset();
                }
              }}
              onChange={(inviteCode) => {
                invitationValidation.reset();
                phoneVerification.reset();
                setPhoneCode("");
                setInviteBlurred(false);
                setCredentials((current) => ({ ...current, inviteCode }));
              }}
              status={invitationStatus}
              value={credentials.inviteCode}
            />
            <TextField
              autoComplete="name"
              label="Name"
              name="displayName"
              onChange={(event) =>
                setCredentials((current) => ({ ...current, displayName: event.target.value }))
              }
              placeholder="Sam Rivera"
              required
              value={displayName}
              readOnly={Boolean(waitlistProfile)}
            />
          </>
        )}
        <EmailField
          autoComplete="email"
          name="email"
          onChange={(event) =>
            setCredentials((current) => ({ ...current, email: event.target.value }))
          }
          required
          value={email}
          readOnly={Boolean(waitlistProfile)}
        />
        {waitlistProfile && (
          <>
            <TextField
              label="Phone number"
              name="phone"
              type="tel"
              autoComplete="tel"
              placeholder="+1 202 555 0123"
              required
              maxLength={40}
              value={phone}
              onChange={(event) => {
                setPhone(event.target.value);
                setPhoneCode("");
                phoneVerification.reset();
              }}
            />
            <ShadcnButton
              type="button"
              variant="secondary"
              disabled={!phoneValidation.success || phoneVerification.isPending}
              onClick={() => {
                if (!phoneValidation.success) return;
                setPhoneCode("");
                phoneVerification.mutate({
                  inviteCode: credentials.inviteCode,
                  phone: phoneValidation.data,
                });
              }}
            >
              {phoneChallenge ? "Send another code" : "Text me a code"}
            </ShadcnButton>
            {phoneChallenge && (
              <TextField
                label="Verification code"
                autoComplete="one-time-code"
                inputMode="numeric"
                name="phoneCode"
                required
                maxLength={10}
                value={phoneCode}
                onChange={(event) => setPhoneCode(event.target.value)}
              />
            )}
          </>
        )}
        {mode !== "recovery" ? (
          <PasswordFields
            autoComplete={mode === "login" ? "current-password" : "new-password"}
            confirmValue={mode === "register" ? credentials.confirmPassword : undefined}
            labelAction={
              mode === "login" ? (
                <button
                  className="text-button auth-field-action"
                  onClick={() => selectMode("recovery")}
                  type="button"
                >
                  Forgot?
                </button>
              ) : undefined
            }
            onConfirmValueChange={(confirmPassword) =>
              setCredentials((current) => ({ ...current, confirmPassword }))
            }
            onValueChange={(password) => setCredentials((current) => ({ ...current, password }))}
            showRequirements={mode === "register"}
            value={credentials.password}
          />
        ) : null}

        <ShadcnButton className="button--wide" disabled={mutation.isPending} type="submit">
          {mutation.isPending ? (
            <LoadingIndicator label="Signing in" />
          ) : mode === "login" ? (
            "Log in"
          ) : mode === "recovery" ? (
            "Send reset link"
          ) : (
            "Create account"
          )}
        </ShadcnButton>
        {mode === "login" ? (
          <button
            aria-label="Have an invite? Create an account"
            className="text-button"
            type="button"
            onClick={() => selectMode("register")}
          >
            Have an invite? Create an account
          </button>
        ) : (
          <button className="text-button" type="button" onClick={() => selectMode("login")}>
            {mode === "register" ? "Already have an account? Sign in" : "Back to sign in"}
          </button>
        )}
      </FeedbackForm>
      {isTauri() ? <DesktopSettingsPanel connectionOnly /> : null}
    </AuthLayout>
  );
}

function EmailVerificationScreen({ token }: { token: string }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const verification = useFeedbackMutation({
    feedback: {
      action: "confirm your email",
      form: true,
      pending: "Confirming your email…",
      success: "Email confirmed",
    },
    mutationFn: () => api.confirmEmailVerification({ token }),
    onSuccess: (user) => {
      queryClient.setQueryData(["me"], user);
      navigate("/today", { replace: true });
    },
  });
  return (
    <AuthActionShell
      description="Confirm the email address for this nohmi account."
      title="Confirm your email"
    >
      <ShadcnButton
        disabled={verification.isPending || verification.isSuccess}
        onClick={() => verification.mutate()}
        type="button"
      >
        {verification.isPending ? <LoadingIndicator label="Confirming email" /> : "Confirm email"}
      </ShadcnButton>
    </AuthActionShell>
  );
}

function PasswordResetScreen({ token }: { token: string }) {
  const queryClient = useQueryClient();
  const [complete, setComplete] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const reset = useFeedbackMutation({
    feedback: {
      action: "reset your password",
      form: true,
      pending: "Resetting your password…",
      success: "Password reset",
      successDescription: "Sign in with your new password.",
    },
    mutationFn: () => api.resetPassword({ password, token }),
    onSuccess: async () => {
      // Reset revokes sessions; discard cached account/workspace data before another login.
      await queryClient.resetQueries();
      setComplete(true);
    },
  });
  const passwordsMatch = confirmPassword.length > 0 && password === confirmPassword;
  return (
    <AuthActionShell title="Choose a new password">
      {complete ? (
        <Link className="text-button" to="/login">
          Return to sign in
        </Link>
      ) : (
        <FeedbackForm
          feedback={reset.feedback}
          validate={() => {
            const errors: Record<string, string> = {};
            if (!isValidPassword(password))
              errors.password = "Meet each password requirement shown below.";
            if (!passwordsMatch) errors.confirmPassword = "Passwords must match.";
            return errors;
          }}
          className="auth-form"
          onSubmit={(event) => {
            event.preventDefault();
            reset.mutate();
          }}
        >
          <PasswordFields
            autoComplete="new-password"
            confirmValue={confirmPassword}
            label="New password"
            onConfirmValueChange={setConfirmPassword}
            onValueChange={setPassword}
            showRequirements
            value={password}
          />

          <ShadcnButton disabled={reset.isPending} type="submit">
            {reset.isPending ? <LoadingIndicator label="Resetting password" /> : "Reset password"}
          </ShadcnButton>
        </FeedbackForm>
      )}
    </AuthActionShell>
  );
}

function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className="auth-shell">
      <div className="auth-entry">
        <header className="auth-header">
          <Link to="/" aria-label="nohmi home" className="auth-header__brand">
            <span aria-hidden="true" className="auth-header__symbol">
              <PersonalOsBrandMark symbol />
            </span>
            <PersonalOsBrandMark />
          </Link>
        </header>
        <section className="auth-form-wrap">{children}</section>
        <AuthFooter />
      </div>
      <ShadcnCard aria-hidden="true" className="auth-brand-panel">
        <ShadcnCardContent>
          <BrandPattern />
        </ShadcnCardContent>
      </ShadcnCard>
    </main>
  );
}

function AuthActionShell({
  children,
  description,
  title,
}: {
  children: ReactNode;
  description?: string;
  title: string;
}) {
  return (
    <AuthLayout>
      <div className="auth-form auth-action-content">
        <div className="auth-form__heading">
          <h2>{title}</h2>
          {description ? <p>{description}</p> : null}
        </div>
        {children}
      </div>
    </AuthLayout>
  );
}

const sidebarWidthStorageKey = "nohmi.sidebar-width.v1";
const collapsedSidebarWidth = 48;
const defaultSidebarWidth = 256;
function normalizeSidebarWidth(width: number) {
  return width < (collapsedSidebarWidth + defaultSidebarWidth) / 2
    ? collapsedSidebarWidth
    : defaultSidebarWidth;
}

function storedSidebarWidth() {
  try {
    if (typeof window === "undefined") return defaultSidebarWidth;
    const stored = Number(window.localStorage.getItem(sidebarWidthStorageKey));
    return Number.isFinite(stored) && stored > 0
      ? normalizeSidebarWidth(stored)
      : defaultSidebarWidth;
  } catch {
    return defaultSidebarWidth;
  }
}

function persistSidebarWidth(width: number) {
  try {
    window.localStorage.setItem(sidebarWidthStorageKey, String(width));
  } catch {
    // A browser storage restriction must not prevent layout resizing.
  }
}

function AuthenticatedApp({ user }: { user: User }) {
  const access = useWorkspaceAccess();
  const [financeUnreadSessionKey] = useState(() => crypto.randomUUID());
  const [requestedEditor, setEditor] = useState<Editor>(null);
  // Shortcuts and Mac commands can ask for a task, reminder or event from any page.
  const editor = access.full ? requestedEditor : null;
  const handleWorkspaceSearchAction = useWorkspaceSearchAction(setEditor);
  const desktopCapture = useCallback(
    (kind: "task" | "reminder" | "event") => setEditor({ kind }),
    [],
  );
  useDesktopActions(desktopCapture);
  const [calendarTodaySnap, setCalendarTodaySnap] = useState(0);
  const [online, setOnline] = useState(navigator.onLine);
  const [chatTriggerTarget, setChatTriggerTarget] = useState<HTMLDivElement | null>(null);
  const [sidebarWidth, setSidebarWidth] = useState(storedSidebarWidth);
  const [railCollapsed, setRailCollapsed] = useState(() => {
    try {
      return window.localStorage.getItem("nohmi.workspace-rail-collapsed.v1") === "true";
    } catch {
      return false;
    }
  });
  const railContainer = useRef<HTMLDivElement>(null);
  const compactSwitcher = useRef<HTMLDivElement>(null);
  const pendingRailFocus = useRef(false);
  const updateRailCollapsed = (collapsed: boolean) => {
    pendingRailFocus.current =
      !collapsed || !!railContainer.current?.contains(document.activeElement);
    setRailCollapsed(collapsed);
    try {
      window.localStorage.setItem("nohmi.workspace-rail-collapsed.v1", String(collapsed));
    } catch {
      /* Navigation remains usable when storage is unavailable. */
    }
  };

  useEffect(() => {
    if (!pendingRailFocus.current) return;
    pendingRailFocus.current = false;
    // Wait for dropdown dismissal focus restoration before focusing the newly
    // visible navigation. Neither target is allowed to remain in an inert tree.
    let frame = window.requestAnimationFrame(function focusVisibleNavigation() {
      const target = railCollapsed
        ? compactSwitcher.current?.querySelector<HTMLButtonElement>("button")
        : (railContainer.current?.querySelector<HTMLAnchorElement>('a[aria-current="page"]') ??
          railContainer.current?.querySelector<HTMLAnchorElement>("a"));
      if (target && window.getComputedStyle(target).visibility !== "visible") {
        frame = window.requestAnimationFrame(focusVisibleNavigation);
        return;
      }
      target?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [railCollapsed]);

  const sidebarState = sidebarWidth === collapsedSidebarWidth ? "collapsed" : "expanded";
  const location = useLocation();
  const navigate = useNavigate();
  const shellPathname = normalizeShellPathname(location.pathname);
  /**
   * A confirmed edit made from Calendar returns to the date the occurrence now starts on, with
   * it selected; view, follow and weekend choices are kept. Elsewhere the page stays as it was.
   */
  const returnToOccurrence = (saved: CalendarEvent) => {
    if (location.pathname !== "/calendar") return;
    const current = parseCalendarDestination("/calendar", new URLSearchParams(location.search));
    const origin = current?.status === "valid" ? current.destination : {};
    navigate(
      calendarDestinationHref(calendarOccurrenceReturn(saved, user.planningTimezone, origin)),
      { replace: true },
    );
  };
  const isMailInbox =
    shellPathname === "/mail" && !new URLSearchParams(location.search).has("managed");
  const isMobileWorkspaceDock = useMediaQuery("(max-width: 900px)");
  const activeWorkspace = workspaceForPath(location.pathname);
  const sectionOwner = activeWorkspace?.id ?? "settings";
  // The coordinator speaks for every workspace, so a limited account keeps the Finance channel.
  const chatOwner = access.full ? sectionOwner : access.includes("finances") ? "finances" : null;
  const automationsPath =
    sectionOwner === "mail"
      ? "/mail?managed=setup"
      : sectionOwner === "finances"
        ? "/finances/automations"
        : null;
  useEffect(() => {
    if (!hasGlass() || !location.state?.revealChat) return;
    window.dispatchEvent(new Event("nohmi-reveal-chat"));
    navigate(location.pathname + location.search + location.hash, { replace: true, state: null });
  }, [location, navigate]);
  const sectionPages =
    navigationOwnerForLocation(location.pathname).kind === "shared-channel"
      ? []
      : workspaceSectionPages(sectionOwner, location.search).filter(
          ({ id }) =>
            access.full ||
            sectionOwner !== "settings" ||
            visibleSettingsNavigation(user.canManageInvitations === true, access).some(
              (group) => group.label.toLowerCase() === id,
            ),
        );
  const navigationSection = sectionPages.find(
    (page) =>
      page.kind === "section" && page.id === new URLSearchParams(location.search).get("navigation"),
  );
  const hasMobileAppBar = isMobileWorkspaceDock && sectionPages.length > 0;
  const activeSection =
    navigationSection?.id ??
    (sectionOwner === "settings"
      ? (visibleSettingsNavigation(user.canManageInvitations === true, access)
          .find((group) =>
            group.items.some(
              (item) => item.id === settingsParent(settingsSectionFromSearch(location.search)),
            ),
          )
          ?.label.toLowerCase() ?? "account")
      : activeWorkspaceSection(sectionOwner, location.pathname, location.search));
  const isCalendarWorkspace = activeWorkspace?.id === "calendar";
  const expoWorkspace = useContext(ExpoWorkspaceContext);
  const isFinanceConversation =
    (shellPathname === "/finances/chat" ||
      (shellPathname === "/finances/assistant" &&
        new URLSearchParams(location.search).get("view") === "Conversation")) &&
    expoWorkspace?.owns(shellPathname, location.search);
  const isMessageView = shellPathname.endsWith("/messages") || shellPathname === "/agent-chat";
  const isSpatialCalendar = shellPathname === "/calendar";
  const navigationOwner = navigationOwnerForLocation(location.pathname);
  const workspacePath = activeWorkspace?.path ?? null;
  const [routeTransition, setRouteTransition] = useState<{
    direction: WorkspaceTransitionDirection;
    path: string | null;
  }>({ direction: "none", path: workspacePath });
  if (routeTransition.path !== workspacePath) {
    setRouteTransition({
      direction: workspaceDirection(routeTransition.path, workspacePath ?? ""),
      path: workspacePath,
    });
  }
  const routeDirection = routeTransition.direction;
  const isTodayWorkspace = activeWorkspace?.path === "/today";
  const deviceWeatherLocation = useDeviceWeatherLocation(isTodayWorkspace);
  const calendars = useQuery({
    enabled: access.includes("calendar"),
    queryFn: api.listCalendars,
    queryKey: ["calendars"],
  });
  const weather = useQuery({
    enabled:
      access.full &&
      (deviceWeatherLocation.coordinates !== null ||
        (deviceWeatherLocation.status !== "pending" && user.homeLocation !== null)),
    queryFn: () => api.getWeather(deviceWeatherLocation.coordinates ?? undefined),
    queryKey: ["weather", deviceWeatherLocation.coordinates, user.homeLocation],
    // Weather is optional context: its card hides when the provider is down.
    meta: { optional: true },
    refetchInterval: 10 * 60_000,
    staleTime: 5 * 60_000,
  });
  const todayBrief = useQuery({
    enabled: isTodayWorkspace,
    queryFn: api.getDailyBrief,
    queryKey: ["daily-brief", user.planningTimezone],
    refetchInterval: 60_000,
  });
  // The narrow dock owns navigation below 900px, so the desktop sidebar has no
  // drawer to dismiss. Destinations still receive this hook so the dock's sheet
  // and the sidebar share one navigation contract.
  const closeMobileMenu = () => undefined;
  // The manifest owner, never a route name, selects the sidebar.
  // A standalone flow never reaches the shell, so an owner here is either a
  // workspace or the account utility. Today has no contextual navigation.
  const sidebarMode: ContextSidebarMode =
    navigationOwner.kind === "shared-channel"
      ? null
      : navigationOwner.kind !== "workspace"
        ? "settings"
        : navigationOwner.workspace === "today" || navigationOwner.workspace === "calendar"
          ? null
          : navigationOwner.workspace;
  const workspaceSettingsActions = useWorkspaceSettingsActions(sidebarMode === "settings");
  const settingsCounts = useSettingsSidebarCounts(sidebarMode === "settings", access.full);
  const activeSettingsSection = settingsSectionFromSearch(location.search);
  const pageTitle =
    shellPathname === "/finances/plan" && expoWorkspace?.owns(shellPathname, location.search)
      ? "Plan"
      : workspaceTitleForLocation(shellPathname, location.search);
  const activeFinanceSection = financeSectionFromPath(location.pathname);
  const financeInbox = useQuery({
    enabled: sidebarMode === "finances",
    queryFn: api.getFinanceInbox,
    queryKey: ["finance-inbox"],
  });

  useEffect(() => {
    const connect = () => setOnline(true);
    const disconnect = () => setOnline(false);
    window.addEventListener("online", connect);
    window.addEventListener("offline", disconnect);
    return () => {
      window.removeEventListener("online", connect);
      window.removeEventListener("offline", disconnect);
    };
  }, []);

  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (!event.metaKey && !event.ctrlKey) return;
      const key = event.key.toLowerCase();
      if (key === "k") {
        setEditor({ kind: "reminder" });
      }
      if (key === "k") event.preventDefault();
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);

  const updateSidebarWidth = (width: number, persist: boolean) => {
    if (isMobileWorkspaceDock || !sidebarMode) return;
    const normalized = normalizeSidebarWidth(width);
    if (
      normalized === collapsedSidebarWidth &&
      (document.getElementById("app-sidebar")?.contains(document.activeElement) ||
        document.activeElement?.matches('button[aria-controls="app-sidebar"]'))
    ) {
      document
        .querySelector<HTMLElement>('.sidebar-collapse-handle[aria-controls="app-sidebar"]')
        ?.focus();
    }
    setSidebarWidth(normalized);
    if (persist) persistSidebarWidth(normalized);
  };

  const toggleSidebar = () =>
    updateSidebarWidth(
      sidebarState === "expanded" ? collapsedSidebarWidth : defaultSidebarWidth,
      true,
    );

  useEffect(() => {
    if (!hasGlass()) return;
    return onWindowCommand((command) => {
      if (command === "rail" && !isMobileWorkspaceDock) updateRailCollapsed(!railCollapsed);
      else if (command === "sidebar" && sidebarMode && !isMobileWorkspaceDock) toggleSidebar();
      else if (command === "task" || command === "reminder" || command === "event")
        desktopCapture(command);
      else if (command === "automations" && automationsPath) navigate(automationsPath);
      else {
        const destination = workspaceShortcuts.find((item) => item.id === command);
        if (!destination || !access.includes(destination.id)) return false;
        navigate(workspaceLanding(destination.path));
      }
      return true;
    });
  });

  return (
    <ShadcnSidebarProvider
      className="contents"
      open={sidebarState === "expanded"}
      onOpenChange={(open) => {
        updateSidebarWidth(open ? defaultSidebarWidth : collapsedSidebarWidth, true);
      }}
    >
      <div
        className={`app-shell${isCalendarWorkspace && !isMessageView ? " app-shell--calendar" : sidebarMode === "mail" && !isMessageView ? " app-shell--mail" : ""}${(isTodayWorkspace || navigationOwner.kind === "shared-channel" || (isCalendarWorkspace && isMessageView)) && !isMobileWorkspaceDock ? " app-shell--full-width" : ""}`}
        data-workspace={sectionOwner}
        data-mobile-app-bar={hasMobileAppBar || undefined}
        data-rail-collapsed={!isMobileWorkspaceDock && railCollapsed ? "true" : undefined}
        data-sidebar-state={!isMobileWorkspaceDock && sidebarMode ? sidebarState : undefined}
        style={
          sidebarMode
            ? ({
                "--sidebar-width":
                  sidebarState === "expanded"
                    ? "var(--sidebar-expanded-width)"
                    : `${sidebarWidth}px`,
              } as CSSProperties)
            : undefined
        }
      >
        <a className="skip-link" href="#main-content">
          Skip to main content
        </a>
        {!isMobileWorkspaceDock ? (
          <div
            ref={railContainer}
            className="workspace-rail-container"
            inert={railCollapsed}
            aria-hidden={railCollapsed}
          >
            <WorkspaceRail pathname={shellPathname} user={user} weather={weather.data} />
            <SidebarCollapseHandle
              className="workspace-rail-collapse-handle"
              label="Minimize workspace rail"
              controls="workspace-rail"
              collapsedWidth={0}
              expandedWidth={64}
              width={64}
              onResize={(width, persist) => {
                if (persist) updateRailCollapsed(width < 32);
              }}
            />
          </div>
        ) : null}
        {!isMobileWorkspaceDock && (hasGlass() || shellPathname !== "/today") ? (
          <div
            ref={compactSwitcher}
            className="workspace-switcher-floating"
            inert={!railCollapsed}
            aria-hidden={!railCollapsed}
          >
            <WorkspaceSwitcher
              compact
              onShowRail={() => updateRailCollapsed(false)}
              onNavigate={closeMobileMenu}
              pathname={shellPathname}
              user={user}
              weather={weather.data}
            />
          </div>
        ) : null}
        {hasMobileAppBar ? (
          <MobileWorkspaceDock
            pages={sectionPages}
            activeSection={activeSection}
            workspace={sectionOwner}
          />
        ) : null}
        <ReviewFlowHost
          userId={user.id}
          demo={isLocalChatDemo(user.email)}
          workspace={
            shellPathname === "/settings"
              ? ["mail", "calendar", "tasks", "finances"].includes(activeSettingsSection)
                ? (activeSettingsSection as "mail" | "calendar" | "tasks" | "finances")
                : undefined
              : activeWorkspace?.id === "today"
                ? undefined
                : activeWorkspace?.id
          }
        />
        <ReviewsInChat.Provider
          value={
            hasGlass() &&
            !isMobileWorkspaceDock &&
            !isMessageView &&
            !isFinanceConversation &&
            shellPathname !== "/finances/chat"
          }
        >
          <WorkspaceLayout
            sidebar={
              !isMobileWorkspaceDock && sidebarMode ? (
                <>
                  <ShadcnSidebar
                    collapsible="none"
                    role="complementary"
                    aria-label={
                      navigationOwner.kind !== "workspace"
                        ? "Account utility navigation"
                        : `${sidebarMode.charAt(0).toUpperCase()}${sidebarMode.slice(1)} Sidebar`
                    }
                    className="sidebar sidebar--context"
                    data-state={sidebarState}
                    data-workspace={sidebarMode}
                    id="app-sidebar"
                  >
                    <SidebarCards
                      ownerId={user.id}
                      enabled={hasGlass() && sidebarMode !== "settings"}
                    >
                      <ShadcnSidebarContent
                        className="sidebar__content sidebar__content--context"
                        key={sidebarMode}
                        data-direction={routeDirection}
                      >
                        <NavigationHighlight selector='[data-sidebar="menu-button"][data-active="true"]' />
                        {sidebarMode === "settings" ? (
                          <SettingsSidebarNavigation
                            canManageInvitations={user.canManageInvitations === true}
                            onNavigate={closeMobileMenu}
                            section={activeSettingsSection}
                            workspaceActions={workspaceSettingsActions}
                            counts={settingsCounts}
                          />
                        ) : sidebarMode === "finances" ? (
                          <FinanceSidebarNavigation
                            ownerId={user.id}
                            sessionKey={financeUnreadSessionKey}
                            onNavigate={closeMobileMenu}
                            reviewCount={financeInbox.data?.remainingWork.count ?? 0}
                            section={activeFinanceSection}
                          />
                        ) : sidebarMode === "tasks" ? (
                          <TasksSidebar onNavigate={closeMobileMenu} />
                        ) : sidebarMode === "mail" ? (
                          <MailFeatureSidebar onNavigate={closeMobileMenu} />
                        ) : null}
                      </ShadcnSidebarContent>
                    </SidebarCards>
                  </ShadcnSidebar>
                  <SidebarCollapseHandle onResize={updateSidebarWidth} width={sidebarWidth} />
                </>
              ) : null
            }
            contentMode={
              !navigationSection &&
              !isMessageView &&
              (isCalendarWorkspace || isMailInbox || isFinanceConversation)
                ? "panes"
                : "page"
            }
            banner={
              !online && (
                <div className="offline-banner">
                  <WifiOffIcon className="size-[15px]" /> Offline — changes are paused until you
                  reconnect.
                </div>
              )
            }
            primaryNavigation={
              navigationSection ? (
                <WorkspaceAppBar
                  actionsRef={setChatTriggerTarget}
                  workspace={activeWorkspace?.id ?? "account"}
                  identity={
                    isMobileWorkspaceDock ? (
                      <WorkspaceSwitcher
                        compact
                        onNavigate={closeMobileMenu}
                        pathname={location.pathname}
                        user={user}
                        weather={weather.data}
                      />
                    ) : null
                  }
                  title={
                    <WorkspaceTitleSentence>
                      <h1>{desktopPageTitle(sectionOwner, navigationSection.label)}</h1>
                    </WorkspaceTitleSentence>
                  }
                  context={
                    hasGlass() &&
                    sectionOwner !== "tasks" &&
                    sectionOwner !== "mail" ? null : activeWorkspace &&
                      activeWorkspace.id !== "today" ? (
                      <WorkspaceFinder
                        workspace={activeWorkspace.id}
                        timeZone={user.planningTimezone}
                        onAction={handleWorkspaceSearchAction}
                      />
                    ) : (
                      <SettingsSearch
                        groups={searchableSettingsNavigation(
                          user.canManageInvitations === true,
                          access,
                        )}
                      />
                    )
                  }
                  attention={
                    activeWorkspace && activeWorkspace.id !== "today" ? (
                      <ReviewNavigation workspace={activeWorkspace.id} />
                    ) : null
                  }
                />
              ) : shellPathname === "/settings" ? (
                <WorkspaceAppBar
                  actionsRef={setChatTriggerTarget}
                  workspace="account"
                  identity={
                    isMobileWorkspaceDock ? (
                      <WorkspaceSwitcher
                        compact
                        onNavigate={closeMobileMenu}
                        pathname={location.pathname}
                        user={user}
                        weather={weather.data}
                      />
                    ) : null
                  }
                  title={
                    <WorkspaceTitleSentence>
                      <WorkspaceHeaderControlsSlot placement="title" />
                    </WorkspaceTitleSentence>
                  }
                />
              ) : (
                <WorkspaceAppBarForRoute
                  actionsRef={setChatTriggerTarget}
                  workspaceSwitcher={
                    isMobileWorkspaceDock ? (
                      <WorkspaceSwitcher
                        compact
                        onNavigate={closeMobileMenu}
                        pathname={location.pathname}
                        user={user}
                        weather={weather.data}
                      />
                    ) : !hasGlass() && shellPathname === "/today" && railCollapsed ? (
                      <div ref={compactSwitcher}>
                        <WorkspaceSwitcher
                          compact
                          onShowRail={() => updateRailCollapsed(false)}
                          onNavigate={closeMobileMenu}
                          pathname={shellPathname}
                          user={user}
                          weather={weather.data}
                        />
                      </div>
                    ) : null
                  }
                  onCalendarToday={() => setCalendarTodaySnap((current) => current + 1)}
                  pageTitle={pageTitle}
                  pathname={shellPathname}
                  setEditor={setEditor}
                  todayBrief={todayBrief.data}
                  user={user}
                />
              )
            }
          >
            <main
              className={`content${!navigationSection && isSpatialCalendar ? " content--calendar" : !navigationSection && isMailInbox ? " content--mail" : ""}`}
              id="main-content"
              data-fading-scroll={isTodayWorkspace || isMessageView ? "" : undefined}
            >
              <div className="workspace-stage">
                <div
                  className="workspace-route"
                  data-direction={routeDirection}
                  key={activeWorkspace?.path ?? location.pathname}
                >
                  {!navigationSection && pageTitle && navigationOwner.kind !== "account-utility" ? (
                    <h1 className="sr-only">{pageTitle}</h1>
                  ) : null}
                  {navigationSection ? (
                    <WorkspaceNavigationPage
                      section={navigationSection.id}
                      shortcuts={
                        hasMobileAppBar
                          ? sectionPages
                              .filter((page) => page.kind === "destination")
                              .map((page) => page.id)
                          : []
                      }
                    >
                      {sectionOwner === "tasks" ? (
                        <TasksSidebar onNavigate={closeMobileMenu} />
                      ) : sectionOwner === "mail" ? (
                        <MailFeatureSidebar onNavigate={closeMobileMenu} />
                      ) : sectionOwner === "finances" ? (
                        <FinanceSidebarNavigation
                          ownerId={user.id}
                          sessionKey={financeUnreadSessionKey}
                          onNavigate={closeMobileMenu}
                          reviewCount={financeInbox.data?.remainingWork.count ?? 0}
                          section={activeFinanceSection}
                        />
                      ) : (
                        <SettingsSidebarNavigation
                          canManageInvitations={user.canManageInvitations === true}
                          onNavigate={closeMobileMenu}
                          section={activeSettingsSection}
                          workspaceActions={workspaceSettingsActions}
                          counts={settingsCounts}
                        />
                      )}
                    </WorkspaceNavigationPage>
                  ) : (
                    <ChatInfoSlot.Provider value={isMessageView ? chatTriggerTarget : null}>
                      <WorkspaceRoutes
                        calendarTodaySnap={calendarTodaySnap}
                        calendars={calendars.data ?? []}
                        deviceWeatherLocation={deviceWeatherLocation}
                        setEditor={setEditor}
                        todayBrief={todayBrief}
                        user={user}
                        weather={weather}
                      />
                    </ChatInfoSlot.Provider>
                  )}
                </div>
              </div>
            </main>
          </WorkspaceLayout>
        </ReviewsInChat.Provider>
        {hasGlass() &&
          !isMobileWorkspaceDock &&
          sidebarMode &&
          chatTriggerTarget &&
          createPortal(
            <ActionButton
              size="icon-sm"
              variant="ghost"
              aria-label={sidebarState === "expanded" ? "Collapse sidebar" : "Expand sidebar"}
              aria-controls="app-sidebar"
              aria-expanded={sidebarState === "expanded"}
              onClick={toggleSidebar}
            >
              <PanelLeftIcon aria-hidden="true" />
            </ActionButton>,
            chatTriggerTarget,
          )}
        {hasGlass() &&
          chatTriggerTarget &&
          createPortal(
            <>
              {automationsPath && (
                <ActionButton
                  data-workspace-automations
                  size="icon"
                  variant="ghost"
                  aria-label="Workspace Automations"
                  title="Workspace Automations"
                  onClick={() => navigate(automationsPath)}
                >
                  <SparklesIcon aria-hidden />
                </ActionButton>
              )}
              <GlobalSearch
                key={user.id}
                owner={user.id}
                current={sectionOwner}
                timeZone={user.planningTimezone}
                settings={searchableSettingsNavigation(user.canManageInvitations === true, access)}
                onAction={handleWorkspaceSearchAction}
              />
            </>,
            chatTriggerTarget,
          )}
        {hasGlass() &&
          chatTriggerTarget &&
          createPortal(
            <div
              className="mac-profile-slot"
              inert={!isMobileWorkspaceDock && !railCollapsed}
              aria-hidden={!isMobileWorkspaceDock && !railCollapsed}
            >
              <MacProfile user={user} pathname={shellPathname} header />
            </div>,
            chatTriggerTarget,
          )}
        {chatOwner &&
          !isMessageView &&
          !isFinanceConversation &&
          shellPathname !== "/finances/chat" && (
            <AgentChatPane
              workspace={chatOwner}
              triggerTarget={chatTriggerTarget}
              reviews={
                hasGlass() &&
                !isMobileWorkspaceDock &&
                (isLocalChatDemo(user.email) ? (
                  <DemoChatReviews userId={user.id} timeZone={user.planningTimezone} />
                ) : (
                  <ChatReviews userId={user.id} />
                ))
              }
              content={
                sectionOwner === "mail" ? (
                  <Suspense fallback={<PageLoading workspace="mail" />}>
                    <MailChatPane
                      key={user.id}
                      ownerId={user.id}
                      timeZone={user.planningTimezone}
                    />
                  </Suspense>
                ) : chatOwner === "finances" ? (
                  <div className="flex min-h-0 flex-1 flex-col">
                    <Suspense fallback={<PageLoading workspace="finances" />}>
                      <FinanceConversationPage embedded key={user.id} ownerId={user.id} />
                    </Suspense>
                  </div>
                ) : (
                  expoWorkspace?.manager()
                )
              }
              demo={isLocalChatDemo(user.email)}
              key={user.id}
              userId={user.id}
              timeZone={user.planningTimezone}
            />
          )}
        {editor?.kind === "reminder" && (
          <ReminderDialog close={() => setEditor(null)} reminder={editor.reminder} user={user} />
        )}
        {editor?.kind === "task" && (
          <TaskDialog
            close={() => setEditor(null)}
            task={editor.task}
            user={user}
            placement={editor.placement}
          />
        )}
        {editor?.kind === "event" && editor.event && editor.mode !== "edit" && (
          <EventInspector
            calendars={calendars.data ?? []}
            close={() => setEditor(null)}
            edit={() =>
              setEditor({ event: editor.event as CalendarEvent, kind: "event", mode: "edit" })
            }
            event={editor.event}
            user={user}
          />
        )}
        {editor?.kind === "event" && (!editor.event || editor.mode === "edit") && (
          <EventDialog
            // Each editor request is its own dialog: a quick-add while an event is open must
            // never inherit that event and save onto it.
            key={editorInstanceKey(editor)}
            calendars={calendars.data ?? []}
            close={() => setEditor(null)}
            event={editor.event}
            onSaved={returnToOccurrence}
            user={user}
            {...(editor.draft ? { draft: editor.draft } : {})}
          />
        )}
        {editor?.kind === "calendar" && (
          <CalendarDialog close={() => setEditor(null)} user={user} />
        )}
      </div>
    </ShadcnSidebarProvider>
  );
}

function LegacyReviewRedirect({ workspace }: { workspace: "mail" | "calendar" | "finances" }) {
  const [params] = useSearchParams();
  const item = params.get("item") ?? params.get("case");
  const question = params.get("question");
  const approval = params.get("approval");
  const contextual = params.get("contextualQuestion");
  const id = item
    ? `finance-review:${item}`
    : contextual
      ? `finance-contextual:${contextual}`
      : question
        ? `${workspace === "mail" ? "mail-question" : "finance-question"}:${question}`
        : approval
          ? `finance-approval:${approval}`
          : "open";
  return <Navigate replace to={`/${workspace}?review=${encodeURIComponent(id)}`} />;
}

function WorkspaceRoutes({
  calendarTodaySnap,
  calendars,
  deviceWeatherLocation,
  setEditor,
  todayBrief,
  user,
  weather,
}: {
  calendarTodaySnap: number;
  calendars: Calendar[];
  deviceWeatherLocation: DeviceWeatherLocation;
  setEditor: (editor: Editor) => void;
  todayBrief: Pick<
    UseQueryResult<DailyBrief>,
    "data" | "error" | "isError" | "isPending" | "refetch"
  >;
  user: User;
  weather: {
    data: WeatherSnapshot | undefined;
    isError: boolean;
    isPending: boolean;
  };
}) {
  const expo = useExpoWorkspace();
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  const path = normalizeShellPathname(location.pathname);
  if (hasGlass()) {
    if (path === "/finances/setup" || path === "/finances/profile") {
      params.set("page", "finances");
      params.delete("subpage");
      const section = path === "/finances/profile" ? "profile" : params.get("section");
      params.delete("section");
      if (section) params.set("financeSection", section);
      return <Navigate replace to={`/settings?${params}${location.hash}`} />;
    }
    if (
      path.endsWith("/messages") ||
      path === "/agent-chat" ||
      path === "/finances/chat" ||
      (path === "/finances/assistant" && params.get("view") === "Conversation")
    ) {
      const channel = path === "/messages" ? params.get("workspace") : path.split("/")[1];
      const destination = workspaceShortcuts.find((item) => item.id === channel);
      return (
        <Navigate
          replace
          to={
            destination?.id === "finances"
              ? embeddedFinanceChatPath(params, location.hash)
              : workspaceLanding(destination?.path ?? "/today")
          }
          state={{ revealChat: true }}
        />
      );
    }
  }
  const routes = (
    <Routes>
      {(["calendar", "mail", "tasks", "finances"] as const).map((workspace) => (
        <Route
          key={workspace}
          path={`/${workspace}/decisions`}
          element={
            workspace === "mail" ? (
              <>
                <ManagedMailPage
                  view="decisions"
                  inactiveFallback={
                    isLocalChatDemo(user.email) ? null : <Navigate replace to="/mail?review=open" />
                  }
                />
                {isLocalChatDemo(user.email) ? (
                  <DemoDecisions
                    userId={user.id}
                    timeZone={user.planningTimezone}
                    workspace="mail"
                  />
                ) : (
                  <ShadcnButton asChild variant="ghost">
                    <Link to="/mail?review=open">Review Mail rules and other requests</Link>
                  </ShadcnButton>
                )}
              </>
            ) : isLocalChatDemo(user.email) ? (
              <DemoDecisions
                key={user.id}
                userId={user.id}
                timeZone={user.planningTimezone}
                workspace={workspace}
              />
            ) : (
              <Navigate replace to={`/${workspace}?review=open`} />
            )
          }
        />
      ))}
      <Route
        path="/today"
        element={
          <TodayPage
            brief={todayBrief}
            calendars={calendars}
            deviceWeatherLocation={deviceWeatherLocation}
            setEditor={setEditor}
            user={user}
            weather={weather}
          />
        }
      />
      <Route
        path="/calendar"
        element={<CalendarPage setEditor={setEditor} todaySnap={calendarTodaySnap} user={user} />}
      />
      <Route path="/calendar/review" element={<LegacyReviewRedirect workspace="calendar" />} />
      <Route
        path="/reminders"
        element={
          <TasksWorkspacePage
            onEdit={(task) => setEditor({ kind: "task", task })}
            onEditReminder={(reminder) => setEditor({ kind: "reminder", reminder })}
            timeZone={user.planningTimezone}
          />
        }
      />
      <Route
        path="/tasks"
        element={
          <TasksWorkspacePage
            onEdit={(task) => setEditor({ kind: "task", task })}
            onEditReminder={(reminder) => setEditor({ kind: "reminder", reminder })}
            timeZone={user.planningTimezone}
          />
        }
      />
      <Route path="/mail" element={<MailFeaturePage user={user} />} />
      <Route path="/mail/review" element={<LegacyReviewRedirect workspace="mail" />} />
      <Route
        path="/automations"
        element={<Navigate replace to="/settings?page=security&subpage=workspace-access" />}
      />
      <Route path="/activity" element={<LegacySettingsRedirect section="activity" />} />
      <Route
        path="/reviews"
        element={
          isLocalChatDemo(user.email) ? (
            <DemoDecisions key={user.id} userId={user.id} timeZone={user.planningTimezone} />
          ) : (
            <Navigate replace to="/settings?page=profile" />
          )
        }
      />
      <Route path="/goals" element={<LegacySettingsRedirect section="goals" />} />
      <Route path="/motives" element={<LegacySettingsRedirect section="motives" />} />
      <Route path="/finances/review/*" element={<LegacyReviewRedirect workspace="finances" />} />
      <Route
        path="/finances/profile"
        element={<Navigate replace to="/settings?page=finances#guidance" />}
      />
      <Route
        path="/finances/*"
        element={
          <Suspense fallback={<PageLoading workspace="finances" />}>
            <FinanceWorkspacePage ownerId={user.id} />
          </Suspense>
        }
      />
      {(["mail", "tasks", "calendar", "finances"] as const).map((workspace) => (
        <Route
          key={workspace}
          path={`/${workspace}/messages`}
          element={<LegacyMessagesRedirect workspace={workspace} />}
        />
      ))}
      <Route
        path="/messages"
        element={
          isLocalChatDemo(user.email) ? (
            <DemoConversation key={user.id} userId={user.id} timeZone={user.planningTimezone} />
          ) : (
            <TextConversation key={user.id} userId={user.id} timeZone={user.planningTimezone} />
          )
        }
      />
      <Route path="/settings" element={<SettingsPage setEditor={setEditor} user={user} />} />
      <Route path="*" element={<Navigate replace to="/today" />} />
    </Routes>
  );
  const compatibility = (
    <Suspense fallback={<PageLoading workspace={compatibilitySkeleton(location.pathname)} />}>
      {routes}
    </Suspense>
  );
  if (!expo) return compatibility;
  return (
    <>
      <div className={expo.active ? "expo-workspace-content" : undefined} hidden={!expo.active}>
        {expo.workspace.render(expo.active)}
      </div>
      {!expo.owned && compatibility}
    </>
  );
}

/** The skeleton shown while a compatibility page's chunk loads. */
function compatibilitySkeleton(pathname: string): WorkspaceSkeletonKind {
  const workspace = pathname.split("/")[1];
  return workspace === "reminders"
    ? "tasks"
    : ((["calendar", "finances", "mail", "tasks", "today"] as const).find(
        (kind) => kind === workspace,
      ) ?? "generic");
}

function LegacyMessagesRedirect({ workspace }: { workspace: string }) {
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  params.set("workspace", workspace);
  return <Navigate replace to={`/messages?${params}${location.hash}`} />;
}

function LegacySettingsRedirect({ section }: { section: SettingsSectionId }) {
  const location = useLocation();
  // Go straight to the canonical page, keeping the remaining query and the fragment.
  const search = new URLSearchParams(settingsPath(section).split("?")[1]);
  const rest = new URLSearchParams(location.search);
  for (const key of ["section", "page", "subpage"]) rest.delete(key);
  for (const [key, value] of rest) search.append(key, value);
  return <Navigate replace to={`/settings?${search}${location.hash}`} />;
}

function SidebarNavigationItem({
  contextMenu,
  badge,
  count,
  icon: Icon,
  isActive: explicitIsActive,
  label,
  onNavigate,
  path,
}: NavigationItemDefinition & {
  isActive?: boolean;
  onNavigate: () => void;
  contextMenu?: ReactNode;
}) {
  const location = useLocation();
  const isActive = explicitIsActive ?? location.pathname === path;
  const workspaceId = workspaceIdForPath(path);
  const row = (
    <ShadcnSidebarMenuItem>
      <ShadcnSidebarMenuButton
        className={badge || count !== undefined ? "sidebar-item-with-meta" : undefined}
        asChild
        isActive={isActive}
        tooltip={label}
      >
        <Link onClick={onNavigate} to={path} aria-current={isActive ? "page" : undefined}>
          {workspaceId ? (
            <WorkspaceIcon size="sm" workspace={workspaceId} />
          ) : (
            <NavigationIcon active={isActive} fallback={Icon} label={label} />
          )}
          <span>{label}</span>
        </Link>
      </ShadcnSidebarMenuButton>
      <SidebarItemMeta attention={Boolean(badge)} count={count} label={label} />
    </ShadcnSidebarMenuItem>
  );
  return contextMenu ? (
    <ContextMenu>
      <ContextMenuTrigger asChild>{row}</ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuLabel>{label}</ContextMenuLabel>
        <ContextMenuSeparator />
        {contextMenu}
      </ContextMenuContent>
    </ContextMenu>
  ) : (
    row
  );
}

const navigationIcons = {
  Profile: UserCircleIcon,
  "Security & Access": LockIcon,
  "Activity Log": PulseIcon,
  Account: UserCircleIcon,
  "Connected Agents": PlugIcon,
  Calendar: CalendarIcon,
  Calendars: CalendarIcon,
  Connections: CloudIcon,
  Finances: BankIcon,
  Goals: TargetIcon,
  Invitations: UsersIcon,
  Mail: MailIcon,
  Motives: CompassIcon,
  Reminders: CheckSquareIcon,
  Sessions: LockIcon,
  Settings: SettingsIcon,
  Tasks: ListChecksIcon,
  Today: HouseIcon,
  Wallpaper: ImageIcon,
  "Workspace Access": ShieldCheckIcon,
  Activity: PulseIcon,
  Reviews: ShieldCheckIcon,
} as const;

function NavigationIcon({
  active,
  fallback: OutlineIcon,
  label,
  className,
}: {
  active: boolean;
  className?: string;
  fallback: Icon;
  label: string;
}) {
  const WeightedIcon = navigationIcons[label as keyof typeof navigationIcons];
  if (WeightedIcon) {
    return (
      <WeightedIcon
        aria-hidden="true"
        className={className}
        data-navigation-icon-weight={active ? "fill" : "regular"}
        weight={active ? "Filled" : "Outline"}
      />
    );
  }
  return (
    <OutlineIcon
      aria-hidden="true"
      className={className}
      weight={active ? "Filled" : "Outline"}
      data-navigation-icon-weight={active ? "fill" : "regular"}
    />
  );
}

function useWorkspaceSearchAction(setEditor: (editor: Editor) => void) {
  const navigateSearch = useNavigate();
  return (action: SearchAction) => {
    if (action === "new-task") setEditor({ kind: "task" });
    if (action === "new-reminder") setEditor({ kind: "reminder" });
    if (action === "new-event") setEditor({ kind: "event" });
    if (action === "new-message") navigateSearch("/mail?compose=new");
    if (action === "new-transaction")
      navigateSearch("/finances/transactions#finance-add-transaction");
  };
}

function WorkspaceAppBarForRoute({
  actionsRef,
  onCalendarToday,
  pageTitle,
  pathname,
  setEditor,
  todayBrief,
  user,
  workspaceSwitcher,
}: {
  actionsRef: (element: HTMLDivElement | null) => void;
  onCalendarToday: () => void;
  pageTitle: string | null;
  pathname: string;
  setEditor: (editor: Editor) => void;
  todayBrief: DailyBrief | undefined;
  user: User;
  workspaceSwitcher: ReactNode;
}) {
  const handleSearchAction = useWorkspaceSearchAction(setEditor);
  const sharedChannel = navigationOwnerForLocation(pathname).kind === "shared-channel";
  const workspace = workspaceForLocation(pathname)?.id ?? (sharedChannel ? "messages" : "account");
  const isSpatialCalendar = pathname === "/calendar";
  const isReviewQueue = pathname.endsWith("/decisions");
  const isMessages = sharedChannel || pathname.endsWith("/messages");
  const identity = isReviewQueue ? (
    <span className="workspace-app-bar__title">{desktopPageTitle(workspace, "Needs review")}</span>
  ) : pathname === "/tasks" ? null : isSpatialCalendar ? (
    <CalendarAppBarIdentity user={user} workspaceSwitcher={null} />
  ) : pathname === "/today" ? (
    <div className="calendar-app-bar__identity-cluster">
      {hasGlass() ? (
        <span className="workspace-app-bar__title">Today</span>
      ) : todayBrief ? (
        <TodayNavigationTitle
          generatedAt={todayBrief.generatedAt}
          timeZone={user.planningTimezone}
        />
      ) : (
        <span className="workspace-app-bar__title">Today</span>
      )}
    </div>
  ) : pathname === "/mail" ? (
    <MailAppBarTitle />
  ) : (
    <span className="workspace-app-bar__title">
      {/* Account routes always supply a page title, so the workspace registry
            covers the remaining identities. */}
      {pageTitle
        ? desktopPageTitle(workspace, pageTitle)
        : workspaceDefinitions.find((item) => item.id === workspace)?.label}
    </span>
  );
  const context =
    isReviewQueue || isMessages ? null : isSpatialCalendar ? (
      <div className="calendar-header-context">
        <CalendarAppBarControls
          search={
            <WorkspaceFinder
              workspace="calendar"
              timeZone={user.planningTimezone}
              onAction={handleSearchAction}
            />
          }
          accounts={<CalendarAccountsControl />}
          onToday={onCalendarToday}
          user={user}
        />
      </div>
    ) : pathname === "/activity" ? (
      <ActivityTopbarControls />
    ) : pathname === "/reminders" ? (
      <WorkspaceFinder workspace="tasks" onAction={handleSearchAction} />
    ) : pathname === "/tasks" ? (
      <TasksAppBarControls
        timeZone={user.planningTimezone}
        search={<WorkspaceFinder workspace="tasks" onAction={handleSearchAction} />}
      />
    ) : workspace === "mail" ? (
      <MailAppBarControls
        accounts={<MailAccountsControl />}
        sync={<MailSyncButton variant={hasGlass() ? "ghost" : "outline"} />}
        search={<WorkspaceFinder workspace="mail" onAction={handleSearchAction} />}
      />
    ) : workspace === "finances" && !hasGlass() ? (
      <WorkspaceFinder workspace="finances" onAction={handleSearchAction} />
    ) : null;

  return (
    <>
      <WorkspaceAppBar
        actionsRef={actionsRef}
        compact={isMessages}
        attention={
          isSpatialCalendar ? (
            <ReviewNavigation workspace="calendar" />
          ) : workspace === "mail" || workspace === "tasks" || workspace === "finances" ? (
            <ReviewNavigation workspace={workspace} />
          ) : null
        }
        context={context}
        identity={workspaceSwitcher}
        title={
          <WorkspaceTitleSentence>
            {identity}
            <WorkspaceHeaderControlsSlot placement="title" />
          </WorkspaceTitleSentence>
        }
        workspace={workspace}
      />
      {pathname === "/reminders" && !isReviewQueue ? (
        <RemindersCreateButton onCreate={() => setEditor({ kind: "reminder" })} />
      ) : null}
      {workspace === "tasks" && pathname !== "/reminders" && !isReviewQueue && !isMessages ? (
        <TasksCreateButton
          floating
          onCreate={(placement) => setEditor({ kind: "task", ...(placement ? { placement } : {}) })}
          onCreateReminder={() => setEditor({ kind: "reminder" })}
        />
      ) : null}
    </>
  );
}

function useLogout() {
  const queryClient = useQueryClient();
  const { confirm, confirmation } = useConfirmAction();
  const logout = useFeedbackMutation({
    feedback: {
      action: "log out",
      safeToRetry: true,
      pending: "Logging out…",
      success: "Logged out.",
    },
    mutationFn: api.logout,
    onSuccess: () => {
      if (isTauri()) {
        void resetDesktopSession(queryClient);
        return;
      }
      queryClient.clear();
      window.location.assign("/");
    },
  });
  const requestLogout = () =>
    confirm({
      title: "Log out?",
      description: "You’ll be logged out on this device. You can sign in again at any time.",
      actionLabel: "Log out",
      onConfirm: () => logout.mutate(),
    });
  return { logout, confirmation, requestLogout };
}

function MacProfile({
  user,
  pathname,
  header = false,
}: {
  user: User;
  pathname: string;
  header?: boolean;
}) {
  const workspace = workspaceForPath(pathname);
  const { logout, confirmation, requestLogout } = useLogout();
  const links = [
    { label: "Settings", to: "/settings", Icon: SettingsIcon },
    ...(workspace
      ? [
          {
            label: workspace.id === "today" ? "Today Settings" : `${workspace.label} Settings`,
            to: settingsPath(workspace.id === "today" ? "rituals" : workspace.id),
            Icon: GridIcon,
          },
        ]
      : []),
    { label: "Agent Settings", to: settingsPath("agent-settings"), Icon: TargetIcon },
  ];
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <ActionButton
            className="mac-account"
            size="icon"
            variant="ghost"
            aria-label="Account menu"
          >
            <UserIcon aria-hidden="true" />
          </ActionButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          aria-label="Account menu"
          side={header ? "bottom" : "right"}
          align="end"
          sideOffset={8}
          className="mac-profile-menu"
        >
          <div className="flex items-center gap-2 px-2 py-1.5 text-sm">
            <UserIcon aria-hidden="true" />
            <span className="min-w-0" data-user-content>
              <strong className="block truncate">{user.displayName}</strong>
              <span className="block truncate text-xs text-muted-foreground">{user.email}</span>
            </span>
          </div>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => window.dispatchEvent(new Event("nohmi-reveal-chat"))}>
            <ReplyIcon aria-hidden /> Agent Chat
          </DropdownMenuItem>
          {links.map(({ label, to, Icon }) => (
            <DropdownMenuItem key={to} className={to === "/settings" ? undefined : "pl-8"} asChild>
              <Link to={to}>
                <Icon aria-hidden="true" />
                {label}
              </Link>
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem disabled={logout.isPending} onSelect={requestLogout}>
            <LogOutIcon aria-hidden="true" />
            Log out
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {confirmation}
      <MutationFeedback feedback={logout.feedback} />
    </>
  );
}

function WorkspaceRail({
  pathname,
  user,
  weather,
}: {
  pathname: string;
  user: User;
  weather: WeatherSnapshot | undefined;
}) {
  const access = useWorkspaceAccess();
  const owner = navigationOwnerForLocation(pathname);
  const glass = hasGlass();
  const pressed = useRef<HTMLAnchorElement | null>(null);
  return (
    <nav
      aria-label="Workspace navigation"
      className="workspace-rail"
      id="workspace-rail"
      onPointerLeave={() => {
        pressed.current = null;
      }}
      onPointerCancel={() => {
        pressed.current = null;
      }}
    >
      <NavigationHighlight selector='.workspace-rail__link[aria-current="page"]' />
      <div className="workspace-rail__destinations">
        {workspaceDefinitions
          .filter(({ id }) => access.includes(id))
          .map((workspace) => {
            const active = owner.kind === "workspace" && owner.workspace === workspace.id;
            const Icon =
              workspace.id === "today"
                ? todayWeatherIcon(weather, user.planningTimezone)
                : workspace.icon;
            return (
              <Tooltip key={workspace.id}>
                <TooltipTrigger asChild>
                  <ShadcnButton
                    asChild
                    className="workspace-rail__link"
                    size="icon"
                    variant={active ? "secondary" : "ghost"}
                  >
                    <Link
                      aria-current={active ? "page" : undefined}
                      aria-label={workspace.label}
                      data-workspace={workspace.id}
                      draggable={glass ? false : undefined}
                      onPointerDown={(event) => {
                        pressed.current =
                          glass &&
                          event.button === 0 &&
                          !event.metaKey &&
                          !event.ctrlKey &&
                          !event.shiftKey &&
                          !event.altKey
                            ? event.currentTarget
                            : null;
                      }}
                      onPointerUp={(event) => {
                        const start = pressed.current;
                        pressed.current = null;
                        if (start && start !== event.currentTarget && event.button === 0)
                          event.currentTarget.click();
                      }}
                      to={workspaceLanding(workspace.path)}
                    >
                      <Icon aria-hidden="true" weight={active ? "Filled" : "Outline"} />
                    </Link>
                  </ShadcnButton>
                </TooltipTrigger>
                <TooltipContent side="right">{workspace.label}</TooltipContent>
              </Tooltip>
            );
          })}
      </div>
      <div className="workspace-rail__settings flex flex-col gap-2">
        {glass ? (
          <MacProfile user={user} pathname={pathname} />
        ) : (
          <>
            {access.full ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <ShadcnButton
                    asChild
                    className="workspace-rail__link"
                    size="icon"
                    variant={owner.kind === "shared-channel" ? "secondary" : "ghost"}
                  >
                    <Link
                      aria-current={owner.kind === "shared-channel" ? "page" : undefined}
                      aria-label="Messages"
                      to="/messages"
                    >
                      <ReplyIcon aria-hidden="true" />
                    </Link>
                  </ShadcnButton>
                </TooltipTrigger>
                <TooltipContent side="right">Messages</TooltipContent>
              </Tooltip>
            ) : null}
            <Tooltip>
              <TooltipTrigger asChild>
                <ShadcnButton
                  asChild
                  className="workspace-rail__link"
                  size="icon"
                  variant={owner.kind === "account-utility" ? "secondary" : "ghost"}
                >
                  <Link
                    aria-current={owner.kind === "account-utility" ? "page" : undefined}
                    aria-label="Settings"
                    to="/settings"
                  >
                    <SettingsIcon aria-hidden="true" />
                  </Link>
                </ShadcnButton>
              </TooltipTrigger>
              <TooltipContent side="right">Settings</TooltipContent>
            </Tooltip>
          </>
        )}
      </div>
    </nav>
  );
}

function WorkspaceSwitcher({
  compact = false,
  onShowRail,
  onNavigate,
  pathname,
  user,
  weather: currentWeather,
}: {
  compact?: boolean;
  onShowRail?: () => void;
  onNavigate: () => void;
  pathname: string;
  user: User;
  weather: WeatherSnapshot | undefined;
}) {
  const access = useWorkspaceAccess();
  const available = workspaceShortcuts.filter(({ id }) => access.includes(id));
  const workspace = workspaceForPath(pathname);
  const isSettings = pathname === "/settings";
  const section =
    pathname === "/messages" ? "Messages" : isSettings ? "Settings" : (workspace?.label ?? "nohmi");
  const activeWorkspaceId = workspace ? workspaceIdForPath(workspace.path) : undefined;
  const CurrentWorkspaceIcon = isSettings
    ? SettingsIcon
    : workspace?.id === "today"
      ? todayWeatherIcon(currentWeather, user.planningTimezone)
      : (workspace?.icon ?? GridIcon);

  const navigate = useNavigate();
  // Showing the rail moves focus into it; the menu must not then return focus to its trigger.
  const showingRail = useRef(false);
  if (hasGlass()) {
    const go = (path: string) => () => {
      onNavigate();
      navigate(path);
    };
    return (
      <ActionButton
        aria-label="Switch workspace"
        aria-haspopup="menu"
        className="sidebar__workspace-trigger workspace-navigation-item"
        data-compact={compact || undefined}
        size={compact ? "icon" : "default"}
        variant="secondary"
        onClick={(event) =>
          void showGlassMenu(event.currentTarget, [
            ...available.map(({ label, path, id }) => ({
              label,
              active: workspace?.id === id,
              workspace: id,
              run: go(workspaceLanding(path)),
            })),
            ...(onShowRail ? [null, { label: "Show workspace rail", run: onShowRail }] : []),
          ])
        }
      >
        <CurrentWorkspaceIcon aria-hidden="true" weight="Filled" />
        {!compact && section}
      </ActionButton>
    );
  }
  return (
    <ShadcnSidebarMenu>
      <ShadcnSidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <ActionButton
              aria-label="Switch workspace"
              data-compact={compact || undefined}
              className={
                compact
                  ? "sidebar__workspace-trigger workspace-navigation-item"
                  : "sidebar__workspace-trigger w-full justify-start"
              }
              data-workspace={compact ? workspace?.id : undefined}
              data-active={compact ? "true" : undefined}
              size={compact ? "icon" : "default"}
              variant="secondary"
            >
              {compact ? (
                <CurrentWorkspaceIcon aria-hidden="true" weight="Filled" />
              ) : isSettings ? (
                <SettingsIcon aria-hidden="true" />
              ) : activeWorkspaceId ? (
                <WorkspaceIcon size="sm" workspace={activeWorkspaceId} />
              ) : workspace?.id === "today" ? (
                <TodayWorkspaceIcon timeZone={user.planningTimezone} weather={currentWeather} />
              ) : (
                <LogoMark compact />
              )}
              {!compact ? <span>{section}</span> : null}
              {!compact ? (
                <ChevronDownIcon aria-hidden="true" className="ml-auto" data-icon="inline-end" />
              ) : null}
            </ActionButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="start"
            aria-label="Switch workspace"
            className={compact ? "w-56" : "w-[--radix-popper-anchor-width]"}
            onCloseAutoFocus={(event) => {
              if (!showingRail.current) return;
              showingRail.current = false;
              event.preventDefault();
            }}
          >
            {access.full ? (
              <>
                <DropdownMenuGroup>
                  <WorkspaceMenuItem
                    item={workspaceShortcuts[0] as WorkspaceDefinition}
                    onNavigate={onNavigate}
                    pathname={pathname}
                    timeZone={user.planningTimezone}
                    weather={currentWeather}
                  />
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
              </>
            ) : null}
            <DropdownMenuGroup>
              {available
                .filter(({ id }) => id !== "today")
                .map((item) => (
                  <WorkspaceMenuItem
                    item={item}
                    key={item.path}
                    onNavigate={onNavigate}
                    pathname={pathname}
                    timeZone={user.planningTimezone}
                    weather={currentWeather}
                  />
                ))}
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              {access.full ? (
                <DropdownMenuItem asChild>
                  <Link
                    to="/messages"
                    onClick={onNavigate}
                    aria-current={pathname === "/messages" ? "page" : undefined}
                  >
                    <textingSettingsNavigationItem.icon aria-hidden="true" />
                    <span>Messages</span>
                  </Link>
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuItem asChild>
                <Link
                  aria-current={isSettings ? "page" : undefined}
                  aria-label="Settings"
                  onClick={onNavigate}
                  to="/settings"
                >
                  <SettingsIcon aria-hidden="true" weight={isSettings ? "Filled" : "Outline"} />
                  <span className="workspace-navigation-item__label">
                    <span>Settings</span>
                    {isSettings ? (
                      <span className="workspace-navigation-item__current">current workspace</span>
                    ) : null}
                  </span>
                  {isSettings ? <CheckIcon aria-hidden="true" className="ml-auto" /> : null}
                </Link>
              </DropdownMenuItem>
            </DropdownMenuGroup>
            {onShowRail ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onSelect={() => {
                    showingRail.current = true;
                    onShowRail();
                  }}
                >
                  Show workspace rail
                </DropdownMenuItem>
              </>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      </ShadcnSidebarMenuItem>
    </ShadcnSidebarMenu>
  );
}

function WorkspaceMenuItem({
  item,
  onNavigate,
  pathname,
  timeZone,
  weather,
}: {
  item: WorkspaceDefinition;
  onNavigate: () => void;
  pathname: string;
  timeZone: string;
  weather: WeatherSnapshot | undefined;
}) {
  const { label, path } = item;
  const Icon = item.id === "today" ? todayWeatherIcon(weather, timeZone) : item.icon;
  const isActive = workspaceForPath(pathname)?.path === path;
  return (
    <div className="workspace-picker-row" data-active={isActive || undefined}>
      <DropdownMenuItem asChild>
        <Link
          aria-current={isActive ? "page" : undefined}
          aria-label={label}
          className="workspace-navigation-item"
          data-workspace={item.id}
          data-active={isActive ? "true" : undefined}
          onClick={onNavigate}
          to={path}
        >
          <Icon aria-hidden="true" weight={isActive ? "Filled" : "Outline"} />
          <span className="workspace-navigation-item__label">
            <span>{label}</span>
            {isActive ? (
              <span className="workspace-navigation-item__current">current workspace</span>
            ) : null}
          </span>
        </Link>
      </DropdownMenuItem>
      {item.id !== "today" ? (
        <DropdownMenuItem asChild>
          <Link
            className="workspace-picker-settings"
            aria-label={`${label} settings`}
            to={settingsPath(item.id)}
            onClick={onNavigate}
          >
            <SettingsIcon aria-hidden="true" />
          </Link>
        </DropdownMenuItem>
      ) : null}
    </div>
  );
}

/** After the Today ritual card leaves, focus returns to the page content, never the body. */
function focusTodayContent() {
  const main = document.getElementById("main-content");
  if (!main) return;
  // Focusable only while focus is placed here, so a mouse click never focuses <main>.
  main.tabIndex = -1;
  main.addEventListener("blur", () => main.removeAttribute("tabindex"), { once: true });
  main.focus({ preventScroll: true });
}

function TodayWeatherCard({
  weather,
  generatedAt,
  user,
  deviceWeatherLocation,
}: Pick<ComponentProps<typeof TodayPage>, "weather" | "user" | "deviceWeatherLocation"> & {
  generatedAt: string;
}) {
  return (
    <section aria-label="Weather" className="today-weather">
      {weather.data ? (
        <WeatherConditionsPopoverContent
          weather={weather.data}
          generatedAt={generatedAt}
          planningTimezone={user.planningTimezone}
          WeatherIcon={todayWeatherIcon(weather.data, user.planningTimezone)}
          alertDescription={weather.data.alerts.map((alert) => alert.label).join(" · ")}
        />
      ) : (
        <TodayConditions
          deviceWeatherLocation={deviceWeatherLocation}
          savedLocation={user.homeLocation}
          weather={weather}
        />
      )}
    </section>
  );
}
function TodayPage({
  brief,
  calendars,
  deviceWeatherLocation,
  setEditor,
  user,
  weather,
}: {
  brief: Pick<UseQueryResult<DailyBrief>, "data" | "error" | "isError" | "isPending" | "refetch">;
  calendars: Calendar[];
  deviceWeatherLocation: DeviceWeatherLocation;
  setEditor: (editor: Editor) => void;
  user: User;
  weather: {
    data: WeatherSnapshot | undefined;
    isError: boolean;
    isPending: boolean;
  };
}) {
  const mobile = useMediaQuery("(max-width: 767px)");
  const [scheduleExpanded, setScheduleExpanded] = useState<boolean | null>(null);
  const expanded = scheduleExpanded ?? (!mobile && !hasGlass());
  const scheduleCard = useRef<HTMLDivElement>(null);
  const lastHeight = useRef(0);
  useLayoutEffect(() => {
    const card = scheduleCard.current;
    if (!card || !lastHeight.current || !card.animate) return;
    const start = lastHeight.current;
    lastHeight.current = 0;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const animation = card.animate(
      [
        { height: `${start}px`, overflow: "clip" },
        { height: `${card.offsetHeight}px`, overflow: "clip" },
      ],
      { duration: expanded ? 280 : 220, easing: "cubic-bezier(0.2,0,0,1)" },
    );
    return () => animation.cancel();
  }, [expanded]);
  if (brief.isError && !brief.data)
    return <InlineError error={brief.error} retry={brief.refetch} />;
  if (brief.isPending || !brief.data) return <PageLoading workspace="today" />;
  const agenda = brief.data;
  const calendarColorsById = new Map(
    calendars.map((calendar) => [calendar.id, calendar.color] as const),
  );
  const currentTime = new Date(agenda.generatedAt);
  const today = localDateAt(currentTime, user.planningTimezone);
  const overdueReminders = agenda.overdue.filter((reminder) => reminder.completedAt === null);
  const todayReminders = agenda.today.filter((reminder) => reminder.completedAt === null);
  const openTasks = agenda.tasks.filter(
    (task) => task.lifecycle === "open" && task.deletedAt === null,
  );
  const { overdue: overdueTasks, today: todayTasks } = selectTodayTasks(
    openTasks,
    currentTime,
    user.planningTimezone,
  );
  const remainingTimedEvents = Array.from(
    new Map(
      [...agenda.now, ...(agenda.next ? [agenda.next] : []), ...agenda.laterToday]
        .filter(
          (event) => !event.allDay && new Date(event.endsAt).getTime() > currentTime.getTime(),
        )
        .map((event) => [event.id, event] as const),
    ).values(),
  ).sort((left, right) => new Date(left.startsAt).getTime() - new Date(right.startsAt).getTime());
  const scheduledTasksToday = openTasks.filter((task) => {
    if (!task.scheduledAt) return false;
    const endsAt = scheduledTaskEndsAt(task);
    return (
      sameLocalDate(localDateAt(new Date(task.scheduledAt), user.planningTimezone), today) &&
      endsAt.getTime() > currentTime.getTime()
    );
  });
  const timelineItems: TodayTimelineItem[] = [
    ...remainingTimedEvents.map((event) => ({
      allDay: false as const,
      endsAt: event.endsAt,
      id: `event:${event.id}`,
      material: { event, kind: "event" as const },
      startsAt: event.startsAt,
    })),
    ...scheduledTasksToday.map((task) => ({
      allDay: false as const,
      endsAt: scheduledTaskEndsAt(task).toISOString(),
      id: `task:${task.id}`,
      material: { kind: "task" as const, task },
      startsAt: task.scheduledAt as string,
    })),
  ].sort((left, right) => new Date(left.startsAt).getTime() - new Date(right.startsAt).getTime());
  const ongoingEventCount = timelineItems.filter(
    (item) =>
      new Date(item.startsAt).getTime() <= currentTime.getTime() &&
      new Date(item.endsAt).getTime() > currentTime.getTime(),
  ).length;
  const eventsLeftToday = timelineItems.length - ongoingEventCount;
  const eventSummary =
    timelineItems.length === 0
      ? "Nothing scheduled today"
      : `${timelineItems.length} total ${timelineItems.length === 1 ? "event" : "events"}, ${eventsLeftToday} left today${ongoingEventCount > 0 ? `, ${ongoingEventCount} ongoing` : ""}`;
  const nextItem = timelineItems[0];
  const demo = isLocalChatDemo(user.email);
  const conditions = (
    <TodayWeatherCard
      weather={weather}
      generatedAt={agenda.generatedAt}
      user={user}
      deviceWeatherLocation={deviceWeatherLocation}
    />
  );
  const schedule = (
    <section className="day-column">
      <ShadcnCollapsible
        open={expanded}
        onOpenChange={(open) => {
          lastHeight.current = scheduleCard.current?.getBoundingClientRect().height ?? 0;
          setScheduleExpanded(open);
        }}
        aria-label="Today's calendar"
        role="region"
        className="today-schedule"
      >
        <div ref={scheduleCard} className="schedule-card">
          <TodayCardHeader>
            <div
              className={
                hasGlass()
                  ? "today-section-label"
                  : "settings-subsection__label today-section-label"
              }
            >
              <h2>{hasGlass() ? "Schedule" : "schedule"}</h2>
              <ShadcnCollapsibleTrigger asChild>
                <ActionButton
                  variant="ghost"
                  size="icon-sm"
                  className="today-schedule-toggle"
                  aria-label={expanded ? "Collapse schedule" : "Expand schedule"}
                >
                  <ChevronDownIcon aria-hidden />
                </ActionButton>
              </ShadcnCollapsibleTrigger>
            </div>
          </TodayCardHeader>
          <ShadcnCard className="today-section-card">
            <ShadcnCardContent className="today-section-content">
              {timelineItems.length > 0 ? (
                <p className="today-section-summary">{eventSummary}</p>
              ) : null}
              {!expanded ? (
                <>
                  {agenda.allDay.map((event) => (
                    <TodayAllDayEventCard
                      key={event.id}
                      calendarColor={calendarColorsById.get(event.calendarId)}
                      event={event}
                      onEdit={() => setEditor({ event, kind: "event" })}
                      timeZone={user.planningTimezone}
                    />
                  ))}
                  {nextItem ? (
                    <button
                      type="button"
                      className="today-schedule-preview"
                      data-user-content
                      onClick={() =>
                        setEditor(
                          nextItem.material.kind === "event"
                            ? { kind: "event", event: nextItem.material.event }
                            : { kind: "task", task: nextItem.material.task },
                        )
                      }
                    >
                      <time dateTime={nextItem.startsAt}>
                        {formatTime(nextItem.startsAt, user.planningTimezone)} –{" "}
                        {formatTime(nextItem.endsAt, user.planningTimezone)}
                      </time>
                      <strong>
                        {nextItem.material.kind === "event"
                          ? nextItem.material.event.title
                          : nextItem.material.task.title}
                      </strong>
                    </button>
                  ) : agenda.allDay.length ? null : (
                    <DataViewEmpty
                      icon={CalendarIcon}
                      title="nothing else scheduled today"
                      description="your schedule is clear"
                    />
                  )}
                </>
              ) : null}
              <ShadcnCollapsibleContent>
                {agenda.allDay.length > 0 ? (
                  <section aria-label="All-day occasions" className="today-all-day-strip">
                    <ShadcnItemGroup className="today-all-day-strip__events">
                      {agenda.allDay.map((event) => (
                        <TodayAllDayEventCard
                          calendarColor={calendarColorsById.get(event.calendarId)}
                          event={event}
                          key={event.id}
                          onEdit={() => setEditor({ event, kind: "event" })}
                          timeZone={user.planningTimezone}
                        />
                      ))}
                    </ShadcnItemGroup>
                  </section>
                ) : null}
                {timelineItems.length > 0 ? (
                  <TodayTimeline
                    calendars={calendars}
                    calendarColorsById={calendarColorsById}
                    currentTime={currentTime}
                    items={timelineItems}
                    onEditTask={(task) => setEditor({ kind: "task", task })}
                    timeZone={user.planningTimezone}
                  />
                ) : (
                  <DataViewEmpty
                    icon={CalendarIcon}
                    title="nothing else scheduled today"
                    description="your schedule is clear"
                  />
                )}
              </ShadcnCollapsibleContent>
            </ShadcnCardContent>
          </ShadcnCard>
        </div>
      </ShadcnCollapsible>
    </section>
  );
  const tasks = (
    <aside aria-labelledby="today-queue-title" className="today-queue">
      {!demo && !hasGlass() && conditions}
      <TodayCommitmentList
        overdueReminders={overdueReminders}
        overdueTasks={overdueTasks}
        now={agenda.generatedAt}
        setEditor={setEditor}
        timeZone={user.planningTimezone}
        todayReminders={todayReminders}
        todayTasks={todayTasks}
      />
    </aside>
  );
  const feedback = <QueryFeedback query={brief} title="Couldn’t refresh today’s plan." staleOnly />;
  if (hasGlass())
    return (
      <>
        {feedback}
        <MacDashboard
          key={user.id}
          owner={user.id}
          zone={user.planningTimezone}
          weather={weather.data}
          ritual={<DueRitualCard externalHeading userId={user.id} onSettled={focusTodayContent} />}
        >
          {{ schedule, tasks, weather: conditions }}
        </MacDashboard>
      </>
    );
  if (demo)
    return (
      <>
        {feedback}
        <DueRitualCard key={user.id} userId={user.id} onSettled={focusTodayContent} />
        <DemoCardDashboard
          key={`dashboard-${user.id}`}
          userId={user.id}
          timeZone={user.planningTimezone}
          decisions={<DemoDecisions stack userId={user.id} timeZone={user.planningTimezone} />}
          schedule={schedule}
          tasks={tasks}
          weather={conditions}
        />
      </>
    );
  return (
    <div className="today-layout" data-page="today">
      {feedback}
      <DueRitualCard key={user.id} userId={user.id} onSettled={focusTodayContent} />
      {schedule}
      {tasks}
    </div>
  );
}

type TodayCommitmentFilter = "all" | "tasks" | "reminders";
type TodayCommitment =
  | { kind: "task"; overdue: boolean; task: Task }
  | { kind: "reminder"; overdue: boolean; reminder: Reminder };

const todayCommitmentsPerPage = 6;

function TodayCommitmentList({
  now,
  overdueReminders,
  overdueTasks,
  setEditor,
  timeZone,
  todayReminders,
  todayTasks,
}: {
  now: string;
  overdueReminders: Reminder[];
  overdueTasks: Task[];
  setEditor: (editor: Editor) => void;
  timeZone: string;
  todayReminders: Reminder[];
  todayTasks: Task[];
}) {
  const [filter, setFilter] = useState<TodayCommitmentFilter>("all");
  const [requestedPage, setRequestedPage] = useState(1);
  const [period, setPeriod] = useState<CommitmentPeriod>("today");
  const today = commitmentDate(now, timeZone);
  const [custom, setCustom] = useState({ from: today, through: today });
  const preferences = useWorkspacePreferences("calendar");
  const range = commitmentRange(
    period,
    today,
    preferences.data?.preferences.weekStartsOn ?? "monday",
    custom,
  );
  const tasks = useQuery({
    queryKey: ["tasks", "today-range"],
    enabled: period !== "today",
    queryFn: () =>
      allCommitmentPages((cursor) =>
        api.listTasks({ lifecycle: "open", limit: 100, ...(cursor ? { cursor } : {}) }),
      ),
  });
  const reminders = useQuery({
    queryKey: ["reminders", "today-range"],
    enabled: period !== "today",
    queryFn: () =>
      allCommitmentPages((cursor) =>
        api.listReminders({ completed: false, limit: 100, ...(cursor ? { cursor } : {}) }),
      ),
  });
  const rangePending = period !== "today" && (tasks.isPending || reminders.isPending);
  const rangeFailed =
    period !== "today" &&
    ((tasks.isError && !tasks.data) || (reminders.isError && !reminders.data));
  const todayCommitments: TodayCommitment[] = [
    ...overdueTasks.map((task) => ({ kind: "task" as const, overdue: true, task })),
    ...overdueReminders.map((reminder) => ({
      kind: "reminder" as const,
      overdue: true,
      reminder,
    })),
    ...todayReminders.map((reminder) => ({
      kind: "reminder" as const,
      overdue: false,
      reminder,
    })),
    ...todayTasks.map((task) => ({ kind: "task" as const, overdue: false, task })),
  ];
  const commitments =
    period === "today"
      ? todayCommitments
      : scopedCommitments(
          tasks.data ?? [],
          reminders.data ?? [],
          range,
          timeZone,
          now,
          period !== "custom",
        );
  const filteredCommitments = commitments.filter((commitment) => {
    if (filter === "all") return true;
    return filter === "tasks" ? commitment.kind === "task" : commitment.kind === "reminder";
  });
  const pageCount = Math.max(1, Math.ceil(filteredCommitments.length / todayCommitmentsPerPage));
  const page = Math.min(requestedPage, pageCount);
  const pageStart = (page - 1) * todayCommitmentsPerPage;
  const visibleCommitments = filteredCommitments.slice(
    pageStart,
    pageStart + todayCommitmentsPerPage,
  );
  const selectFilter = (value: string) => {
    if (!value) return;
    setFilter(value as TodayCommitmentFilter);
    setRequestedPage(1);
  };
  const selectPage = (nextPage: number) =>
    setRequestedPage(Math.min(Math.max(nextPage, 1), pageCount));

  return (
    <>
      <TodayCardHeader>
        <CommitmentControls
          kind={filter}
          onKind={selectFilter}
          period={period}
          range={range}
          onPeriod={(value) => {
            setPeriod(value as CommitmentPeriod);
            setRequestedPage(1);
          }}
          onDates={(from, through) => {
            setCustom({ from, through });
            setPeriod("custom");
            setRequestedPage(1);
          }}
        />
      </TodayCardHeader>
      <div className="today-commitments">
        {period !== "today" ? (
          <>
            <QueryFeedback query={tasks} title="Couldn’t refresh tasks." staleOnly />
            <QueryFeedback query={reminders} title="Couldn’t refresh reminders." staleOnly />
          </>
        ) : null}
        {rangeFailed ? (
          <InlineError
            error={tasks.error ?? reminders.error}
            retry={() => {
              void tasks.refetch();
              void reminders.refetch();
            }}
          />
        ) : rangePending ? (
          <DataViewLoading label="Loading commitments" />
        ) : (
          <>
            <ShadcnScrollArea aria-label="Commitments" className="today-commitments__scroll">
              <TaskStack label="Commitments" className="today-commitments__list">
                {visibleCommitments.map((commitment) =>
                  commitment.kind === "task" ? (
                    <TodayCommitmentRow
                      key={`task:${commitment.task.id}`}
                      kind="task"
                      record={commitment.task}
                      onOpen={() => setEditor({ kind: "task", task: commitment.task })}
                      timeZone={timeZone}
                    />
                  ) : (
                    <TodayCommitmentRow
                      key={`reminder:${commitment.reminder.id}`}
                      kind="reminder"
                      record={commitment.reminder}
                      onOpen={() => setEditor({ kind: "reminder", reminder: commitment.reminder })}
                      timeZone={timeZone}
                    />
                  ),
                )}
              </TaskStack>
            </ShadcnScrollArea>
            {!visibleCommitments.length && (
              <DataViewEmpty
                icon={CircleCheckIcon}
                title="nothing in this range"
                description="choose another date range or commitment type."
              />
            )}
          </>
        )}
        {!rangePending && !rangeFailed && filteredCommitments.length > 0 ? (
          <div className="today-commitments__pagination">
            <span>
              {pageStart + 1}–
              {Math.min(pageStart + todayCommitmentsPerPage, filteredCommitments.length)} of{" "}
              {filteredCommitments.length}
            </span>
            <ShadcnPagination>
              <ShadcnPaginationContent>
                <ShadcnPaginationItem>
                  <ShadcnPaginationPrevious
                    aria-disabled={page === 1}
                    href="#"
                    onClick={(event) => {
                      event.preventDefault();
                      selectPage(page - 1);
                    }}
                    tabIndex={page === 1 ? -1 : undefined}
                    text="Prev"
                  />
                </ShadcnPaginationItem>
                {Array.from(
                  { length: Math.min(3, pageCount) },
                  (_, index) => Math.max(1, Math.min(page - 1, pageCount - 2)) + index,
                ).map((pageNumber) => (
                  <ShadcnPaginationItem key={pageNumber}>
                    <ShadcnPaginationLink
                      aria-label={`Go to page ${pageNumber}`}
                      href="#"
                      isActive={pageNumber === page}
                      onClick={(event) => {
                        event.preventDefault();
                        selectPage(pageNumber);
                      }}
                    >
                      {pageNumber}
                    </ShadcnPaginationLink>
                  </ShadcnPaginationItem>
                ))}
                <ShadcnPaginationItem>
                  <ShadcnPaginationNext
                    aria-disabled={page === pageCount}
                    href="#"
                    onClick={(event) => {
                      event.preventDefault();
                      selectPage(page + 1);
                    }}
                    tabIndex={page === pageCount ? -1 : undefined}
                  />
                </ShadcnPaginationItem>
              </ShadcnPaginationContent>
            </ShadcnPagination>
          </div>
        ) : null}
      </div>
    </>
  );
}

function TodayConditions({
  deviceWeatherLocation,
  savedLocation,
  weather,
}: {
  deviceWeatherLocation: DeviceWeatherLocation;
  savedLocation: HomeLocation | null;
  weather: {
    data: WeatherSnapshot | undefined;
    isError: boolean;
    isPending: boolean;
  };
}) {
  if (weather.data) return null;
  const description = weather.isError
    ? "Conditions are temporarily unavailable."
    : deviceWeatherLocation.status === "pending"
      ? "Finding local conditions…"
      : savedLocation
        ? `Checking ${savedLocation.label}…`
        : "Allow device location or add a saved location in Account settings.";
  return (
    <ShadcnItem className="today-conditions" size="sm">
      <ShadcnItemMedia variant="icon">
        <CloudIcon aria-hidden="true" />
      </ShadcnItemMedia>
      <ShadcnItemContent>
        <ShadcnItemTitle>Current conditions</ShadcnItemTitle>
        <ShadcnItemDescription>{description}</ShadcnItemDescription>
      </ShadcnItemContent>
      {deviceWeatherLocation.status === "pending" ||
      (savedLocation !== null && weather.isPending) ? (
        <ShadcnItemActions>
          <ShadcnBadge variant="secondary">Updating</ShadcnBadge>
        </ShadcnItemActions>
      ) : null}
    </ShadcnItem>
  );
}

function WeatherConditionsPopoverContent({
  alertDescription,
  generatedAt,
  planningTimezone,
  weather,
  WeatherIcon,
}: {
  alertDescription: string | null;
  generatedAt: string | undefined;
  planningTimezone: string;
  weather: WeatherSnapshot;
  WeatherIcon: Icon;
}) {
  const roundedTemperature = Math.round(weather.temperatureF);
  return (
    <>
      <div
        className={`weather-popover__sky weather-popover__sky--${weatherSkyPeriod(
          weather.observedAt,
          planningTimezone,
        )}`}
      >
        <div className="weather-popover__sky-heading">
          <span>
            <WeatherIcon aria-hidden="true" />
            {weather.condition}
          </span>
          <span>{formatTime(weather.observedAt, planningTimezone)}</span>
        </div>
        <strong className="weather-popover__temperature">{roundedTemperature}°</strong>
        <dl className="weather-popover__stats">
          <div>
            <dt>Updated</dt>
            <dd>
              {formatWeatherFreshness(
                weather.observedAt,
                generatedAt ? new Date(generatedAt).getTime() : Date.now(),
              )}
            </dd>
          </div>
          <div>
            <dt>Air quality</dt>
            <dd>{airQualityDescription(weather.usAqi)}</dd>
          </div>
        </dl>
      </div>
      <div className="weather-popover__details">
        {alertDescription ? <p className="weather-popover__alert">{alertDescription}</p> : null}
        <p>{weather.location.shortLabel}</p>
      </div>
    </>
  );
}

export function formatWeatherFreshness(observedAt: string, now = Date.now()): string {
  const elapsedMinutes = Math.max(0, Math.floor((now - new Date(observedAt).getTime()) / 60_000));
  if (elapsedMinutes < 1) return "Just now";
  if (elapsedMinutes < 60) return `${elapsedMinutes}min ago`;
  const elapsedHours = Math.floor(elapsedMinutes / 60);
  if (elapsedHours < 24) return `${elapsedHours}hr ago`;
  return `${Math.floor(elapsedHours / 24)}d ago`;
}

export function airQualityDescription(usAqi: number | null): string {
  if (usAqi === null) return "Unavailable";
  if (usAqi <= 50) return "Good";
  if (usAqi <= 100) return "Moderate";
  if (usAqi <= 150) return "Sensitive groups";
  if (usAqi <= 200) return "Unhealthy";
  if (usAqi <= 300) return "Very unhealthy";
  return "Hazardous";
}

function TodayNavigationTitle({
  generatedAt,
  timeZone,
}: {
  generatedAt: string;
  timeZone: string;
}) {
  const currentTime = new Date(generatedAt);
  return (
    <h1 className="workspace-app-bar__title">
      <time dateTime={localDateToIso(localDateAt(currentTime, timeZone))}>
        <span className="today-title-full">{formatOrdinalDate(currentTime, timeZone)}</span>
        <span className="today-title-short">today</span>
      </time>
    </h1>
  );
}

function workspaceTitleForLocation(pathname: string, search: string): string | null {
  const searchParams = new URLSearchParams(search);
  if (pathname === "/agent-chat") return "Agent chat";
  if (pathname.endsWith("/messages")) return "Messages";
  if (pathname === "/calendar/review") return "Calendar review";
  if (pathname === "/calendar") return "Calendar";
  if (pathname === "/reminders") {
    return searchParams.get("view") === "completed" ? "Completed reminders" : "Reminders";
  }
  if (pathname === "/tasks") return "Tasks";
  if (pathname === "/mail/review") return "Mail stewardship";
  if (pathname === "/mail") return "Mail";
  if (pathname === "/goals") return "Goals";
  if (pathname === "/motives") return "Motives";
  if (pathname === "/finances") return "Overview";
  if (pathname === "/finances/chat") return "Chat";
  if (pathname === "/finances/assistant") return "Assistant";
  if (pathname === "/finances/automations") return "Automations";
  if (pathname === "/finances/activity") return "Activity";
  if (pathname === "/finances/spending") return "Spending";
  if (pathname === "/finances/accounts") return "Accounts";
  if (pathname === "/finances/budgets" || pathname === "/finances/plan") return "Budget";
  if (pathname === "/finances/wealth") return "Wealth";
  if (pathname === "/finances/setup") return "Financial profile";
  if (pathname.startsWith("/finances/reviews/")) return "Financial review";
  if (pathname === "/finances/cashflow") return "Cash flow";
  if (pathname === "/finances/health") return "Ledger health";
  if (pathname === "/finances/imports") return "Import history";
  if (pathname === "/finances/review") return "Review";
  if (pathname === "/finances/review/legacy") return "Earlier transaction reviews";
  if (pathname === "/finances/subscriptions") return "Subscriptions";
  if (pathname === "/finances/transactions") return "Transactions";
  if (pathname === "/messages") return "Messages";
  if (pathname === "/activity") return "Activity";
  if (pathname === "/reviews") return "Reviews";
  if (pathname === "/settings") return settingsSectionLabel(settingsSectionFromSearch(search));
  return null;
}

const CalendarFeedbackRegion = createContext<HTMLElement | null>(null);

function CalendarContextFeedback({ children }: { children: ReactNode }) {
  const region = useContext(CalendarFeedbackRegion);
  return region ? createPortal(children, region) : null;
}

export function CalendarPage({
  setEditor,
  todaySnap,
  user,
}: {
  setEditor: (editor: Editor) => void;
  todaySnap: number;
  user: User;
}) {
  const [feedbackRegion, setFeedbackRegion] = useState<HTMLDivElement | null>(null);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [currentTime, setCurrentTime] = useState(() => new Date());
  const [draggedEventId, setDraggedEventId] = useState<string | null>(null);
  const [dragPreview, setDragPreview] = useState<CalendarDropPreview | null>(null);
  const [inspection, setInspection] = useState<{
    event: CalendarEvent;
    opener: HTMLButtonElement | null;
  } | null>(null);
  const [floatingDraft, setFloatingDraft] = useState<EventDraft | null>(null);
  const initializedFollow = useRef(false);
  const requestedView = searchParams.get("view");
  const calendarPreferences = useWorkspacePreferences("calendar");

  const compactCalendar = useMediaQuery("(max-width: 560px)");
  const responsiveDefaultView: CalendarView = compactCalendar ? "day" : "week";
  const storedView = calendarPreferences.data?.preferences.calendarView;
  const defaultView = storedView && storedView !== "auto" ? storedView : responsiveDefaultView;
  const view = calendarViewFromSearch(requestedView, defaultView);
  const includeWeekends = searchParams.has("weekends")
    ? searchParams.get("weekends") !== "0"
    : (calendarPreferences.data?.preferences.showWeekends ??
      getDefaultWorkspacePreferences("calendar").showWeekends);
  const requestedAnchor = searchParams.get("date");
  const requestedEventId = searchParams.get("event");
  const anchor = /^\d{4}-\d{2}-\d{2}$/.test(requestedAnchor ?? "")
    ? parseLocalDate(requestedAnchor as string)
    : localDateAt(currentTime, user.planningTimezone);
  const updateCalendarState = (updates: Record<string, string>) =>
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      for (const [key, value] of Object.entries(updates)) {
        next.set(key, value);
      }
      return next;
    });
  const weekStartsOn =
    calendarPreferences.data?.preferences.weekStartsOn ??
    getDefaultWorkspacePreferences("calendar").weekStartsOn;
  const days = useMemo(
    () => calendarPeriodDays(view, anchor, includeWeekends, weekStartsOn),
    [anchor, includeWeekends, view, weekStartsOn],
  );
  const range = useMemo(
    () =>
      localDateRange(
        days[0] as LocalDate,
        addLocalDays(days[days.length - 1] as LocalDate, 1),
        user.planningTimezone,
      ),
    [days, user.planningTimezone],
  );
  const events = useQuery({
    queryFn: () => api.listEvents(range),
    queryKey: calendarQueryKeys.events(view, range.from, range.to),
  });
  const visibleLinkedEvent = events.data?.find((event) => event.id === requestedEventId);
  const linkedEvent = useQuery({
    queryKey: ["calendar-search-event", requestedEventId],
    queryFn: () => api.getEvent(requestedEventId as string),
    enabled: !!requestedEventId && !events.isPending && !visibleLinkedEvent,
  });
  const calendars = useQuery({ queryFn: api.listCalendars, queryKey: calendarQueryKeys.calendars });
  const connectorAccounts = useQuery({
    queryFn: api.listConnectors,
    queryKey: ["connectors"],
    refetchInterval: visibleConnectorRefreshInterval,
  });
  const reconnectingAccounts = (connectorAccounts.data ?? []).filter(
    (account) => account.calendarEnabled && connectionHealth(account).state === "reconnect",
  );
  const reconnectingAccountKey = reconnectingAccounts.map((account) => account.id).join("|");
  const reconnectingAccountLabels = reconnectingAccounts.map((account) => account.label).join(", ");
  const calendarsById = useMemo(
    () => new Map((calendars.data ?? []).map((calendar) => [calendar.id, calendar])),
    [calendars.data],
  );
  const moveEvent = useFeedbackMutation({
    feedback: { action: "move this event", safeToRetry: true },
    mutationFn: async (input: CalendarEventMove) => {
      const times = movedEventTimes(input.event, input.day, input.minute, user.planningTimezone);
      // A drag is conditioned on the revision it was dropped from, so a change saved in another
      // session refuses the move instead of being overwritten; the grid then rolls back.
      return api.updateEvent(input.event.id, { ...times, ...calendarEventRevision(input.event) });
    },
    onError: (_error, _input, context) => {
      if (context) {
        for (const [key, data] of context.snapshots) {
          queryClient.setQueryData(key, data);
        }
      }
    },
    onMutate: async (input: CalendarEventMove) => {
      await queryClient.cancelQueries({ queryKey: ["events"] });
      const snapshots = queryClient.getQueriesData<CalendarEvent[]>({ queryKey: ["events"] });
      const times = movedEventTimes(input.event, input.day, input.minute, user.planningTimezone);
      queryClient.setQueriesData<CalendarEvent[]>({ queryKey: ["events"] }, (records) =>
        records?.map((record) => (record.id === input.event.id ? { ...record, ...times } : record)),
      );
      return { snapshots };
    },
    onSettled: () => invalidateMaterial(queryClient),
  });
  const today = localDateAt(currentTime, user.planningTimezone);
  const followToday =
    !calendarPreferences.isPending &&
    sameLocalDate(anchor, today) &&
    (searchParams.has("follow")
      ? searchParams.get("follow") !== "0"
      : (calendarPreferences.data?.preferences.autoFollowToday ??
        getDefaultWorkspacePreferences("calendar").autoFollowToday));
  const disableFollowToday = () => updateCalendarState({ follow: "0" });
  const eventsByDay = useMemo(() => {
    const records = events.data ?? [];
    return new Map(
      days.map((day) => {
        const dayRange = localDateRange(day, addLocalDays(day, 1), user.planningTimezone);
        const startsAt = new Date(dayRange.from).getTime();
        const endsAt = new Date(dayRange.to).getTime();
        return [
          localDateKey(day),
          records.filter((event) => calendarEventOccursOnDay(event, day, startsAt, endsAt)),
        ];
      }),
    );
  }, [days, events.data, user.planningTimezone]);

  useEffect(() => {
    const selected = visibleLinkedEvent ?? linkedEvent.data;
    if (!requestedEventId || !selected) return;
    setInspection({ event: selected, opener: null });
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete("event");
        return next;
      },
      { replace: true },
    );
  }, [visibleLinkedEvent, linkedEvent.data, requestedEventId, setSearchParams]);

  useEffect(() => {
    const timer = window.setInterval(() => setCurrentTime(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const toastId = "calendar-connection-recovery";
    if (!reconnectingAccountKey) {
      toast.dismiss(toastId);
      return;
    }
    toast.warning(`Reconnect ${reconnectingAccounts.length === 1 ? "an account" : "accounts"}`, {
      action: {
        label: "Review connections",
        onClick: () => navigate("/settings?page=connections"),
      },
      description: `${reconnectingAccountLabels} needs authorization before new information can sync.`,
      id: toastId,
    });
  }, [navigate, reconnectingAccountKey, reconnectingAccountLabels, reconnectingAccounts.length]);

  useEffect(() => {
    if (initializedFollow.current || calendarPreferences.isPending) return;
    initializedFollow.current = true;
    if (!sameLocalDate(anchor, today) || searchParams.has("follow")) return;
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.set(
          "follow",
          calendarPreferences.data?.preferences.autoFollowToday === false ? "0" : "1",
        );
        return next;
      },
      { replace: true },
    );
  }, [
    anchor,
    setSearchParams,
    today,
    searchParams,
    calendarPreferences.isPending,
    calendarPreferences.data,
  ]);

  const showDay = (day: LocalDate) => {
    updateCalendarState({ date: localDateToIso(day), view: "day" });
  };
  const jumpToDate = (day: LocalDate) => {
    updateCalendarState({ date: localDateToIso(day), follow: "0" });
  };
  const setCalendarEditor = (nextEditor: Editor) => {
    if (nextEditor?.kind === "event" && nextEditor.event && nextEditor.mode !== "edit") {
      setInspection({
        event: nextEditor.event,
        opener: hasGlass() ? (nextEditor.opener ?? null) : null,
      });
      return;
    }
    setEditor(nextEditor);
  };
  const dropEvent = (event: CalendarEvent, day: LocalDate, minute: number) => {
    if (calendarsById.get(event.calendarId)?.isWritable) {
      moveEvent.mutate({ day, event, minute });
    }
    setDraggedEventId(null);
    setDragPreview(null);
    calendarDragOffsets.delete(event.id);
  };
  const clearDrag = () => {
    if (draggedEventId) {
      calendarDragOffsets.delete(draggedEventId);
      calendarDragMetrics.delete(draggedEventId);
    }
    setDraggedEventId(null);
    setDragPreview(null);
  };

  return (
    <CalendarFeedbackRegion value={feedbackRegion}>
      <div className="calendar-page">
        <div ref={setFeedbackRegion} data-calendar-feedback />
        <QueryFeedback query={linkedEvent} title="Couldn’t open this event." />
        <QueryFeedback query={events} title="Couldn’t refresh calendar events." staleOnly />
        <QueryFeedback query={calendars} title="Couldn’t load calendars." />
        <QueryFeedback query={connectorAccounts} title="Couldn’t load calendar accounts." />
        <MutationFeedback feedback={moveEvent.feedback} />
        {events.isPending ? (
          <PageLoading workspace="calendar" calendarView={view} />
        ) : events.isError && !events.data ? (
          <InlineError
            error={events.error}
            title="Couldn’t load calendar events."
            retry={events.refetch}
          />
        ) : view === "day" ? (
          <DayCalendarView
            currentTime={currentTime}
            day={days[0] as LocalDate}
            events={eventsByDay.get(localDateKey(days[0] as LocalDate)) as CalendarEvent[]}
            calendarsById={calendarsById}
            clearDrag={clearDrag}
            dragPreview={dragPreview}
            draggedEventId={draggedEventId}
            moveEvent={dropEvent}
            onCreateRange={setFloatingDraft}
            setEditor={setCalendarEditor}
            setDraggedEventId={setDraggedEventId}
            setDragPreview={setDragPreview}
            followToday={followToday}
            key={localDateKey(days[0] as LocalDate)}
            onEnterFollow={() => updateCalendarState({ follow: "1" })}
            onExitFollow={disableFollowToday}
            timeZone={user.planningTimezone}
            today={today}
            todaySnap={todaySnap}
          />
        ) : view === "week" ? (
          <WeekCalendarView
            currentTime={currentTime}
            days={days}
            eventsByDay={eventsByDay}
            calendarsById={calendarsById}
            clearDrag={clearDrag}
            dragPreview={dragPreview}
            draggedEventId={draggedEventId}
            moveEvent={dropEvent}
            onCreateRange={setFloatingDraft}
            setEditor={setCalendarEditor}
            setDraggedEventId={setDraggedEventId}
            setDragPreview={setDragPreview}
            selectedDate={anchor}
            showDay={showDay}
            followToday={followToday}
            key={localDateKey(days[0] as LocalDate)}
            onEnterFollow={() => updateCalendarState({ follow: "1" })}
            onExitFollow={disableFollowToday}
            timeZone={user.planningTimezone}
            today={today}
            todaySnap={todaySnap}
          />
        ) : (
          <MonthCalendarView
            anchor={anchor}
            days={days}
            eventsByDay={eventsByDay}
            calendarsById={calendarsById}
            clearDrag={clearDrag}
            draggedEventId={draggedEventId}
            moveEvent={dropEvent}
            setEditor={setCalendarEditor}
            setDraggedEventId={setDraggedEventId}
            showDay={showDay}
            key={localDateKey(anchor)}
            timeZone={user.planningTimezone}
            today={today}
            todaySnap={todaySnap}
          />
        )}
        <CalendarFloatingNav
          anchor={anchor}
          calendars={calendars.data ?? []}
          events={events.data ?? []}
          {...(floatingDraft ? { draft: floatingDraft } : {})}
          eventDetails={
            inspection ? (
              <EventInspector
                calendars={calendars.data ?? []}
                close={() => setInspection(null)}
                edit={() => {
                  setInspection(null);
                  setEditor({ event: inspection.event, kind: "event", mode: "edit" });
                }}
                event={inspection.event}
                key={inspection.event.id}
                opener={inspection.opener}
                presentation="floating"
                user={user}
              />
            ) : undefined
          }
          onNavigate={jumpToDate}
          onDraftDismiss={() => setFloatingDraft(null)}
          timeZone={user.planningTimezone}
          user={user}
        />
      </div>
    </CalendarFeedbackRegion>
  );
}

function AccountFilterSearch({
  label,
  query,
  setQuery,
}: {
  label: string;
  query: string;
  setQuery: (text: string) => void;
}) {
  return (
    <ShadcnInput
      type="search"
      className="rounded-full"
      placeholder={label}
      aria-label={label}
      value={query}
      onChange={(event) => setQuery(event.target.value)}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing || !["Enter", "ArrowDown"].includes(event.key)) return;
        event.preventDefault();
        const first = event.currentTarget.parentElement?.querySelector<HTMLButtonElement>(
          '[role="switch"]:not(:disabled)',
        );
        if (event.key === "Enter") first?.click();
        else first?.focus();
      }}
    />
  );
}
function CalendarAccountsControl() {
  const desktop = useDesktopFilters();
  const [query, setQuery] = useState("");
  const calendars = useQuery({ queryFn: api.listCalendars, queryKey: calendarQueryKeys.calendars });
  const accounts = useQuery({
    queryFn: api.listConnectors,
    queryKey: ["connectors"],
    refetchInterval: visibleConnectorRefreshInterval,
  });
  const enabledAccounts = (accounts.data ?? []).filter((account) => account.calendarEnabled);
  const records = calendars.data ?? [];
  const matchingCalendars = records.filter((c) =>
    c.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
  );
  const selectedCount = records.filter((calendar) => calendar.isSelected).length;
  const label = `${selectedCount} of ${records.length} calendars`;
  const attentionCount = enabledAccounts.filter(
    (account) => !["ready", "syncing"].includes(connectionHealth(account).state),
  ).length;
  const needsAttention = attentionCount > 0 || accounts.isError || calendars.isError;
  const triggerLabel = `${label}${needsAttention ? ", attention required" : ""}`;
  return (
    <ShadcnPopover
      onOpenChange={(open) => {
        if (!open) setQuery("");
      }}
    >
      <ShadcnPopoverTrigger asChild>
        <AccountSelectionTrigger
          ariaLabel={triggerLabel}
          className="calendar-accounts-trigger"
          disabled={accounts.isPending || calendars.isPending}
          needsAttention={needsAttention}
          allSynced={
            enabledAccounts.length > 0 &&
            enabledAccounts.every((account) =>
              ["ready", "syncing"].includes(connectionHealth(account).state),
            )
          }
          selectedCount={selectedCount}
          totalCount={records.length}
        />
      </ShadcnPopoverTrigger>
      <AccountSelectionPopoverContent
        className="calendar-accounts-popover"
        description={label}
        primaryAction={
          <>
            {accounts.isError || calendars.isError ? (
              <ShadcnButton
                className="w-full"
                disabled={accounts.isFetching || calendars.isFetching}
                onClick={() => {
                  void accounts.refetch();
                  void calendars.refetch();
                }}
              >
                Retry loading calendars
              </ShadcnButton>
            ) : null}
            {attentionCount > 0 ? (
              <ShadcnButton asChild className="w-full">
                <Link to="/settings?page=connections">
                  {reconnectAccountsLabel(attentionCount)}
                </Link>
              </ShadcnButton>
            ) : null}
          </>
        }
        title="Calendars"
      >
        {desktop && (
          <AccountFilterSearch label="Search calendars" query={query} setQuery={setQuery} />
        )}
        {records.length === 0 ? (
          <p className="calendar-accounts-popover__empty">No calendars are available.</p>
        ) : !matchingCalendars.length ? (
          <p className="calendar-accounts-popover__empty">No matching calendars</p>
        ) : (
          <ShadcnFieldGroup className="calendar-accounts-popover__list">
            {groupCalendarsByAccount(enabledAccounts, matchingCalendars).map((group) => (
              <div key={group.accountId} className="flex min-w-0 flex-col gap-3">
                <ConnectedAccount
                  account={{
                    avatarUrl: group.account?.avatarUrl,
                    email: group.account?.email,
                    label: group.label,
                    provider: group.provider,
                  }}
                />
                {group.calendars.map((calendar) => (
                  <CalendarVisibilitySwitch calendar={calendar} key={calendar.id} />
                ))}
              </div>
            ))}
          </ShadcnFieldGroup>
        )}
      </AccountSelectionPopoverContent>
    </ShadcnPopover>
  );
}

function CalendarVisibilitySwitch({ calendar }: { calendar: Calendar }) {
  const queryClient = useQueryClient();
  const mutation = useFeedbackMutation<Calendar, Error, boolean, { previous: Calendar[] }>({
    feedback: { action: "change calendar visibility", safeToRetry: true },
    mutationFn: (selected) => api.setCalendarSelected(calendar.id, selected),
    onError: (_error, _selected, context) => {
      if (context) queryClient.setQueryData(calendarQueryKeys.calendars, context.previous);
    },
    onMutate: async (selected) => {
      await queryClient.cancelQueries({ queryKey: calendarQueryKeys.calendars });
      const previous = queryClient.getQueryData<Calendar[]>(calendarQueryKeys.calendars) ?? [];
      queryClient.setQueryData<Calendar[]>(calendarQueryKeys.calendars, (records) =>
        records?.map((record) =>
          record.id === calendar.id ? { ...record, isSelected: selected } : record,
        ),
      );
      return { previous };
    },
    onSettled: () => invalidateMaterial(queryClient),
  });
  return (
    <>
      <ShadcnField orientation="horizontal">
        <ShadcnFieldLabel htmlFor={`calendar-popover-${calendar.id}`}>
          <i
            aria-hidden="true"
            className="calendar-accounts-popover__color"
            style={{ background: calendar.color ?? "var(--muted)" }}
          />
          <span className="truncate">{calendar.name}</span>
        </ShadcnFieldLabel>
        <ShadcnSwitch
          checked={calendar.isSelected}
          disabled={mutation.isPending}
          id={`calendar-popover-${calendar.id}`}
          onCheckedChange={(selected) => mutation.mutate(selected)}
          size="sm"
        />
      </ShadcnField>
      <MutationFeedback feedback={mutation.feedback} />
    </>
  );
}

function CalendarProviderEmblem({ provider }: { provider: string }) {
  if (hasBrandMark(provider)) return <BrandMark brand={provider} decorative />;
  return <CalendarIcon aria-hidden="true" />;
}

function ConnectedServiceMark({ provider }: { provider: string }) {
  const normalizedProvider = provider.toLowerCase();
  if (normalizedProvider === "local") return null;
  const label =
    brandTitle(provider) ??
    provider.replace(
      /(^|[-_\s])(\p{L})/gu,
      (_match, prefix: string, letter: string) => `${prefix}${letter.toUpperCase()}`,
    );
  if (!hasBrandMark(provider)) {
    return <ShadcnBadge variant="secondary">{label}</ShadcnBadge>;
  }
  return (
    <span className={`connected-service-mark connected-service-mark--${normalizedProvider}`}>
      <BrandMark brand={provider} label={`${label} calendar`} />
    </span>
  );
}

type CalendarAccountGroup = {
  account: CalendarAccount | undefined;
  accountId: string;
  calendars: Calendar[];
  label: string;
  provider: string;
};

function groupCalendarsByAccount(
  accounts: CalendarAccount[],
  calendars: Calendar[],
): CalendarAccountGroup[] {
  const accountsById = new Map(accounts.map((account) => [account.id, account]));
  return [...Map.groupBy(calendars, (calendar) => calendar.accountId)]
    .map(([accountId, accountCalendars]) => {
      const account = accountsById.get(accountId);
      const isLocal = accountCalendars[0]?.provider === "local";
      return {
        account,
        accountId,
        calendars: accountCalendars,
        provider: isLocal
          ? "local"
          : (account?.provider ?? (accountCalendars[0] as Calendar).provider),
        label:
          account?.label ?? account?.email ?? (isLocal ? "My calendars" : "Connected calendars"),
      };
    })
    .toSorted(
      (left, right) => Number(right.provider === "local") - Number(left.provider === "local"),
    );
}

function DayCalendarView({
  calendarsById,
  clearDrag,
  currentTime,
  day,
  dragPreview,
  draggedEventId,
  events,
  followToday,
  moveEvent,
  onCreateRange,
  onEnterFollow,
  onExitFollow,
  setEditor,
  setDraggedEventId,
  setDragPreview,
  timeZone,
  today,
  todaySnap,
}: {
  calendarsById: CalendarMap;
  clearDrag: () => void;
  currentTime: Date;
  day: LocalDate;
  dragPreview: CalendarDropPreview | null;
  draggedEventId: string | null;
  events: CalendarEvent[];
  followToday: boolean;
  moveEvent: (event: CalendarEvent, day: LocalDate, minute: number) => void;
  onCreateRange: (draft: EventDraft) => void;
  onEnterFollow: () => void;
  onExitFollow: () => void;
  setEditor: (editor: Editor) => void;
  setDraggedEventId: (id: string | null) => void;
  setDragPreview: (preview: CalendarDropPreview | null) => void;
  timeZone: string;
  today: LocalDate;
  todaySnap: number;
}) {
  const isToday = sameLocalDate(day, today);
  const allDayEvents = events.filter((event) => event.allDay);
  const timelineEvents = useMemo(
    () => positionTimelineEvents(events, day, timeZone),
    [day, events, timeZone],
  );
  const scrollContainer = useRef<HTMLDivElement>(null);
  const programmaticScrollPosition = useRef<{ left: number; top: number } | null>(null);
  const [contextMinute, setContextMinute] = useState(0);
  const rangeSelection = useCalendarRangeSelection(onCreateRange, timeZone);
  useEffect(() => {
    if (!isToday) scrollTimelineToMinute(scrollContainer.current, 8 * 60);
  }, [isToday]);
  useEffect(() => {
    if (!isToday || !followToday) return;
    scrollTimelineToMinute(scrollContainer.current, localDateTimeAt(currentTime, timeZone).minute);
    rememberProgrammaticCalendarScroll(programmaticScrollPosition, scrollContainer.current);
  }, [currentTime, followToday, isToday, timeZone]);
  useEffect(() => {
    if (!isToday || !followToday || todaySnap === 0) return;
    scrollTimelineToMinute(scrollContainer.current, localDateTimeAt(currentTime, timeZone).minute);
    rememberProgrammaticCalendarScroll(programmaticScrollPosition, scrollContainer.current);
  }, [currentTime, followToday, isToday, timeZone, todaySnap]);
  const followPreferences = useWorkspacePreferences("calendar");
  const handleScroll = useFollowScroll({
    eligible: isToday,
    following: followToday,
    minute: localDateTimeAt(currentTime, timeZone).minute,
    week: false,
    programmatic: programmaticScrollPosition,
    snapEnabled:
      followPreferences.data?.preferences.snapToFollow ??
      getDefaultWorkspacePreferences("calendar").snapToFollow,
    sensitivity:
      followPreferences.data?.preferences.followSnapSensitivity ??
      getDefaultWorkspacePreferences("calendar").followSnapSensitivity,
    onEnter: onEnterFollow,
    onExit: onExitFollow,
  });
  return (
    <section className={`calendar-day-view${isToday ? " is-today" : ""}`}>
      <WorkspaceSecondaryAppBar
        aria-label="Calendar day navigation"
        placement="inline"
        data-calendar-axis="top"
        className="calendar-secondary-app-bar calendar-secondary-app-bar--day"
      >
        <WorkspaceSecondaryAppBarContent>
          <div className="calendar-all-day-grid">
            <span className="week-time-corner" data-calendar-axis="corner">
              All day
            </span>
            <CalendarAllDayEvents
              calendarsById={calendarsById}
              days={[day]}
              highlightToday={false}
              layouts={positionCalendarAllDayEvents(
                [day],
                new Map([[localDateKey(day), allDayEvents]]),
              )}
              setEditor={setEditor}
              today={today}
            />
          </div>
        </WorkspaceSecondaryAppBarContent>
      </WorkspaceSecondaryAppBar>
      <div
        data-workspace-scroll=""
        className="calendar-timeline-scroll"
        onScroll={handleScroll}
        ref={scrollContainer}
      >
        <div className="calendar-time-grid calendar-time-grid--day">
          <TimeAxis />
          <ContextMenu>
            <ContextMenuTrigger asChild>
              <section
                aria-label="24-hour schedule with 15-minute marks"
                className={`calendar-timeline${draggedEventId ? " is-drag-target" : ""}`}
                onContextMenu={(contextEvent) =>
                  setContextMinute(
                    timelineMinuteAtPointer(contextEvent, contextEvent.currentTarget),
                  )
                }
                onDragLeave={(dragEvent) => clearTimelineDropPreview(dragEvent, setDragPreview)}
                onDragOver={(dragEvent) =>
                  previewTimelineDrop(
                    dragEvent,
                    day,
                    events,
                    draggedEventId,
                    setDragPreview,
                    timeZone,
                  )
                }
                onDrop={(dragEvent) =>
                  dropTimelineEvent(dragEvent, day, events, moveEvent, setDraggedEventId)
                }
                onKeyDown={(event) => rangeSelection.keyDown(event, day)}
                onPointerCancel={rangeSelection.cancel}
                onPointerDown={(event) => rangeSelection.start(event, day)}
                onPointerMove={rangeSelection.move}
                onPointerUp={rangeSelection.finish}
                style={{ height: calendarTimelineHeight }}
              >
                <button className="sr-only" type="button">
                  Create an event range with the keyboard
                </button>
                {rangeSelection.selection && sameLocalDate(rangeSelection.selection.day, day) ? (
                  <CalendarCreateSelection selection={rangeSelection.selection} />
                ) : null}
                {dragPreview?.dayKey === localDateKey(day) ? (
                  <CalendarDropPreview preview={dragPreview} />
                ) : null}
                {isToday ? <TimelineNow currentTime={currentTime} timeZone={timeZone} /> : null}
                <TimelineEventCollection
                  calendarsById={calendarsById}
                  draggedEventId={draggedEventId}
                  layouts={timelineEvents}
                  onDragEnd={clearDrag}
                  setDraggedEventId={setDraggedEventId}
                  setEditor={setEditor}
                  timeZone={timeZone}
                />
              </section>
            </ContextMenuTrigger>
            <CalendarBlankContextMenu
              day={day}
              minute={contextMinute}
              onCreateRange={onCreateRange}
              timeZone={timeZone}
            />
          </ContextMenu>
        </div>
      </div>
    </section>
  );
}

function WeekCalendarView({
  calendarsById,
  clearDrag,
  currentTime,
  days,
  dragPreview,
  draggedEventId,
  eventsByDay,
  followToday,
  moveEvent,
  onCreateRange,
  onEnterFollow,
  onExitFollow,
  setEditor,
  setDraggedEventId,
  setDragPreview,
  selectedDate,
  showDay,
  timeZone,
  today,
  todaySnap,
}: {
  calendarsById: CalendarMap;
  clearDrag: () => void;
  currentTime: Date;
  days: LocalDate[];
  dragPreview: CalendarDropPreview | null;
  draggedEventId: string | null;
  eventsByDay: Map<string, CalendarEvent[]>;
  followToday: boolean;
  moveEvent: (event: CalendarEvent, day: LocalDate, minute: number) => void;
  onCreateRange: (draft: EventDraft) => void;
  onEnterFollow: () => void;
  onExitFollow: () => void;
  setEditor: (editor: Editor) => void;
  setDraggedEventId: (id: string | null) => void;
  setDragPreview: (preview: CalendarDropPreview | null) => void;
  selectedDate: LocalDate;
  showDay: (day: LocalDate) => void;
  timeZone: string;
  today: LocalDate;
  todaySnap: number;
}) {
  const layoutsByDay = useMemo(
    () =>
      new Map(
        days.map((day) => [
          localDateKey(day),
          positionTimelineEvents(
            eventsByDay.get(localDateKey(day)) as CalendarEvent[],
            day,
            timeZone,
          ),
        ]),
      ),
    [days, eventsByDay, timeZone],
  );
  const dayWidth = useMemo(
    () => (hasGlass() ? minimumWeekDayWidth(layoutsByDay.values()) : 80),
    [layoutsByDay],
  );
  const gridTemplateColumns = `var(--calendar-time-gutter-width) repeat(${days.length}, minmax(${dayWidth}px, 1fr))`;
  const weekEvents = useMemo(
    () =>
      Array.from(
        new Map(
          Array.from(eventsByDay.values())
            .flat()
            .map((event) => [event.id, event] as const),
        ).values(),
      ),
    [eventsByDay],
  );
  const allDayLayouts = useMemo(
    () => positionCalendarAllDayEvents(days, eventsByDay),
    [days, eventsByDay],
  );
  const scrollContainer = useRef<HTMLDivElement>(null);
  const programmaticScrollPosition = useRef<{ left: number; top: number } | null>(null);
  const includesToday = days.some((day) => sameLocalDate(day, today));
  const rangeSelection = useCalendarRangeSelection(onCreateRange, timeZone);
  useEffect(() => {
    if (!includesToday) scrollTimelineToMinute(scrollContainer.current, 8 * 60);
  }, [includesToday]);
  useEffect(() => {
    if (!includesToday || !followToday) return;
    scrollTimelineToMinute(scrollContainer.current, localDateTimeAt(currentTime, timeZone).minute);
    rememberProgrammaticCalendarScroll(programmaticScrollPosition, scrollContainer.current);
  }, [currentTime, followToday, includesToday, timeZone]);
  useEffect(() => {
    if (!includesToday || !followToday || todaySnap === 0) return;
    const container = scrollContainer.current;
    scrollTimelineToMinute(container, localDateTimeAt(new Date(), timeZone).minute);
    const todayButton = container?.querySelector<HTMLElement>('button[aria-current="date"]');
    if (!container || !todayButton) return;
    const containerBounds = container.getBoundingClientRect();
    const todayBounds = todayButton.getBoundingClientRect();
    container.scrollLeft = Math.max(
      0,
      container.scrollLeft +
        todayBounds.left -
        containerBounds.left -
        (container.clientWidth - todayBounds.width) / 2,
    );
    rememberProgrammaticCalendarScroll(programmaticScrollPosition, container);
  }, [followToday, includesToday, timeZone, todaySnap]);
  const followPreferences = useWorkspacePreferences("calendar");
  const handleScroll = useFollowScroll({
    eligible: includesToday,
    following: followToday,
    minute: localDateTimeAt(currentTime, timeZone).minute,
    week: true,
    programmatic: programmaticScrollPosition,
    snapEnabled:
      followPreferences.data?.preferences.snapToFollow ??
      getDefaultWorkspacePreferences("calendar").snapToFollow,
    sensitivity:
      followPreferences.data?.preferences.followSnapSensitivity ??
      getDefaultWorkspacePreferences("calendar").followSnapSensitivity,
    onEnter: onEnterFollow,
    onExit: onExitFollow,
  });
  return (
    <div
      data-workspace-scroll=""
      className="week-calendar"
      onScroll={handleScroll}
      ref={scrollContainer}
    >
      <div
        className="week-calendar-grid"
        style={{
          gridTemplateColumns,
          minWidth: `calc(var(--calendar-time-gutter-width) + ${days.length * dayWidth}px)`,
        }}
      >
        <WorkspaceSecondaryAppBar
          aria-label="Calendar week navigation"
          placement="inline"
          className="calendar-secondary-app-bar calendar-secondary-app-bar--week"
        >
          <WorkspaceSecondaryAppBarContent
            className="calendar-secondary-app-bar__week-grid"
            style={{ gridTemplateColumns }}
          >
            <div data-calendar-axis="corner" className="week-time-corner">
              All day
            </div>
            <div aria-hidden="true" data-calendar-axis="corner" className="week-all-day-corner" />
            {days.map((day) => {
              const isToday = sameLocalDate(day, today);
              return (
                <header
                  data-calendar-axis="top"
                  className={`week-day-header${isToday ? " is-today" : ""}`}
                  key={`header-${localDateKey(day)}`}
                >
                  <div>
                    <span>{formatLocalWeekday(day)}</span>
                    <button
                      aria-current={isToday ? "date" : undefined}
                      data-selected={sameLocalDate(day, selectedDate)}
                      aria-label={`View ${formatLocalDate(day, {
                        day: "numeric",
                        month: "long",
                        weekday: "long",
                        year: "numeric",
                      })}`}
                      onClick={() => showDay(day)}
                      type="button"
                    >
                      {day.day}
                    </button>
                  </div>
                </header>
              );
            })}
            <CalendarAllDayEvents
              calendarsById={calendarsById}
              days={days}
              layouts={allDayLayouts}
              setEditor={setEditor}
              today={today}
            />
          </WorkspaceSecondaryAppBarContent>
        </WorkspaceSecondaryAppBar>
        <TimeAxis />
        {days.map((day, dayIndex) => {
          const layouts = layoutsByDay.get(localDateKey(day)) as TimelineEventLayout[];
          const isToday = sameLocalDate(day, today);
          return (
            <section
              aria-label={`${formatLocalWeekday(day)} timeline`}
              className={`calendar-timeline week-day-timeline${isToday ? " is-today" : ""}${draggedEventId ? " is-drag-target" : ""}`}
              key={`timeline-${localDateKey(day)}`}
              onDragLeave={(dragEvent) => clearTimelineDropPreview(dragEvent, setDragPreview)}
              onDragOver={(dragEvent) =>
                previewTimelineDrop(
                  dragEvent,
                  day,
                  weekEvents,
                  draggedEventId,
                  setDragPreview,
                  timeZone,
                )
              }
              onDrop={(dragEvent) =>
                dropTimelineEvent(dragEvent, day, weekEvents, moveEvent, setDraggedEventId)
              }
              onKeyDown={(event) => rangeSelection.keyDown(event, day)}
              onPointerCancel={rangeSelection.cancel}
              onPointerDown={(event) => rangeSelection.start(event, day)}
              onPointerMove={rangeSelection.move}
              onPointerUp={rangeSelection.finish}
              style={{ height: calendarTimelineHeight }}
            >
              <button className="sr-only" type="button">
                Create an event range on {formatLocalWeekday(day)} with the keyboard
              </button>
              {rangeSelection.selection && sameLocalDate(rangeSelection.selection.day, day) ? (
                <CalendarCreateSelection selection={rangeSelection.selection} />
              ) : null}
              {dragPreview?.dayKey === localDateKey(day) ? (
                <CalendarDropPreview preview={dragPreview} />
              ) : null}
              {dayIndex === 0 && includesToday ? (
                <TimelineNow
                  currentTime={currentTime}
                  spanColumns={days.length}
                  timeZone={timeZone}
                />
              ) : null}
              <TimelineEventCollection
                calendarsById={calendarsById}
                compact
                draggedEventId={draggedEventId}
                layouts={layouts}
                onDragEnd={clearDrag}
                {...(dayIndex === 0
                  ? { orbitHorizontalInset: "start" as const }
                  : dayIndex === days.length - 1
                    ? { orbitHorizontalInset: "end" as const }
                    : {})}
                setDraggedEventId={setDraggedEventId}
                setEditor={setEditor}
                timeZone={timeZone}
              />
            </section>
          );
        })}
      </div>
    </div>
  );
}

function TimeAxis() {
  return <TimelineAxis />;
}

function rememberProgrammaticCalendarScroll(
  position: { current: { left: number; top: number } | null },
  container: HTMLElement | null,
) {
  if (!container) return;
  position.current = { left: container.scrollLeft, top: container.scrollTop };
}

function TimelineNow({
  currentTime,
  spanColumns,
  timeZone,
}: {
  currentTime: Date;
  spanColumns?: number;
  timeZone: string;
}) {
  return (
    <div
      aria-label={`Current time ${formatTime(currentTime.toISOString(), timeZone)}`}
      className="calendar-now-line"
      role="timer"
      style={{
        right: spanColumns ? "auto" : undefined,
        top: minuteToTimelinePixels(localDateTimeAt(currentTime, timeZone).minute),
        width: spanColumns
          ? `calc(var(--calendar-time-gutter-width) + ${spanColumns * 100}% + ${Math.max(0, spanColumns - 1)}px)`
          : undefined,
      }}
    >
      <span>{formatTime(currentTime.toISOString(), timeZone)}</span>
      <i />
    </div>
  );
}

function CalendarDropPreview({ preview }: { preview: CalendarDropPreview }) {
  const dateLabel = formatLocalDate(parseLocalDate(preview.dayKey), {
    day: "numeric",
    month: "short",
    weekday: "short",
  });
  const timeLabel = formatMinuteOfDay(preview.minute);
  return (
    <>
      <div
        aria-label={`Move to ${dateLabel} at ${timeLabel}`}
        aria-live="polite"
        className="calendar-drop-preview"
        role="status"
        style={{
          ...calendarEventColorStyle(preview.color),
          height: Math.max(minuteToTimelinePixels(preview.duration), 18),
          left: 3 + preview.column * 12,
          top: minuteToTimelinePixels(preview.minute),
          width: `calc(100% - ${6 + preview.column * 12}px)`,
        }}
      />
      {typeof document !== "undefined"
        ? createPortal(
            <div
              aria-hidden="true"
              className="calendar-drag-overlay"
              style={{
                ...calendarEventColorStyle(preview.color),
                height: Math.max(minuteToTimelinePixels(preview.duration), 36),
                left: preview.pointerX - preview.grabOffsetX,
                top: preview.pointerY - preview.grabOffsetY,
                width: preview.width,
              }}
            >
              <span>{dateLabel}</span>
              <strong>{timeLabel}</strong>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

function calendarCreateRange(selection: CalendarRangeSelection) {
  const startMinute = Math.min(selection.anchorMinute, selection.currentMinute);
  const endMinute = Math.max(selection.anchorMinute, selection.currentMinute);
  return {
    endMinute:
      endMinute === startMinute ? Math.min(calendarMinutesPerDay, startMinute + 15) : endMinute,
    startMinute,
  };
}

function CalendarCreateSelection({ selection }: { selection: CalendarRangeSelection }) {
  const { endMinute, startMinute } = calendarCreateRange(selection);
  return (
    <div
      aria-label={`New event from ${formatMinuteOfDay(startMinute)} to ${formatMinuteOfDay(endMinute)}`}
      aria-live="polite"
      className="calendar-create-selection"
      role="status"
      style={{
        height: Math.max(
          minuteToTimelinePixels(Math.min(endMinute, calendarMinutesPerDay) - startMinute),
          12,
        ),
        top: minuteToTimelinePixels(startMinute),
      }}
    >
      <strong>{formatMinuteOfDay(startMinute)}</strong>
      <span>– {formatMinuteOfDay(endMinute)}</span>
    </div>
  );
}

function useCalendarRangeSelection(onCreateRange: (draft: EventDraft) => void, timeZone: string) {
  const [selection, setSelection] = useState<CalendarRangeSelection | null>(null);
  const preferences = useWorkspacePreferences("calendar");
  const defaultDuration =
    preferences.data?.preferences.defaultEventDurationMinutes ??
    getDefaultWorkspacePreferences("calendar").defaultEventDurationMinutes;
  const selectionRef = useRef<CalendarRangeSelection | null>(null);
  const updateSelection = (next: CalendarRangeSelection | null) => {
    selectionRef.current = next;
    setSelection(next);
  };
  const start = (event: ReactPointerEvent<HTMLElement>, day: LocalDate) => {
    if (event.button !== 0 || event.pointerType === "touch") return;
    if (
      (event.target as Element).closest(
        ".calendar-timeline-event, .calendar-overlap-cluster__toggle",
      )
    ) {
      return;
    }
    const minute = createRangeMinuteAtPointer(event, event.currentTarget);
    event.currentTarget.setPointerCapture?.(event.pointerId);
    updateSelection({
      active: false,
      anchorMinute: minute,
      currentMinute: minute,
      day,
      originClientY: event.clientY,
      pointerId: event.pointerId,
    });
  };
  const move = (event: ReactPointerEvent<HTMLElement>) => {
    const current = selectionRef.current;
    if (!current || current.pointerId !== event.pointerId) return;
    const active = current.active || Math.abs(event.clientY - current.originClientY) >= 4;
    if (!active) return;
    event.preventDefault();
    updateSelection({
      ...current,
      active,
      currentMinute: createRangeMinuteAtPointer(event, event.currentTarget),
    });
  };
  const finish = (event: ReactPointerEvent<HTMLElement>) => {
    const current = selectionRef.current;
    if (!current || current.pointerId !== event.pointerId) return;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    if (current.active) {
      const { endMinute, startMinute } = calendarCreateRange(current);
      onCreateRange({
        endsAt: localDateTimeToUtc(current.day, endMinute, timeZone).toISOString(),
        startsAt: localDateTimeToUtc(current.day, startMinute, timeZone).toISOString(),
      });
    }
    updateSelection(null);
  };
  const commit = (current: CalendarRangeSelection) => {
    const { endMinute, startMinute } = calendarCreateRange(current);
    onCreateRange({
      endsAt: localDateTimeToUtc(current.day, endMinute, timeZone).toISOString(),
      startsAt: localDateTimeToUtc(current.day, startMinute, timeZone).toISOString(),
    });
    updateSelection(null);
  };
  const keyDown = (event: ReactKeyboardEvent<HTMLElement>, day: LocalDate) => {
    if ((event.target as Element).closest(".calendar-timeline-event")) return;
    const current = selectionRef.current;
    if (event.key === "Escape" && current) {
      event.preventDefault();
      updateSelection(null);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      if (current?.pointerId === null) {
        commit(current);
      } else if (!current) {
        updateSelection({
          active: true,
          anchorMinute: 9 * 60,
          currentMinute: 9 * 60 + defaultDuration,
          day,
          originClientY: 0,
          pointerId: null,
        });
      }
      return;
    }
    if (current?.pointerId !== null || (event.key !== "ArrowDown" && event.key !== "ArrowUp")) {
      return;
    }
    event.preventDefault();
    updateSelection({
      ...current,
      currentMinute: Math.min(
        Math.max(calendarMinutesPerDay, current.anchorMinute + defaultDuration),
        Math.max(0, current.currentMinute + (event.key === "ArrowDown" ? 15 : -15)),
      ),
    });
  };
  return {
    cancel: () => updateSelection(null),
    finish,
    keyDown,
    move,
    selection: selection?.active ? selection : null,
    start,
  };
}

type EventBlockColor = { color: string; id: string; mode: "busy" | "details" };

function eventBlockColors(event: CalendarEvent, calendarsById: CalendarMap): EventBlockColor[] {
  return event.blocks.flatMap((block) => {
    const calendar = calendarsById.get(block.calendarId);
    return calendar
      ? [{ color: calendar.color ?? "#777ce3", id: block.eventId, mode: block.mode }]
      : [];
  });
}

export function calendarEventOccursOnDay(
  event: CalendarEvent,
  day: LocalDate,
  dayStartsAt: number,
  dayEndsAt: number,
) {
  if (event.allDay && event.provider !== "local") {
    const date = localDateKey(day);
    return date >= event.startsAt.slice(0, 10) && date < event.endsAt.slice(0, 10);
  }
  return (
    new Date(event.startsAt).getTime() < dayEndsAt && new Date(event.endsAt).getTime() > dayStartsAt
  );
}

export function overlapOrbitPoint(
  index: number,
  total: number,
  compact: boolean,
  bounds?: {
    clusterEndMinute: number;
    clusterStartMinute: number;
    eventEndMinute: number;
    eventStartMinute: number;
    horizontalInset?: "end" | "start";
  },
) {
  const pointAt = (pointIndex: number) => {
    if (total === 2) {
      const offset = compact ? 52 : 76;
      return {
        rotation: pointIndex === 0 ? -4 : 4,
        x: pointIndex === 0 ? -offset : offset,
        y: 0,
      };
    }
    const radius = compact ? Math.min(64, 40 + total * 4) : Math.min(92, 58 + total * 6);
    const angle = Math.PI + (pointIndex * Math.PI * 2) / total;
    return {
      rotation: Math.round(Math.sin(angle) * 8),
      x: Math.round(Math.cos(angle) * radius),
      y: Math.round(Math.sin(angle) * radius),
    };
  };
  const point = pointAt(index);
  if (!bounds) return point;
  const orbitXs = Array.from({ length: total }, (_, pointIndex) => pointAt(pointIndex).x);
  if (bounds.horizontalInset === "start") {
    point.x -= Math.min(...orbitXs, 0);
  } else if (bounds.horizontalInset === "end") {
    point.x -= Math.max(...orbitXs, 0);
  }
  const eventHeight = Math.max(
    minuteToTimelinePixels(bounds.eventEndMinute - bounds.eventStartMinute),
    18,
  );
  const maximumEventWidth = compact ? 160 : 320;
  const rotationRadians = (Math.abs(point.rotation) * Math.PI) / 180;
  const transformedEventHeight =
    eventHeight * Math.cos(rotationRadians) + maximumEventWidth * Math.sin(rotationRadians);
  const clusterHeight = Math.max(
    minuteToTimelinePixels(bounds.clusterEndMinute - bounds.clusterStartMinute),
    48,
  );
  const center = minuteToTimelinePixels(bounds.clusterStartMinute) + clusterHeight / 2;
  const minimumY = transformedEventHeight / 2 - center;
  const maximumY = calendarTimelineHeight - transformedEventHeight / 2 - center;
  const clampedY = Math.round(Math.min(maximumY, Math.max(minimumY, point.y)));
  return {
    ...point,
    rotation: point.rotation,
    y: clampedY || 0,
  };
}

export function overlapPinOffset(clusterStartMinute: number, clusterEndMinute: number) {
  const clusterTop = minuteToTimelinePixels(clusterStartMinute);
  const clusterHeight = Math.max(minuteToTimelinePixels(clusterEndMinute - clusterStartMinute), 48);
  const desiredTop = clusterTop + clusterHeight / 2 - 15;
  const clampedTop = Math.min(calendarTimelineHeight - 30, Math.max(0, desiredTop));
  return Math.round(clampedTop - desiredTop);
}

function TimelineEventCollection({
  calendarsById,
  compact = false,
  draggedEventId,
  layouts,
  onDragEnd,
  setDraggedEventId,
  setEditor,
  timeZone,
}: {
  calendarsById: CalendarMap;
  compact?: boolean;
  draggedEventId: string | null;
  layouts: TimelineEventLayout[];
  onDragEnd: () => void;
  orbitHorizontalInset?: "end" | "start";
  setDraggedEventId: (id: string | null) => void;
  setEditor: (editor: Editor) => void;
  timeZone: string;
}) {
  return layouts.map((layout) => (
    <TimelineEventItem
      calendarsById={calendarsById}
      compact={compact}
      draggedEventId={draggedEventId}
      layout={layout}
      onDragEnd={onDragEnd}
      setDraggedEventId={setDraggedEventId}
      setEditor={setEditor}
      timeZone={timeZone}
      key={layout.event.id}
    />
  ));
}

function TimelineEventItem({
  calendarsById,
  compact,
  draggedEventId,
  layout,
  onDragEnd,
  orbit,
  setDraggedEventId,
  setEditor,
  timeZone,
  topOffsetMinute,
}: {
  calendarsById: CalendarMap;
  compact: boolean;
  draggedEventId: string | null;
  layout: TimelineEventLayout;
  onDragEnd: () => void;
  orbit?: {
    clusterEndMinute: number;
    clusterStartMinute: number;
    horizontalInset?: "end" | "start";
    index: number;
    total: number;
  };
  setDraggedEventId: (id: string | null) => void;
  setEditor: (editor: Editor) => void;
  timeZone: string;
  topOffsetMinute?: number;
}) {
  return (
    <TimelineEvent
      blockColors={eventBlockColors(layout.event, calendarsById)}
      calendar={calendarsById.get(layout.event.calendarId)}
      compact={compact}
      isDragging={draggedEventId === layout.event.id}
      layout={layout}
      onEdit={(opener) => setEditor({ event: layout.event, kind: "event", opener })}
      onDragEnd={onDragEnd}
      setDraggedEventId={setDraggedEventId}
      timeZone={timeZone}
      {...(orbit ? { orbit } : {})}
      {...(topOffsetMinute === undefined ? {} : { topOffsetMinute })}
    />
  );
}

function TimelineEvent({
  blockColors,
  allowDrag = true,
  calendar,
  compact = false,
  layout,
  onEdit,
  onDragEnd,
  orbit,
  setDraggedEventId,
  isDragging = false,
  timeZone,
  topOffsetMinute = 0,
  ...buttonProps
}: {
  blockColors: EventBlockColor[];
  allowDrag?: boolean;
  calendar: Calendar | undefined;
  compact?: boolean;
  layout: TimelineEventLayout;
  onEdit: (opener: HTMLButtonElement) => void;
  onDragEnd: () => void;
  orbit?: {
    clusterEndMinute: number;
    clusterStartMinute: number;
    horizontalInset?: "end" | "start";
    index: number;
    total: number;
  };
  setDraggedEventId: (id: string | null) => void;
  isDragging?: boolean;
  timeZone: string;
  topOffsetMinute?: number;
} & Omit<ComponentProps<"button">, "onDragEnd">) {
  const { column, endMinute, event, startMinute } = layout;
  const preview = compact && layout.columns > 1 && hasGlass();
  const lane = timelineLaneStyle(column, layout.columns, preview && layout.columns >= 3);
  const writable = calendar?.isWritable ?? false;
  const [moveBlocked, setMoveBlocked] = useState(false);
  const blockedHoldTriggered = useRef(false);
  const blockedHoldTimer = useRef<number | null>(null);
  const blockedFeedbackTimer = useRef<number | null>(null);
  const blockedMessage = calendar
    ? `${calendar.name} is read-only, so this event can’t be moved.`
    : "This event is read-only and can’t be moved.";
  const orbitPoint = orbit
    ? overlapOrbitPoint(orbit.index, orbit.total, compact, {
        clusterEndMinute: orbit.clusterEndMinute,
        clusterStartMinute: orbit.clusterStartMinute,
        eventEndMinute: endMinute,
        eventStartMinute: startMinute,
        ...(orbit.horizontalInset ? { horizontalInset: orbit.horizontalInset } : {}),
      })
    : null;
  const laneCount = orbit ? Math.max(layout.columns, 1) : 1;
  const stackInset = orbit && laneCount === 1 ? Math.min(orbit.index * 4, 16) : 0;
  const clearBlockedHoldTimer = () => {
    if (blockedHoldTimer.current === null) return;
    window.clearTimeout(blockedHoldTimer.current);
    blockedHoldTimer.current = null;
  };
  useEffect(
    () => () => {
      if (blockedHoldTimer.current !== null) window.clearTimeout(blockedHoldTimer.current);
      if (blockedFeedbackTimer.current !== null) window.clearTimeout(blockedFeedbackTimer.current);
    },
    [],
  );
  const startBlockedHold = () => {
    if (writable) return;
    clearBlockedHoldTimer();
    blockedHoldTimer.current = window.setTimeout(() => {
      blockedHoldTriggered.current = true;
      setMoveBlocked(true);
      blockedHoldTimer.current = null;
      if (blockedFeedbackTimer.current !== null) {
        window.clearTimeout(blockedFeedbackTimer.current);
      }
      blockedFeedbackTimer.current = window.setTimeout(() => {
        setMoveBlocked(false);
        blockedFeedbackTimer.current = null;
      }, 2_400);
    }, 350);
  };
  return (
    <CalendarEventContextMenu
      blockedMessage={blockedMessage}
      blockedOpen={moveBlocked}
      preview={preview}
      calendar={calendar}
      event={event}
      timeZone={timeZone}
    >
      <button
        aria-label={`${formatTime(event.startsAt, timeZone)} ${event.title}`}
        data-testid="calendar-timeline-event"
        className={`calendar-timeline-event${compact ? " calendar-timeline-event--compact" : ""}${blockColors.length > 0 ? " has-blocks" : ""}${writable && allowDrag ? " is-draggable" : " is-readonly"}${isDragging ? " is-dragging" : ""}${moveBlocked ? " is-move-blocked" : ""}`}
        draggable={writable && allowDrag}
        onDragEnd={onDragEnd}
        onDragStart={(dragEvent) => startCalendarDrag(dragEvent, event, setDraggedEventId)}
        onClick={(clickEvent) => {
          if (blockedHoldTriggered.current) {
            blockedHoldTriggered.current = false;
            clickEvent.preventDefault();
            clickEvent.stopPropagation();
            return;
          }
          onEdit(clickEvent.currentTarget);
        }}
        onPointerCancel={clearBlockedHoldTimer}
        onPointerDown={() => {
          blockedHoldTriggered.current = false;
          startBlockedHold();
        }}
        onPointerLeave={() => {
          clearBlockedHoldTimer();
          blockedHoldTriggered.current = false;
        }}
        onPointerUp={clearBlockedHoldTimer}
        style={
          {
            ...calendarEventColorStyle(calendar?.color),
            "--calendar-event-height": `${Math.max(minuteToTimelinePixels(endMinute - startMinute), 18)}px`,
            "--calendar-event-left": orbit
              ? `calc(${(column / laneCount) * 100}% + ${2 + stackInset}px)`
              : lane.left,
            "--calendar-event-top": `${minuteToTimelinePixels(startMinute - topOffsetMinute)}px`,
            "--calendar-event-width": orbit
              ? `calc(${100 / laneCount}% - ${4 + stackInset}px)`
              : lane.width,
            "--overlap-orbit-rotation": `${orbitPoint?.rotation ?? 0}deg`,
            "--overlap-orbit-width": compact
              ? `clamp(88px, calc(100% - ${Math.abs(orbitPoint?.x ?? 0) * 2 + 6}px), 160px)`
              : `min(320px, calc(100% - ${Math.abs(orbitPoint?.x ?? 0) * 2 + 6}px))`,
            "--overlap-orbit-x": `${orbitPoint?.x ?? 0}px`,
            "--overlap-orbit-y": `${orbitPoint?.y ?? 0}px`,
            zIndex: 2 + (orbit?.index ?? column),
          } as CSSProperties
        }
        title={
          preview
            ? undefined
            : writable && allowDrag
              ? "Drag to reschedule · Open for precise editing"
              : "Open event"
        }
        type="button"
        {...buttonProps}
      >
        {blockColors.length > 0 ? (
          <span aria-hidden="true" className="calendar-timeline-event__block-rails">
            {blockColors.map(({ color, id, mode }) => (
              <i
                className={mode === "details" ? "is-details-included" : "is-shown-as-busy"}
                key={id}
                style={{ "--block-color": color } as CSSProperties}
              />
            ))}
          </span>
        ) : null}
        <strong data-user-content>
          {event.title}
          {event.blocks.length > 0 ? (
            <LockIcon aria-label="Blocks another calendar" className="linked-block-icon" />
          ) : null}
        </strong>
        <span>{formatTimelineTimeRange(event, timeZone)}</span>
        {event.location ? <small>{event.location}</small> : null}
      </button>
    </CalendarEventContextMenu>
  );
}

function CalendarBlankContextMenu({
  day,
  minute,
  onCreateRange,
  timeZone,
}: {
  day: LocalDate;
  minute: number;
  onCreateRange: (draft: EventDraft) => void;
  timeZone: string;
}) {
  const queryClient = useQueryClient();
  const preferences = useWorkspacePreferences("calendar");
  const defaultDuration =
    preferences.data?.preferences.defaultEventDurationMinutes ??
    getDefaultWorkspacePreferences("calendar").defaultEventDurationMinutes;
  const canPaste = typeof navigator.clipboard?.readText === "function";
  const startsAt = localDateTimeToUtc(day, minute, timeZone).toISOString();
  const endsAt = new Date(new Date(startsAt).getTime() + defaultDuration * 60_000).toISOString();
  const paste = useFeedbackMutation({
    feedback: { action: "paste this event" },
    mutationFn: async () => {
      let event: CalendarEvent | undefined;
      try {
        event = parseClipboardCalendarEvent(await navigator.clipboard.readText());
      } catch {
        toast.error("Couldn’t read the clipboard. Check clipboard access and try again.", {
          duration: Number.POSITIVE_INFINITY,
        });
        return;
      }
      if (
        !event ||
        !Number.isFinite(Date.parse(event.startsAt)) ||
        !Number.isFinite(Date.parse(event.endsAt))
      ) {
        toast.error("Copy an event from nohmi before pasting it here.", {
          duration: Number.POSITIVE_INFINITY,
        });
        return;
      }
      const times = movedEventTimes(event, day, minute, timeZone);
      return api.createEvent({
        allDay: event.allDay,
        calendarId: event.calendarId,
        endsAt: times.endsAt,
        location: event.location,
        notes: event.notes,
        startsAt: times.startsAt,
        timezone: timeZone,
        title: event.title,
      });
    },
    onSuccess: () => invalidateMaterial(queryClient),
  });
  return (
    <>
      <ContextMenuContent>
        <ContextMenuLabel>{formatHour(Math.floor(minute / 60))}</ContextMenuLabel>
        <ContextMenuSeparator />
        <ContextMenuItem onSelect={() => onCreateRange({ endsAt, startsAt })}>
          <CalendarPlusIcon aria-hidden="true" /> New event here
        </ContextMenuItem>
        <ContextMenuItem disabled={!canPaste || paste.isPending} onSelect={() => paste.mutate()}>
          <PlusIcon aria-hidden="true" /> Paste event
        </ContextMenuItem>
      </ContextMenuContent>
      <CalendarContextFeedback>
        <MutationFeedback feedback={paste.feedback} />
      </CalendarContextFeedback>
    </>
  );
}

function parseClipboardCalendarEvent(value: string): CalendarEvent | undefined {
  try {
    const event = JSON.parse(value) as Partial<CalendarEvent>;
    return typeof event.calendarId === "string" &&
      typeof event.endsAt === "string" &&
      typeof event.startsAt === "string" &&
      typeof event.title === "string" &&
      typeof event.allDay === "boolean"
      ? (event as CalendarEvent)
      : undefined;
  } catch {
    return undefined;
  }
}

function CalendarEventContextMenu({
  blockedMessage,
  blockedOpen = false,
  preview = false,
  calendar,
  children,
  event,
  timeZone,
}: {
  blockedMessage?: string;
  blockedOpen?: boolean;
  preview?: boolean;
  calendar: Calendar | undefined;
  children: ReactNode;
  event: CalendarEvent;
  timeZone: string;
}) {
  const { confirm, confirmation } = useConfirmAction();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const queryClient = useQueryClient();
  const canCopy = typeof navigator.clipboard?.writeText === "function";
  const calendars = useQuery({ queryFn: api.listCalendars, queryKey: ["calendars"] });
  const writable = calendar?.isWritable ?? false;
  const destinations = (calendars.data ?? []).filter(
    (candidate) =>
      !(event.sourceCalendarIds ?? [event.calendarId]).includes(candidate.id) &&
      !event.blocks.some((eventBlock) => eventBlock.calendarId === candidate.id) &&
      candidate.isWritable,
  );
  const remove = useFeedbackMutation({
    feedback: { action: "delete this event", safeToRetry: false },
    mutationFn: () => api.deleteEvent(event.id),
    onSuccess: () => invalidateMaterial(queryClient),
  });
  const duplicate = useFeedbackMutation({
    feedback: { action: "duplicate this event" },
    mutationFn: () =>
      api.createEvent({
        allDay: event.allDay,
        calendarId: event.calendarId,
        endsAt: event.endsAt,
        location: event.location,
        notes: event.notes,
        startsAt: event.startsAt,
        timezone: timeZone,
        title: `${event.title} copy`,
      }),
    onSuccess: () => invalidateMaterial(queryClient),
  });
  const block = useFeedbackMutation({
    feedback: { action: "block this time" },
    mutationFn: (calendarId: string) =>
      api.createEventBlock(event.id, { calendarId, mode: "busy" }),
    onSuccess: () => invalidateMaterial(queryClient),
  });
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(event));
      toast.success("Event copied.");
      return true;
    } catch {
      toast.error("Couldn’t copy this event. Check clipboard access and try again.", {
        duration: Number.POSITIVE_INFINITY,
      });
      return false;
    }
  };
  const cut = async () => {
    if (await copy())
      confirm({
        title: "Cut event?",
        returnFocus: triggerRef.current,
        description: "The event is copied. Cutting deletes the original from its calendar.",
        actionLabel: "Cut event",
        onConfirm: () => remove.mutate(),
      });
  };
  const trigger = (
    <ContextMenuTrigger ref={triggerRef} asChild>
      {children}
    </ContextMenuTrigger>
  );
  return (
    <>
      <ContextMenu>
        {blockedMessage ? (
          <Tooltip
            open={blockedOpen || (preview && previewOpen)}
            {...(preview ? { onOpenChange: setPreviewOpen } : {})}
          >
            <TooltipTrigger asChild>{trigger}</TooltipTrigger>
            <TooltipContent
              className={
                blockedOpen
                  ? "calendar-move-blocked-tooltip"
                  : "max-w-xs flex-col items-start gap-1"
              }
              side="top"
            >
              {blockedOpen || !preview ? (
                blockedMessage
              ) : (
                <>
                  <strong data-user-content className="wrap-anywhere">
                    {event.title}
                  </strong>
                  <span>{formatTimelineTimeRange(event, timeZone)}</span>
                </>
              )}
            </TooltipContent>
          </Tooltip>
        ) : (
          trigger
        )}
        <ContextMenuContent>
          <ContextMenuLabel>{event.title}</ContextMenuLabel>
          <ContextMenuSeparator />
          <ContextMenuItem disabled={!canCopy} onSelect={copy}>
            <CopyIcon aria-hidden="true" /> Copy event
          </ContextMenuItem>
          <ContextMenuItem disabled={!canCopy || !writable || remove.isPending} onSelect={cut}>
            <ScissorsIcon aria-hidden="true" /> Cut event
          </ContextMenuItem>
          <ContextMenuItem
            disabled={!writable || duplicate.isPending}
            onSelect={() => duplicate.mutate()}
          >
            <CopyPlusIcon aria-hidden="true" /> Duplicate event
          </ContextMenuItem>
          <ContextMenuSub>
            <ContextMenuSubTrigger disabled={destinations.length === 0 || block.isPending}>
              <LockIcon aria-hidden="true" /> Block on calendar
            </ContextMenuSubTrigger>
            <ContextMenuSubContent>
              {destinations.map((destination) => (
                <ContextMenuItem key={destination.id} onSelect={() => block.mutate(destination.id)}>
                  {destination.name}
                </ContextMenuItem>
              ))}
            </ContextMenuSubContent>
          </ContextMenuSub>
          <ContextMenuSeparator />
          <ContextMenuItem
            disabled={!writable || remove.isPending}
            onSelect={() =>
              confirm({
                title: "Delete event?",
                description: "This permanently deletes the event from its calendar.",
                actionLabel: "Delete event",
                onConfirm: () => remove.mutate(),
              })
            }
            variant="destructive"
          >
            <TrashIcon aria-hidden="true" /> Delete event
          </ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>
      <CalendarContextFeedback>
        <MutationFeedback feedback={remove.feedback} />
        <MutationFeedback feedback={duplicate.feedback} />
        <MutationFeedback feedback={block.feedback} />
      </CalendarContextFeedback>
      {confirmation}
    </>
  );
}

type CalendarAllDayEventLayout = {
  endColumn: number;
  event: CalendarEvent;
  row: number;
  startColumn: number;
};

function positionCalendarAllDayEvents(
  days: LocalDate[],
  eventsByDay: Map<string, CalendarEvent[]>,
): CalendarAllDayEventLayout[] {
  const spans = new Map<string, Omit<CalendarAllDayEventLayout, "row">>();
  days.forEach((day, dayIndex) => {
    for (const event of eventsByDay.get(localDateKey(day)) ?? []) {
      if (!event.allDay) continue;
      const current = spans.get(event.id);
      spans.set(event.id, {
        endColumn: dayIndex + 2,
        event,
        startColumn: current?.startColumn ?? dayIndex + 1,
      });
    }
  });
  const rowEnds: number[] = [];
  return [...spans.values()]
    .sort(
      (left, right) =>
        left.startColumn - right.startColumn ||
        right.endColumn - right.startColumn - (left.endColumn - left.startColumn),
    )
    .map((span) => {
      let row = rowEnds.findIndex((endColumn) => endColumn <= span.startColumn);
      if (row === -1) row = rowEnds.length;
      rowEnds[row] = span.endColumn;
      return { ...span, row: row + 1 };
    });
}

function weekDaySurface(dayIndex: number, isToday: boolean) {
  if (isToday) {
    return "var(--calendar-today-background)";
  }
  return dayIndex % 2 === 0 ? "var(--background)" : "var(--calendar-tile-background)";
}

function CalendarAllDayEvents({
  calendarsById,
  days,
  layouts,
  highlightToday = true,
  setEditor,
  today,
}: {
  calendarsById: CalendarMap;
  days: LocalDate[];
  layouts: CalendarAllDayEventLayout[];
  highlightToday?: boolean;
  setEditor: (editor: Editor) => void;
  today: LocalDate;
}) {
  const rowCount = Math.max(0, ...layouts.map((layout) => layout.row));
  const isEmpty = rowCount === 0;
  return (
    <div
      className={`week-all-day-layer${isEmpty ? " is-empty" : ""}`}
      style={{
        gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))`,
        gridTemplateRows: isEmpty ? "0px" : `repeat(${rowCount}, 28px)`,
        paddingBottom: isEmpty ? 0 : undefined,
      }}
    >
      {days.map((day, dayIndex) => (
        <div
          aria-hidden="true"
          className={`week-all-day-day${highlightToday && sameLocalDate(day, today) ? " is-today" : ""}`}
          key={`all-day-surface-${localDateKey(day)}`}
          style={
            {
              "--week-day-surface": highlightToday
                ? weekDaySurface(dayIndex, sameLocalDate(day, today))
                : "var(--background)",
              gridColumn: dayIndex + 1,
              gridRow: `1 / span ${Math.max(rowCount, 1)}`,
            } as CSSProperties
          }
        />
      ))}
      {layouts.map((layout) => {
        const startIndex = layout.startColumn - 1;
        const endIndex = layout.endColumn - 2;
        const startDay = days[startIndex] as LocalDate;
        const endDay = days[endIndex] as LocalDate;
        const accessibleStart = formatLocalDate(startDay, {
          day: "numeric",
          month: "long",
          weekday: "long",
        });
        const accessibleEnd = formatLocalDate(endDay, {
          day: "numeric",
          month: "long",
          weekday: "long",
        });
        const accessibleDate = sameLocalDate(startDay, endDay)
          ? accessibleStart
          : `${accessibleStart} through ${accessibleEnd}`;
        const eventStyle = calendarEventColorStyle(
          calendarsById.get(layout.event.calendarId)?.color,
        );
        return (
          <button
            aria-label={`All day ${layout.event.title}, ${accessibleDate}`}
            className="week-all-day-event"
            key={layout.event.id}
            onClick={({ currentTarget: opener }) =>
              setEditor({ event: layout.event, kind: "event", opener })
            }
            style={
              {
                ...eventStyle,
                gridColumn: `${layout.startColumn} / ${layout.endColumn}`,
                gridRow: layout.row,
              } as CSSProperties
            }
            type="button"
          >
            <span data-user-content>{layout.event.title}</span>
            {layout.event.blocks.length > 0 ? (
              <LockIcon aria-label="Blocks another calendar" className="linked-block-icon" />
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

function MonthCalendarView({
  anchor,
  calendarsById,
  clearDrag,
  days,
  draggedEventId,
  eventsByDay,
  moveEvent,
  setEditor,
  setDraggedEventId,
  showDay,
  timeZone,
  today,
  todaySnap,
}: {
  anchor: LocalDate;
  calendarsById: CalendarMap;
  clearDrag: () => void;
  days: LocalDate[];
  draggedEventId: string | null;
  eventsByDay: Map<string, CalendarEvent[]>;
  moveEvent: (event: CalendarEvent, day: LocalDate, minute: number) => void;
  setEditor: (editor: Editor) => void;
  setDraggedEventId: (id: string | null) => void;
  showDay: (day: LocalDate) => void;
  timeZone: string;
  today: LocalDate;
  todaySnap: number;
}) {
  const scrollContainer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (todaySnap === 0) return;
    const container = scrollContainer.current;
    const todayButton = container?.querySelector<HTMLElement>('button[aria-current="date"]');
    if (!container || !todayButton) return;
    const containerBounds = container.getBoundingClientRect();
    const todayBounds = todayButton.getBoundingClientRect();
    container.scrollLeft = Math.max(
      0,
      container.scrollLeft +
        todayBounds.left -
        containerBounds.left -
        (container.clientWidth - todayBounds.width) / 2,
    );
    container.scrollTop = Math.max(
      0,
      container.scrollTop +
        todayBounds.top -
        containerBounds.top -
        (container.clientHeight - todayBounds.height) / 2,
    );
  }, [todaySnap]);
  return (
    <div data-workspace-scroll="" className="month-calendar" ref={scrollContainer}>
      <WorkspaceSecondaryAppBar
        aria-label="Calendar month navigation"
        placement="inline"
        data-calendar-axis="top"
        className="calendar-secondary-app-bar calendar-secondary-app-bar--month"
      >
        <WorkspaceSecondaryAppBarContent className="month-weekdays" aria-hidden="true">
          {days.slice(0, 7).map((day) => (
            <span key={localDateKey(day)}>{formatLocalDate(day, { weekday: "short" })}</span>
          ))}
        </WorkspaceSecondaryAppBarContent>
      </WorkspaceSecondaryAppBar>
      <div className="month-grid">
        {days.map((day) => {
          const dayEvents = eventsByDay.get(localDateKey(day)) as CalendarEvent[];
          const isToday = sameLocalDate(day, today);
          const outsideMonth = day.month !== anchor.month;
          return (
            <section
              aria-label={`${formatLocalDate(day, { day: "numeric", month: "long" })} calendar day`}
              className={`month-day${isToday ? " is-today" : ""}${outsideMonth ? " is-outside" : ""}${draggedEventId ? " is-drag-target" : ""}`}
              key={localDateKey(day)}
              onDragOver={(dragEvent) => allowCalendarDrop(dragEvent, draggedEventId)}
              onDrop={(dragEvent) => {
                dragEvent.preventDefault();
                const dragged = findDraggedEvent(dragEvent, eventsByDay, draggedEventId);
                if (dragged) {
                  moveEvent(
                    dragged,
                    day,
                    Math.floor(localDateTimeAt(dragged.startsAt, timeZone).minute),
                  );
                }
                setDraggedEventId(null);
              }}
            >
              <header>
                <button
                  aria-current={isToday ? "date" : undefined}
                  data-selected={sameLocalDate(day, anchor)}
                  aria-label={`View ${formatLocalDate(day, {
                    day: "numeric",
                    month: "long",
                    weekday: "long",
                    year: "numeric",
                  })}`}
                  onClick={() => showDay(day)}
                  type="button"
                >
                  {day.day}
                </button>
              </header>
              <div className="month-day__events">
                {dayEvents.slice(0, 3).map((event) => (
                  <button
                    aria-label={`${event.allDay ? "All day" : formatTime(event.startsAt, timeZone)} ${event.title}`}
                    className={`month-event${calendarsById.get(event.calendarId)?.isWritable ? " is-draggable" : ""}${draggedEventId === event.id ? " is-dragging" : ""}`}
                    draggable={calendarsById.get(event.calendarId)?.isWritable ?? false}
                    key={event.id}
                    onDragEnd={clearDrag}
                    onDragStart={(dragEvent) =>
                      startCalendarDrag(dragEvent, event, setDraggedEventId)
                    }
                    onClick={({ currentTarget: opener }) =>
                      setEditor({ event, kind: "event", opener })
                    }
                    style={calendarEventColorStyle(calendarsById.get(event.calendarId)?.color)}
                    type="button"
                  >
                    <span className="month-event__time">
                      {event.allDay ? "All day" : formatTime(event.startsAt, timeZone)}
                    </span>
                    <span data-user-content>{event.title}</span>
                    {event.blocks.length > 0 ? (
                      <LockIcon
                        aria-label="Blocks another calendar"
                        className="linked-block-icon"
                      />
                    ) : null}
                  </button>
                ))}
                {dayEvents.length > 3 ? (
                  <span className="month-day__more">+{dayEvents.length - 3} more</span>
                ) : null}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

function GoalsPage({ completedOnly = false }: { completedOnly?: boolean }) {
  const { confirm, confirmation } = useConfirmAction();
  const queryClient = useQueryClient();
  const goals = useQuery({ queryFn: api.listGoals, queryKey: ["goals"] });
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [targetDate, setTargetDate] = useState("");
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["goals"] });
  const create = useFeedbackMutation({
    feedback: { action: "create this goal", form: true },
    mutationFn: () =>
      api.createGoal({
        description: description.trim() || null,
        progress: 0,
        targetDate: targetDate || null,
        title: title.trim(),
      }),
    onSuccess: () => {
      setCreating(false);
      setTitle("");
      setDescription("");
      setTargetDate("");
      return refresh();
    },
  });
  const update = useFeedbackMutation({
    feedback: { action: "update this goal", safeToRetry: true },
    mutationFn: ({ id, input }: { id: string; input: Parameters<typeof api.updateGoal>[1] }) =>
      api.updateGoal(id, input),
    onSuccess: refresh,
  });
  const remove = useFeedbackMutation({
    feedback: { action: "delete this goal", safeToRetry: false },
    mutationFn: (id: string) => api.deleteGoal(id),
    onSuccess: refresh,
  });
  if (goals.isPending) return <DataViewLoading label="Loading goals" />;
  if (goals.isError && !goals.data)
    return (
      <DataViewRecovery
        query={goals}
        title="Couldn’t load goals."
        unavailableLabel="Goals unavailable"
      />
    );
  return (
    <div className="settings-stack">
      {!completedOnly ? (
        <h2 className="px-1 text-xs font-medium text-muted-foreground">Goals</h2>
      ) : null}
      <DataViewRecovery
        query={goals}
        title="Couldn’t refresh goals."
        unavailableLabel="Goals unavailable"
      />
      <Dialog open={creating} onOpenChange={setCreating}>
        {!completedOnly ? (
          <SettingsSection
            layout="rows"
            title="Active Outcomes"
            icon={<TargetIcon />}
            description="Outcomes you’re working toward. Share them as context with authorized agents to help connect daily decisions to what matters to you."
            action={
              goals.data.some((goal) => goal.status !== "completed") ? (
                <DialogTrigger asChild>
                  <SettingsRecordAction label="Add goal">
                    <PlusIcon />
                  </SettingsRecordAction>
                </DialogTrigger>
              ) : undefined
            }
          >
            {goals.isError && goals.data.length === 0 ? null : goals.data.filter(
                (goal) => goal.status !== "completed",
              ).length === 0 ? (
              <DataViewEmpty
                title="No active outcomes"
                description="Add a goal to give your daily decisions a direction."
              >
                <ShadcnButton onClick={() => setCreating(true)}>Add goal</ShadcnButton>
              </DataViewEmpty>
            ) : (
              <ShadcnItemGroup className="gap-0 overflow-hidden rounded-[inherit]">
                {goals.data
                  .filter((goal) => goal.status !== "completed")
                  .map((goal) => (
                    <GoalItem
                      goal={goal}
                      key={goal.id}
                      onDelete={() =>
                        confirm({
                          title: "Delete goal?",
                          description: "This permanently deletes the goal.",
                          actionLabel: "Delete goal",
                          onConfirm: () => remove.mutate(goal.id),
                        })
                      }
                      onUpdate={(input) => update.mutateAsync({ id: goal.id, input })}
                      pending={update.isPending || remove.isPending}
                    />
                  ))}
              </ShadcnItemGroup>
            )}
          </SettingsSection>
        ) : null}
        {!completedOnly ? (
          <div className="flex justify-end">
            <ShadcnButton asChild variant="secondary" size="sm">
              <Link to={settingsSectionPath("completed-outcomes")}>
                Completed Outcomes <ArrowRightIcon aria-hidden="true" />
              </Link>
            </ShadcnButton>
          </div>
        ) : null}
        {completedOnly ? (
          <SettingsSection
            layout="rows"
            title="Completed Outcomes"
            icon={<CheckIcon />}
            description="Outcomes you’ve finished. Keep them as a record of progress and context you can share with agents, separate from your current priorities."
          >
            <ShadcnItemGroup className="gap-0 overflow-hidden rounded-[inherit]">
              {!goals.isError && !goals.data.some((goal) => goal.status === "completed") ? (
                <DataViewEmpty
                  title="No completed outcomes yet"
                  description="Goals you finish will appear here."
                />
              ) : null}
              {goals.data
                .filter((goal) => goal.status === "completed")
                .map((goal) => (
                  <GoalItem
                    goal={goal}
                    key={goal.id}
                    onDelete={() =>
                      confirm({
                        title: "Delete goal?",
                        description: "This permanently deletes the goal.",
                        actionLabel: "Delete goal",
                        onConfirm: () => remove.mutate(goal.id),
                      })
                    }
                    onUpdate={(input) => update.mutateAsync({ id: goal.id, input })}
                    pending={update.isPending || remove.isPending}
                  />
                ))}
            </ShadcnItemGroup>
          </SettingsSection>
        ) : null}
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>New goal</DialogTitle>
            <DialogDescription>Describe the outcome, not a long task list.</DialogDescription>
          </DialogHeader>
          <FeedbackForm
            feedback={create.feedback}
            validate={() => (title.trim() ? {} : { title: "Enter a goal." })}
            onSubmit={(event) => {
              event.preventDefault();
              create.mutate();
            }}
          >
            <ShadcnFieldGroup>
              <ShadcnField>
                <ShadcnFieldLabel htmlFor="goal-title">Outcome</ShadcnFieldLabel>
                <ShadcnInput
                  id="goal-title"
                  name="title"
                  required
                  onChange={(event) => setTitle(event.target.value)}
                  placeholder="Ship a calmer weekly rhythm"
                  value={title}
                />
              </ShadcnField>
              <ShadcnField>
                <ShadcnFieldLabel htmlFor="goal-description">
                  What does success look like?
                </ShadcnFieldLabel>
                <ShadcnTextarea
                  id="goal-description"
                  name="description"
                  onChange={(event) => setDescription(event.target.value)}
                  placeholder="Optional context for you and authorized agents"
                  value={description}
                />
              </ShadcnField>
              <ShadcnField>
                <ShadcnFieldLabel htmlFor="goal-target-date">Target date</ShadcnFieldLabel>
                <DateInput
                  id="goal-target-date"
                  name="targetDate"
                  onValueChange={setTargetDate}
                  value={targetDate}
                />
              </ShadcnField>
              <ShadcnButton disabled={create.isPending} type="submit">
                <TargetIcon data-icon="inline-start" />
                Create goal
              </ShadcnButton>
            </ShadcnFieldGroup>
          </FeedbackForm>
        </DialogContent>
      </Dialog>

      <MutationFeedback feedback={update.feedback} />
      <MutationFeedback feedback={remove.feedback} />
      {confirmation}
    </div>
  );
}

function GoalItem({
  goal,
  onDelete,
  onUpdate,
  pending,
}: {
  goal: Goal;
  onDelete: () => void;
  onUpdate: (input: Parameters<typeof api.updateGoal>[1]) => Promise<unknown>;
  pending: boolean;
}) {
  return (
    <RecordSummaryTrial
      editing={{
        pending,
        description: goal.description ?? "",
        saveTitle: (title) => onUpdate({ title }),
        saveDescription: (description) => onUpdate({ description: description || null }),
      }}
      kind="Goal"
      title={goal.title}
      progress={goal.progress}
      inactive={goal.status === "paused"}
      completed={goal.status === "completed"}
      value={null}
      summary={[
        goal.status === "paused" ? "Paused" : null,
        goal.targetDate ? `Target ${formatCalendarDate(goal.targetDate)}` : null,
      ]
        .filter(Boolean)
        .join(" · ")}
      details={
        <div className="space-y-5">
          <dl className="space-y-2 text-sm">
            <dt className="settings-detail-heading">Target date</dt>
            <dd className="text-muted-foreground">
              <RecordDateEditor
                value={goal.targetDate ?? ""}
                pending={pending}
                onSave={(targetDate) => onUpdate({ targetDate: targetDate || null })}
              />
            </dd>
          </dl>
          <GoalProgressEditor
            value={goal.progress}
            pending={pending}
            onSave={(progress) => {
              return onUpdate({
                progress,
                ...(progress === 100
                  ? { status: "completed" }
                  : goal.status === "completed"
                    ? { status: "active" }
                    : {}),
              });
            }}
          />
        </div>
      }
      description={goal.description ?? "No supporting context yet."}
      actions={
        <>
          <ShadcnButton
            variant="destructive"
            aria-label={`Remove ${goal.title}`}
            disabled={pending}
            onClick={onDelete}
          >
            Delete
          </ShadcnButton>
          {goal.status === "active" || goal.status === "paused" ? (
            <ShadcnButton
              variant="secondary"
              disabled={pending}
              onClick={() => {
                void onUpdate({ status: goal.status === "paused" ? "active" : "paused" }).catch(
                  () => {},
                );
              }}
            >
              {goal.status === "paused" ? (
                <PlayIcon aria-hidden="true" />
              ) : (
                <PauseIcon aria-hidden="true" />
              )}
              {goal.status === "paused" ? "Resume" : "Pause"}
            </ShadcnButton>
          ) : null}
        </>
      }
    />
  );
}

function MotivesPage() {
  const { confirm, confirmation } = useConfirmAction();
  const queryClient = useQueryClient();
  const motives = useQuery({ queryFn: api.listMotives, queryKey: ["motives"] });
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState("");
  const [detail, setDetail] = useState("");
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["motives"] });
  const create = useFeedbackMutation({
    feedback: { action: "create this motive", form: true },
    mutationFn: () => api.createMotive({ detail: detail.trim() || null, title: title.trim() }),
    onSuccess: () => {
      setCreating(false);
      setTitle("");
      setDetail("");
      return refresh();
    },
  });
  const update = useFeedbackMutation({
    feedback: { action: "update this motive", safeToRetry: true },
    mutationFn: ({ id, input }: { id: string; input: Parameters<typeof api.updateMotive>[1] }) =>
      api.updateMotive(id, input),
    onSuccess: refresh,
  });
  const remove = useFeedbackMutation({
    feedback: { action: "delete this motive", safeToRetry: false },
    mutationFn: (id: string) => api.deleteMotive(id),
    onSuccess: refresh,
  });
  if (motives.isPending) return <DataViewLoading label="Loading motives" />;
  if (motives.isError && !motives.data)
    return (
      <DataViewRecovery
        query={motives}
        title="Couldn’t load motives."
        unavailableLabel="Motives unavailable"
      />
    );
  return (
    <div className="settings-stack">
      <h2 className="px-1 text-xs font-medium text-muted-foreground">Motives</h2>
      <DataViewRecovery
        query={motives}
        title="Couldn’t refresh motives."
        unavailableLabel="Motives unavailable"
      />
      <Dialog open={creating} onOpenChange={setCreating}>
        <SettingsSection
          layout="rows"
          title="Decision Context"
          icon={<CompassIcon />}
          description="Values and reasons behind your priorities. Share this context with authorized agents to help them understand what matters to you."
          action={
            motives.data.length ? (
              <DialogTrigger asChild>
                <SettingsRecordAction label="Add motive">
                  <PlusIcon />
                </SettingsRecordAction>
              </DialogTrigger>
            ) : undefined
          }
        >
          {motives.isError && motives.data.length === 0 ? null : motives.data.length === 0 ? (
            <DataViewEmpty
              title="No motives yet"
              description="Add a value or reason behind your priorities."
            >
              <ShadcnButton onClick={() => setCreating(true)}>Add motive</ShadcnButton>
            </DataViewEmpty>
          ) : (
            <ShadcnItemGroup className="gap-0 overflow-hidden rounded-[inherit]">
              {motives.data.map((motive) => (
                <RecordSummaryTrial
                  editing={{
                    pending: update.isPending,
                    description: motive.detail ?? "",
                    saveTitle: (title) => update.mutateAsync({ id: motive.id, input: { title } }),
                    saveDescription: (detail) =>
                      update.mutateAsync({ id: motive.id, input: { detail: detail || null } }),
                  }}
                  inactive={!motive.isActive}
                  kind="Motive"
                  key={motive.id}
                  title={motive.title}
                  summary={motive.detail}
                  value={motive.isActive ? null : "Paused"}
                  description={motive.detail ?? "No additional context."}
                  actions={
                    <>
                      <ShadcnButton
                        variant="destructive"
                        aria-label={`Remove ${motive.title}`}
                        disabled={remove.isPending}
                        onClick={() =>
                          confirm({
                            title: "Delete motive?",
                            description: "This permanently deletes the motive.",
                            actionLabel: "Delete motive",
                            onConfirm: () => remove.mutate(motive.id),
                          })
                        }
                      >
                        Delete
                      </ShadcnButton>
                      <ShadcnButton
                        variant="secondary"
                        disabled={update.isPending}
                        onClick={() =>
                          update.mutate({ id: motive.id, input: { isActive: !motive.isActive } })
                        }
                      >
                        {motive.isActive ? (
                          <PauseIcon aria-hidden="true" />
                        ) : (
                          <PlayIcon aria-hidden="true" />
                        )}
                        {motive.isActive ? "Pause" : "Resume"}
                      </ShadcnButton>
                    </>
                  }
                />
              ))}
            </ShadcnItemGroup>
          )}
        </SettingsSection>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>New motive</DialogTitle>
            <DialogDescription>Use a value, identity, or reason—not a task.</DialogDescription>
          </DialogHeader>
          <FeedbackForm
            feedback={create.feedback}
            validate={() => (title.trim() ? {} : { title: "Enter a motive." })}
            onSubmit={(event) => {
              event.preventDefault();
              create.mutate();
            }}
          >
            <ShadcnFieldGroup>
              <ShadcnField>
                <ShadcnFieldLabel htmlFor="motive-title">Motive</ShadcnFieldLabel>
                <ShadcnInput
                  id="motive-title"
                  name="title"
                  required
                  onChange={(event) => setTitle(event.target.value)}
                  placeholder="Protect focused time"
                  value={title}
                />
              </ShadcnField>
              <ShadcnField>
                <ShadcnFieldLabel htmlFor="motive-detail">Context</ShadcnFieldLabel>
                <ShadcnTextarea
                  id="motive-detail"
                  name="detail"
                  onChange={(event) => setDetail(event.target.value)}
                  placeholder="Optional explanation for future decisions"
                  value={detail}
                />
              </ShadcnField>
              <ShadcnButton disabled={create.isPending} type="submit">
                <CompassIcon data-icon="inline-start" />
                Create motive
              </ShadcnButton>
            </ShadcnFieldGroup>
          </FeedbackForm>
        </DialogContent>
      </Dialog>

      <MutationFeedback feedback={update.feedback} />
      <MutationFeedback feedback={remove.feedback} />
      {confirmation}
    </div>
  );
}

function MailAccountsControl() {
  const [query, setQuery] = useState("");
  const [params, setParams] = useSearchParams();
  const managedLists = params.get("managed") === "lists";
  const bubbles = useDesktopFilters() && (!params.has("managed") || managedLists);
  const lists = useQuery({
    queryKey: managedMailKey,
    queryFn: api.getManagedMailState,
    enabled: bubbles,
    staleTime: 30_000,
  });
  const listFilter = choiceFilter(
    "list",
    "List",
    managedLists ? (params.get("list") ?? "") : "",
    [
      ["", "All"],
      ...(lists.data?.lists ?? [])
        .filter((list) => list.enabled || list.kind === "custom")
        .map((list) => [list.id, list.title] as const),
    ],
    (value) =>
      setParams((current) => {
        const next = new URLSearchParams(current);
        next.delete("thread");
        if (value) {
          next.set("managed", "lists");
          next.set("list", value);
        } else {
          next.delete("managed");
          next.delete("list");
        }
        return next;
      }),
  );
  const mailboxActive = params.has("mailbox") || mailListScopeFromSearch(params) !== "all";
  const accounts = useQuery({
    queryFn: api.listConnectors,
    queryKey: ["connectors"],
    refetchInterval: visibleConnectorRefreshInterval,
  });
  const enabledAccounts = (accounts.data ?? []).filter((account) => account.mailEnabled);
  const availableIds = new Set(enabledAccounts.map((account) => account.id));
  const requestedIds = params.getAll("account").filter((id) => availableIds.has(id));
  const selectedIds = requestedIds.length
    ? new Set(requestedIds)
    : new Set(enabledAccounts.map((account) => account.id));
  const matchingAccounts = enabledAccounts.filter((account) =>
    [account.label, account.email, account.provider]
      .join(" ")
      .toLocaleLowerCase()
      .includes(query.trim().toLocaleLowerCase()),
  );
  const allInboxes = selectedIds.size > 0 && selectedIds.size === enabledAccounts.length;
  const label = `${selectedIds.size} of ${enabledAccounts.length} mail accounts`;
  const attentionCount = enabledAccounts.filter(
    (account) => !["ready", "syncing"].includes(connectionHealth(account).state),
  ).length;
  const needsAttention = attentionCount > 0 || accounts.isError;
  const triggerLabel = accounts.isPending
    ? "Loading mail accounts"
    : `${label}${needsAttention ? ", attention required" : ""}`;
  const setAccountVisible = (accountId: string, visible: boolean) => {
    const nextIds = new Set(selectedIds);
    visible ? nextIds.add(accountId) : nextIds.delete(accountId);
    if (nextIds.size === 0) return;
    setParams((current) => {
      const next = new URLSearchParams(current);
      next.delete("account");
      next.delete("mailbox");
      next.delete("thread");
      if (nextIds.size !== enabledAccounts.length) {
        for (const id of enabledAccounts.map((account) => account.id)) {
          if (nextIds.has(id)) next.append("account", id);
        }
      }
      return next;
    });
  };

  const accountMenu = (
    <ShadcnPopover
      onOpenChange={(open) => {
        if (!open) setQuery("");
      }}
    >
      <ShadcnPopoverTrigger asChild>
        {bubbles ? (
          <FilterBubble
            label="Inboxes"
            title={needsAttention ? "Inboxes · Check connection" : "Inboxes"}
            aria-label={`Inboxes, ${allInboxes ? "All, " : ""}${triggerLabel}`}
            active={selectedIds.size !== enabledAccounts.length}
            disabled={accounts.isPending}
          >
            {selectedIds.size} of {enabledAccounts.length}
          </FilterBubble>
        ) : (
          <AccountSelectionTrigger
            ariaLabel={triggerLabel}
            className="mail-accounts-trigger"
            disabled={accounts.isPending}
            needsAttention={needsAttention}
            allSynced={
              enabledAccounts.length > 0 &&
              enabledAccounts.every((account) =>
                ["ready", "syncing"].includes(connectionHealth(account).state),
              )
            }
            selectedCount={selectedIds.size}
            totalCount={enabledAccounts.length}
          />
        )}
      </ShadcnPopoverTrigger>
      <AccountSelectionPopoverContent
        className="mail-accounts-popover"
        description={label}
        primaryAction={
          <>
            {accounts.isError ? (
              <ShadcnButton
                className="w-full"
                disabled={accounts.isFetching}
                onClick={() => void accounts.refetch()}
              >
                Retry loading mail accounts
              </ShadcnButton>
            ) : null}
            {attentionCount > 0 ? (
              <ShadcnButton asChild className="w-full">
                <Link to="/settings?page=connections">
                  {reconnectAccountsLabel(attentionCount)}
                </Link>
              </ShadcnButton>
            ) : null}
          </>
        }
        title="Mail accounts"
      >
        {bubbles && (
          <AccountFilterSearch label="Search inboxes" query={query} setQuery={setQuery} />
        )}
        <ShadcnFieldGroup className="mail-accounts-popover__list">
          {query.trim() && !matchingAccounts.length && (
            <p className="px-2 text-sm text-muted-foreground">No matching inboxes</p>
          )}
          {matchingAccounts.map((account) => {
            const health = connectionHealth(account);
            const accountLabel = account.label || account.email || "Connected account";
            const selected = selectedIds.has(account.id);
            return (
              <ShadcnField
                className="mail-account-visibility"
                key={account.id}
                orientation="horizontal"
              >
                <ShadcnSwitch
                  aria-label={`${selected ? "Hide" : "Show"} ${accountLabel}`}
                  checked={selected}
                  disabled={selected && selectedIds.size === 1}
                  id={`mail-account-${account.id}`}
                  onCheckedChange={(checked) => setAccountVisible(account.id, checked === true)}
                />
                <ShadcnFieldLabel htmlFor={`mail-account-${account.id}`}>
                  <ConnectedAccount account={account} />
                </ShadcnFieldLabel>
                <MailAccountHealthIndicator
                  accountLabel={brandTitle(account.provider) || accountLabel}
                  health={health}
                />
              </ShadcnField>
            );
          })}
        </ShadcnFieldGroup>
      </AccountSelectionPopoverContent>
    </ShadcnPopover>
  );
  if (!bubbles) return accountMenu;
  return (
    <WorkspaceHeaderControls label="Mail filters" placement="filters">
      <FilterBubbles
        filters={
          managedLists
            ? [listFilter]
            : [
                {
                  id: "mailbox",
                  label: "Mailbox",
                  active: mailboxActive,
                  all: !mailboxActive,
                  control: <MailAppBarTitle bubble />,
                },
                {
                  id: "accounts",
                  label: "Inboxes",
                  active: selectedIds.size !== enabledAccounts.length,
                  all: allInboxes,
                  control: accountMenu,
                },
                listFilter,
              ]
        }
      />
    </WorkspaceHeaderControls>
  );
}

function MailAccountHealthIndicator({
  accountLabel,
  health,
}: {
  accountLabel: string;
  health: ReturnType<typeof connectionHealth>;
}) {
  if (health.state === "syncing" || health.state === "retrying") {
    return (
      <span
        aria-label={`${accountLabel} account is syncing`}
        className="mail-account-visibility__health"
        data-state="syncing"
        role="img"
      >
        <RefreshIcon aria-hidden="true" className="spin" />
      </span>
    );
  }
  if (health.state === "ready") return null;
  return (
    <span
      aria-label={`${accountLabel} account needs attention`}
      className="mail-account-visibility__health"
      data-state="attention"
      role="img"
    >
      <AlertTriangleIcon aria-hidden="true" />
    </span>
  );
}

function MailSyncButton({
  onSelect,
  variant = "outline",
}: {
  onSelect?: () => void;
  variant?: "ghost" | "outline";
}) {
  const queryClient = useQueryClient();
  const accounts = useQuery({ queryFn: api.listConnectors, queryKey: ["connectors"] });
  const enabledAccounts = useMemo(
    () => accounts.data?.filter((account) => account.mailEnabled) ?? [],
    [accounts.data],
  );
  const lastSyncedAt = enabledAccounts
    .map((account) => account.lastSyncedAt)
    .filter((value): value is string => Boolean(value))
    .sort((left, right) => new Date(right).getTime() - new Date(left).getTime())[0];
  const nextSyncAt = enabledAccounts
    .map((account) => account.nextSyncAt ?? connectionHealth(account).nextSyncAt)
    .filter((value): value is string => Boolean(value))
    .sort((left, right) => new Date(left).getTime() - new Date(right).getTime())[0];
  const syncPaused = enabledAccounts.some((account) =>
    ["reconnect", "service_attention"].includes(connectionHealth(account).state),
  );
  const lastSyncLabel = lastSyncedAt
    ? `Last synced ${formatRelative(lastSyncedAt)}`
    : "Not synced yet";
  const nextSyncLabel = syncPaused
    ? "Sync paused"
    : nextSyncAt
      ? `Next ${formatRelative(nextSyncAt)}`
      : "Next sync not scheduled";
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [failedAccountIds, setFailedAccountIds] = useState<string[]>([]);
  const partialSyncSummary = useRef<string | null>(null);
  const pendingSyncAccounts = useRef(new Set<string>());
  const sync = useFeedbackMutation({
    feedback: { action: "sync mail accounts", safeToRetry: true },
    onMutate: () => {
      setDetailsOpen(false);
      partialSyncSummary.current = null;
    },
    onError: () => setDetailsOpen(true),
    onFeedback: (feedback) => {
      if (partialSyncSummary.current)
        toast.error(feedback.message, {
          ...(feedback.toastId ? { id: feedback.toastId } : {}),
          description: partialSyncSummary.current,
          duration: Number.POSITIVE_INFINITY,
        });
    },
    onSuccess: ({ pending }) =>
      toast.success(
        pending
          ? "Updates saved. Mail synchronization will continue automatically."
          : "Mail accounts synced.",
      ),
    mutationFn: async () => {
      const targets = failedAccountIds.length
        ? enabledAccounts.filter((account) => failedAccountIds.includes(account.id))
        : enabledAccounts;
      const results = await Promise.allSettled(
        targets.map((account) => api.syncConnector(account.id)),
      );
      const failures = results.flatMap((result, index) => {
        const account = targets[index];
        return result.status === "rejected" && account
          ? [{ id: account.id, error: result.reason as unknown }]
          : [];
      });
      setFailedAccountIds(failures.map((failure) => failure.id));
      if (!failedAccountIds.length) pendingSyncAccounts.current.clear();
      let completed = 0;
      let continuing = 0;
      results.forEach((result, index) => {
        const account = targets[index];
        if (result.status !== "fulfilled" || !account) return;
        if (result.value.pending) {
          pendingSyncAccounts.current.add(account.id);
          continuing++;
        } else {
          pendingSyncAccounts.current.delete(account.id);
          completed++;
        }
      });
      partialSyncSummary.current = failures.length
        ? `${completed} of ${targets.length} mail accounts synced. ${continuing} will continue automatically. ${failures.length} ${failures.length === 1 ? "account needs" : "accounts need"} another attempt.`
        : null;
      if (failures.length) {
        const authenticationFailure = failures.find(
          ({ error }) => error instanceof ApiClientError && error.status === 401,
        );
        throw authenticationFailure?.error ?? failures[0]?.error;
      }
      return { pending: pendingSyncAccounts.current.size > 0 };
    },
    onSettled: () =>
      Promise.allSettled([
        queryClient.invalidateQueries({ queryKey: ["connectors"] }),
        queryClient.invalidateQueries({ queryKey: ["mailboxes"] }),
        queryClient.invalidateQueries({ queryKey: ["mail-threads"] }),
      ]),
  });

  const hasSyncDetails = Boolean(
    accounts.isError || sync.feedback?.persistent || failedAccountIds.length,
  );
  useEffect(() => {
    if (!hasSyncDetails) setDetailsOpen(false);
  }, [hasSyncDetails]);

  return (
    <div className="mail-sync-control">
      {hasSyncDetails && (
        <ShadcnPopover open={detailsOpen} onOpenChange={setDetailsOpen}>
          <ShadcnPopoverTrigger asChild>
            <ActionButton aria-label="Mail sync details" size="icon-sm" variant="ghost">
              <AlertTriangleIcon aria-hidden="true" />
            </ActionButton>
          </ShadcnPopoverTrigger>
          <ShadcnPopoverContent className="space-y-3" align="end">
            <ShadcnPopoverHeader>
              <ShadcnPopoverTitle>Mail sync needs attention</ShadcnPopoverTitle>
            </ShadcnPopoverHeader>
            <QueryFeedback query={accounts} title="Couldn’t load mail accounts." />
            <MutationFeedback feedback={sync.feedback} />
          </ShadcnPopoverContent>
        </ShadcnPopover>
      )}
      <Tooltip>
        <TooltipTrigger asChild>
          <ShadcnButton
            className="mail-sync-control__action"
            aria-label={
              failedAccountIds.length ? "Retry failed mail accounts" : "Sync all mail accounts"
            }
            disabled={accounts.isPending || enabledAccounts.length === 0 || sync.isPending}
            onClick={() => {
              onSelect?.();
              sync.mutate();
            }}
            size="icon-sm"
            variant={variant}
          >
            <RefreshIcon aria-hidden="true" className={sync.isPending ? "spin" : ""} />
          </ShadcnButton>
        </TooltipTrigger>
        <TooltipContent>
          <p>{lastSyncLabel}</p>
          <p>{nextSyncLabel}</p>
        </TooltipContent>
      </Tooltip>
    </div>
  );
}

type SettingsSectionId =
  | "ritual-morning"
  | "ritual-evening"
  | "ritual-history"
  | "completed-outcomes"
  | "security"
  | "setup"
  | "activity"
  | "agent-settings"
  | "agent-connections"
  | "calendar"
  | "connections"
  | "finances"
  | "goals"
  | "invitations"
  | "mail"
  | "motives"
  | "memory"
  | "profile"
  | "reviews"
  | "sessions"
  | "tasks"
  | "texting"
  | "wallpaper"
  | "desktop"
  | "pet"
  | "notifications"
  | "active-cards"
  | "rituals"
  | "workspace-access";

const secondarySettings: Array<{
  icon: Icon;
  id: SettingsSectionId;
  label: string;
  parent: SettingsSectionId;
}> = [
  { icon: SunIcon, id: "ritual-morning", label: "Morning", parent: "rituals" },
  { icon: MoonIcon, id: "ritual-evening", label: "Evening", parent: "rituals" },
  { icon: ActivityIcon, id: "ritual-history", label: "History", parent: "rituals" },
  { icon: CheckIcon, id: "completed-outcomes", label: "Completed Outcomes", parent: "goals" },
  { icon: SparklesIcon, id: "setup", label: "Setup", parent: "profile" },
  { icon: TargetIcon, id: "agent-settings", label: "Agent Settings", parent: "connections" },
  { icon: PlugIcon, id: "agent-connections", label: "Connected Agents", parent: "connections" },
  { icon: ShieldCheckIcon, id: "workspace-access", label: "Workspace Access", parent: "security" },
  { icon: LockIcon, id: "sessions", label: "Signed-In Devices", parent: "security" },
  { icon: UserIcon, id: "invitations", label: "Invitations", parent: "security" },
];
const settingsNavigation: Array<{
  items: Array<{ icon: Icon; id: SettingsSectionId; label: string }>;
  label: string;
}> = [
  {
    label: "Account",
    items: [
      { icon: UserIcon, id: "profile", label: "Profile" },
      { icon: CloudIcon, id: "connections", label: "Connections" },
      { icon: LockIcon, id: "security", label: "Security & Access" },
      { icon: ActivityIcon, id: "activity", label: "Activity Log" },
    ],
  },
  {
    label: "Personal",
    items: [
      memorySettingsSection,
      { icon: TargetIcon, id: "goals", label: "Goals & Motives" },
      { icon: SparklesIcon, id: "rituals", label: "Rituals" },
    ],
  },
  {
    label: "Workspaces",
    items: [
      { icon: CalendarIcon, id: "calendar", label: "Calendar" },
      { icon: ListChecksIcon, id: "tasks", label: "Tasks" },
      { icon: MailIcon, id: "mail", label: "Mail" },
      { icon: BankIcon, id: "finances", label: "Finances" },
    ],
  },
  {
    label: "App",
    items: [
      { icon: NotificationIcon, id: "notifications", label: "Notifications" },
      { icon: ListChecksIcon, id: "active-cards", label: "Active cards" },
      { ...textingSettingsNavigationItem, id: "texting", label: "Texting" },
      { icon: ImageIcon, id: "wallpaper", label: "Wallpaper" },
      { icon: MonitorIcon, id: "desktop", label: "Desktop App" },
      { icon: BubblesIcon, id: "pet", label: "Desktop Pet" },
    ],
  },
];
const settingsSectionIds = new Set<SettingsSectionId>([
  ...settingsNavigation.flatMap((group) => group.items.map((item) => item.id)),
  ...secondarySettings.map((item) => item.id),
  "reviews",
]);
function settingsParent(section: SettingsSectionId): SettingsSectionId {
  return (settingsParents[section] as SettingsSectionId | undefined) ?? section;
}
function searchableSettingsNavigation(canManageInvitations: boolean, access: WorkspaceAccess) {
  return [
    ...visibleSettingsNavigation(canManageInvitations, access),
    {
      label: "More settings",
      items: secondarySettings.filter(
        (item) =>
          access.opens(settingsSectionPath(item.id)) &&
          (item.id !== "invitations" || canManageInvitations) &&
          (!["wallpaper", "pet"].includes(item.id) || isTauri()),
      ),
    },
  ];
}

function settingsSectionFromSearch(search: string): SettingsSectionId {
  const requestedSection = settingsRoute(search);
  return requestedSection === "account"
    ? "profile"
    : requestedSection === "calendars"
      ? "calendar"
      : requestedSection === "agents" || requestedSection === "automations"
        ? "workspace-access"
        : settingsSectionIds.has(requestedSection as SettingsSectionId)
          ? (requestedSection as SettingsSectionId)
          : "profile";
}

export function settingsSectionPath(section: SettingsSectionId): string {
  return settingsPath(section);
}

function settingsSectionLabel(section: SettingsSectionId): string {
  return (
    [...settingsNavigation.flatMap((group) => group.items), ...secondarySettings].find(
      (item) => item.id === section,
    )?.label ?? "Settings"
  );
}

/** One permission rule for every surface that lists account sections. */
function visibleSettingsNavigation(canManageInvitations: boolean, access: WorkspaceAccess) {
  return settingsNavigation
    .map((group) => ({
      ...group,
      items: group.items.filter(
        (item) =>
          access.opens(settingsSectionPath(item.id)) &&
          (item.id !== "invitations" || canManageInvitations) &&
          (item.id !== "wallpaper" || isTauri()) &&
          (isTauri() || !["pet", "notifications"].includes(item.id)),
      ),
    }))
    .filter((group) => group.items.length > 0);
}

function workspaceActionBadge(
  id: SettingsSectionId,
  workspaceActions: WorkspaceSettingsActions,
): string | undefined {
  if (id !== "mail" && id !== "finances" && id !== "calendar" && id !== "tasks") {
    return undefined;
  }
  return workspaceActions[id] ? "Action required" : undefined;
}

function SettingsSidebarNavigation({
  canManageInvitations,
  onNavigate,
  section,
  workspaceActions,
  counts,
}: {
  canManageInvitations: boolean;
  onNavigate: () => void;
  section: SettingsSectionId;
  workspaceActions: WorkspaceSettingsActions;
  counts: ReturnType<typeof useSettingsSidebarCounts>;
}) {
  const navigationSection = useNavigationSection();
  const access = useWorkspaceAccess();
  return (
    <>
      {visibleSettingsNavigation(canManageInvitations, access)
        .filter((group) => !navigationSection || group.label.toLowerCase() === navigationSection)
        .map((group) => (
          <ShadcnSidebarGroup key={group.label}>
            <ShadcnSidebarGroupLabel>{group.label}</ShadcnSidebarGroupLabel>
            <ShadcnSidebarGroupContent>
              <nav aria-label={group.label}>
                <ShadcnSidebarMenu>
                  {group.items.map(({ icon, id, label }) => {
                    const badge = workspaceActionBadge(id, workspaceActions);
                    const children = secondarySettings.filter(
                      (child) =>
                        child.parent === id &&
                        access.opens(settingsSectionPath(child.id)) &&
                        (child.id !== "invitations" || canManageInvitations),
                    );
                    return (
                      <SidebarNavigationItem
                        {...(badge ? { badge } : {})}
                        count={
                          id === "connections" ||
                          id === "agent-connections" ||
                          id === "goals" ||
                          id === "motives"
                            ? counts[id]
                            : undefined
                        }
                        contextMenu={
                          children.length > 0
                            ? children.map(
                                ({ id: childId, label: childLabel, icon: ChildIcon }) => (
                                  <ContextMenuItem key={childId} asChild>
                                    <Link to={settingsSectionPath(childId)} onClick={onNavigate}>
                                      <ChildIcon aria-hidden="true" />
                                      {childLabel}
                                    </Link>
                                  </ContextMenuItem>
                                ),
                              )
                            : undefined
                        }
                        icon={icon}
                        isActive={settingsParent(section) === id}
                        key={id}
                        label={label}
                        onNavigate={onNavigate}
                        path={settingsSectionPath(id)}
                      />
                    );
                  })}
                </ShadcnSidebarMenu>
              </nav>
            </ShadcnSidebarGroupContent>
          </ShadcnSidebarGroup>
        ))}
    </>
  );
}

function SettingsPage(props: { setEditor: (editor: Editor) => void; user: User }) {
  return (
    <SettingsFeedbackContext.Provider value={true}>
      <SettingsPageContent {...props} />
    </SettingsFeedbackContext.Provider>
  );
}

function SettingsPageContent({
  setEditor,
  user,
}: {
  setEditor: (editor: Editor) => void;
  user: User;
}) {
  const access = useWorkspaceAccess();
  const location = useLocation();
  const section = settingsSectionFromSearch(location.search);
  const canonical = new URLSearchParams(location.search);
  const destination = new URLSearchParams(settingsSectionPath(section).split("?")[1]);
  canonical.delete("section");
  canonical.delete("page");
  canonical.delete("subpage");
  for (const [key, value] of canonical) destination.append(key, value);
  if (location.search !== `?${destination}`) {
    return <Navigate replace to={`/settings?${destination}${location.hash}`} />;
  }
  const legacyRule = new URLSearchParams(location.search).get("reviewRule");
  if (section === "mail" && legacyRule)
    return (
      <Navigate
        replace
        to={`/settings?page=mail&review=${encodeURIComponent(`mail-rule:${legacyRule}`)}`}
      />
    );
  if (section === "reviews") {
    const next = new URLSearchParams(location.search);
    next.delete("section");
    next.delete("page");
    next.delete("subpage");
    return <Navigate replace to={`/reviews${next.size ? `?${next}` : ""}`} />;
  }
  if (section === "wallpaper" && !isTauri()) {
    return <Navigate replace to="/settings?page=profile" />;
  }
  if (["pet", "notifications"].includes(section) && !isTauri()) {
    return <Navigate replace to="/settings?page=desktop" />;
  }
  if (section === "invitations" && user.canManageInvitations !== true) {
    return <Navigate replace to="/settings?page=profile" />;
  }
  return (
    <SettingsPageLayout
      key={section}
      back={
        settingsParent(section) !== section
          ? {
              to: settingsSectionPath(settingsParent(section)),
              label: `Back to ${settingsSectionLabel(settingsParent(section))}`,
            }
          : undefined
      }
      section={section}
      actions={
        section === "calendar" ||
        section === "tasks" ||
        section === "mail" ||
        section === "finances" ? (
          <ReviewNavigation workspace={section} />
        ) : undefined
      }
      title={settingsSectionLabel(section)}
      description={settingsDescriptions[section]}
      search={
        !hasGlass() && (
          <SettingsSearch
            groups={searchableSettingsNavigation(user.canManageInvitations === true, access)}
          />
        )
      }
    >
      <FinanceRecoveryReturn />
      {section === "memory" ? <MemoryPage ownerId={user.id} /> : null}
      {section === "mail" ? (
        <div className="settings-stack">
          <WorkspacePreferencesSection workspace="mail" />
          {isTauri() ? <DesktopSettingsPanel section="mail" /> : null}
          <WorkspaceSettings domain="mail" />
        </div>
      ) : null}
      {section === "finances" ? (
        <div className="settings-stack">
          <WorkspacePreferencesSection workspace="finances" />
          {isTauri() ? <DesktopSettingsPanel section="finances" /> : null}
          {hasGlass() && <FinanceSetupPage embedded />}
          <FinanceSettings />
          <WorkspaceSettings domain="finances" />
        </div>
      ) : null}
      {section === "calendar" ? (
        <div className="settings-stack">
          <WorkspacePreferencesSection workspace="calendar" />
          {isTauri() ? <DesktopSettingsPanel section="calendar" /> : null}
          <CalendarsSettings setEditor={setEditor} />
          <WorkspaceGuidance domain="calendar" />
          <WorkspaceSettings domain="calendar" />
        </div>
      ) : null}
      {section === "tasks" ? (
        <div className="settings-stack">
          <WorkspacePreferencesSection workspace="tasks" />
          {isTauri() ? <DesktopSettingsPanel section="tasks" /> : null}
          <WorkspaceSettings domain="tasks" />
        </div>
      ) : null}
      {section === "connections" ? (
        <div className="settings-stack">
          {access.full ? <ConnectorsSettings /> : null}
          <RelatedSettings
            title="Assistants"
            items={[
              {
                label: "Connected Agents",
                description: "Manage assistant connections, credentials, and granted permissions.",
                section: "agent-connections",
              },
            ]}
          />
        </div>
      ) : null}
      {section === "security" ? (
        <div className="settings-stack">
          <ProfileSecurity user={user} />
          <RelatedSettings
            title="Access"
            items={[
              {
                label: "Signed-In Devices",
                description: "Review active sessions and revoke devices you no longer use.",
                section: "sessions",
              },
              {
                label: "Workspace Access",
                description: "Inspect permissions by workspace and manage approval policy.",
                section: "workspace-access",
              },
              ...(user.canManageInvitations
                ? [
                    {
                      label: "Invitations",
                      description: "Manage invitations to nohmi.",
                      section: "invitations",
                    },
                  ]
                : []),
            ]}
          />
        </div>
      ) : null}
      {section === "agent-settings" ? <AgentSettings /> : null}
      {section === "agent-connections" ? <ConnectedAgentsSettings /> : null}
      {section === "workspace-access" ? <WorkspaceAccessSettings /> : null}
      {section === "activity" ? <ActivityPage /> : null}
      {section === "rituals" ? (
        <RitualSettings view="overview" timeZone={user.planningTimezone} />
      ) : null}
      {section === "ritual-morning" ? (
        <RitualSettings view="morning" content="checklist" timeZone={user.planningTimezone} />
      ) : null}
      {section === "ritual-evening" ? (
        <RitualSettings view="evening" content="checklist" timeZone={user.planningTimezone} />
      ) : null}
      {section === "ritual-history" ? (
        <RitualSettings view="history" timeZone={user.planningTimezone} />
      ) : null}
      {section === "completed-outcomes" ? <GoalsPage completedOnly /> : null}
      {section === "goals" ? (
        <div className="settings-stack">
          <GoalsPage />
          <MotivesPage />
        </div>
      ) : null}
      {section === "profile" ? <ProfileSettings user={user} /> : null}
      {section === "setup" ? <SetupSettings user={user} /> : null}
      {section === "invitations" ? <InvitationsSettings /> : null}
      {section === "sessions" ? <SessionsSettings /> : null}
      {section === "tasks" || (section === "notifications" && !isTauri()) ? (
        <RelatedSettings
          title="Active cards"
          items={[
            {
              section: "active-cards",
              label: "Active cards",
              description: "Set creation defaults, placement, grouping, sounds, and appearance.",
            },
          ]}
        />
      ) : null}
      {section === "active-cards" ? <ActiveCardsSettings ownerId={user.id} /> : null}
      {section === "texting" ? (
        <>
          <TextingAgentSettings key={user.id} userId={user.id} />
          <TextingSettings />
        </>
      ) : null}
      {section === "desktop" && !isTauri() ? <DesktopDownloads /> : null}
      {section === "wallpaper" ? <PinterestWallpaperSettingsPanel /> : null}
      {isTauri() && (section === "desktop" || section === "pet" || section === "notifications") ? (
        <DesktopSettingsPanel section={section} />
      ) : null}
    </SettingsPageLayout>
  );
}

function CalendarsSettings({ setEditor }: { setEditor: (editor: Editor) => void }) {
  const { confirm, confirmation } = useConfirmAction();
  const queryClient = useQueryClient();
  const query = useQuery({ queryFn: api.listCalendars, queryKey: ["calendars"] });
  const accounts = useQuery({ queryFn: api.listConnectors, queryKey: ["connectors"] });
  const selected = useFeedbackMutation({
    feedback: { action: "change calendar visibility", safeToRetry: true },
    mutationFn: ({ id, value }: { id: string; value: boolean }) =>
      api.setCalendarSelected(id, value),
    onSuccess: () => invalidateMaterial(queryClient),
  });
  const remove = useFeedbackMutation({
    feedback: { action: "delete this calendar", safeToRetry: false },
    mutationFn: api.deleteCalendar,
    onSuccess: () => invalidateMaterial(queryClient),
  });
  const calendarGroups = groupCalendarsByAccount(accounts.data ?? [], query.data ?? []);
  if (query.isPending) return <DataViewLoading label="Loading calendar sources" />;
  if (query.isError && !query.data)
    return (
      <DataViewRecovery
        query={query}
        title="Couldn’t load calendars."
        unavailableLabel="Calendar sources unavailable"
      />
    );
  return (
    <SettingsSection
      action={
        <ShadcnButton onClick={() => setEditor({ kind: "calendar" })}>
          <PlusIcon data-icon="inline-start" className="size-[15px]" /> Local calendar
        </ShadcnButton>
      }
      description="Choose what appears in your unified view."
      title="Calendar sources"
      layout="rows"
    >
      <DataViewRecovery
        query={query}
        title="Couldn’t load calendars."
        unavailableLabel="Calendar sources unavailable"
      />
      <DataViewRecovery
        query={accounts}
        title="Couldn’t load connected accounts."
        unavailableLabel="Connected accounts unavailable"
      />
      {calendarGroups.length ? (
        <div>
          {calendarGroups.map((group) => (
            <section
              key={group.accountId}
              className="border-b border-(--settings-divider-color) last:border-b-0"
            >
              <div className="settings-subsection__header flex min-w-0 items-center gap-3 p-4">
                <ConnectedAccount
                  account={{
                    avatarUrl: group.account?.avatarUrl,
                    email: group.account?.email,
                    label: group.label,
                    provider: group.provider,
                  }}
                />
                <span className="shrink-0 text-xs text-muted-foreground">
                  {group.calendars.filter((calendar) => calendar.isSelected).length} /{" "}
                  {group.calendars.length}
                </span>
              </div>
              <ShadcnFieldGroup>
                {group.calendars.map((calendar) => (
                  <ShadcnField key={calendar.id} orientation="horizontal">
                    <ShadcnFieldLabel htmlFor={`calendar-visible-${calendar.id}`}>
                      {calendar.name}
                      {!calendar.isWritable ? (
                        <ExternalLinkIcon
                          aria-label="Subscribed calendar"
                          className="size-4 text-muted-foreground"
                          role="img"
                        />
                      ) : null}
                    </ShadcnFieldLabel>
                    <div data-settings-row-actions="" className="flex shrink-0 items-center gap-3">
                      {calendar.provider === "local" ? (
                        <ActionButton
                          aria-label={`Delete ${calendar.name}`}
                          disabled={remove.isPending}
                          onClick={() =>
                            confirm({
                              title: "Delete calendar?",
                              description:
                                "This permanently deletes this local calendar and its events.",
                              actionLabel: "Delete calendar",
                              onConfirm: () => remove.mutate(calendar.id),
                            })
                          }
                          size="icon"
                          type="button"
                          variant="ghost"
                        >
                          <TrashIcon />
                        </ActionButton>
                      ) : null}
                      <ShadcnSwitch
                        id={`calendar-visible-${calendar.id}`}
                        aria-label={
                          calendar.isSelected ? `Hide ${calendar.name}` : `Show ${calendar.name}`
                        }
                        checked={calendar.isSelected}
                        disabled={selected.isPending}
                        onCheckedChange={(checked) =>
                          selected.mutate({ id: calendar.id, value: checked === true })
                        }
                      />
                    </div>
                  </ShadcnField>
                ))}
              </ShadcnFieldGroup>
            </section>
          ))}
        </div>
      ) : !query.isError ? (
        <DataViewEmpty
          title="No calendar sources"
          description="Add a local calendar or connect an account to choose what appears."
        />
      ) : null}

      <MutationFeedback feedback={selected.feedback} />
      <MutationFeedback feedback={remove.feedback} />
      {confirmation}
    </SettingsSection>
  );
}

function ConnectorsSettings() {
  const { confirm, confirmation } = useConfirmAction();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryFn: api.listConnectors,
    queryKey: ["connectors"],
    refetchInterval: visibleConnectorRefreshInterval,
  });
  const xAccount = useQuery({
    queryFn: api.getXBookmarkAccount,
    queryKey: ["x-bookmarks", "account"],
  });
  const xFolders = useQuery({
    enabled: Boolean(xAccount.data),
    queryFn: api.listXBookmarkFolders,
    queryKey: ["x-bookmarks", "folders"],
  });
  const [showICloud, setShowICloud] = useState(false);
  const [showImap, setShowImap] = useState(false);
  const [icloudStep, setICloudStep] = useState<1 | 2>(1);
  const [connectMenuOpen, setConnectMenuOpen] = useState(false);
  const [icloudReconnectAccount, setICloudReconnectAccount] = useState<CalendarAccount | null>(
    null,
  );
  const googleConnect = useFeedbackMutation({
    feedback: { action: "connect Google", safeToRetry: true },
    mutationFn: async ({ accountId }: { accountId?: string }) => {
      const url = await api.getGoogleAuthorizationUrl({
        ...(accountId ? { accountId } : {}),
      });
      if (isTauri()) {
        const { openUrl } = await import("@tauri-apps/plugin-opener");
        await openUrl(url);
        return;
      }
      window.location.assign(url);
    },
  });
  const xConnect = useFeedbackMutation({
    feedback: { action: "connect X bookmarks", safeToRetry: true },
    mutationFn: async () => {
      const url = await api.getXBookmarkAuthorizationUrl();
      if (isTauri()) {
        const { openUrl } = await import("@tauri-apps/plugin-opener");
        await openUrl(url);
        return;
      }
      window.location.assign(url);
    },
  });
  const refreshXBookmarks = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["x-bookmarks", "account"] }),
      queryClient.invalidateQueries({ queryKey: ["x-bookmarks", "folders"] }),
    ]);
  const selectXFolder = useFeedbackMutation({
    feedback: { action: "select this bookmark folder", safeToRetry: true },
    mutationFn: api.selectXBookmarkFolder,
    onSuccess: refreshXBookmarks,
  });
  const syncXBookmarks = useFeedbackMutation({
    feedback: { action: "sync your bookmarks", safeToRetry: true },
    mutationFn: api.syncXBookmarks,
    onSuccess: refreshXBookmarks,
  });
  const disconnectXBookmarks = useFeedbackMutation({
    feedback: { action: "disconnect X bookmarks", safeToRetry: false },
    mutationFn: api.deleteXBookmarkAccount,
    onSuccess: refreshXBookmarks,
  });
  const icloudConnect = useFeedbackMutation({
    feedback: { action: "connect iCloud", form: true },
    mutationFn: (form: FormData) =>
      api.connectICloud({
        appSpecificPassword: String(form.get("appSpecificPassword")),
        calendar: form.get("calendar") === "on",
        email: String(form.get("email")),
        mail: form.get("mail") === "on",
      }),
    onSuccess: () => {
      setShowICloud(false);
      setICloudReconnectAccount(null);
      return Promise.all([
        queryClient.invalidateQueries({ queryKey: ["connectors"] }),
        queryClient.invalidateQueries({ queryKey: ["mailboxes"] }),
        queryClient.invalidateQueries({ queryKey: ["mail-threads"] }),
        invalidateMaterial(queryClient),
      ]);
    },
  });
  const sync = useFeedbackMutation({
    feedback: { action: "sync this account", safeToRetry: true },
    mutationFn: api.syncConnector,
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ["connectors"] }),
        invalidateMaterial(queryClient),
      ]),
    onSuccess: (result) =>
      toast.success(
        result.pending
          ? "Updates saved. Mail synchronization will continue automatically."
          : "Connection synced.",
      ),
  });
  const disconnect = useFeedbackMutation({
    feedback: { action: "disconnect this account", safeToRetry: false },
    mutationFn: api.deleteConnector,
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ["connectors"] }),
        invalidateMaterial(queryClient),
      ]),
  });
  if (query.isPending) return <DataViewLoading label="Loading connections" />;
  if (query.isError && !query.data)
    return (
      <DataViewRecovery
        query={query}
        title="Couldn’t load connections."
        unavailableLabel="Connections unavailable"
      />
    );
  return (
    <SettingsSection
      action={
        <DropdownMenu onOpenChange={setConnectMenuOpen} open={connectMenuOpen}>
          <DropdownMenuTrigger asChild>
            <ShadcnButton>
              <PlusIcon aria-hidden="true" data-icon="inline-start" /> Connect
            </ShadcnButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuLabel>Connect an account</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem
                disabled={googleConnect.isPending}
                onSelect={() => googleConnect.mutate({})}
              >
                <CalendarProviderEmblem provider="google" />
                Google
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() => {
                  setICloudReconnectAccount(null);
                  setICloudStep(1);
                  setShowICloud(true);
                }}
              >
                <CalendarProviderEmblem provider="icloud" />
                iCloud
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setShowImap(true)}>
                <MailIcon aria-hidden="true" />
                Other mailbox (IMAP)
              </DropdownMenuItem>
              <DropdownMenuItem disabled={xConnect.isPending} onSelect={() => xConnect.mutate()}>
                <ExternalLinkIcon aria-hidden="true" />X bookmarks
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      }
      description="One account can expose Calendar, Mail, or both. Providers remain authoritative."
      title="Connections"
    >
      <ConnectionAuthorizationOutcome
        onConnected={() => {
          void Promise.all([
            queryClient.invalidateQueries({ queryKey: ["connectors"] }),
            queryClient.invalidateQueries({ queryKey: ["x-bookmarks", "account"] }),
            queryClient.invalidateQueries({ queryKey: ["x-bookmarks", "folders"] }),
            queryClient.invalidateQueries({ queryKey: ["mailboxes"] }),
            queryClient.invalidateQueries({ queryKey: ["mail-threads"] }),
            invalidateMaterial(queryClient),
          ]);
        }}
        onRetry={(provider) => {
          if (provider === "google") googleConnect.mutate({});
          else if (provider === "x") xConnect.mutate();
          else setConnectMenuOpen(true);
        }}
      />
      <DataViewRecovery
        query={query}
        title="Couldn’t load connected accounts."
        unavailableLabel="Connections unavailable"
      />
      <DataViewRecovery
        query={xAccount}
        title="Couldn’t load X bookmarks account."
        unavailableLabel="X bookmarks unavailable"
      />
      <DataViewRecovery
        query={xFolders}
        title="Couldn’t load bookmark folders."
        unavailableLabel="Bookmark folders unavailable"
      />
      <ImapConnectDialog
        onConnected={() =>
          Promise.all([
            queryClient.invalidateQueries({ queryKey: ["connectors"] }),
            queryClient.invalidateQueries({ queryKey: ["mailboxes"] }),
            queryClient.invalidateQueries({ queryKey: ["mail-threads"] }),
          ])
        }
        onOpenChange={setShowImap}
        open={showImap}
      />
      <Dialog
        open={showICloud}
        onOpenChange={(open) => {
          if (!icloudConnect.isPending) setShowICloud(open);
        }}
      >
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Add iCloud</DialogTitle>
            <DialogDescription>
              {icloudStep === 1
                ? "Step 1 of 2 · Enter your Apple Account credentials."
                : "Step 2 of 2 · Choose services to connect."}
            </DialogDescription>
          </DialogHeader>
          <FeedbackForm
            feedback={icloudConnect.feedback}
            className="icloud-connect-panel"
            onSubmit={(event) => {
              event.preventDefault();
              if (icloudStep === 1) setICloudStep(2);
              else icloudConnect.mutate(new FormData(event.currentTarget));
            }}
          >
            <ShadcnAlert>
              <CloudIcon />
              <ShadcnAlertDescription>
                Use an app-specific password—not your Apple Account password. It is encrypted and
                can be revoked from Apple at any time.
              </ShadcnAlertDescription>
            </ShadcnAlert>
            <fieldset hidden={icloudStep !== 1}>
              <ShadcnFieldGroup className="icloud-connect-panel__fields">
                <ShadcnField>
                  <ShadcnFieldLabel htmlFor="icloud-email">Apple Account email</ShadcnFieldLabel>
                  <ShadcnInput
                    autoComplete="email"
                    id="icloud-email"
                    name="email"
                    placeholder="name@icloud.com"
                    defaultValue={icloudReconnectAccount?.email ?? ""}
                    required
                    type="email"
                  />
                </ShadcnField>
                <ShadcnField>
                  <ShadcnFieldLabel htmlFor="icloud-app-password">
                    App-specific password
                  </ShadcnFieldLabel>
                  <ShadcnInput
                    autoComplete="off"
                    id="icloud-app-password"
                    name="appSpecificPassword"
                    placeholder="xxxx-xxxx-xxxx-xxxx"
                    required
                    type="password"
                  />
                </ShadcnField>
              </ShadcnFieldGroup>
            </fieldset>
            <ShadcnFieldSet hidden={icloudStep !== 2}>
              <ShadcnFieldLegend variant="label">Services to connect</ShadcnFieldLegend>
              <ShadcnFieldGroup className="icloud-service-options">
                <ShadcnField orientation="horizontal">
                  <ShadcnSwitch defaultChecked id="icloud-mail" name="mail" />
                  <ShadcnFieldContent>
                    <ShadcnFieldLabel htmlFor="icloud-mail">Mail</ShadcnFieldLabel>
                    <ShadcnFieldDescription>
                      Read mailboxes and message content through IMAP.
                    </ShadcnFieldDescription>
                  </ShadcnFieldContent>
                </ShadcnField>
                <ShadcnField orientation="horizontal">
                  <ShadcnSwitch defaultChecked id="icloud-calendar" name="calendar" />
                  <ShadcnFieldContent>
                    <ShadcnFieldLabel htmlFor="icloud-calendar">Calendar</ShadcnFieldLabel>
                    <ShadcnFieldDescription>
                      Read and edit calendars through CalDAV.
                    </ShadcnFieldDescription>
                  </ShadcnFieldContent>
                </ShadcnField>
              </ShadcnFieldGroup>
            </ShadcnFieldSet>
            <div className="icloud-connect-panel__footer">
              <a href="https://account.apple.com/account/manage" rel="noreferrer" target="_blank">
                Create an app-specific password <ExternalLinkIcon className="size-[13px]" />
              </a>
              <div>
                <ShadcnButton
                  onClick={() => {
                    setShowICloud(false);
                    setICloudReconnectAccount(null);
                  }}
                  type="button"
                  variant="ghost"
                >
                  Cancel
                </ShadcnButton>
                {icloudStep === 2 ? (
                  <ShadcnButton
                    type="button"
                    variant="secondary"
                    disabled={icloudConnect.isPending}
                    onClick={() => setICloudStep(1)}
                  >
                    Back
                  </ShadcnButton>
                ) : null}
                <ShadcnButton disabled={icloudConnect.isPending} type="submit">
                  {icloudConnect.isPending
                    ? "Connecting iCloud"
                    : icloudStep === 1
                      ? "Continue"
                      : "Add iCloud"}
                </ShadcnButton>
              </div>
            </div>
          </FeedbackForm>
        </DialogContent>
      </Dialog>
      {xAccount.data ? (
        <XBookmarksConnectorRow
          account={xAccount.data}
          disconnect={() =>
            confirm({
              title: "Disconnect X bookmarks?",
              description: "This stops syncing your X bookmarks.",
              actionLabel: "Disconnect X bookmarks",
              onConfirm: () => disconnectXBookmarks.mutate(),
            })
          }
          folders={xFolders.data ?? []}
          selectFolder={(folderId) => selectXFolder.mutate(folderId)}
          sync={() => syncXBookmarks.mutate()}
          syncing={selectXFolder.isPending || syncXBookmarks.isPending}
        />
      ) : null}
      {query.data?.length ? (
        <ShadcnItemGroup>
          {query.data.map((account) => (
            <ConnectorRow
              account={account}
              disconnect={() =>
                confirm({
                  title: "Disconnect account?",
                  description: "This stops syncing this account with nohmi.",
                  actionLabel: "Disconnect account",
                  onConfirm: () => disconnect.mutate(account.id),
                })
              }
              {...(account.provider === "google" && !account.mailEnabled
                ? { enableMail: () => googleConnect.mutate({ accountId: account.id }) }
                : {})}
              key={account.id}
              {...(connectionHealth(account).state === "reconnect"
                ? {
                    reconnect: () => {
                      if (account.provider === "google") {
                        googleConnect.mutate({ accountId: account.id });
                      } else {
                        setICloudReconnectAccount(account);
                        setICloudStep(1);
                        setShowICloud(true);
                      }
                    },
                  }
                : {})}
              sync={() => sync.mutate(account.id)}
              syncing={sync.isPending && sync.variables === account.id}
            />
          ))}
        </ShadcnItemGroup>
      ) : !query.isError && xAccount.isSuccess && !xAccount.data ? (
        <DataViewEmpty
          title="No connected accounts"
          description="Your local calendar works without a connection. Use Connect when you want to add an account."
        />
      ) : null}

      <MutationFeedback feedback={googleConnect.feedback} />
      <MutationFeedback feedback={xConnect.feedback} />
      <MutationFeedback feedback={selectXFolder.feedback} />
      <MutationFeedback feedback={syncXBookmarks.feedback} />
      <MutationFeedback feedback={disconnectXBookmarks.feedback} />
      <MutationFeedback feedback={sync.feedback} />
      <MutationFeedback feedback={disconnect.feedback} />
      {confirmation}
    </SettingsSection>
  );
}

function XBookmarksConnectorRow({
  account,
  disconnect,
  folders,
  selectFolder,
  sync,
  syncing,
}: {
  account: XBookmarkAccount;
  disconnect: () => void;
  folders: Array<{ id: string; name: string; remoteFolderId: string }>;
  selectFolder: (folderId: string) => void;
  sync: () => void;
  syncing: boolean;
}) {
  return (
    <ShadcnItem variant="secondary">
      <ShadcnItemMedia className="provider-icon" variant="icon">
        𝕏
      </ShadcnItemMedia>
      <ShadcnItemContent>
        <ShadcnItemTitle>{account.displayName ?? `@${account.username}`}</ShadcnItemTitle>
        <ShadcnItemDescription>
          {account.syncError
            ? "X bookmarks need attention. Try syncing again or reconnect X."
            : account.lastSyncedAt
              ? `Synced ${formatRelative(account.lastSyncedAt)}`
              : "Select the bookmark folder to sync"}
        </ShadcnItemDescription>
        <div className="capability-badges">
          <ShadcnBadge variant="secondary">Read-only bookmarks</ShadcnBadge>
          <ShadcnNativeSelect
            aria-label="X bookmark folder"
            disabled={syncing || !folders.length}
            onChange={(event) => selectFolder(event.target.value)}
            value={account.selectedFolderId ?? ""}
          >
            <NativeSelectOption disabled value="">
              Choose a folder
            </NativeSelectOption>
            {folders.map((folder) => (
              <NativeSelectOption key={folder.id} value={folder.remoteFolderId}>
                {folder.name}
              </NativeSelectOption>
            ))}
          </ShadcnNativeSelect>
        </div>
      </ShadcnItemContent>
      <ShadcnItemActions>
        <ShadcnBadge variant={account.syncStatus === "error" ? "destructive" : "secondary"}>
          {account.syncStatus === "error"
            ? "Needs attention"
            : account.syncStatus === "syncing"
              ? "Syncing"
              : "Ready"}
        </ShadcnBadge>
        <ActionButton
          aria-label={`Sync X bookmarks for ${account.username}`}
          disabled={syncing || !account.selectedFolderId}
          onClick={sync}
          size="icon"
          type="button"
          variant="ghost"
        >
          <RefreshIcon className={syncing ? "spin" : ""} />
        </ActionButton>
        <ActionButton
          aria-label={`Disconnect X bookmarks for ${account.username}`}
          onClick={disconnect}
          size="icon"
          type="button"
          variant="ghost"
        >
          <TrashIcon />
        </ActionButton>
      </ShadcnItemActions>
    </ShadcnItem>
  );
}

async function applyPinterestWallpaper(
  settings: PinterestWallpaperSettings,
  selectedPins?: PinterestPin[],
): Promise<string[]> {
  const pins =
    selectedPins ??
    (await api.listPinterestPins(
      12,
      isTauri()
        ? localDateToIso(localDateAt(new Date(), Intl.DateTimeFormat().resolvedOptions().timeZone))
        : undefined,
    ));
  if (!pins.length) {
    throw new Error("This board has no usable image Pins. Your wallpaper has not changed.");
  }
  if (!isTauri()) {
    throw new Error("Pinterest wallpaper is available in the nohmi desktop app.");
  }
  const { invoke } = await import("@tauri-apps/api/core");
  try {
    await invoke<string>("apply_pinterest_wallpaper", {
      backgroundColor: settings.backgroundColor,
      backgroundMode: settings.backgroundMode,
      boardLabel: pinterestBoardLabel(settings.boardUrl),
      cornerRadius: settings.cornerRadius,
      imageUrls: pins.map((pin) => pin.imageUrl),
      frameSpacing: settings.frameSpacing,
      layout: settings.layout,
      mosaicFit: settings.mosaicFit,
      paddingBottom: settings.paddingBottom,
      paddingEnd: settings.paddingEnd,
      paddingStart: settings.paddingStart,
      paddingTop: settings.paddingTop,
      rotationDegrees: settings.rotationDegrees,
      tileSize: settings.tileSize,
    });
  } catch (error) {
    throw new Error(typeof error === "string" ? error : "Could not apply the Pinterest wallpaper.");
  }
  await api.recordPinterestWallpaperApplied();
  return pins.map((pin) => pin.imageUrl);
}

function pinterestBoardLabel(boardUrl: string | null): string {
  if (!boardUrl) return "Pinterest";
  const slug = new URL(boardUrl).pathname.split("/").filter(Boolean).at(-1);
  if (!slug) return "Pinterest";
  return slug
    .split(/[-_]+/)
    .filter(Boolean)
    .map((word) => `${word.slice(0, 1).toUpperCase()}${word.slice(1)}`)
    .join(" ");
}

async function unavailablePinterestWallpaperSettings() {
  return {
    backgroundColor: "#ffffff",
    backgroundMode: "white" as const,
    boardUrl: null,
    cornerRadius: 0,
    enabled: false,
    frameSpacing: 16,
    lastAppliedAt: null,
    mosaicFit: "preserve" as const,
    paddingBottom: 16,
    paddingEnd: 16,
    paddingLinked: true,
    paddingStart: 16,
    paddingTop: 16,
    layout: "grid" as const,
    rotationDegrees: 0,
    tileSize: 64,
  };
}

type DesktopPreviewEnvironment = {
  hasNotch: boolean;
  platform: "linux" | "macos" | "windows" | "unknown";
  safeArea: { bottom: number; end: number; start: number; top: number };
  screen: { height: number; width: number };
};

async function getDesktopPreviewEnvironment(): Promise<DesktopPreviewEnvironment> {
  if (!isTauri()) {
    return {
      hasNotch: false,
      platform: "unknown",
      safeArea: { bottom: 0, end: 0, start: 0, top: 0 },
      screen: { height: 0, width: 0 },
    };
  }
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<DesktopPreviewEnvironment>("desktop_preview_environment");
}

function PinterestWallpaperSettingsPanel() {
  return <PinterestWallpaperDesktopSettingsPanel />;
}

function wallpaperPlanningDate() {
  return localDateToIso(localDateAt(new Date(), Intl.DateTimeFormat().resolvedOptions().timeZone));
}

function PinterestWallpaperDesktopSettingsPanel() {
  const { confirm, confirmation } = useConfirmAction();
  const queryClient = useQueryClient();
  type WallpaperPatch = Partial<Omit<PinterestWallpaperSettings, "lastAppliedAt">>;
  const pendingSettings = useRef<WallpaperPatch>({});
  const [planningDate, setPlanningDate] = useState(wallpaperPlanningDate);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const updateDay = () => {
      setPlanningDate(wallpaperPlanningDate());
      const midnight = new Date();
      midnight.setHours(24, 0, 0, 0);
      timer = setTimeout(updateDay, Math.max(1, midnight.getTime() - Date.now()));
    };
    updateDay();
    return () => clearTimeout(timer);
  }, []);
  const settings = useQuery({
    queryFn: async () => ({
      ...(await (api.getPinterestWallpaperSettings ?? unavailablePinterestWallpaperSettings)()),
      ...pendingSettings.current,
    }),
    queryKey: ["pinterest-wallpaper"],
    retry: false,
  });
  const [boardUrl, setBoardUrl] = useState("");
  const boardEdited = useRef(false);
  const [previewReady, setPreviewReady] = useState(false);
  const [backgroundColor, setBackgroundColor] = useState("#ffffff");
  const [cornerRadius, setCornerRadius] = useState(0);
  const [frameSpacing, setFrameSpacing] = useState(16);
  const [paddingBottom, setPaddingBottom] = useState(16);
  const [paddingEnd, setPaddingEnd] = useState(16);
  const [paddingLinked, setPaddingLinked] = useState(true);
  const [paddingStart, setPaddingStart] = useState(16);
  const [paddingTop, setPaddingTop] = useState(16);
  const [rotationDegrees, setRotationDegrees] = useState(0);
  const [showDesktopOverlay, setShowDesktopOverlay] = useState(true);
  const [tileSize, setTileSize] = useState(64);
  useEffect(() => {
    if (!boardEdited.current) setBoardUrl(settings.data?.boardUrl ?? "");
    setBackgroundColor(settings.data?.backgroundColor ?? "#ffffff");
    setCornerRadius(settings.data?.cornerRadius ?? 0);
    setFrameSpacing(settings.data?.frameSpacing ?? 16);
    setPaddingBottom(settings.data?.paddingBottom ?? 16);
    setPaddingEnd(settings.data?.paddingEnd ?? 16);
    setPaddingLinked(settings.data?.paddingLinked ?? true);
    setPaddingStart(settings.data?.paddingStart ?? 16);
    setPaddingTop(settings.data?.paddingTop ?? 16);
    setRotationDegrees(settings.data?.rotationDegrees ?? 0);
    setTileSize(settings.data?.tileSize ?? 64);
  }, [settings.data]);
  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["pinterest-wallpaper"] }),
      queryClient.invalidateQueries({ queryKey: ["pinterest-wallpaper-preview"] }),
    ]);
  };
  const saveBoard = useFeedbackMutation({
    scope: { id: "pinterest-wallpaper-settings" },
    feedback: { action: "save this board URL", form: true, safeToRetry: true },
    mutationFn: api.updatePinterestWallpaperSettings,
    onSuccess: async (next) => {
      boardEdited.current = false;
      queryClient.setQueryData(["pinterest-wallpaper"], { ...next, ...pendingSettings.current });
      await invalidate();
    },
  });
  const update = useFeedbackMutation({
    scope: { id: "pinterest-wallpaper-settings" },
    feedback: { action: "save wallpaper settings", safeToRetry: true },
    mutationFn: async (_input: WallpaperPatch) => {
      const patch = { ...pendingSettings.current };
      await api.updatePinterestWallpaperSettings(patch);
      return patch;
    },
    onMutate: (input) => {
      const changed = Object.fromEntries(
        Object.entries(input).filter(([, inputValue]) => inputValue !== undefined),
      ) as WallpaperPatch;
      pendingSettings.current = { ...pendingSettings.current, ...changed };
      queryClient.setQueryData<PinterestWallpaperSettings>(["pinterest-wallpaper"], (previous) =>
        previous ? { ...previous, ...changed } : previous,
      );
    },
    onSuccess: (patch) => {
      // Acknowledging an older write must not discard edits queued while it ran.
      pendingSettings.current = Object.fromEntries(
        Object.entries(pendingSettings.current).filter(
          ([key, value]) => patch[key as keyof WallpaperPatch] !== value,
        ),
      ) as WallpaperPatch;
    },
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: ["pinterest-wallpaper"] });
    },
  });
  const updatePadding = (edge: "bottom" | "end" | "start" | "top", next: number) => {
    const values = paddingLinked
      ? { paddingBottom: next, paddingEnd: next, paddingStart: next, paddingTop: next }
      : {
          paddingBottom: edge === "bottom" ? next : paddingBottom,
          paddingEnd: edge === "end" ? next : paddingEnd,
          paddingStart: edge === "start" ? next : paddingStart,
          paddingTop: edge === "top" ? next : paddingTop,
        };
    setPaddingBottom(values.paddingBottom);
    setPaddingEnd(values.paddingEnd);
    setPaddingStart(values.paddingStart);
    setPaddingTop(values.paddingTop);
    update.mutate(values);
  };
  const apply = useFeedbackMutation({
    feedback: {
      action: "refresh the wallpaper",
      safeToRetry: true,
      success: "Wallpaper refreshed.",
    },
    mutationFn: () => {
      if (!settings.data) throw new Error("Wallpaper settings are still loading.");
      if (!previewReady || !preview.data?.length)
        throw new Error("Wait for a valid wallpaper preview before refreshing.");
      return applyPinterestWallpaper(settings.data, preview.data);
    },
    onSuccess: async () => {
      await invalidate();
    },
  });
  const value = settings.data;
  const preview = useQuery({
    enabled: Boolean(value?.boardUrl),
    queryFn: () => api.listPinterestPins(12, isTauri() ? planningDate : undefined),
    queryKey: ["pinterest-wallpaper-preview", value?.boardUrl, planningDate],
    retry: false,
  });
  const desktopEnvironment = useQuery({
    enabled: true,
    queryFn: getDesktopPreviewEnvironment,
    queryKey: ["desktop-preview-environment"],
    retry: false,
  });
  const adjustments = (
    <>
      <SettingsSection layout="rows" title="Layout">
        <ShadcnField className="wallpaper-choice-row">
          <ShadcnFieldContent>
            <ShadcnFieldLabel>Layout</ShadcnFieldLabel>
            <ShadcnFieldDescription>
              Grid tiles the frame. Stack overlaps repeated photos across the frame.
            </ShadcnFieldDescription>
          </ShadcnFieldContent>
          <SegmentedControl
            aria-label="Wallpaper layout"
            onValueChange={(next) => {
              if (next === "grid" || next === "stack") update.mutate({ layout: next });
            }}
            value={value?.layout ?? "grid"}
          >
            <SegmentedControlItem aria-label="Tiled grid" value="grid">
              <GridIcon data-icon="inline-start" className="size-[15px]" /> Grid
            </SegmentedControlItem>
            <SegmentedControlItem aria-label="Overlapping stack" value="stack">
              <LayersIcon data-icon="inline-start" className="size-[15px]" /> Stack
            </SegmentedControlItem>
          </SegmentedControl>
        </ShadcnField>
      </SettingsSection>
      <SettingsSection layout="rows" title="Appearance">
        <ShadcnFieldGroup className="pinterest-wallpaper__controls">
          <ShadcnField className="wallpaper-choice-row">
            <ShadcnFieldContent>
              <ShadcnFieldLabel>Mosaic fit</ShadcnFieldLabel>
              <ShadcnFieldDescription>
                Preserve keeps image proportions, trimming photos at the frame edges. Fill crops
                each photo into an even grid. Both repeat your Pins to fill the available space.
              </ShadcnFieldDescription>
            </ShadcnFieldContent>
            <SegmentedControl
              aria-label="Mosaic fit"
              onValueChange={(next) => {
                if (next === "preserve" || next === "fill") update.mutate({ mosaicFit: next });
              }}
              value={value?.mosaicFit ?? "preserve"}
            >
              <SegmentedControlItem aria-label="Preserve image shapes" value="preserve">
                Preserve images
              </SegmentedControlItem>
              <SegmentedControlItem aria-label="Fill the rectangular frame" value="fill">
                Fill frame
              </SegmentedControlItem>
            </SegmentedControl>
          </ShadcnField>
          <ShadcnField className="wallpaper-choice-row">
            <ShadcnFieldContent>
              <ShadcnFieldLabel>Backdrop</ShadcnFieldLabel>
              <ShadcnFieldDescription>
                Matched samples your images. Daily uses one color from a fixed palette each day.
              </ShadcnFieldDescription>
            </ShadcnFieldContent>
            <SegmentedControl
              aria-label="Wallpaper backdrop"
              onValueChange={(next) => {
                if (
                  next === "white" ||
                  next === "custom" ||
                  next === "matched" ||
                  next === "random"
                ) {
                  update.mutate({ backgroundMode: next });
                }
              }}
              value={value?.backgroundMode ?? "white"}
            >
              <SegmentedControlItem aria-label="White backdrop" value="white">
                White
              </SegmentedControlItem>
              <SegmentedControlItem aria-label="Custom backdrop" value="custom">
                Custom
              </SegmentedControlItem>
              <SegmentedControlItem aria-label="Color-matched backdrop" value="matched">
                Matched
              </SegmentedControlItem>
              <SegmentedControlItem aria-label="Daily random backdrop" value="random">
                Daily
              </SegmentedControlItem>
            </SegmentedControl>
            {value?.backgroundMode === "custom" ? (
              <ShadcnInput
                aria-label="Custom backdrop color"
                className="pinterest-wallpaper__color-input"
                onChange={(event) => setBackgroundColor(event.target.value)}
                onBlur={() => update.mutate({ backgroundColor })}
                type="color"
                value={backgroundColor}
              />
            ) : null}
          </ShadcnField>
          <ShadcnField>
            <ShadcnFieldLabel htmlFor="pinterest-tile-size">
              Image size · {Math.round(((tileSize - 32) / 64) * 100)}
            </ShadcnFieldLabel>
            <ShadcnSlider
              id="pinterest-tile-size"
              aria-label="Image size"
              max={100}
              min={0}
              onValueChange={(next) => setTileSize(32 + Math.round((next[0] ?? 50) * 0.64))}
              onValueCommit={(next) =>
                update.mutate({ tileSize: 32 + Math.round((next[0] ?? 50) * 0.64) })
              }
              step={100 / 64}
              value={[((tileSize - 32) / 64) * 100]}
            />
            <ShadcnFieldDescription>
              Small fits more columns; large fits fewer. Images repeat to fill the frame.
            </ShadcnFieldDescription>
          </ShadcnField>
          <ShadcnField>
            <ShadcnFieldLabel htmlFor="pinterest-rotation">
              Rotation · {rotationDegrees}°
            </ShadcnFieldLabel>
            <ShadcnSlider
              id="pinterest-rotation"
              aria-label="Rotation"
              max={16}
              min={0}
              onValueChange={(next) => setRotationDegrees(next[0] ?? 0)}
              onValueCommit={(next) => update.mutate({ rotationDegrees: next[0] ?? 0 })}
              step={1}
              value={[rotationDegrees]}
            />
            <ShadcnFieldDescription>
              Alternate photos tilt by this angle. Gaps reveal the backdrop.
            </ShadcnFieldDescription>
          </ShadcnField>
          <ShadcnField>
            <ShadcnFieldLabel htmlFor="pinterest-frame-spacing">
              {value?.layout === "stack" ? "Tile spacing" : "Image gap"} · {frameSpacing}px
            </ShadcnFieldLabel>
            <ShadcnSlider
              id="pinterest-frame-spacing"
              aria-label="Image spacing"
              max={72}
              min={0}
              onValueChange={(next) => setFrameSpacing(next[0] ?? 16)}
              onValueCommit={(next) => update.mutate({ frameSpacing: next[0] ?? 16 })}
              step={2}
              value={[frameSpacing]}
            />
            <ShadcnFieldDescription>
              {value?.layout === "stack"
                ? "Space between tile positions. Stacked photos overlap their tiles."
                : "The space between images. The backdrop color shows through here."}
            </ShadcnFieldDescription>
          </ShadcnField>
          <ShadcnField>
            <ShadcnFieldLabel htmlFor="pinterest-corner-radius">
              Image corners · {cornerRadius}px
            </ShadcnFieldLabel>
            <ShadcnSlider
              id="pinterest-corner-radius"
              aria-label="Image corners"
              max={80}
              min={0}
              onValueChange={(next) => setCornerRadius(next[0] ?? 0)}
              onValueCommit={(next) => update.mutate({ cornerRadius: next[0] ?? 0 })}
              step={2}
              value={[cornerRadius]}
            />
            <ShadcnFieldDescription>Round the corners of each photo.</ShadcnFieldDescription>
          </ShadcnField>
        </ShadcnFieldGroup>
      </SettingsSection>
      <SettingsSection layout="rows" title="Framing">
        <ShadcnFieldGroup className="pinterest-wallpaper__controls">
          <ShadcnField orientation="horizontal">
            <ShadcnSwitch
              checked={paddingLinked}
              id="pinterest-padding-linked"
              onCheckedChange={(checked) => {
                const linked = checked === true;
                setPaddingLinked(linked);
                if (linked) {
                  setPaddingBottom(paddingTop);
                  setPaddingEnd(paddingTop);
                  setPaddingStart(paddingTop);
                  update.mutate({
                    paddingBottom: paddingTop,
                    paddingEnd: paddingTop,
                    paddingLinked: true,
                    paddingStart: paddingTop,
                  });
                } else {
                  update.mutate({ paddingLinked: false });
                }
              }}
            />
            <ShadcnFieldContent>
              <ShadcnFieldLabel htmlFor="pinterest-padding-linked">
                Link edge padding
              </ShadcnFieldLabel>
              <ShadcnFieldDescription>
                Move every edge together, or unlock them to push the collage toward one side.
              </ShadcnFieldDescription>
            </ShadcnFieldContent>
          </ShadcnField>
          {paddingLinked ? (
            <ShadcnField>
              <ShadcnFieldLabel htmlFor="pinterest-padding-top">
                Edge padding · {paddingTop}px
              </ShadcnFieldLabel>
              <ShadcnSlider
                id="pinterest-padding-top"
                aria-label="Edge padding"
                max={240}
                min={0}
                onValueChange={(next) => {
                  const nextPadding = next[0] ?? 16;
                  setPaddingTop(nextPadding);
                  setPaddingBottom(nextPadding);
                  setPaddingStart(nextPadding);
                  setPaddingEnd(nextPadding);
                }}
                onValueCommit={(next) => updatePadding("top", next[0] ?? 16)}
                step={4}
                value={[paddingTop]}
              />
              <ShadcnFieldDescription>
                All edges move together. Turn off linked padding to adjust each edge separately.
              </ShadcnFieldDescription>
            </ShadcnField>
          ) : (
            <div className="pinterest-wallpaper__padding-grid">
              {(
                [
                  ["top", "Top", paddingTop],
                  ["bottom", "Bottom", paddingBottom],
                  ["start", "Start", paddingStart],
                  ["end", "End", paddingEnd],
                ] as const
              ).map(([edge, label, padding]) => (
                <ShadcnField key={edge}>
                  <ShadcnFieldLabel htmlFor={`pinterest-padding-${edge}`}>
                    {label} · {padding}px
                  </ShadcnFieldLabel>
                  <ShadcnSlider
                    id={`pinterest-padding-${edge}`}
                    aria-label={`${label} padding`}
                    max={240}
                    min={0}
                    onValueChange={(next) => {
                      const value = next[0] ?? 16;
                      if (edge === "top") setPaddingTop(value);
                      if (edge === "bottom") setPaddingBottom(value);
                      if (edge === "start") setPaddingStart(value);
                      if (edge === "end") setPaddingEnd(value);
                      if (paddingLinked) {
                        setPaddingTop(value);
                        setPaddingBottom(value);
                        setPaddingStart(value);
                        setPaddingEnd(value);
                      }
                    }}
                    onValueCommit={(next) => updatePadding(edge, next[0] ?? 16)}
                    step={4}
                    value={[padding]}
                  />
                </ShadcnField>
              ))}
            </div>
          )}
          {desktopEnvironment.data ? (
            <ShadcnField orientation="horizontal">
              <ShadcnSwitch
                checked={showDesktopOverlay}
                id="pinterest-desktop-overlay"
                onCheckedChange={(checked) => setShowDesktopOverlay(checked === true)}
              />
              <ShadcnFieldContent>
                <ShadcnFieldLabel htmlFor="pinterest-desktop-overlay">
                  Show desktop safe areas
                </ShadcnFieldLabel>
                <ShadcnFieldDescription>
                  {desktopEnvironment.data
                    ? `${desktopEnvironment.data.platform === "macos" ? "Mac" : desktopEnvironment.data.platform} menu and dock areas appear over the preview.`
                    : "The desktop app measures your system’s menu and taskbar area for this preview."}
                </ShadcnFieldDescription>
              </ShadcnFieldContent>
            </ShadcnField>
          ) : null}
        </ShadcnFieldGroup>
      </SettingsSection>
    </>
  );
  const wallpaperPreview = (
    <PinterestWallpaperPreview
      backgroundColor={backgroundColor}
      backgroundMode={value?.backgroundMode ?? "white"}
      cornerRadius={cornerRadius}
      layout={value?.layout ?? "grid"}
      mosaicFit={value?.mosaicFit ?? "preserve"}
      pins={preview.data ?? []}
      onReadyChange={setPreviewReady}
      frameSpacing={frameSpacing}
      paddingBottom={paddingBottom}
      paddingEnd={paddingEnd}
      paddingStart={paddingStart}
      paddingTop={paddingTop}
      rotationDegrees={rotationDegrees}
      showDesktopOverlay={showDesktopOverlay}
      {...(desktopEnvironment.data ? { desktopEnvironment: desktopEnvironment.data } : {})}
      previewError={preview.error ? preview.error.message : null}
      tileSize={tileSize}
    />
  );
  return (
    <div className="wallpaper-editor">
      <div className="wallpaper-editor__preview">
        <SettingsSection
          title="Preview"
          description="Primary display"
          action={
            <div className="flex items-center gap-1">
              <Tooltip>
                <TooltipTrigger asChild>
                  <ShadcnButton
                    aria-label={apply.isPending ? "Refreshing wallpaper" : "Refresh wallpaper"}
                    size="icon-sm"
                    variant="ghost"
                    disabled={
                      !value?.boardUrl ||
                      boardUrl.trim() !== value.boardUrl ||
                      !previewReady ||
                      apply.isPending ||
                      update.isPending ||
                      update.isError ||
                      saveBoard.isPending
                    }
                    onClick={() =>
                      confirm({
                        title: "Refresh wallpaper?",
                        description:
                          "Apply the previewed collage to this computer’s desktop wallpaper.",
                        actionLabel: "Refresh",
                        onConfirm: () => apply.mutate(),
                      })
                    }
                  >
                    <RefreshIcon aria-hidden="true" />
                  </ShadcnButton>
                </TooltipTrigger>
                <TooltipContent>Refresh wallpaper</TooltipContent>
              </Tooltip>
            </div>
          }
        >
          {wallpaperPreview}
          <MutationFeedback feedback={apply.feedback} />
        </SettingsSection>
      </div>
      <div className="wallpaper-editor__settings settings-stack">
        <SettingsSection
          layout="rows"
          description="Paste a public board URL and nohmi will compose a fresh tiled collage from its Pins each day."
          title="Pinterest wallpaper"
        >
          <QueryFeedback query={settings} title="Couldn’t load wallpaper settings." />
          <QueryFeedback query={preview} title="Couldn’t load wallpaper preview." />
          <QueryFeedback query={desktopEnvironment} title="Couldn’t load desktop settings." />

          <ShadcnFieldGroup className="pinterest-wallpaper__controls">
            <FeedbackForm
              feedback={saveBoard.feedback}
              onSubmit={(event) => {
                event.preventDefault();
                if (!saveBoard.isPending) saveBoard.mutate({ boardUrl: boardUrl.trim() || null });
              }}
            >
              <ShadcnField>
                <ShadcnFieldLabel htmlFor="pinterest-board-url">Public board URL</ShadcnFieldLabel>
                <InputGroup>
                  <InputGroupInput
                    autoComplete="url"
                    id="pinterest-board-url"
                    name="boardUrl"
                    disabled={saveBoard.isPending}
                    onChange={(event) => {
                      boardEdited.current = true;
                      setBoardUrl(event.target.value);
                    }}
                    placeholder="https://www.pinterest.com/name/board-name/"
                    type="url"
                    value={boardUrl}
                  />
                  <InputGroupAddon align="inline-end">
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <InputGroupButton
                          aria-label="Save board"
                          type="submit"
                          size="icon-xs"
                          disabled={saveBoard.isPending}
                        >
                          <CheckIcon aria-hidden="true" />
                        </InputGroupButton>
                      </TooltipTrigger>
                      <TooltipContent>Save board</TooltipContent>
                    </Tooltip>
                  </InputGroupAddon>
                </InputGroup>
                <ShadcnFieldDescription>
                  The board must be public. If Pinterest only exposes a few Pins, nohmi repeats them
                  to complete the collage.
                </ShadcnFieldDescription>
              </ShadcnField>
            </FeedbackForm>
            <ShadcnField orientation="horizontal">
              <ShadcnSwitch
                checked={value?.enabled ?? false}
                disabled={!value?.boardUrl || update.isPending}
                id="pinterest-daily"
                onCheckedChange={(checked) => update.mutate({ enabled: checked === true })}
              />
              <ShadcnFieldContent>
                <ShadcnFieldLabel htmlFor="pinterest-daily">Refresh every day</ShadcnFieldLabel>
                <ShadcnFieldDescription>
                  A new collage is applied at 8:00 AM while nohmi is running, and catches up when
                  you next open it.
                </ShadcnFieldDescription>
              </ShadcnFieldContent>
            </ShadcnField>
          </ShadcnFieldGroup>

          {confirmation}

          <MutationFeedback feedback={update.feedback} />
        </SettingsSection>
        {adjustments}
      </div>
    </div>
  );
}

function PinterestWallpaperPreview({
  pins,
  previewError,
  desktopEnvironment,
  showDesktopOverlay,
  onReadyChange,
  ...appearance
}: {
  backgroundColor: string;
  backgroundMode: PinterestWallpaperSettings["backgroundMode"];
  cornerRadius: number;
  frameSpacing: number;
  layout: PinterestWallpaperSettings["layout"];
  mosaicFit: PinterestWallpaperSettings["mosaicFit"];
  paddingBottom: number;
  paddingEnd: number;
  paddingStart: number;
  paddingTop: number;
  pins: PinterestPin[];
  previewError: string | null;
  rotationDegrees: number;
  desktopEnvironment?: DesktopPreviewEnvironment;
  showDesktopOverlay: boolean;
  tileSize: number;
  onReadyChange: (ready: boolean) => void;
}) {
  const request = JSON.stringify({
    ...appearance,
    boardLabel: "Pinterest",
    imageUrls: pins.map((pin) => pin.imageUrl),
  });
  const [settledRequest, setSettledRequest] = useState(request);
  useEffect(() => {
    const timer = setTimeout(() => setSettledRequest(request), 250);
    return () => clearTimeout(timer);
  }, [request]);
  const rendered = useQuery({
    queryKey: ["native-wallpaper-preview", settledRequest, desktopEnvironment?.screen],
    placeholderData: (previous) => previous,
    enabled: isTauri() && pins.length > 0 && !previewError && request === settledRequest,
    queryFn: async () => {
      const { invoke } = await import("@tauri-apps/api/core");
      try {
        const image = await invoke<string>("preview_pinterest_wallpaper", {
          request: JSON.parse(settledRequest),
        });
        if (typeof image !== "string" || !image.startsWith("data:image/png;base64,")) {
          throw new Error("The desktop app could not render this wallpaper preview.");
        }
        return image;
      } catch (error) {
        throw error instanceof Error ? error : new Error(String(error));
      }
    },
    retry: false,
    gcTime: 0,
    staleTime: 0,
  });
  const ready = Boolean(
    rendered.data &&
      !rendered.error &&
      !rendered.isPlaceholderData &&
      !rendered.isFetching &&
      request === settledRequest &&
      !previewError,
  );
  useEffect(() => {
    onReadyChange(ready);
  }, [onReadyChange, ready]);
  const error = previewError ?? rendered.error?.message;
  const visibleImage = !error && pins.length ? rendered.data : undefined;
  return (
    <section aria-label="Wallpaper preview" className="pinterest-wallpaper-preview">
      <QueryFeedback query={{ ...rendered, data: undefined }} title="Couldn’t render wallpaper." />
      <div className="pinterest-wallpaper-preview__canvas" aria-busy={rendered.isFetching}>
        {visibleImage ? (
          <img
            alt="Wallpaper rendered for your display"
            src={visibleImage}
            className="block h-auto w-full"
          />
        ) : error ? (
          <div className="aspect-video bg-muted" aria-hidden="true" />
        ) : pins.length ? (
          <Skeleton className="aspect-video w-full" />
        ) : (
          <p className="p-4 text-sm text-muted-foreground">
            Save a public Pinterest board to preview its images.
          </p>
        )}
        {visibleImage && showDesktopOverlay && desktopEnvironment ? (
          <DesktopSafeAreaOverlay environment={desktopEnvironment} />
        ) : null}
      </div>
    </section>
  );
}

function DesktopSafeAreaOverlay({ environment }: { environment: DesktopPreviewEnvironment }) {
  const { bottom, end, start, top } = environment.safeArea;
  const style = {
    "--desktop-safe-bottom": `${(bottom / Math.max(1, environment.screen.height)) * 100}%`,
    "--desktop-safe-end": `${(end / Math.max(1, environment.screen.width)) * 100}%`,
    "--desktop-safe-start": `${(start / Math.max(1, environment.screen.width)) * 100}%`,
    "--desktop-safe-top": `${(top / Math.max(1, environment.screen.height)) * 100}%`,
  } as React.CSSProperties;
  return (
    <div
      aria-label={`${environment.platform} desktop safe-area overlay`}
      className={`pinterest-wallpaper-preview__safe-area pinterest-wallpaper-preview__safe-area--${environment.platform}${environment.hasNotch ? " pinterest-wallpaper-preview__safe-area--notch" : ""}`}
      role="img"
      style={style}
    >
      <span className="pinterest-wallpaper-preview__safe-area-top" />
      <span className="pinterest-wallpaper-preview__safe-area-bottom" />
      <span className="pinterest-wallpaper-preview__safe-area-start" />
      <span className="pinterest-wallpaper-preview__safe-area-end" />
    </div>
  );
}

function ConnectorRow({
  account,
  disconnect,
  enableMail,
  reconnect,
  sync,
  syncing,
}: {
  account: CalendarAccount;
  disconnect: () => void;
  enableMail?: () => void;
  reconnect?: () => void;
  sync: () => void;
  syncing: boolean;
}) {
  const health = connectionHealth(account);
  return (
    <ConnectionCard
      actions={
        <>
          {reconnect ? (
            <SettingsRecordAction label="Reconnect" onClick={reconnect}>
              <RefreshIcon />
            </SettingsRecordAction>
          ) : null}
          <SettingsRecordAction label={`Sync ${account.label}`} disabled={syncing} onClick={sync}>
            <RefreshIcon aria-hidden="true" className={syncing ? "spin" : ""} />
          </SettingsRecordAction>
          <SettingsRecordAction label={`Disconnect ${account.label}`} onClick={disconnect}>
            <TrashIcon aria-hidden="true" />
          </SettingsRecordAction>
        </>
      }
      capabilities={
        <>
          <span className="connection-card__capabilities-label">Available in</span>
          <div className="capability-badges">
            <ConnectorCapabilityBadge enabled={account.calendarEnabled} label="Calendar" />
            <ConnectorCapabilityBadge
              enabled={account.mailEnabled}
              label="Mail"
              {...(enableMail
                ? { onEnable: enableMail, onEnableLabel: `Enable Mail for ${account.label}` }
                : {})}
            />
          </div>
        </>
      }
      account={account}
      state={health.state}
      status={<ConnectionHealthBadge health={health} />}
      summary={
        <>
          <strong>{connectionHealthTitle(health.state)}</strong>
          <span>
            <ConnectionHealthDescription health={health} lastSyncedAt={account.lastSyncedAt} />
          </span>
          {account.capabilities && Object.keys(account.capabilities).length > 0 ? (
            <ConnectionCapabilityHealth
              capabilities={account.capabilities}
              enabled={{ calendar: account.calendarEnabled, mail: account.mailEnabled }}
              fallback={{ health, lastSyncedAt: account.lastSyncedAt }}
            />
          ) : (
            <small>{connectionHealthGuidance(health.state)}</small>
          )}
        </>
      }
    />
  );
}

function connectionHealthTitle(state: ReturnType<typeof connectionHealth>["state"]) {
  if (state === "syncing") return "Syncing now";
  if (state === "retrying") return "Sync delayed";
  if (state === "reconnect") return "Reconnect this account";
  if (state === "service_attention") return "Connection temporarily unavailable";
  return "Connected and ready";
}

function connectionHealthGuidance(state: ReturnType<typeof connectionHealth>["state"]) {
  if (state === "syncing") return "New information will appear when this sync finishes.";
  if (state === "retrying") return "No action is needed while automatic retries continue.";
  if (state === "reconnect") return "Use Reconnect to restore access.";
  if (state === "service_attention") return "No action is needed. We’ll keep retrying.";
  return "You can sync now whenever you want to check for new information.";
}

function ConnectorCapabilityBadge({
  enabled,
  label,
  onEnable,
  onEnableLabel,
}: {
  enabled: boolean;
  label: string;
  onEnable?: () => void;
  onEnableLabel?: string;
}) {
  const badge = (
    <>
      {enabled ? (
        <CheckIcon aria-hidden="true" data-icon="inline-start" />
      ) : (
        <XIcon aria-hidden="true" data-icon="inline-start" />
      )}
      {label}
    </>
  );
  if (!enabled && onEnable && onEnableLabel) {
    return (
      <ShadcnBadge
        asChild
        className="capability-badge capability-badge--disabled"
        variant="secondary"
      >
        <button aria-label={onEnableLabel} onClick={onEnable} type="button">
          {badge}
        </button>
      </ShadcnBadge>
    );
  }
  return (
    <ShadcnBadge
      className={`capability-badge${enabled ? " capability-badge--enabled" : " capability-badge--disabled"}`}
      variant="secondary"
    >
      {badge}
    </ShadcnBadge>
  );
}

function ProfileSettings({ user }: { user: User }) {
  const access = useWorkspaceAccess();
  const queryClient = useQueryClient();
  const [firstName, lastName] = splitProfileName(user.displayName);
  const saveQueue = useRef<Promise<unknown>>(Promise.resolve());
  const save = (
    input:
      | Parameters<typeof api.updateUser>[0]
      | ((current: User) => Parameters<typeof api.updateUser>[0]),
  ) => {
    const saving = saveQueue.current
      .catch(() => {})
      .then(async () => {
        const current = queryClient.getQueryData<User>(["me"]) ?? user;
        const nextUser = await api.updateUser(typeof input === "function" ? input(current) : input);
        queryClient.setQueryData(["me"], nextUser);
        return nextUser;
      });
    saveQueue.current = saving;
    return saving;
  };
  const saveName = (part: 0 | 1, value: string) =>
    save((current) => {
      const names = splitProfileName(current.displayName);
      names[part] = value;
      return { displayName: names.filter(Boolean).join(" ") };
    });
  const update = useFeedbackMutation({
    feedback: { action: "save your profile", form: true },
    mutationFn: (input: Parameters<typeof api.updateUser>[0]) => save(input),
    onSuccess: (nextUser) => {
      queryClient.setQueryData(["me"], nextUser);
    },
  });
  const resend = useFeedbackMutation({
    feedback: {
      action: "send a confirmation email",
      safeToRetry: true,
      success: "Confirmation email sent.",
    },
    mutationFn: api.resendEmailVerification,
  });
  return (
    <div className="settings-stack">
      <ProfileSection title="Profile">
        <AccountIdentity user={user} />
        <ProfileInlineField
          id="profile-first-name"
          label="First name"
          value={firstName}
          autoComplete="given-name"
          required
          fieldName="displayName"
          validate={(value) => (value ? undefined : "Enter your first name.")}
          save={(value) => saveName(0, value)}
        />
        <ProfileInlineField
          id="profile-last-name"
          label="Last name"
          value={lastName}
          autoComplete="family-name"
          fieldName="displayName"
          save={(value) => saveName(1, value)}
        />
        <ProfileInlineField
          id="profile-email"
          label="Email"
          value={user.email}
          type="email"
          autoComplete="email"
          required
          fieldName="email"
          save={(value) => save({ email: value })}
        >
          {!user.emailVerified ? (
            <div className="flex items-center justify-end gap-2">
              <span className="text-xs text-muted-foreground">Confirmation needed</span>
              <ShadcnButton
                type="button"
                size="sm"
                variant="secondary"
                disabled={resend.isPending}
                onClick={() => resend.mutate()}
              >
                Resend confirmation
              </ShadcnButton>
            </div>
          ) : null}
        </ProfileInlineField>
        {access.full ? <TextingSettings profile inline /> : null}
      </ProfileSection>
      <ProfileSection title="Daily defaults">
        <ProfileChoice
          id="profile-workday-start"
          label="Day start"
          value={minuteToTime(user.workdayStartMinute)}
          kind="time"
          validate={(value) =>
            timeToMinute(value) >= user.workdayEndMinute
              ? "Day start must be before day end."
              : undefined
          }
          save={(value) => save({ workdayStartMinute: timeToMinute(value) })}
        />
        <ProfileChoice
          id="profile-workday-end"
          label="Day end"
          value={minuteToTime(user.workdayEndMinute)}
          kind="time"
          validate={(value) =>
            timeToMinute(value) <= user.workdayStartMinute
              ? "Day end must be after day start."
              : undefined
          }
          save={(value) => save({ workdayEndMinute: timeToMinute(value) })}
        />
        {access.full ? (
          <div className="settings-inline-row px-4 py-0">
            <HomeLocationField
              savedLocation={user.homeLocation}
              onChange={() => {}}
              onValidityChange={() => {}}
              onCommit={(location) =>
                update.mutate({
                  homeLocation: location,
                  ...(location?.timezone ? { planningTimezone: location.timezone } : {}),
                })
              }
            />
          </div>
        ) : null}
        <ProfileChoice
          id="profile-timezone"
          label="Time zone"
          kind="zone"
          value={user.planningTimezone}
          save={(value) => save({ planningTimezone: value })}
        />
      </ProfileSection>
      <AccountOverview />
      <ProfileSection title="Account">
        {access.full ? (
          <ProfileRow
            icon={
              <span className="profile-destination-icon">
                <SparklesIcon weight="Filled" />
              </span>
            }
            label="Setup"
            to="/settings?page=profile&subpage=setup"
          />
        ) : null}
        <ProfileRow
          icon={
            <span className="profile-destination-icon">
              <LockIcon weight="Filled" />
            </span>
          }
          label="Security & Access"
          to="/settings?page=security"
        />
      </ProfileSection>
    </div>
  );
}

function ProfileSecurity({ user }: { user: User }) {
  const [action, setAction] = useState<"password" | null>(null);
  const { logout, confirmation, requestLogout } = useLogout();
  const passwordReset = useFeedbackMutation({
    feedback: { action: "send a password reset link", safeToRetry: true },
    mutationFn: () => api.requestPasswordReset({ email: user.email }),
    onSuccess: () => {
      setAction(null);
      toast.success(`Password reset link sent to ${user.email}.`);
    },
  });
  return (
    <div className="settings-stack">
      <ProfileSection title="Security">
        <ProfileRow label="Password" value="Change" onClick={() => setAction("password")} />
        <ProfileRow
          label={logout.isPending ? "Logging out…" : "Log out"}
          ariaLabel="Log out"
          variant="danger"
          disabled={logout.isPending}
          onClick={requestLogout}
        />
      </ProfileSection>
      <Dialog
        open={action !== null}
        onOpenChange={(open) => {
          if (!open) setAction(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Change password</DialogTitle>
            <DialogDescription>
              {`We’ll send a secure password reset link to ${user.email}.`}
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2">
            <ShadcnButton variant="secondary" onClick={() => setAction(null)}>
              Cancel
            </ShadcnButton>
            <ShadcnButton disabled={passwordReset.isPending} onClick={() => passwordReset.mutate()}>
              {passwordReset.isPending ? "Sending…" : "Send link"}
            </ShadcnButton>
          </div>
        </DialogContent>
      </Dialog>
      {confirmation}
      <MutationFeedback feedback={passwordReset.feedback} />
      <MutationFeedback feedback={logout.feedback} />
    </div>
  );
}

function splitProfileName(displayName: string): [firstName: string, lastName: string] {
  const [firstName = "", ...lastName] = displayName.trim().split(/\s+/);
  return [firstName, lastName.join(" ")];
}

function HomeLocationField({
  onCommit,
  onChange,
  onValidityChange,
  savedLocation,
}: {
  onCommit: (location: WeatherLocationOption | null) => void;
  onChange: (location: WeatherLocationOption | null) => void;
  onValidityChange: (valid: boolean) => void;
  savedLocation: HomeLocation | null;
}) {
  const [selectedLocation, setSelectedLocation] = useState<WeatherLocationOption | null>(
    savedLocation?.coordinates
      ? { ...savedLocation, coordinates: savedLocation.coordinates }
      : null,
  );
  const [searchValue, setSearchValue] = useState(savedLocation?.label ?? "");
  const [open, setOpen] = useState(false);
  const deferredSearch = useDeferredValue(selectedLocation === null ? searchValue.trim() : "");
  const locations = useQuery({
    enabled: deferredSearch.length >= 2,
    queryFn: () => api.searchWeatherLocations(deferredSearch),
    queryKey: ["weather-location-search", deferredSearch],
    retry: false,
    staleTime: 5 * 60_000,
  });
  const items = useMemo(() => {
    const results = locations.data ?? [];
    if (
      selectedLocation === null ||
      results.some((item) => item.label === selectedLocation.label)
    ) {
      return results;
    }
    return [selectedLocation, ...results];
  }, [locations.data, selectedLocation]);
  const query = searchValue.trim();
  return (
    <ShadcnField orientation="horizontal" className="justify-between">
      <ShadcnFieldLabel htmlFor="profile-home-location">Home</ShadcnFieldLabel>
      <Combobox
        autoHighlight
        filter={null}
        inputValue={searchValue}
        itemToStringLabel={(location: WeatherLocationOption) => location.label}
        items={items}
        onInputValueChange={(nextValue, { reason }) => {
          if (reason === "item-press") return;
          setSearchValue(nextValue);
          setOpen(nextValue.trim().length > 0);
          if (nextValue.trim().length === 0) {
            setSelectedLocation(null);
            onChange(null);
            onValidityChange(true);
            return;
          }
          if (savedLocation?.label === nextValue.trim()) {
            if (savedLocation.coordinates) {
              const restoredLocation = {
                ...savedLocation,
                coordinates: savedLocation.coordinates,
              };
              setSelectedLocation(restoredLocation);
              onChange(restoredLocation);
            }
            onValidityChange(true);
            return;
          }
          setSelectedLocation(null);
          onChange(null);
          onValidityChange(false);
        }}
        onOpenChange={setOpen}
        onValueChange={(nextValue, { reason }) => {
          setSelectedLocation(nextValue);
          if (reason === "item-press") {
            setSearchValue(nextValue?.label ?? "");
            setOpen(false);
          }
          if (nextValue === null && (reason === "clear-press" || reason === "input-clear")) {
            setSearchValue("");
            setOpen(false);
          }
          onChange(nextValue);
          if (reason === "item-press" || reason === "clear-press") onCommit(nextValue);
          onValidityChange(
            nextValue !== null || reason === "clear-press" || reason === "input-clear",
          );
        }}
        open={open}
        value={selectedLocation}
      >
        <ComboboxInput
          className="settings-value-input"
          name="homeLocation"
          autoComplete="off"
          id="profile-home-location"
          placeholder="Search by city, ZIP, or region"
          onBlur={() => {
            if (!searchValue.trim() && savedLocation) onCommit(null);
          }}
          showClear={false}
          showTrigger={false}
        >
          <InputGroupAddon align="inline-start">
            <MapPinIcon aria-hidden="true" />
          </InputGroupAddon>
        </ComboboxInput>
        <ComboboxContent aria-busy={locations.isFetching || undefined}>
          {query.length < 2 ? (
            <p className="px-2 py-2 text-sm text-muted-foreground">Type at least two characters.</p>
          ) : null}
          {locations.isFetching ? (
            <p className="px-2 py-2 text-sm text-muted-foreground">Searching places…</p>
          ) : null}
          {locations.isError ? (
            <InlineError
              error={locations.error}
              title="Couldn’t search for places."
              retry={locations.refetch}
            />
          ) : null}
          <ComboboxEmpty>
            {query.length >= 2 && !locations.isFetching && !locations.isError
              ? "No matching places."
              : null}
          </ComboboxEmpty>
          <ComboboxList>
            {(location: WeatherLocationOption) => (
              <ComboboxItem key={location.label} value={location}>
                {location.label}
              </ComboboxItem>
            )}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
    </ShadcnField>
  );
}

function InvitationsSettings() {
  const queryClient = useQueryClient();
  const [creating, setCreating] = useState(false);
  const invitations = useQuery({ queryFn: api.listInvitations, queryKey: ["invitations"] });
  const [latestCode, setLatestCode] = useState<string | null>(null);
  const create = useFeedbackMutation({
    feedback: { action: "create this invitation", form: true },
    mutationFn: (form: FormData) =>
      api.createInvitation({
        ...(String(form.get("email")).trim() ? { email: String(form.get("email")).trim() } : {}),
        ...(form.get("access") === "finances" ? { workspaces: ["finances"] } : {}),
        expiresInDays: Number(form.get("expiresInDays")),
      }),
    onSuccess: (invitation) => {
      setCreating(false);
      setLatestCode(invitation.code);
      void queryClient.invalidateQueries({ queryKey: ["invitations"] });
    },
  });
  const copyLatestCode = async () => {
    if (!latestCode || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(latestCode);
      toast.success("Invitation copied.");
    } catch {
      toast.error("Couldn’t copy the invitation. Select and copy the code instead.", {
        duration: Number.POSITIVE_INFINITY,
      });
    }
  };
  return (
    <SettingsSection
      description="Issue single-use invitation codes for the private beta. The code is shown only once, so copy it before you leave this page."
      title="Invitations"
      layout="rows"
      action={
        <ShadcnButton
          type="button"
          disabled={invitations.isPending || (invitations.isError && !invitations.data)}
          onClick={() => setCreating(true)}
        >
          <PlusIcon />
          New invitation
        </ShadcnButton>
      }
    >
      <DataViewRecovery
        query={invitations}
        title="Couldn’t load invitations."
        unavailableLabel="Invitations unavailable"
      />
      {!invitations.isError || invitations.data ? (
        <>
          <Dialog
            open={creating}
            onOpenChange={(open) => {
              if (!create.isPending) setCreating(open);
            }}
          >
            <DialogContent showCloseButton={false}>
              <DialogHeader>
                <DialogTitle>New invitation</DialogTitle>
                <DialogDescription>Choose who it’s for and what they can open.</DialogDescription>
              </DialogHeader>
              <FeedbackForm
                feedback={create.feedback}
                className="profile-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  create.mutate(new FormData(event.currentTarget));
                }}
              >
                <ResponsiveDialogBody>
                  <ShadcnFieldGroup className="form-grid">
                    <EmailField id="invite-email" label="Friend’s email (optional)" name="email" />
                    <ShadcnField>
                      <ShadcnFieldLabel htmlFor="invite-access">Can open</ShadcnFieldLabel>
                      <ShadcnNativeSelect defaultValue="all" id="invite-access" name="access">
                        <NativeSelectOption value="all">Every workspace</NativeSelectOption>
                        <NativeSelectOption value="finances">Finances only</NativeSelectOption>
                      </ShadcnNativeSelect>
                    </ShadcnField>
                    <ShadcnField>
                      <ShadcnFieldLabel htmlFor="invite-expiry">Expires after</ShadcnFieldLabel>
                      <ShadcnNativeSelect defaultValue="14" id="invite-expiry" name="expiresInDays">
                        <NativeSelectOption value="7">7 days</NativeSelectOption>
                        <NativeSelectOption value="14">14 days</NativeSelectOption>
                        <NativeSelectOption value="30">30 days</NativeSelectOption>
                      </ShadcnNativeSelect>
                    </ShadcnField>
                  </ShadcnFieldGroup>
                </ResponsiveDialogBody>
                <DialogFooter>
                  <ShadcnButton
                    type="button"
                    variant="secondary"
                    disabled={create.isPending}
                    onClick={() => setCreating(false)}
                  >
                    Cancel
                  </ShadcnButton>
                  <ShadcnButton disabled={create.isPending} type="submit">
                    {create.isPending ? "Creating invitation…" : "Create invitation"}
                  </ShadcnButton>
                </DialogFooter>
              </FeedbackForm>
            </DialogContent>
          </Dialog>
          {latestCode ? (
            <ShadcnAlert>
              <CircleCheckIcon />
              <ShadcnAlertTitle>Invitation ready</ShadcnAlertTitle>
              <ShadcnAlertDescription>
                Share this code privately: <code>{latestCode}</code>
              </ShadcnAlertDescription>
              <ShadcnAlertAction>
                <ShadcnButton onClick={() => void copyLatestCode()} type="button" variant="outline">
                  Copy code
                </ShadcnButton>
              </ShadcnAlertAction>
            </ShadcnAlert>
          ) : null}
          {invitations.isLoading ? <DataViewLoading label="Loading invitations" /> : null}
          {invitations.data?.length === 0 && !invitations.isError ? (
            <DataViewEmpty
              title="No invitations yet"
              description="Create an invitation when you’re ready to invite someone."
            />
          ) : null}
          {invitations.data?.length ? (
            <ShadcnFieldGroup>
              {invitations.data.map((invitation) => (
                <InvitationRow invitation={invitation} key={invitation.id} />
              ))}
            </ShadcnFieldGroup>
          ) : null}
        </>
      ) : null}
    </SettingsSection>
  );
}

function InvitationRow({ invitation }: { invitation: Invitation }) {
  const expired = new Date(invitation.expiresAt).getTime() <= Date.now();
  return (
    <div className="settings-navigation-row flex min-w-0 items-center justify-between gap-6 text-sm">
      <span className="min-w-0 truncate font-medium">
        {invitation.email ?? "Unassigned invitation"}
      </span>
      <span className="shrink-0 text-xs text-muted-foreground">
        {workspaceAccess(invitation).full ? null : "Finances only · "}
        {invitation.redeemedAt
          ? `Redeemed ${formatRelative(invitation.redeemedAt)}`
          : expired
            ? "Expired"
            : `Expires ${formatRelative(invitation.expiresAt)}`}
      </span>
    </div>
  );
}

function SessionsSettings() {
  const { confirm, confirmation } = useConfirmAction();
  const queryClient = useQueryClient();
  const sessions = useQuery({ queryFn: api.listSessions, queryKey: ["sessions"] });
  const revoke = useFeedbackMutation({
    feedback: { action: "revoke this session", safeToRetry: false },
    mutationFn: api.revokeSession,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["sessions"] }),
  });
  if (sessions.isPending) return <DataViewLoading label="Loading devices" />;
  if (sessions.isError && !sessions.data)
    return (
      <DataViewRecovery
        query={sessions}
        title="Couldn’t load devices."
        unavailableLabel="Devices unavailable"
      />
    );
  return (
    <SettingsSection
      description="Devices with an active sign-in to your nohmi account. Revoke access you no longer recognize."
      title="Sessions"
    >
      <DataViewRecovery
        query={sessions}
        title="Couldn’t load devices."
        unavailableLabel="Devices unavailable"
      />
      {!sessions.isError && sessions.data?.length === 0 ? (
        <DataViewEmpty
          title="No signed-in devices"
          description="Devices with an active sign-in will appear here."
        />
      ) : null}
      <ShadcnItemGroup>
        {sessions.data?.map((session) => (
          <SessionRow
            key={session.id}
            revoke={() =>
              confirm({
                title: "Revoke session?",
                description: "This device will need to sign in again.",
                actionLabel: "Revoke session",
                onConfirm: () => revoke.mutate(session.id),
              })
            }
            session={session}
          />
        ))}
      </ShadcnItemGroup>

      <MutationFeedback feedback={revoke.feedback} />
      {confirmation}
    </SettingsSection>
  );
}

/** nohmi follows the system's light or dark setting; there is no in-app theme choice. */
function useDocumentTheme() {
  useEffect(() => {
    const root = document.documentElement;
    const media = window.matchMedia?.("(prefers-color-scheme: dark)");
    const apply = () => {
      const resolved = media?.matches ? "dark" : "light";
      root.classList.toggle("dark", resolved === "dark");
      root.style.colorScheme = resolved;
    };
    apply();
    if (
      !media ||
      typeof media.addEventListener !== "function" ||
      typeof media.removeEventListener !== "function"
    ) {
      return;
    }
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, []);
}

function SessionRow({ revoke, session }: { revoke: () => void; session: Session }) {
  return (
    <SettingsRecord
      title={session.userAgent?.split(" ").slice(0, 3).join(" ") ?? "Unknown device"}
      leading={<UserIcon className="size-4" />}
      metadata={
        <>
          <ShadcnBadge variant="secondary">{session.ipAddress ?? "Local"}</ShadcnBadge>
          <span>
            Active{" "}
            <time
              dateTime={session.lastSeenAt}
              title={new Date(session.lastSeenAt).toLocaleString()}
            >
              {formatRelative(session.lastSeenAt)}
            </time>
          </span>
        </>
      }
      actions={
        <SettingsRecordAction label="Revoke session" onClick={revoke}>
          <TrashIcon />
        </SettingsRecordAction>
      }
    />
  );
}

export function TodayEventCard({
  calendarColor,
  currentTime,
  density,
  event,
  layoutStyle,
  timeZone,
  timelineLayout,
  timelineStartMinute,
  calendar,
}: {
  calendarColor: string | null | undefined;
  currentTime?: Date;
  density: TodayTimelineDensity;
  event: CalendarEvent;
  layoutStyle?: CSSProperties;
  timeZone: string;
  timelineLayout?: TimelineEventLayout;
  timelineStartMinute?: number;
  calendar?: Calendar | undefined;
}) {
  const navigate = useNavigate();
  const eventLabel = `${event.allDay ? "All day" : formatTime(event.startsAt, timeZone)} ${event.title}`;
  const minutesUntilStart =
    currentTime !== undefined && new Date(event.startsAt).getTime() > currentTime.getTime()
      ? Math.max(
          1,
          Math.ceil((new Date(event.startsAt).getTime() - currentTime.getTime()) / 60_000),
        )
      : null;
  const minutesRemaining =
    currentTime !== undefined &&
    new Date(event.startsAt).getTime() <= currentTime.getTime() &&
    new Date(event.endsAt).getTime() > currentTime.getTime()
      ? Math.max(1, Math.ceil((new Date(event.endsAt).getTime() - currentTime.getTime()) / 60_000))
      : null;
  const directionsUrl = event.location
    ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(event.location)}`
    : null;
  const hasQuickActions = Boolean(directionsUrl || event.conferenceUrl || event.url);
  const viewInCalendar = () => {
    const params = new URLSearchParams({
      date: localDateToIso(localDateAt(new Date(event.startsAt), timeZone)),
      event: event.id,
      view: "week",
    });
    navigate(`/calendar?${params.toString()}`);
  };
  return (
    <DropdownMenu>
      {timelineLayout ? (
        <DropdownMenuTrigger asChild>
          <TimelineEvent
            calendar={calendar}
            layout={timelineLayout}
            blockColors={[]}
            allowDrag={false}
            onEdit={() => {}}
            onDragEnd={() => {}}
            setDraggedEventId={() => {}}
            timeZone={timeZone}
            topOffsetMinute={timelineStartMinute ?? 0}
            aria-label={`${eventLabel}. Open quick actions`}
          />
        </DropdownMenuTrigger>
      ) : (
        <EventCard
          className="today-timeline__event"
          data-density={density}
          role="listitem"
          style={{ ...calendarEventColorStyle(calendarColor), ...layoutStyle }}
          tone="calendar"
        >
          <EventCardContent>
            <DropdownMenuTrigger asChild>
              <EventCardPrimaryAction
                aria-label={`${eventLabel}. Open quick actions`}
                className="today-timeline__event-action"
              >
                <EventCardBody>
                  <EventCardTitle>
                    <span className="min-w-0 truncate">{event.title}</span>
                    {minutesUntilStart !== null || minutesRemaining !== null ? (
                      <EventCardTitleMeta>
                        {minutesUntilStart !== null
                          ? `in ${formatMinutes(minutesUntilStart)}`
                          : `${formatMinutes(minutesRemaining ?? 0)} left`}
                      </EventCardTitleMeta>
                    ) : null}
                    {event.blocks.length > 0 ? (
                      <LockIcon aria-label="Blocks another calendar" />
                    ) : null}
                  </EventCardTitle>
                  <EventCardDescription>
                    {formatTimelineTimeRange(event, timeZone)}
                  </EventCardDescription>
                  {event.location ? (
                    <EventCardDescription>{event.location}</EventCardDescription>
                  ) : null}
                </EventCardBody>
              </EventCardPrimaryAction>
            </DropdownMenuTrigger>
          </EventCardContent>
        </EventCard>
      )}
      <DropdownMenuContent className="today-event-menu" align="start">
        <DropdownMenuGroup>
          <DropdownMenuItem onSelect={viewInCalendar}>
            <CalendarIcon aria-hidden="true" /> View Event in Calendar
          </DropdownMenuItem>
        </DropdownMenuGroup>
        {hasQuickActions ? <DropdownMenuSeparator /> : null}
        {hasQuickActions ? (
          <DropdownMenuGroup>
            {directionsUrl ? (
              <DropdownMenuItem asChild>
                <a href={directionsUrl} rel="noreferrer" target="_blank">
                  <MapPinIcon aria-hidden="true" /> Get Directions
                </a>
              </DropdownMenuItem>
            ) : null}
            {event.conferenceUrl ? (
              <DropdownMenuItem asChild>
                <a href={event.conferenceUrl} rel="noreferrer" target="_blank">
                  <ExternalLinkIcon aria-hidden="true" /> Join Meeting
                </a>
              </DropdownMenuItem>
            ) : null}
            {event.url && event.url !== event.conferenceUrl ? (
              <DropdownMenuItem asChild>
                <a href={event.url} rel="noreferrer" target="_blank">
                  <ExternalLinkIcon aria-hidden="true" /> View Link
                </a>
              </DropdownMenuItem>
            ) : null}
          </DropdownMenuGroup>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

type TodayTimelineItem = TimelinePositionable & {
  material: { event: CalendarEvent; kind: "event" } | { kind: "task"; task: Task };
};

export function scheduledTaskEndsAt(task: Task): Date {
  return new Date(
    new Date(task.scheduledAt as string).getTime() +
      Math.max(15, task.estimateMinutes ?? 30) * 60_000,
  );
}

export function TodayTaskTimelineCard({
  currentTime,
  density,
  item,
  layoutStyle,
  onEdit,
  timeZone,
}: {
  currentTime: Date;
  density: TodayTimelineDensity;
  item: TodayTimelineItem;
  layoutStyle: CSSProperties;
  onEdit: () => void;
  timeZone: string;
}) {
  if (item.material.kind !== "task") return null;
  const { task } = item.material;
  const minutesUntilStart =
    new Date(item.startsAt).getTime() > currentTime.getTime()
      ? Math.max(1, Math.ceil((new Date(item.startsAt).getTime() - currentTime.getTime()) / 60_000))
      : null;
  const minutesRemaining =
    new Date(item.startsAt).getTime() <= currentTime.getTime() &&
    new Date(item.endsAt).getTime() > currentTime.getTime()
      ? Math.max(1, Math.ceil((new Date(item.endsAt).getTime() - currentTime.getTime()) / 60_000))
      : null;

  return (
    <EventCard
      className="today-timeline__event today-timeline__task"
      data-density={density}
      role="listitem"
      style={layoutStyle}
    >
      <EventCardContent>
        <EventCardPrimaryAction
          aria-label={`Open task ${task.title}`}
          className="today-timeline__event-action"
          onClick={onEdit}
        >
          <EventCardBody>
            <EventCardTitle>
              <ListChecksIcon aria-hidden="true" />
              <span className="min-w-0 truncate">{task.title}</span>
              {minutesUntilStart !== null || minutesRemaining !== null ? (
                <EventCardTitleMeta>
                  {minutesUntilStart !== null
                    ? `in ${formatMinutes(minutesUntilStart)}`
                    : `${formatMinutes(minutesRemaining ?? 0)} left`}
                </EventCardTitleMeta>
              ) : null}
            </EventCardTitle>
            <EventCardDescription>
              {formatTime(item.startsAt, timeZone)}–{formatTime(item.endsAt, timeZone)}
            </EventCardDescription>
          </EventCardBody>
        </EventCardPrimaryAction>
      </EventCardContent>
    </EventCard>
  );
}

function TodayTimeline({
  calendars,
  currentTime,
  items,
  onEditTask,
  timeZone,
}: {
  calendars: Calendar[];
  calendarColorsById: Map<string, string | null>;
  currentTime: Date;
  items: TodayTimelineItem[];
  onEditTask: (task: Task) => void;
  timeZone: string;
}) {
  return (
    <DayTimeline
      currentTime={currentTime}
      items={items}
      timeZone={timeZone}
      renderItem={(item, layoutStyle, density, layout, startMinute) =>
        item.material.kind === "event" ? (
          <TodayEventCard
            key={item.id}
            calendarColor={
              calendars.find(
                (calendar) =>
                  item.material.kind === "event" && calendar.id === item.material.event.calendarId,
              )?.color
            }
            calendar={calendars.find(
              (calendar) =>
                item.material.kind === "event" && calendar.id === item.material.event.calendarId,
            )}
            density={density}
            event={item.material.event}
            timeZone={timeZone}
            timelineLayout={{ ...layout, event: item.material.event }}
            timelineStartMinute={startMinute}
          />
        ) : (
          <TodayTaskTimelineCard
            key={item.id}
            currentTime={currentTime}
            density={density}
            item={item}
            layoutStyle={layoutStyle}
            onEdit={() => {
              if (item.material.kind === "task") onEditTask(item.material.task);
            }}
            timeZone={timeZone}
          />
        )
      }
    />
  );
}

export function TodayAllDayEventCard({
  calendarColor,
  event,
  onEdit,
  timeZone,
}: {
  calendarColor: string | null | undefined;
  event: CalendarEvent;
  onEdit: () => void;
  timeZone: string;
}) {
  const start = localDateAt(new Date(event.startsAt), timeZone);
  const inclusiveEnd = localDateAt(new Date(new Date(event.endsAt).getTime() - 1), timeZone);
  const startLabel = formatLocalDate(start, { day: "numeric", month: "short" });
  const endLabel = formatLocalDate(inclusiveEnd, { day: "numeric", month: "short" });
  return (
    <OccasionCard
      accentColor={calendarColor ?? "#777ce3"}
      aside={
        event.provider.toLowerCase() !== "local" ? (
          <ConnectedServiceMark provider={event.provider} />
        ) : undefined
      }
      endDateTime={localDateToIso(inclusiveEnd)}
      endLabel={endLabel}
      onOpen={onEdit}
      startDateTime={localDateToIso(start)}
      startLabel={startLabel}
      title={event.title}
    />
  );
}

function EventInspector({
  calendars,
  close,
  edit,
  event,
  opener,
  presentation = "sheet",
  user,
}: {
  calendars: Calendar[];
  close: () => void;
  edit: () => void;
  event: CalendarEvent;
  opener?: HTMLButtonElement | null;
  presentation?: "floating" | "sheet";
  user: User;
}) {
  const queryClient = useQueryClient();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [blocks, setBlocks] = useState(event.blocks);
  const [currentTime, setCurrentTime] = useState(() => new Date());
  const calendar = calendars.find((record) => record.id === event.calendarId);
  const blocksByCalendarId = new Map<string, CalendarEvent["blocks"]>();
  for (const block of blocks) {
    blocksByCalendarId.set(block.calendarId, [
      ...(blocksByCalendarId.get(block.calendarId) ?? []),
      block,
    ]);
  }
  const blockedCalendars = [...blocksByCalendarId.keys()].flatMap((calendarId) => {
    const blockedCalendar = calendars.find((record) => record.id === calendarId);
    return blockedCalendar ? [blockedCalendar] : [];
  });
  const calendarsWithDetails = blockedCalendars.filter((blockedCalendar) =>
    blocksByCalendarId.get(blockedCalendar.id)?.some((block) => block.mode === "details"),
  );
  const calendarsWithBusy = blockedCalendars.filter((blockedCalendar) =>
    blocksByCalendarId.get(blockedCalendar.id)?.some((block) => block.mode === "busy"),
  );
  const eventStartsAt = new Date(event.startsAt).getTime();
  const eventEndsAt = new Date(event.endsAt).getTime();
  const eventIsInProgress =
    currentTime.getTime() >= eventStartsAt && currentTime.getTime() < eventEndsAt;
  const remainingMinutes = Math.max(1, Math.ceil((eventEndsAt - currentTime.getTime()) / 60_000));
  const sourceCalendarIds = new Set(event.sourceCalendarIds ?? [event.calendarId]);
  const blockDestinations = calendars.filter(
    (record) => !sourceCalendarIds.has(record.id) && record.isWritable,
  );
  const remove = useFeedbackMutation({
    feedback: { action: "delete this event", safeToRetry: false },
    mutationFn: () => api.deleteEvent(event.id),
    onSuccess: async () => {
      await invalidateMaterial(queryClient);
      close();
    },
  });
  const replaceSourceBlocks = (sourceEventId: string, updatedBlocks: CalendarEvent["blocks"]) => {
    setBlocks((current) => [
      ...current.filter((block) => (block.sourceEventId ?? event.id) !== sourceEventId),
      ...updatedBlocks,
    ]);
  };
  const changeBlock = useFeedbackMutation({
    feedback: { action: "change this event’s availability", safeToRetry: true },
    mutationFn: async (input: {
      blocks: CalendarEvent["blocks"];
      calendarId: string;
      mode: "busy" | "details";
      operation: "remove" | "set";
    }) => {
      if (input.blocks.length === 0) {
        const updated = await api.createEventBlock(event.id, {
          calendarId: input.calendarId,
          mode: input.mode,
        });
        replaceSourceBlocks(event.id, updated.blocks);
        return [{ sourceEventId: event.id, updated }];
      }
      const responses: Array<{ sourceEventId: string; updated: CalendarEvent }> = [];
      for (const block of input.blocks) {
        const sourceEventId = block.sourceEventId ?? event.id;
        const updated =
          input.operation === "remove"
            ? await api.deleteEventBlock(sourceEventId, block.eventId)
            : await api.updateEventBlock(sourceEventId, block.eventId, { mode: input.mode });
        replaceSourceBlocks(sourceEventId, updated.blocks);
        responses.push({ sourceEventId, updated });
      }
      return responses;
    },
    onSuccess: async (responses) => {
      const updatedBySourceId = new Map(
        responses.map(({ sourceEventId, updated }) => [sourceEventId, updated.blocks]),
      );
      setBlocks((current) => [
        ...current.filter((block) => !updatedBySourceId.has(block.sourceEventId ?? event.id)),
        ...[...updatedBySourceId.values()].flat(),
      ]);
      await invalidateMaterial(queryClient);
    },
    onError: () => invalidateMaterial(queryClient),
  });
  useEffect(() => {
    const timer = window.setInterval(() => setCurrentTime(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const content = (
    <>
      <header className="event-sheet__header">
        <div className="event-sheet__calendar">
          <i aria-hidden="true" style={{ background: calendar?.color ?? "#777ce3" }} />
          <span>{calendar?.name ?? "Calendar"}</span>
          <ShadcnBadge variant="secondary">{event.provider}</ShadcnBadge>
        </div>
        <ShadcnButton
          aria-label="Close event details"
          onClick={close}
          size="icon"
          type="button"
          variant="ghost"
        >
          <XIcon aria-hidden="true" className="size-[19px]" />
        </ShadcnButton>
      </header>
      <ResponsiveDialogBody className="event-sheet__body">
        <div className="event-sheet__title">
          <h2 data-user-content id="event-sheet-title">
            {event.title}
          </h2>
          {presentation === "floating" ? (
            <div className="event-details-card__schedule">
              <span>
                {event.allDay ||
                !sameLocalDate(
                  localDateAt(new Date(event.startsAt), user.planningTimezone),
                  localDateAt(new Date(event.endsAt), user.planningTimezone),
                )
                  ? formatEventRange(event, user.planningTimezone)
                  : formatTimelineTimeRange(event, user.planningTimezone)}
              </span>
              {eventIsInProgress ? (
                <ShadcnBadge aria-live="polite" role="status" variant="secondary">
                  <PulseIcon aria-hidden="true" data-icon="inline-start" />
                  In progress · {formatMinutes(remainingMinutes)} left
                </ShadcnBadge>
              ) : null}
            </div>
          ) : null}
        </div>
        <section className="event-details-card__sharing" aria-labelledby="event-sharing-title">
          <h3 id="event-sharing-title">Shared With</h3>
          <dl>
            <div>
              <dt>
                <EyeIcon aria-hidden="true" className="size-[15px]" /> Details Included
              </dt>
              <dd>
                <EventVisibilityList
                  blocks={blocks}
                  calendars={calendarsWithDetails}
                  destinations={blockDestinations}
                  disabled={changeBlock.isPending}
                  label="Calendars with details included"
                  mode="details"
                  onAdd={(calendarId, calendarBlocks) =>
                    changeBlock.mutate({
                      blocks: calendarBlocks,
                      calendarId,
                      mode: "details",
                      operation: "set",
                    })
                  }
                  onRemove={(calendarId, calendarBlocks) =>
                    changeBlock.mutate({
                      blocks: calendarBlocks,
                      calendarId,
                      mode: "details",
                      operation: "remove",
                    })
                  }
                />
              </dd>
            </div>
            <div>
              <dt>
                <EyeOffIcon aria-hidden="true" className="size-[15px]" /> Shown as Busy
              </dt>
              <dd>
                <EventVisibilityList
                  blocks={blocks}
                  calendars={calendarsWithBusy}
                  destinations={blockDestinations}
                  disabled={changeBlock.isPending}
                  label="Calendars shown as busy"
                  mode="busy"
                  onAdd={(calendarId, calendarBlocks) =>
                    changeBlock.mutate({
                      blocks: calendarBlocks,
                      calendarId,
                      mode: "busy",
                      operation: "set",
                    })
                  }
                  onRemove={(calendarId, calendarBlocks) =>
                    changeBlock.mutate({
                      blocks: calendarBlocks,
                      calendarId,
                      mode: "busy",
                      operation: "remove",
                    })
                  }
                />
              </dd>
            </div>
          </dl>
        </section>
        <dl className="event-sheet__facts">
          {presentation === "sheet" ? (
            <div>
              <dt>
                <ClockIcon aria-hidden="true" className="size-[17px]" /> Time
              </dt>
              <dd>{formatEventRange(event, user.planningTimezone)}</dd>
            </div>
          ) : null}
          <div>
            <dt>
              <CalendarIcon aria-hidden="true" className="size-[17px]" /> Time Zone
            </dt>
            <dd>
              {user.planningTimezone} ·{" "}
              {formatTimeZoneName(new Date(event.startsAt), user.planningTimezone)}
            </dd>
          </div>
          {event.location ? (
            <div>
              <dt>
                <MapPinIcon aria-hidden="true" className="size-[17px]" /> Location
              </dt>
              <dd>
                <a
                  href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(event.location)}`}
                  rel="noreferrer"
                  target="_blank"
                >
                  {event.location} <ExternalLinkIcon aria-hidden="true" className="size-3" />
                </a>
              </dd>
            </div>
          ) : null}
        </dl>
        <MutationFeedback feedback={changeBlock.feedback} />
        <section className="event-sheet__notes" aria-labelledby="event-notes-title">
          <h3 id="event-notes-title">
            <FileTextIcon aria-hidden="true" className="size-4" /> Notes
          </h3>
          {event.notes ? (
            <Suspense fallback={<p className="event-sheet__empty">Formatting notes…</p>}>
              <RichEventNotes source={event.notes} />
            </Suspense>
          ) : (
            <p className="event-sheet__empty">No notes attached to this event.</p>
          )}
        </section>
        <div className="event-sheet__sync-note">
          <CloudIcon aria-hidden="true" className="size-4" />
          <span>
            {event.provider === "google"
              ? "Edits write through to Google Calendar before they appear here."
              : "This event is stored in nohmi and available to authorized agents."}
          </span>
        </div>
        <MutationFeedback feedback={remove.feedback} />
      </ResponsiveDialogBody>
      <ResponsiveDialogFooter className="event-sheet__actions">
        {confirmDelete ? (
          <div className="event-sheet__confirm">
            <span>Delete this event everywhere?</span>
            <ShadcnButton onClick={() => setConfirmDelete(false)} type="button" variant="secondary">
              Keep Event
            </ShadcnButton>
            <ShadcnButton
              disabled={remove.isPending}
              onClick={() => remove.mutate()}
              type="button"
              variant="destructive"
            >
              {remove.isPending ? <LoadingIndicator label="Deleting" /> : "Delete Event"}
            </ShadcnButton>
          </div>
        ) : (
          <>
            <ShadcnButton
              disabled={!calendar?.isWritable}
              onClick={() => setConfirmDelete(true)}
              type="button"
              variant="destructive"
            >
              <TrashIcon aria-hidden="true" className="size-[15px]" /> Delete
            </ShadcnButton>
            <ShadcnButton disabled={!calendar?.isWritable} onClick={edit} type="button">
              <EditIcon aria-hidden="true" className="size-[15px]" /> Edit Event
            </ShadcnButton>
          </>
        )}
      </ResponsiveDialogFooter>
    </>
  );

  return (
    <ResponsiveDialog open onOpenChange={(open) => !open && close()}>
      <ResponsiveDialogContent
        className="event-details-dialog sm:max-w-lg"
        onCloseAutoFocus={(dismissal) => {
          // An edit dialog may already own focus, or the event may have disappeared.
          if (!opener?.isConnected || document.activeElement !== document.body) return;
          dismissal.preventDefault();
          opener.focus();
        }}
        showCloseButton={false}
        aria-describedby={undefined}
      >
        <ResponsiveDialogTitle className="sr-only">Event details</ResponsiveDialogTitle>
        {content}
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}

function EventVisibilityList({
  blocks,
  calendars,
  destinations,
  disabled,
  label,
  mode,
  onAdd,
  onRemove,
}: {
  blocks: CalendarEvent["blocks"];
  calendars: Calendar[];
  destinations: Calendar[];
  disabled: boolean;
  label: string;
  mode: "busy" | "details";
  onAdd: (calendarId: string, blocks: CalendarEvent["blocks"]) => void;
  onRemove: (calendarId: string, blocks: CalendarEvent["blocks"]) => void;
}) {
  const [open, setOpen] = useState(false);
  const blocksForCalendar = (calendarId: string) =>
    blocks.filter((block) => block.calendarId === calendarId);
  const availableCalendars = destinations.filter((calendar) => {
    const calendarBlocks = blocksForCalendar(calendar.id);
    return calendarBlocks.length === 0 || calendarBlocks.some((block) => block.mode !== mode);
  });
  const status = mode === "details" ? "Details Included" : "Shown as Busy";
  return (
    <ul aria-label={label} className="event-details-card__calendar-list">
      {calendars.map((calendar) => {
        const calendarBlocks = blocksForCalendar(calendar.id).filter(
          (block) => block.mode === mode,
        );
        return (
          <ShadcnBadge asChild key={calendar.id} variant="secondary">
            <li
              className={mode === "details" ? "is-details-included" : "is-shown-as-busy"}
              style={{ "--badge-color": calendar.color ?? "var(--muted)" } as CSSProperties}
            >
              <i aria-hidden="true" style={{ background: calendar.color ?? "var(--muted)" }} />
              <span>{calendar.name}</span>
              {calendarBlocks.length > 0 ? (
                <button
                  aria-label={`Remove ${calendar.name} from ${status}`}
                  className="event-details-card__calendar-remove"
                  disabled={disabled}
                  onClick={() => onRemove(calendar.id, calendarBlocks)}
                  type="button"
                >
                  <XIcon aria-hidden="true" />
                </button>
              ) : null}
            </li>
          </ShadcnBadge>
        );
      })}
      <li>
        <ShadcnPopover onOpenChange={setOpen} open={open}>
          <ShadcnPopoverTrigger asChild>
            <ActionButton
              aria-label={`Add calendar to ${status}`}
              disabled={disabled || availableCalendars.length === 0}
              size="icon-xs"
              variant="outline"
            >
              <PlusIcon aria-hidden="true" />
            </ActionButton>
          </ShadcnPopoverTrigger>
          <ShadcnPopoverContent align="start" className="event-visibility-popover">
            <ShadcnPopoverHeader>
              <ShadcnPopoverTitle>Add to {status}</ShadcnPopoverTitle>
              <ShadcnPopoverDescription>
                {mode === "details"
                  ? "Share the event and its details on another calendar."
                  : "Show the occupied time without sharing event details."}
              </ShadcnPopoverDescription>
            </ShadcnPopoverHeader>
            <div className="event-visibility-popover__options">
              {availableCalendars.map((calendar) => (
                <ShadcnButton
                  key={calendar.id}
                  onClick={() => {
                    onAdd(
                      calendar.id,
                      blocksForCalendar(calendar.id).filter((block) => block.mode !== mode),
                    );
                    setOpen(false);
                  }}
                  variant="ghost"
                >
                  <i aria-hidden="true" style={{ background: calendar.color ?? "var(--muted)" }} />
                  <span>{calendar.name}</span>
                </ShadcnButton>
              ))}
            </div>
          </ShadcnPopoverContent>
        </ShadcnPopover>
      </li>
    </ul>
  );
}

const editorInstances = new WeakMap<object, number>();
let nextEditorInstance = 0;
/** A stable key per editor request object, so each request mounts a fresh dialog. */
export function editorInstanceKey(editor: object) {
  let key = editorInstances.get(editor);
  if (key === undefined) {
    key = ++nextEditorInstance;
    editorInstances.set(editor, key);
  }
  return key;
}

export function EventDialog({
  calendars,
  close,
  draft,
  event: opened,
  onSaved,
  user,
}: {
  calendars: Calendar[];
  close: () => void;
  draft?: EventDraft;
  event: CalendarEvent | undefined;
  /** Receives the record the API confirmed for an edit, so the caller can return to it. */
  onSaved?: (event: CalendarEvent) => void;
  user: User;
}) {
  const queryClient = useQueryClient();
  // The draft keeps the revision it opened with, so a change saved in another session is a
  // conflict rather than something this save silently overwrites. Reload rebases it.
  const [event, setEvent] = useState(opened);
  const [revision, setRevision] = useState(0);
  const [locked, setLocked] = useState(false);
  const occurrence = useCalendarOccurrenceUpdate({
    reload: (current) => {
      setEvent(current);
      setStartValue(toDateTimeLocal(current.startsAt, user.planningTimezone));
      setEndValue(toDateTimeLocal(current.endsAt, user.planningTimezone));
      setLocked(false);
      setRevision((value) => value + 1);
    },
  });
  const preferences = useWorkspacePreferences("calendar");
  const defaultDuration =
    preferences.data?.preferences.defaultEventDurationMinutes ??
    getDefaultWorkspacePreferences("calendar").defaultEventDurationMinutes;
  const defaultCalendarId = useDefaultCalendarId();
  const [selectedCalendarId, setSelectedCalendarId] = useState<string | null>(null);
  const [startValue, setStartValue] = useState(() =>
    toDateTimeLocal(draft?.startsAt ?? event?.startsAt, user.planningTimezone, 1),
  );
  const defaultEnd = useCallback(
    () =>
      toDateTimeLocal(
        new Date(
          Date.parse(dateTimeLocalToIso(startValue, user.planningTimezone)) +
            defaultDuration * 60_000,
        ).toISOString(),
        user.planningTimezone,
      ),
    [defaultDuration, startValue, user.planningTimezone],
  );
  const [endValue, setEndValue] = useState(() =>
    draft?.endsAt || event?.endsAt
      ? toDateTimeLocal(draft?.endsAt ?? event?.endsAt, user.planningTimezone)
      : defaultEnd(),
  );
  const endEdited = useRef(false);
  useEffect(() => {
    if (!event && !draft && !endEdited.current && startValue) setEndValue(defaultEnd());
  }, [defaultEnd, event, draft, startValue]);
  const writable = calendars.filter((calendar) => calendar.isWritable);
  const mutation = useFeedbackMutation({
    feedback: { action: "save this event", form: true },
    mutationFn: (input: {
      allDay: boolean;
      calendarId: string;
      endsAt: string;
      location: string | null;
      notes: string | null;
      startsAt: string;
      timezone: string;
      title: string;
    }) => api.createEvent(input),
    onSuccess: async () => {
      await invalidateMaterial(queryClient);
      close();
    },
  });
  const submit = (formEvent: FormEvent<HTMLFormElement>) => {
    formEvent.preventDefault();
    const form = new FormData(formEvent.currentTarget);
    if (event) {
      void occurrence
        .save(calendarOccurrenceTarget(event), event, {
          title: String(form.get("title")),
          location: nullable(form.get("location")),
          notes: nullable(form.get("notes")),
          timing: {
            allDay: form.get("allDay") === "on",
            startsAt: dateTimeLocalToIso(String(form.get("startsAt")), user.planningTimezone),
            endsAt: dateTimeLocalToIso(String(form.get("endsAt")), user.planningTimezone),
            timezone: user.planningTimezone,
          },
        })
        .then((outcome) => {
          if (!outcome) return;
          const disposition = calendarDraftDisposition(outcome);
          if (disposition === "locked") setLocked(true);
          if (outcome.kind !== "saved") return;
          onSaved?.(outcome.event);
          close();
        });
      return;
    }
    mutation.mutate({
      allDay: form.get("allDay") === "on",
      calendarId: String(form.get("calendarId")),
      endsAt: dateTimeLocalToIso(String(form.get("endsAt")), user.planningTimezone),
      location: nullable(form.get("location")),
      notes: nullable(form.get("notes")),
      startsAt: dateTimeLocalToIso(String(form.get("startsAt")), user.planningTimezone),
      timezone: user.planningTimezone,
      title: String(form.get("title")),
    });
  };
  return (
    <Modal
      close={close}
      eyebrow="Calendar"
      title={event ? "Refine event" : "Shape a block of time"}
    >
      <FeedbackForm
        key={revision}
        feedback={event ? occurrence.feedback : mutation.feedback}
        validate={(form) => {
          const values = new FormData(form);
          return String(values.get("endsAt")) <= String(values.get("startsAt"))
            ? { endsAt: "End time must be after start time." }
            : {};
        }}
        className="editor-form"
        onSubmit={submit}
      >
        <ResponsiveDialogBody>
          <Field autoFocus defaultValue={event?.title} label="Event" name="title" required />
          <label className="field">
            <span>Calendar</span>
            <select
              value={
                event?.calendarId ??
                selectedCalendarId ??
                writable.find((calendar) => calendar.id === defaultCalendarId)?.id ??
                writable[0]?.id ??
                ""
              }
              onChange={(changeEvent) => setSelectedCalendarId(changeEvent.target.value)}
              disabled={Boolean(event)}
              name="calendarId"
              required
            >
              {writable.map((calendar) => (
                <option key={calendar.id} value={calendar.id}>
                  {calendar.name} · {calendar.provider}
                </option>
              ))}
            </select>
          </label>
          <div className="form-grid">
            <Field
              value={startValue}
              onChange={(changeEvent) => setStartValue(changeEvent.target.value)}
              label="Starts"
              name="startsAt"
              type="datetime-local"
              required
            />
            <Field
              value={endValue}
              onChange={(changeEvent) => {
                endEdited.current = true;
                setEndValue(changeEvent.target.value);
              }}
              label="Ends"
              name="endsAt"
              type="datetime-local"
              required
            />
          </div>
          <div className="form-grid">
            <Field defaultValue={event?.location ?? ""} label="Location" name="location" />
            <label className="check-field">
              <input defaultChecked={event?.allDay} name="allDay" type="checkbox" /> All day
            </label>
          </div>
          <label className="field">
            <span>Notes</span>
            <textarea
              aria-describedby="event-notes-help"
              defaultValue={event?.notes ?? ""}
              name="notes"
              rows={5}
            />
            <small className="field-help" id="event-notes-help">
              Markdown and safe HTML render in event details and stay intact when synced.
            </small>
          </label>
        </ResponsiveDialogBody>
        <FormActions
          close={close}
          disabled={locked}
          pending={mutation.isPending || occurrence.pending}
          submitLabel={event ? "Save changes" : "Create event"}
        />
      </FeedbackForm>
    </Modal>
  );
}

function CalendarDialog({ close, user }: { close: () => void; user: User }) {
  const queryClient = useQueryClient();
  const mutation = useFeedbackMutation({
    feedback: { action: "create this calendar", form: true },
    mutationFn: (form: FormData) =>
      api.createCalendar({
        color: String(form.get("color")),
        name: String(form.get("name")),
        timezone: user.planningTimezone,
      }),
    onSuccess: async () => {
      await invalidateMaterial(queryClient);
      close();
    },
  });
  return (
    <Modal close={close} eyebrow="Local calendar" title="Create a new material">
      <FeedbackForm
        feedback={mutation.feedback}
        className="editor-form"
        onSubmit={(event) => {
          event.preventDefault();
          mutation.mutate(new FormData(event.currentTarget));
        }}
      >
        <ResponsiveDialogBody>
          <Field autoFocus label="Calendar name" name="name" required />
          <Field defaultValue="#7c8cff" label="Color" name="color" type="color" required />
        </ResponsiveDialogBody>
        <FormActions close={close} pending={mutation.isPending} submitLabel="Create calendar" />
      </FeedbackForm>
    </Modal>
  );
}

function Modal({
  children,
  close,
  eyebrow,
  title,
}: {
  children: ReactNode;
  close: () => void;
  eyebrow: string;
  title: string;
}) {
  return (
    <ResponsiveDialog open onOpenChange={(open) => !open && close()}>
      <ResponsiveDialogContent className="sm:max-w-lg" aria-describedby={undefined}>
        <ResponsiveDialogHeader>
          <p className="eyebrow">{eyebrow}</p>
          <ResponsiveDialogTitle>{title}</ResponsiveDialogTitle>
        </ResponsiveDialogHeader>
        {children}
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}

function FormActions({
  close,
  disabled = false,
  pending,
  submitLabel,
}: {
  close: () => void;
  /** The draft is kept but cannot be sent as it is, for example after a conflict. */
  disabled?: boolean;
  pending: boolean;
  submitLabel: string;
}) {
  return (
    <ResponsiveDialogFooter className="form-actions">
      <ShadcnButton onClick={close} type="button" variant="secondary">
        Cancel
      </ShadcnButton>
      <ShadcnButton disabled={pending || disabled} type="submit">
        {pending ? <LoadingIndicator label="Saving" /> : submitLabel}
      </ShadcnButton>
    </ResponsiveDialogFooter>
  );
}

function Field({
  label,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  const generatedId = useId();
  const fieldId = props.id ?? generatedId;
  return (
    <ShadcnLabel className="field items-stretch font-normal leading-normal" htmlFor={fieldId}>
      <span>{label}</span>
      <ShadcnInput {...props} id={fieldId} />
    </ShadcnLabel>
  );
}

export function FatalState({ error }: { error: unknown }) {
  if (error instanceof TypeError) return <OfflineState development={false} />;
  if (error instanceof ApiClientError && error.status === 403) return <ErrorPage kind="403" />;
  if (error instanceof ApiClientError && error.status === 404) return <ErrorPage kind="404" />;
  if (error instanceof ApiClientError && error.status === 503) return <ErrorPage kind="503" />;
  return <ErrorPage kind="500" />;
}

export function initials(name: string) {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
}

export function workspaceOwnerName(user: User): string {
  const firstName = user.displayName.trim().split(/\s+/)[0];
  return firstName || user.email.split("@")[0] || "Your";
}
export function nullable(value: FormDataEntryValue | null): string | null {
  const text = String(value ?? "").trim();
  return text || null;
}
export function toDateTimeLocal(
  value: string | null | undefined,
  timeZone: string,
  hoursFromNow?: number,
) {
  if (!value && hoursFromNow === undefined) return "";
  const date = value
    ? new Date(value)
    : new Date(Date.now() + (hoursFromNow as number) * 3_600_000);
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      day: "2-digit",
      hour: "2-digit",
      hour12: false,
      minute: "2-digit",
      month: "2-digit",
      timeZone,
      year: "numeric",
    })
      .formatToParts(date)
      .map((part) => [part.type, part.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}T${String(Number(parts.hour) % 24).padStart(2, "0")}:${parts.minute}`;
}
export function dateTimeLocalToIso(value: string, timeZone: string): string {
  const [dateValue, timeValue] = value.split("T");
  const date = parseLocalDate(dateValue as string);
  const [hour, minute] = (timeValue as string).split(":").map(Number);
  return localDateTimeToUtc(
    date,
    (hour as number) * 60 + (minute as number),
    timeZone,
  ).toISOString();
}
function formatTime(value: string, timeZone: string) {
  return formatTimelineClock(value, timeZone);
}

export function formatTimelineTimeRange(event: CalendarEvent, timeZone: string) {
  const start = formatTime(event.startsAt, timeZone);
  const end = formatTime(event.endsAt, timeZone);
  if (start !== end || new Date(event.endsAt).getTime() <= new Date(event.startsAt).getTime()) {
    return `${start}–${end}`;
  }
  return `${start} ${formatTimeZoneName(new Date(event.startsAt), timeZone)}–${end} ${formatTimeZoneName(new Date(event.endsAt), timeZone)}`;
}
export function weatherSkyPeriod(observedAt: string, timeZone: string) {
  const hour = Number(
    new Intl.DateTimeFormat("en", { hour: "numeric", hourCycle: "h23", timeZone }).format(
      new Date(observedAt),
    ),
  );
  if (hour >= 5 && hour < 10) return "morning";
  if (hour >= 10 && hour < 17) return "day";
  if (hour >= 17 && hour < 21) return "evening";
  return "night";
}
export function formatEventRange(event: CalendarEvent, timeZone: string): string {
  const start = new Date(event.startsAt);
  const end = new Date(event.endsAt);
  const startDay = localDateAt(start, timeZone);
  const endDisplay = event.allDay ? new Date(end.getTime() - 1) : end;
  const endDay = localDateAt(endDisplay, timeZone);
  const dateFormatter = new Intl.DateTimeFormat("en", {
    day: "numeric",
    month: "long",
    timeZone,
    weekday: "long",
    year: "numeric",
  });
  if (event.allDay) {
    return sameLocalDate(startDay, endDay)
      ? `${dateFormatter.format(start)} · All day`
      : `${dateFormatter.format(start)} – ${dateFormatter.format(endDisplay)} · All day`;
  }
  if (sameLocalDate(startDay, endDay)) {
    return `${dateFormatter.format(start)} · ${formatTime(event.startsAt, timeZone)}–${formatTime(event.endsAt, timeZone)}`;
  }
  const includeYear = startDay.year !== endDay.year;
  return `${formatMaterialDateTime(event.startsAt, timeZone, { includeYear })} – ${formatMaterialDateTime(event.endsAt, timeZone, { includeYear })}`;
}
const formatRelative = formatRelativeTime;
export function formatMinutes(value: number) {
  if (value === 0) return "No time";
  const hours = Math.floor(value / 60);
  const minutes = value % 60;
  if (hours === 0) return `${minutes} min`;
  return minutes === 0 ? `${hours} hr` : `${hours} hr ${minutes} min`;
}
export function minuteToTime(value: number) {
  return `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;
}

function formatLocalDate(date: LocalDate, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat("en", { ...options, timeZone: "UTC" }).format(
    new Date(Date.UTC(date.year, date.month - 1, date.day, 12)),
  );
}

function formatLocalWeekday(date: LocalDate): string {
  return formatLocalDate(date, { weekday: "long" });
}

function localDateKey(date: LocalDate): string {
  return localDateToIso(date);
}

export function startCalendarDrag(
  dragEvent: ReactDragEvent<HTMLButtonElement>,
  event: CalendarEvent,
  setDraggedEventId: (id: string | null) => void,
) {
  const bounds = dragEvent.currentTarget.getBoundingClientRect();
  const clientY = Number.isFinite(dragEvent.clientY) ? dragEvent.clientY : bounds.top;
  const grabOffsetY = Math.min(Math.max(0, bounds.height), Math.max(0, clientY - bounds.top));
  const clientX = Number.isFinite(dragEvent.clientX) ? dragEvent.clientX : bounds.left;
  const grabOffsetX = Math.min(Math.max(0, bounds.width), Math.max(0, clientX - bounds.left));
  dragEvent.dataTransfer.effectAllowed = "move";
  dragEvent.dataTransfer.setData(calendarDragType, event.id);
  dragEvent.dataTransfer.setData(calendarDragOffsetType, String(grabOffsetY));
  calendarDragOffsets.set(event.id, grabOffsetY);
  calendarDragMetrics.set(event.id, {
    color: dragEvent.currentTarget.style.getPropertyValue("--calendar-color") || "#777ce3",
    grabOffsetX,
    grabOffsetY,
    width: bounds.width,
  });
  setCalendarDragImage(dragEvent);
  setDraggedEventId(event.id);
}

function setCalendarDragImage(dragEvent: ReactDragEvent<HTMLButtonElement>) {
  if (typeof dragEvent.dataTransfer.setDragImage !== "function") return;
  const image = document.createElement("div");
  image.setAttribute("aria-hidden", "true");
  Object.assign(image.style, {
    background: "transparent",
    border: "0",
    height: "1px",
    left: "-10000px",
    opacity: "0",
    pointerEvents: "none",
    position: "fixed",
    top: "-10000px",
    width: "1px",
  });
  document.body.append(image);
  dragEvent.dataTransfer.setDragImage(image, 0, 0);
  window.requestAnimationFrame(() => image.remove());
}

function allowCalendarDrop(dragEvent: ReactDragEvent<HTMLElement>, draggedEventId: string | null) {
  if (!draggedEventId) return;
  dragEvent.preventDefault();
  dragEvent.dataTransfer.dropEffect = "move";
}

export function calendarDragGrabOffset(dataTransfer: DataTransfer, eventId: string) {
  const storedOffset = calendarDragOffsets.get(eventId);
  if (storedOffset !== undefined) return storedOffset;
  const offset = Number(dataTransfer.getData(calendarDragOffsetType));
  return Number.isFinite(offset) ? Math.max(0, offset) : 0;
}

export function timelineMinuteAtPointer(
  pointerEvent: { clientY: number },
  timeline: HTMLElement,
  grabOffsetY = 0,
) {
  const bounds = timeline.getBoundingClientRect();
  const clientY = Number.isFinite(pointerEvent.clientY) ? pointerEvent.clientY : 0;
  const top = Number.isFinite(bounds.top) ? bounds.top : 0;
  const relativeY = Math.min(calendarTimelineHeight, Math.max(0, clientY - top - grabOffsetY));
  const unsnappedMinute = (relativeY / calendarTimelineHeight) * calendarMinutesPerDay;
  return Math.min(23 * 60 + 45, Math.max(0, Math.round(unsnappedMinute / 15) * 15));
}

export function createRangeMinuteAtPointer(
  pointerEvent: { clientY: number },
  timeline: HTMLElement,
) {
  const bounds = timeline.getBoundingClientRect();
  const relativeY = Math.min(
    calendarTimelineHeight,
    Math.max(0, pointerEvent.clientY - bounds.top),
  );
  const minute = (relativeY / calendarTimelineHeight) * calendarMinutesPerDay;
  return Math.min(calendarMinutesPerDay, Math.max(0, Math.round(minute / 15) * 15));
}

function previewTimelineDrop(
  dragEvent: ReactDragEvent<HTMLElement>,
  day: LocalDate,
  events: CalendarEvent[],
  draggedEventId: string | null,
  setPreview: (preview: CalendarDropPreview | null) => void,
  timeZone: string,
) {
  if (!draggedEventId) return;
  allowCalendarDrop(dragEvent, draggedEventId);
  const dragged = events.find(
    (event) => event.id === (dragEvent.dataTransfer.getData(calendarDragType) || draggedEventId),
  );
  if (!dragged || dragged.allDay) return;
  const metrics = calendarDragMetrics.get(dragged.id);
  const minute = timelineMinuteAtPointer(
    dragEvent,
    dragEvent.currentTarget,
    calendarDragGrabOffset(dragEvent.dataTransfer, dragged.id),
  );
  const duration = Math.max(
    15,
    Math.round(
      (new Date(dragged.endsAt).getTime() - new Date(dragged.startsAt).getTime()) / 60_000,
    ),
  );
  const dayRange = localDateRange(day, addLocalDays(day, 1), timeZone);
  const dayStart = new Date(dayRange.from).getTime();
  const dayEnd = new Date(dayRange.to).getTime();
  const stationaryEvents = events.filter(
    (event) =>
      event.id !== dragged.id &&
      new Date(event.startsAt).getTime() < dayEnd &&
      new Date(event.endsAt).getTime() > dayStart,
  );
  const movedEvent = { ...dragged, ...movedEventTimes(dragged, day, minute, timeZone) };
  const movedLayout = positionTimelineEvents([...stationaryEvents, movedEvent], day, timeZone).find(
    (layout) => layout.event.id === dragged.id,
  );
  setPreview({
    color: metrics?.color ?? "#777ce3",
    column: movedLayout?.column ?? 0,
    dayKey: localDateKey(day),
    duration,
    grabOffsetX: metrics?.grabOffsetX ?? 0,
    grabOffsetY: metrics?.grabOffsetY ?? 0,
    minute,
    pointerX: Number.isFinite(dragEvent.clientX) ? dragEvent.clientX : (metrics?.grabOffsetX ?? 0),
    pointerY: Number.isFinite(dragEvent.clientY) ? dragEvent.clientY : (metrics?.grabOffsetY ?? 0),
    width: metrics?.width ?? 160,
  });
}

function clearTimelineDropPreview(
  dragEvent: ReactDragEvent<HTMLElement>,
  setPreview: (preview: CalendarDropPreview | null) => void,
) {
  if (dragEvent.currentTarget.contains(dragEvent.relatedTarget as Node | null)) return;
  setPreview(null);
}

function dropTimelineEvent(
  dragEvent: ReactDragEvent<HTMLElement>,
  day: LocalDate,
  events: CalendarEvent[],
  moveEvent: (event: CalendarEvent, day: LocalDate, minute: number) => void,
  setDraggedEventId: (id: string | null) => void,
) {
  dragEvent.preventDefault();
  const id = dragEvent.dataTransfer.getData(calendarDragType);
  const event = events.find((record) => record.id === id);
  if (event) {
    const minute = timelineMinuteAtPointer(
      dragEvent,
      dragEvent.currentTarget,
      calendarDragGrabOffset(dragEvent.dataTransfer, id),
    );
    moveEvent(event, day, minute);
  }
  calendarDragOffsets.delete(id);
  calendarDragMetrics.delete(id);
  setDraggedEventId(null);
}

function findDraggedEvent(
  dragEvent: ReactDragEvent<HTMLElement>,
  eventsByDay: Map<string, CalendarEvent[]>,
  fallbackId: string | null,
): CalendarEvent | undefined {
  const id = dragEvent.dataTransfer.getData(calendarDragType) || fallbackId;
  return Array.from(eventsByDay.values())
    .flat()
    .find((event) => event.id === id);
}

function movedEventTimes(
  event: CalendarEvent,
  day: LocalDate,
  minute: number,
  timeZone: string,
): Pick<CalendarEvent, "endsAt" | "startsAt"> {
  if (event.allDay) {
    const originalStart = localDateAt(new Date(event.startsAt), timeZone);
    const originalEnd = localDateAt(new Date(event.endsAt), timeZone);
    const dayCount = Math.max(1, differenceInLocalDays(originalStart, originalEnd));
    const range = localDateRange(day, addLocalDays(day, dayCount), timeZone);
    return { endsAt: range.to, startsAt: range.from };
  }
  const startsAt = localDateTimeToUtc(day, minute, timeZone).toISOString();
  const duration = Math.max(
    15 * 60_000,
    new Date(event.endsAt).getTime() - new Date(event.startsAt).getTime(),
  );
  return { endsAt: new Date(new Date(startsAt).getTime() + duration).toISOString(), startsAt };
}

function differenceInLocalDays(from: LocalDate, to: LocalDate): number {
  return Math.round(
    (Date.UTC(to.year, to.month - 1, to.day) - Date.UTC(from.year, from.month - 1, from.day)) /
      86_400_000,
  );
}

function formatHour(hour: number): string {
  if (hour === 0) return "12 AM";
  if (hour === 12) return "12 PM";
  return hour < 12 ? `${hour} AM` : `${hour - 12} PM`;
}

function formatMinuteOfDay(minute: number): string {
  const hour = Math.floor(minute / 60) % 24;
  const suffix = minute % 60 === 0 ? "" : `:${String(minute % 60).padStart(2, "0")}`;
  if (hour === 0) return `12${suffix} AM`;
  if (hour === 12) return `12${suffix} PM`;
  return hour < 12 ? `${hour}${suffix} AM` : `${hour - 12}${suffix} PM`;
}

function formatTimeZoneName(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en", { timeZone, timeZoneName: "short" }).formatToParts(
    date,
  );
  return (parts[parts.length - 1] as Intl.DateTimeFormatPart).value;
}
