import type { AgentAccessLevel, ConnectedApp } from "@personal-os/domain";
import { router } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { RowTile } from "../../components/forms/row-look";
import { relativeTime, shortDate } from "../../components/when";
import { useWorkspaceAccess } from "../../navigation/access";
import { useTheme, withAlpha } from "../../theme";
import { useAuth } from "../auth/context";
import { PageTitle, SectionTitle } from "../tasks/page-parts";
import { accessAreas, useAreaColor } from "./access-row";
import { AppTile } from "./app-tile";
import { appPath, countWord, isUnused, levelOf, wiredAreas } from "./connected-apps";
import { useSettingsAction } from "./data";
import { useConnectedApps } from "./overview-data";
import { LoadState, PageBar, PageButton, PageNote, PhonePage } from "./phone-page";

type Column = (typeof wiredAreas)[number] | "memory";
const words: Record<AgentAccessLevel, string> = {
  change: "can change",
  read: "can read",
  off: "can’t see",
};

/** "Three connections can see your money": the most private thing the page can answer. */
export function reachTitle(apps: readonly ConnectedApp[], money: boolean) {
  if (!apps.length) return "Nothing is connected";
  const seen = apps.filter((app) => levelOf(app, money ? "finances" : "mail") !== "off").length;
  return `${countWord(seen)} ${seen === 1 ? "connection" : "connections"} can see your ${money ? "money" : "mail"}`;
}

export function AgentReachScreen() {
  const { state, session } = useAuth();
  return state.user ? <Reach key={`${state.user.id}:${session.epoch()}`} /> : null;
}

/** Every app and key against every workspace, then the ones nothing has used. */
function Reach() {
  const access = useWorkspaceAccess();
  const list = useConnectedApps();
  const action = useSettingsAction();
  const [kept, setKept] = useState<readonly string[]>([]);
  const now = new Date();
  const apps = (list.data ?? []).filter((app) => app.live);
  const columns: Column[] = [
    ...wiredAreas.filter(access.includes),
    ...(access.full ? (["memory"] as const) : []),
  ];
  const idle = apps.filter((app) => isUnused(app, now) && !kept.includes(app.id));
  const [first] = idle;
  return (
    <PhonePage refreshScope={["settings"]}>
      <PageBar title="Who can see what" />
      {!list.data ? (
        <LoadState query={list} label="Loading connections" />
      ) : (
        <>
          <PageTitle title={reachTitle(apps, access.includes("finances"))} />
          {apps.length > 0 && (
            <>
              <Table apps={apps} columns={columns} />
              <Legend />
            </>
          )}
          {first && (
            <>
              <SectionTitle title="Worth a look" />
              <Idle
                key={first.id}
                app={first}
                more={idle.length - 1}
                busy={action.pending}
                onKeep={() => setKept((current) => [...current, first.id])}
                onEnd={() =>
                  void action.run(
                    async (api) => {
                      await api.disconnectAgent(first.id);
                      await list.refetch();
                    },
                    `${first.name} is disconnected`,
                    "Disconnecting…",
                  )
                }
              />
            </>
          )}
        </>
      )}
    </PhonePage>
  );
}

function Table({ apps, columns }: { apps: readonly ConnectedApp[]; columns: readonly Column[] }) {
  const t = useTheme();
  const colorOf = useAreaColor();
  return (
    <View style={[styles.table, { backgroundColor: t.surface }]}>
      <View style={styles.row} accessible={false} aria-hidden>
        <View style={styles.name} />
        {columns.map((area) => (
          <View key={area} style={styles.cell}>
            <RowTile icon={accessAreas[area].icon} color={colorOf(area)} size={32} />
          </View>
        ))}
      </View>
      {apps.map((app) => (
        <Pressable
          key={app.id}
          accessibilityRole="button"
          accessibilityLabel={app.name}
          accessibilityValue={{
            text: columns
              .map((area) => `${words[levelOf(app, area)]} ${accessAreas[area].label}`)
              .join(", "),
          }}
          onPress={() => router.push(appPath(app.id))}
          style={({ pressed }) => [
            styles.row,
            {
              borderTopWidth: StyleSheet.hairlineWidth * 2,
              borderTopColor: withAlpha(t.ink, 0.08),
            },
            pressed && { opacity: 0.6 },
          ]}
        >
          <View style={styles.name}>
            <AppTile app={app} size={26} />
            <Text
              numberOfLines={2}
              maxFontSizeMultiplier={1.4}
              style={{ flex: 1, color: t.ink, fontSize: 15, fontWeight: "500" }}
            >
              {app.name}
            </Text>
          </View>
          {columns.map((area) => (
            <View key={area} style={styles.cell}>
              <Mark level={levelOf(app, area)} color={colorOf(area)} />
            </View>
          ))}
        </Pressable>
      ))}
    </View>
  );
}

/** Filled for change, a ring for read, a speck for nothing: it reads without color. */
function Mark({
  level,
  color,
  size = 24,
}: {
  level: AgentAccessLevel;
  color: string;
  size?: number;
}) {
  const t = useTheme();
  const off = level === "off";
  return (
    <View
      style={{
        width: off ? 6 : size,
        height: off ? 6 : size,
        borderRadius: size / 2,
        ...(level === "read"
          ? { borderWidth: size / 8, borderColor: color }
          : { backgroundColor: off ? withAlpha(t.ink, 0.2) : color }),
      }}
    />
  );
}

function Legend() {
  const t = useTheme();
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 18 }}>
      {(
        [
          ["change", "Can change"],
          ["read", "Can read"],
        ] as const
      ).map(([level, label]) => (
        <View key={level} style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
          <Mark level={level} color={t.secondary} size={14} />
          <Text style={{ color: t.secondary, fontSize: 14 }}>{label}</Text>
        </View>
      ))}
    </View>
  );
}

/** One yes or no at a time for something nothing has used in three weeks. */
function Idle({
  app,
  more,
  busy,
  onKeep,
  onEnd,
}: {
  app: ConnectedApp;
  more: number;
  busy: boolean;
  onKeep: () => void;
  onEnd: () => void;
}) {
  const t = useTheme();
  const reach = wiredAreas.filter((area) => levelOf(app, area) !== "off");
  const reads = reach.length
    ? `It can see ${new Intl.ListFormat("en-US").format(reach.map((area) => accessAreas[area].label))}`
    : "It is connected";
  const unused = app.lastUsedAt
    ? `hasn’t been used since ${shortDate(app.lastUsedAt)}`
    : `has never been used. You connected it ${relativeTime(app.connectedAt)}`;
  return (
    <View style={{ gap: 10, padding: 18, borderRadius: 24, backgroundColor: t.surface }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <AppTile app={app} size={32} />
        <Text
          accessibilityRole="header"
          style={{ flex: 1, color: t.ink, fontSize: 20, fontWeight: "700" }}
        >
          {app.kind === "key" ? `End the key “${app.name}”?` : `Disconnect ${app.name}?`}
        </Text>
      </View>
      <Text style={{ color: t.secondary, fontSize: 15, lineHeight: 21 }}>
        {reads} and {unused}.
      </Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: 10 }}>
        <PageButton raised label="Keep it" disabled={busy} onPress={onKeep} />
        <PageButton
          primary
          label={app.kind === "key" ? "End it" : "Disconnect"}
          disabled={busy}
          onPress={onEnd}
        />
      </View>
      {more > 0 && <PageNote text={`${more} more after this`} />}
    </View>
  );
}

const styles = StyleSheet.create({
  table: { borderRadius: 20, borderCurve: "continuous", overflow: "hidden" },
  row: { minHeight: 52, flexDirection: "row", alignItems: "center", paddingHorizontal: 12 },
  name: { width: 126, flexGrow: 0.4, flexDirection: "row", alignItems: "center", gap: 8 },
  cell: { flex: 1, alignItems: "center" },
});
