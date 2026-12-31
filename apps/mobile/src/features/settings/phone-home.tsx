import type { CalendarAccount } from "@personal-os/api-client";
import type { WorkspaceAccess } from "@personal-os/client-features/navigation";
import type { FinanceAccount } from "@personal-os/domain";
import { type Href, router, Stack } from "expo-router";
import { Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { PageProblems } from "../../components/feedback-places";
import { RowTile, rowTone } from "../../components/forms/row-look";
import { HeaderBackdrop } from "../../components/header-backdrop";
import { HeaderCircle, headerSize, headerTone } from "../../components/header-circle";
import { HeaderRoom } from "../../components/header-room";
import type { IconName } from "../../components/icons";
import { Screen } from "../../components/screen";
import { useWorkspaceAccess } from "../../navigation/access";
import { workspaceApp } from "../../navigation/workspace-app";
import { spacing, useTheme, workspaces } from "../../theme";
import { useAuth } from "../auth/context";
import { useMorningBriefing, useTodaySetup } from "../briefing/setup-data";
import { useFinancePush } from "../notifications/finance-push-provider";
import { PageRow, pageSide, RowGroup } from "../tasks/page-parts";
import { useCloudStorage } from "./cloud-data";
import { useComputers } from "./computers-data";
import { useSettingsResource } from "./data";
import {
  opensSettings,
  type SettingsDestinationId,
  settingsDestinations,
  settingsPath,
} from "./navigation";

const homeRows: readonly SettingsDestinationId[] = [
  "notifications",
  "agents",
  "devices",
  "cloud-storage",
  "memory",
  "connections",
  "mail",
  "tasks",
  "calendar",
  "finances",
];
/** Everything the Settings page itself has no row for, so nothing is ever out of reach. */
export const accountRows = settingsDestinations.filter(({ id }) => !homeRows.includes(id));

/** Several accounts at one bank are one connection to the person. */
export const bankCount = (
  accounts: readonly Pick<FinanceAccount, "institution" | "providerConnectionId" | "status">[],
) =>
  new Set(
    accounts
      .filter(({ status }) => status !== "manual")
      .map((account) => account.providerConnectionId ?? account.institution),
  ).size;

const counted = (count: number, one: string) => `${count} ${one}${count === 1 ? "" : "s"}`;
/** "2 mail, 3 calendars, 4 banks", leaving out what is not connected. */
export function accountsLine(connected: readonly CalendarAccount[], banks: number) {
  const mail = connected.filter((account) => account.mailEnabled).length;
  const calendars = connected.filter((account) => account.calendarEnabled).length;
  return (
    [
      mail ? `${mail} mail` : "",
      calendars ? counted(calendars, "calendar") : "",
      banks ? counted(banks, "bank") : "",
    ]
      .filter(Boolean)
      .join(", ") || "Nothing connected yet"
  );
}

export function clockTime(minute: number) {
  const at = new Date();
  at.setHours(0, minute, 0, 0);
  return at.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

/** What may interrupt the person on this iPhone, in one or two words. */
export function interruptionsLine(alerts: { decisions: boolean; finance: boolean; mail: boolean }) {
  if (alerts.finance && alerts.mail) return "Needs me";
  if (alerts.finance) return "Money only";
  if (alerts.mail) return "Mail only";
  return alerts.decisions ? "Decisions" : "Off";
}

export function Initials({ name }: { name: string }) {
  return (
    <View
      style={{
        width: 36,
        height: 36,
        borderRadius: 18,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: rowTone.ink,
      }}
    >
      <Text
        accessible={false}
        maxFontSizeMultiplier={1.2}
        style={{ color: "#ffffff", fontSize: 14, fontWeight: "600" }}
      >
        {name.trim().charAt(0).toUpperCase() || "?"}
      </Text>
    </View>
  );
}

/** Settings on iPhone: every row starts with a colored tile and ends with how it is set now. */
export function PhoneSettingsHome() {
  const { state, session } = useAuth();
  return state.user ? <Home key={`${state.user.id}:${session.epoch()}`} /> : null;
}

function Home() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const access = useWorkspaceAccess();
  const { state } = useAuth();
  const header = insets.top + headerSize + 12;
  return (
    <View style={{ flex: 1, backgroundColor: t.canvas, paddingTop: header }}>
      <Stack.Screen options={{ headerShown: false }} />
      {/* The rows scroll behind the title, which stays first for VoiceOver. */}
      <View
        style={{
          position: "absolute",
          zIndex: 1,
          top: 0,
          left: 0,
          right: 0,
          height: header,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          paddingTop: insets.top,
          paddingHorizontal: pageSide,
        }}
      >
        <HeaderBackdrop height={header} />
        <Text
          accessibilityRole="header"
          maxFontSizeMultiplier={1.6}
          style={{ color: t.ink, fontSize: 20, fontWeight: "700" }}
        >
          Settings
        </Text>
        <HeaderCircle
          icon="cancel"
          label="Close"
          tone={headerTone(t, null)}
          onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))}
        />
      </View>
      <HeaderRoom value={header}>
        <Screen edgeToEdge refreshScope={["settings", "today"]}>
          <View style={{ paddingHorizontal: pageSide, paddingTop: 6, gap: spacing.md }}>
            <PageProblems />
            <RowGroup>
              <PageRow
                leading={<Initials name={state.user?.displayName ?? ""} />}
                title={state.user?.displayName ?? "Account"}
                detail="Account and sign-ins"
                onPress={() => router.push("/settings/account")}
              />
            </RowGroup>
            {/* The day and the other workspaces are nohmi’s. */}
            {access.full && !workspaceApp && <DayRows />}
            <SystemRows access={access} />
            {!workspaceApp && (
              <RowGroup>
                {workspaces
                  .filter(({ id }) => id !== "index" && access.includes(id))
                  .map(({ id, label, icon }) => (
                    <Row
                      key={id}
                      icon={icon}
                      color={t[id as "mail" | "tasks" | "calendar" | "finances"]}
                      title={label}
                      href={settingsPath(id as SettingsDestinationId) as Href}
                    />
                  ))}
              </RowGroup>
            )}
          </View>
        </Screen>
      </HeaderRoom>
    </View>
  );
}

function Row({
  icon,
  color,
  title,
  value,
  detail,
  href,
}: {
  icon: IconName;
  color: string;
  title: string;
  value?: string | undefined;
  detail?: string | undefined;
  href: Href;
}) {
  return (
    <PageRow
      leading={<RowTile icon={icon} color={color} />}
      title={title}
      value={value}
      action
      {...(detail && { detail })}
      onPress={() => router.push(href)}
    />
  );
}

/** The day itself: when it opens, what may interrupt it and how nohmi looks. */
function DayRows() {
  const briefing = useMorningBriefing();
  const decisions = useTodaySetup().data?.decisionAlerts?.enabled ?? false;
  return (
    <RowGroup>
      <Row
        icon="today"
        color={rowTone.orange}
        title="Morning briefing"
        value={briefing && (briefing.enabled ? clockTime(briefing.minute) : "Off")}
        href="/settings/briefing"
      />
      <InterruptionsRow decisions={decisions} />
      <Row icon="moon" color={rowTone.night} title="Look" value="Automatic" href="/settings/look" />
    </RowGroup>
  );
}

function InterruptionsRow({ decisions = false }: { decisions?: boolean }) {
  const push = useFinancePush();
  return (
    <Row
      icon="hand"
      color={rowTone.gray}
      title="Interruptions"
      value={
        push
          ? interruptionsLine({
              decisions,
              finance: push.enabled,
              mail: push.mailEnabled,
            })
          : undefined
      }
      href="/settings/notifications"
    />
  );
}

/** Which of the five agents are on, shown from the same read as the morning briefing. */
function AgentsRow() {
  const agents = useTodaySetup().data?.agents;
  const on = agents && Object.values(agents).filter(Boolean).length;
  return (
    <Row
      icon="bolt"
      color={rowTone.ink}
      title="Agents"
      value={on === undefined ? undefined : on ? `${on} on` : "Off"}
      href="/settings/agents"
    />
  );
}

/** How many computers are linked, or that one of them needs a look. */
function DevicesRow() {
  const { data } = useComputers();
  const count = data?.computers.length;
  return (
    <Row
      icon="monitor"
      color={rowTone.ink}
      title="Devices"
      value={
        count === undefined
          ? undefined
          : data?.question
            ? "1 question"
            : count
              ? counted(count, "computer")
              : "Add one"
      }
      href="/settings/devices"
    />
  );
}

/** How many accounts are linked, or that one of them needs a look. */
function CloudStorageRow() {
  const { data } = useCloudStorage();
  const count = data?.accounts.length;
  const questions = data?.questions.length;
  return (
    <Row
      icon="cloud"
      color={rowTone.storage}
      title="Cloud storage"
      value={
        count === undefined
          ? undefined
          : questions
            ? counted(questions, "question")
            : count
              ? counted(count, "account")
              : "Add one"
      }
      href="/settings/cloud-storage"
    />
  );
}

function SystemRows({ access }: { access: WorkspaceAccess }) {
  const t = useTheme();
  const memory = useSettingsResource(
    "memory-count",
    async (api) => (await api.getKnowledgeOverview()).total,
    access.full,
  );
  const connected = useSettingsResource("connectors", (api) => api.listConnectors(), access.full);
  const banks = useSettingsResource(
    "bank-count",
    async (api) => {
      const { accounts } = await api.listFinanceAccounts();
      return bankCount(accounts);
    },
    access.includes("finances"),
  );
  return (
    <RowGroup>
      {!access.full && !workspaceApp && <InterruptionsRow />}
      {access.full ? (
        <AgentsRow />
      ) : (
        <Row icon="bolt" color={rowTone.ink} title="Agents" href="/settings/agents" />
      )}
      {access.full && <DevicesRow />}
      {access.full && <CloudStorageRow />}
      {access.full && (
        <Row
          icon="memory"
          color={rowTone.memory}
          title="Memory"
          value={memory.data?.toLocaleString()}
          href="/memory"
        />
      )}
      {opensSettings(access, "connections") && (
        <Row
          icon="mail"
          color={t.mail}
          title="Connections"
          detail={
            connected.data && (banks.data !== undefined || banks.isError)
              ? accountsLine(connected.data, banks.data ?? 0)
              : "Mail, calendars and banks"
          }
          href="/settings/connections"
        />
      )}
    </RowGroup>
  );
}
