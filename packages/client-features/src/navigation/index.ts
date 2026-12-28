// Typed record destinations for every route family in the Expo migration inventory (NOH-145).
// Renderer-neutral: no React, DOM, React Native or router imports. The Expo Router and React
// Router adapters in the apps turn these into navigation calls; the Tasks pilot contract
// (`../tasks/destination.ts`) supplies the task and reminder record destination.
export { type WorkspaceAccess, workspaceAccess } from "./access.js";
export {
  type CalendarDestination,
  type CalendarView,
  calendarDestinationHref,
  calendarViews,
  parseCalendarDestination,
} from "./calendar.js";
export { ChatBubble, chatMessageParts } from "./chat.js";
export {
  type Destination,
  type DestinationParseResult,
  type DestinationShape,
  destinationHref,
  invalidDestinationRecovery,
  type NavigationResolution,
  navigationReturnTarget,
  parseDestination,
  resolveNavigation,
  signInHref,
  staleDestinationRecovery,
} from "./destination.js";
export {
  type FinanceDestination,
  type FinanceSection,
  financeActionTarget,
  financeAssistantViews,
  financeDestinationHref,
  financePeriods,
  financePlanViews,
  financeSpendingModes,
  parseFinanceDestination,
} from "./finances.js";
export {
  type MailDestination,
  type MailManagedView,
  type MailScope,
  mailDecisionChatEvent,
  mailDecisionChatGlobal,
  mailDestinationHref,
  mailManagedViews,
  mailScopes,
  parseMailDestination,
} from "./mail.js";
export {
  parseSettingsDestination,
  type SettingsDestination,
  type SettingsSection,
  settingsDestinationHref,
  settingsSectionParents,
  settingsSections,
} from "./settings.js";
export {
  type AuthenticationScreen,
  authenticationScreens,
  isAuthenticationPath,
  parseShellDestination,
  type ShellDestination,
  shellDestinationHref,
} from "./shell.js";
export {
  parseTasksDestination,
  type TasksDestination,
  type TasksWorkspacePath,
  tasksDestinationHref,
  tasksWorkspacePaths,
} from "./tasks.js";
export {
  type DecisionWorkspace,
  decisionWorkspaces,
  parseTodayDestination,
  type TodayDestination,
  todayDestinationHref,
} from "./today.js";
export { type CardChange, saveTodayLayout, todayLayout, todayLayoutKey } from "./today-layout.js";
export type {
  FamilyParse,
  NavigationFamily,
  NavigationInvalidReason,
  NavigationRecovery,
} from "./url.js";
export { isToken, normalizedPath, trimTrailingSlashes } from "./url.js";
export { managerWorkspaceLink } from "./workspace-link.js";
