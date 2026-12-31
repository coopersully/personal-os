import { financeCheckInDaySchema } from "@personal-os/domain";
import { Platform } from "react-native";
import type { IconName } from "../../components/icons";
import { storedLabel } from "../../product/labels";
export const labels: Record<string, string> = {
  includeArchivedInSearch: "Include archived",
  swipeLeft: "Swipe left",
  swipeRight: "Swipe right",
  notifyNewMail: "New mail",
  notifyAgentReply: "Agent replies",
  notifySummary: "Summary ready",
  decisionTexts: "Text me about decisions",
  mailConversationLayout: "Open mail",
  mailListDensity: "Row size",
  mailListWidth: "List width",
  calendarView: "Opens on",
  showWeekends: "Weekends",
  showTasksAndReminders: "Tasks and reminders",
  autoFollowToday: "Start at the time now",
  weekStartsOn: "Week starts",
  defaultEventDurationMinutes: "New events last (minutes)",
  financeTransactionView: "Transaction view",
  financeManualVisibility: "Manual transactions",
  financeSpendingView: "Show as",
  financeSpendingGrouping: "Group by",
  financeSpendingIncludePending: "Count pending",
  financeSpendingIncludeUncategorized: "Count uncategorized",
  financeSpendingBasis: "Shared costs",
  financeSpendingSubtractRefunds: "Take off refunds",
  financeSpendingPeriod: "Opens on",
  financeTransactionGroup: "Transaction grouping",
  financeRolloverFlexible: "Flexible",
  financeRolloverGoals: "Goals",
  financeRolloverSetAsides: "Set-asides",
  financeRolloverLeftover: "The rest goes to",
  financeRolloverOverrun: "Over budget",
  financeCheckInDay: "Week starts",
};
export const preferenceIcons: Record<string, IconName> = {
  includeArchivedInSearch: "archive",
  mailConversationLayout: "categoryLayers",
  mailListDensity: "views",
  mailListWidth: "mail",
  calendarView: "calendar",
  showWeekends: "calendar",
  showTasksAndReminders: "tasks",
  autoFollowToday: "today",
  weekStartsOn: "calendar",
  defaultEventDurationMinutes: "clock",
  financeTransactionView: "receipt",
  financeManualVisibility: "edit",
  financeSpendingView: "wallet",
  financeSpendingGrouping: "categoryLayers",
  financeSpendingIncludePending: "clock",
  financeSpendingIncludeUncategorized: "categoryTags",
  financeSpendingBasis: "wallet",
  financeSpendingSubtractRefunds: "reply",
  financeSpendingPeriod: "calendar",
  financeTransactionGroup: "categoryLayers",
  financeRolloverFlexible: "wallet",
  financeRolloverGoals: "target",
  financeRolloverSetAsides: "calendar",
  financeRolloverLeftover: "wallet",
  financeRolloverOverrun: "categoryLayers",
  financeCheckInDay: "calendar",
};
export const choices: Record<string, readonly string[]> = {
  swipeLeft: ["archive", "unread", "snooze", "star", "none"],
  swipeRight: ["archive", "unread", "snooze", "star", "none"],
  mailConversationLayout: ["split", "single"],
  mailListDensity: ["compact", "comfortable", "expanded"],
  mailListWidth: ["28", "34", "45"],
  calendarView: ["auto", "day", "week", "month"],
  weekStartsOn: ["sunday", "monday"],
  financeTransactionView: ["table", "cards"],
  financeManualVisibility: ["auto", "show", "hide"],
  financeSpendingView: ["list", "trends", "rhythm"],
  financeSpendingGrouping: ["auto", "buckets", "categories"],
  financeSpendingBasis: ["personal_cost", "full_outflow"],
  // The iPhone page is about the month, and a saved week can't be told from the starting setting.
  financeSpendingPeriod:
    Platform.OS === "web" ? ["today", "week", "month", "custom"] : ["today", "month", "custom"],
  financeTransactionGroup: ["none", "date", "category", "merchant", "direction", "posting"],
  financeRolloverFlexible: ["carry_over", "reset"],
  financeRolloverGoals: ["carry_over", "reset"],
  financeRolloverSetAsides: ["carry_over", "reset"],
  financeRolloverOverrun: ["lowest_priority_first", "protect_goals"],
  financeCheckInDay: financeCheckInDaySchema.options,
};
/** Two short answers that show side by side, so changing one is a single tap. */
export const pairs: ReadonlySet<string> = new Set([
  "mailConversationLayout",
  "weekStartsOn",
  "financeSpendingBasis",
  "financeRolloverFlexible",
  "financeRolloverGoals",
  "financeRolloverSetAsides",
]);
const monthEnd = { reset: "Reset", carry_over: "Keep" };
const swipes = { unread: "Read or unread", none: "Nothing" };
/** Plain words for choices whose stored value reads poorly on its own. */
const choiceLabels: Record<string, Record<string, string>> = {
  swipeLeft: swipes,
  swipeRight: swipes,
  mailConversationLayout: { split: "Beside list", single: "Full" },
  mailListDensity: { compact: "Small", comfortable: "Medium", expanded: "Large" },
  mailListWidth: { 28: "Narrow", 34: "Medium", 45: "Wide" },
  calendarView: { auto: "Fits the window" },
  financeSpendingBasis: { personal_cost: "My share", full_outflow: "All of it" },
  financeSpendingGrouping: { auto: "Automatic" },
  financeRolloverFlexible: monthEnd,
  financeRolloverGoals: monthEnd,
  financeRolloverSetAsides: monthEnd,
  financeRolloverOverrun: {
    lowest_priority_first: "Trim least important",
    protect_goals: "Never cut goals",
  },
};
export const choiceLabel = (key: string, value: string) =>
  choiceLabels[key]?.[value] ?? storedLabel(value);
/** The width on offer that is closest to the saved one, which can be any number. */
const nearestWidth = (value: string) =>
  (choices.mailListWidth ?? []).reduce((best, width) =>
    Math.abs(Number(width) - Number(value)) < Math.abs(Number(best) - Number(value)) ? width : best,
  );
/** The choice a stored value amounts to here, when the value itself is not on offer. */
export function chosenOption(key: string, value: string) {
  if (key === "mailListWidth") return nearestWidth(value);
  if (choices[key]?.includes(value)) return value;
  // A saved week shows the month on iPhone, and bubbles have opened as the list since the Expo app.
  if (key === "financeSpendingPeriod") return "month";
  if (key === "financeSpendingView") return "list";
  return value;
}
