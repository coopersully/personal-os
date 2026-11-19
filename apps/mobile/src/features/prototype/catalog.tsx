import { useQueryClient } from "@tanstack/react-query";
import { type Href, useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { useTheme } from "../../theme";
import { browserFixtures } from "./fixtures";
import { PrototypeGallery } from "./gallery";
import snapshots from "./qa-snapshots.json";
import { resetRitualFixture } from "./ritual-fixture";
import routes from "./routes.json";

export const prototypeEnabled = process.env.EXPO_PUBLIC_MOBILE_PROTOTYPE === "1";

const parentOnly = new Set([
  "/finance-account",
  "/finance-budget-category",
  "/finance-budget-edit",
  "/settings/guidance",
  "/finance-chat-reference",
  "/finance-notification",
  "/finance-transaction",
  "/finance-transaction-edit",
  "/settings/calendar/source",
  "/settings/connections/account",
  "/settings/mail/rule",
  "/settings/security/device",
]);

const galleryStates = {
  Today: [
    ...["short_text", "number", "time", "date", "multiple_choice"].map((kind) => [
      `/ritual?ritualFixture=night&answer=${kind}`,
      `Evening answer · ${kind.replaceAll("_", " ")}`,
    ]),
    ["/detail/receipts", "Today detail · Receipts"],
    ["/detail/archive", "Today detail · Archived mail"],
    ["/detail/connection", "Today detail · Interrupted connection"],
    ["/?ritualFixture=morning", "Today · Morning ritual"],
    ["/?ritualFixture=night", "Today · Evening ritual"],
    ["/ritual?ritualFixture=morning", "Morning ritual · Active"],
    ["/ritual?ritualFixture=night", "Evening ritual · Active"],
    ["/ritual?ritualFixture=inactive", "Ritual · Inactive"],
  ],
  Settings: [
    [
      "/settings/rituals/history?ritualFixture=history",
      "Ritual history · Completed, skipped and missed",
    ],
    ["/settings/profile?choice=Timezone", "Planning timezone picker"],
    ["/settings/profile?panel=location", "Home location picker"],
    ["/settings/rituals/edit?kind=morning&step=water&panel=repeat", "Ritual step repeat days"],
    ...["water", "reflection", "pages", "time", "date", "energy"].map((step) => [
      `/settings/rituals/edit?kind=morning&step=${step}`,
      `Ritual step editor · ${step}`,
    ]),
    ["/settings/connections?fixtureState=recovery", "Connections · Expired authorization"],
    ["/settings/goals/edit?kind=motive", "New motive"],
    [
      `/settings/goals/edit?kind=goal&id=${snapshots["/v1/goals"].goals[0]?.id}`,
      "Edit existing goal",
    ],
    [
      `/settings/goals/edit?kind=motive&id=${snapshots["/v1/motives"].motives[0]?.id}`,
      "Edit existing motive",
    ],
    ["/settings/rituals/edit?kind=night", "Edit evening ritual"],
    ["/settings/guidance?domain=calendar", "Calendar guidance"],
    ["/settings/guidance?domain=finances", "Finance guidance"],
    [
      `/settings/connections/account?id=${snapshots["/v1/connectors"].accounts[0]?.id}`,
      "Connected Google account",
    ],
    [
      `/settings/calendar/source?id=${snapshots["/v1/calendars"].calendars[0]?.id}`,
      "Calendar source detail",
    ],
    [`/settings/mail/rule?id=${snapshots["/v1/mail/rules"].rules[0]?.id}`, "Mail rule detail"],
    [
      `/settings/security/device?id=${snapshots["/v1/sessions"].sessions[0]?.id}`,
      "Current device detail",
    ],
  ],
  Tasks: [
    ["/task-container?kind=list&panel=list-appearance", "List icon and color"],
    ["/task-editor?choice=List", "Task list picker"],
    ["/task-editor?choice=Project", "Task project picker"],
    ["/tasks?panel=filters", "Task filters"],
    ["/task-browser?view=history&title=history", "Task history"],
    ["/task-browser?view=trash&title=trash", "Task trash"],
    ["/task-browser?view=upcoming&title=upcoming", "Upcoming tasks"],
    ["/task-browser?view=all&reserved=scheduled&sort=reserved&title=scheduled", "Scheduled tasks"],
    [`/task-editor?kind=reminder&id=${snapshots["/v1/reminders"].items[0]?.id}`, "Edit reminder"],
    ...["empty", "loading", "error", "long-list"].map((state) => [
      `/tasks?taskFixture=${state}`,
      `Tasks · ${state}`,
    ]),
    ["/task-editor?id=12345678-1234-4234-8234-123456789012", "Edit overdue task"],
    [`/task-container?kind=list&id=${snapshots["/v1/task-lists"].items[0]?.id}`, "Edit task list"],
    [
      `/task-container?kind=project&id=${snapshots["/v1/task-projects"].items[0]?.id}`,
      "Edit task project",
    ],
  ],
  Finances: [
    ...["Spent this month", "Cash", "Net worth"].map((label) => [
      `/finances?metric=${encodeURIComponent(label)}`,
      `Calculation · ${label}`,
    ]),
    ["/finances/plan?category=Dining&panel=name", "Rename spending category"],
    ["/finances/plan?category=Dining&panel=icon", "Spending category icon picker"],
    [
      `/finance-budget-category?id=${snapshots["/v1/finances/budgets/status"].budgets[0]?.budget.id}&month=${snapshots["/v1/finances/budgets/status"].budgets[0]?.budget.month}&panel=limit`,
      "Budget limit editor",
    ],
    ...["Investments", "Debt", "Other"].map((tab) => [
      `/finances/accounts?accountTab=${tab}`,
      `Accounts · ${tab}`,
    ]),
    ["/finances/accounts?fixtureState=recovery", "Accounts · Reauthentication required"],
    ["/finances/assistant?view=Conversation", "Finance conversation"],
    ["/finances/spending?mode=Transactions", "Transactions"],
    [
      `/finance-budget-edit?id=${snapshots["/v1/finances/budgets/status"].budgets[0]?.budget.id}&month=${snapshots["/v1/finances/budgets/status"].budgets[0]?.budget.month}`,
      "Edit budget category",
    ],
    [
      `/finance-chat-reference?kind=budget_plan&id=${snapshots["/v1/finances/budget-plans"].data.planId}&versionId=${snapshots["/v1/finances/budget-plans"].data.id}`,
      "Budget proposal reference",
    ],
    ["/finance-notification?eventId=fixture&installationId=fixture", "Finance notification detail"],
    [
      `/finance-budget-category?id=${snapshots["/v1/finances/budgets/status"].budgets[0]?.budget.id}&month=${snapshots["/v1/finances/budgets/status"].budgets[0]?.budget.month}`,
      "Budget category detail",
    ],
    [`/finance-account?id=${snapshots["/v1/finances/accounts"].accounts[0]?.id}`, "Account detail"],
    [
      `/finance-transaction?id=${snapshots["/v1/finances/transactions"].items[0]?.id}`,
      "Transaction detail",
    ],
    [
      `/finance-transaction-edit?id=${snapshots["/v1/finances/transactions"].items[0]?.id}`,
      "Edit transaction",
    ],
  ],
} satisfies Record<string, string[][]>;

export function PrototypeCatalog() {
  const router = useRouter();
  const client = useQueryClient();
  const theme = useTheme();
  const [filter, setFilter] = useState("");
  const [gallery, setGallery] = useState(browserFixtures);
  const [includeRecovery, setIncludeRecovery] = useState(false);
  const [scale, setScale] = useState(0.75);
  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ padding: 20, gap: 16 }}
    >
      <Text
        accessibilityRole="header"
        style={{ color: theme.ink, fontSize: 28, fontWeight: "700" }}
      >
        nohmi · Mobile canvas
      </Text>
      <Text style={{ color: theme.ink }}>
        Live app components. Scroll and interact inside each phone. Pin a screen to retain its
        changes while it is offscreen; Reset starts its fixture again. Open its title for a
        full-size view.
      </Text>
      {browserFixtures && (
        <View style={{ flexDirection: "row", gap: 16 }}>
          {[0.5, 0.75, 1].map((value) => (
            <Pressable
              key={value}
              accessibilityRole="button"
              accessibilityState={{ selected: scale === value }}
              onPress={() => setScale(value)}
            >
              <Text style={{ color: theme.ink }}>{value * 100}%</Text>
            </Pressable>
          ))}
        </View>
      )}
      {browserFixtures && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
          {["populated", "empty", "loading", "error"].map((scenario) => (
            <Pressable
              key={scenario}
              accessibilityRole="button"
              onPress={() => {
                globalThis.location.assign(`/tasks?taskFixture=${scenario}`);
              }}
            >
              <Text style={{ color: theme.ink, paddingVertical: 8 }}>Tasks · {scenario}</Text>
            </Pressable>
          ))}
        </View>
      )}
      {browserFixtures && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
          {["morning", "night", "inactive"].map((scenario) => (
            <Pressable
              key={scenario}
              accessibilityRole="button"
              onPress={() => {
                resetRitualFixture(scenario);
                client.removeQueries({ queryKey: ["personal-rituals"] });
                router.push("/ritual");
              }}
            >
              <Text style={{ color: theme.ink, paddingVertical: 8 }}>
                {scenario === "night"
                  ? "Evening ritual"
                  : scenario === "morning"
                    ? "Morning ritual"
                    : "No active ritual"}
              </Text>
            </Pressable>
          ))}
        </View>
      )}
      <TextInput
        accessibilityLabel="Search screens"
        placeholder="Search screens"
        placeholderTextColor={theme.ink}
        value={filter}
        onChangeText={setFilter}
        style={{
          color: theme.ink,
          borderWidth: 1,
          borderColor: theme.ink,
          borderRadius: 12,
          padding: 12,
        }}
      />
      {browserFixtures && (
        <Pressable accessibilityRole="button" onPress={() => setGallery(!gallery)}>
          <Text style={{ color: theme.ink }}>
            {gallery ? "Show route list" : "Show screen canvas"}
          </Text>
        </Pressable>
      )}
      {browserFixtures && (
        <Pressable accessibilityRole="button" onPress={() => setIncludeRecovery(!includeRecovery)}>
          <Text style={{ color: theme.ink }}>
            {includeRecovery ? "Hide data states" : "Show empty, loading and error states"}
          </Text>
        </Pressable>
      )}
      {Object.entries(routes).map(([group, entries]) => {
        const variants = gallery
          ? ((galleryStates as Record<string, string[][]>)[group] ?? [])
          : [];
        const baseEntries = [...entries, ...variants];
        const recoveryEntries = includeRecovery
          ? baseEntries
              .filter(
                ([path]) =>
                  !parentOnly.has(path) &&
                  !path.includes("[") &&
                  !path.includes("Fixture=") &&
                  !path.includes("fixtureState=") &&
                  ![
                    "/sign-in",
                    "/profile",
                    "/monitoring",
                    "/calendar",
                    "/mail",
                    "/mail/mailboxes",
                    "/settings",
                    "/settings/app",
                    "/settings/personal",
                    "/settings/workspaces",
                    "/settings/agents",
                    "/settings/calendar/new",
                    "/settings/security/create-invitation",
                  ].includes(path) &&
                  !path.startsWith("/detail/"),
              )
              .flatMap(([path, title]) =>
                ["empty", "loading", "error"].map((state) => [
                  `${path}${path.includes("?") ? "&" : "?"}fixtureState=${state}`,
                  `${title} · ${state}`,
                ]),
              )
          : [];
        const matching = [...baseEntries, ...recoveryEntries].filter(([path, title]) =>
          `${group} ${path} ${title}`.toLowerCase().includes(filter.trim().toLowerCase()),
        );
        if (!matching.length) return null;
        return (
          <View key={group}>
            <Text
              accessibilityRole="header"
              style={{ color: theme.ink, fontSize: 20, fontWeight: "600" }}
            >
              {group}
            </Text>
            {gallery ? (
              <PrototypeGallery
                scale={scale}
                entries={matching.filter(([path]) => !parentOnly.has(path) && !path.includes("["))}
              />
            ) : (
              matching.map(([path, title]) => {
                const requiresContext = path.includes("[") || parentOnly.has(path);
                return (
                  <Pressable
                    key={path}
                    accessibilityRole="button"
                    disabled={requiresContext}
                    onPress={() => router.push(path as Href)}
                    style={{ paddingVertical: 10 }}
                  >
                    <Text style={{ color: theme.ink, fontSize: 16 }}>{title}</Text>
                    <Text style={{ color: theme.ink, opacity: 0.65 }}>
                      {requiresContext ? "Open from the parent flow" : path}
                    </Text>
                  </Pressable>
                );
              })
            )}
          </View>
        );
      })}
    </ScrollView>
  );
}
