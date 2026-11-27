import {
  type TodayCard,
  type TodayDashboard,
  type TodayPreference,
  todayCardLabels,
  todayCards,
} from "@personal-os/domain";
import { type ReactNode, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { spacing, useTheme } from "../../theme";

function Action({
  label,
  onPress,
  disabled,
  selected,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  selected?: boolean;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled, selected: !!selected }}
      disabled={disabled}
      onPress={onPress}
      style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: spacing.sm }}
    >
      <Text style={{ color: selected ? t.ink : t.secondary, fontWeight: selected ? "700" : "400" }}>
        {label}
      </Text>
    </Pressable>
  );
}

export function TodayCards({
  board,
  save,
  saveMorningHour,
  saveWeeklyPreference,
  timezone,
  busy,
  children,
}: {
  board: TodayDashboard | undefined;
  busy: boolean;
  timezone: string;
  saveWeeklyPreference: (enabled: boolean) => void;
  saveMorningHour: (hour: number) => void;
  save: (card: TodayCard, action: TodayPreference["action"]) => void;
  children: Record<TodayCard, ReactNode>;
}) {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<TodayCard | null>(null);
  const slots = board?.slots ?? [];
  const [columns, setColumns] = useState(1);
  const end = slots.reduce((last, card, index) => (card ? index + 1 : last), 0);
  const rows = Array.from({ length: Math.ceil(end / columns) }, (_, idx) =>
    slots.slice(idx * columns, (idx + 1) * columns),
  );

  return (
    <>
      <View style={{ alignItems: "flex-end" }}>
        <Action
          label={open ? "Close cards" : "Cards"}
          onPress={() => setOpen(!open)}
          selected={open}
        />
      </View>
      {open && (
        <View
          accessibilityLabel="Dashboard cards"
          style={{
            gap: spacing.sm,
            backgroundColor: t.surface,
            padding: spacing.md,
            borderRadius: 12,
          }}
        >
          {board && (
            <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm }}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: t.ink, fontWeight: "600" }}>Morning brief</Text>
                <Text style={{ color: t.secondary }}>
                  {board.morningHour % 12 || 12} {board.morningHour < 12 ? "AM" : "PM"} · {timezone}
                </Text>
              </View>
              <Action
                label="Earlier"
                disabled={busy}
                onPress={() => saveMorningHour((board.morningHour + 23) % 24)}
              />
              <Action
                label="Later"
                disabled={busy}
                onPress={() => saveMorningHour((board.morningHour + 1) % 24)}
              />
            </View>
          )}
          {board && (
            <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm }}>
              <Text style={{ flex: 1, color: t.ink, fontWeight: "600" }}>Sunday check-in</Text>
              <Action
                label={board.weeklyReviewEnabled ? "Turn off" : "Turn on"}
                selected={board.weeklyReviewEnabled}
                disabled={busy}
                onPress={() => saveWeeklyPreference(!board.weeklyReviewEnabled)}
              />
            </View>
          )}
          {todayCards.map((card) => {
            const pref = board?.preferences[card];
            const shown = slots.includes(card);
            const daily = pref?.daily?.date === board?.date ? pref?.daily : undefined;
            const visibility = pref?.always
              ? "Always hidden"
              : daily
                ? daily.visible
                  ? "Shown today"
                  : "Hidden today"
                : shown
                  ? "Shown"
                  : "Hidden";
            return (
              <View key={card}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: editing === card }}
                  onPress={() => setEditing(editing === card ? null : card)}
                  style={{
                    minHeight: 44,
                    alignItems: "center",
                    gap: spacing.sm,
                    flexDirection: "row",
                  }}
                >
                  <Text style={{ flex: 1, color: t.ink, fontWeight: "600" }}>
                    {todayCardLabels[card]}
                  </Text>
                  <Text style={{ color: t.secondary }}>
                    {pref?.pin !== undefined ? "Pinned · " : ""}
                    {visibility}
                  </Text>
                </Pressable>
                {editing === card && (
                  <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
                    {(
                      Object.entries({
                        auto: "Automatic",
                        show: "Show today",
                        hide: "Hide today",
                        always: "Always hide",
                        ...(pref?.pin !== undefined
                          ? { unpin: "Unpin" }
                          : shown
                            ? { pin: "Pin here" }
                            : {}),
                      }) as [TodayPreference["action"], string][]
                    ).map(([action, label]) => (
                      <Action
                        key={action}
                        label={label}
                        disabled={
                          !board ||
                          busy ||
                          (!!pref?.always && (action === "hide" || action === "show"))
                        }
                        onPress={() => save(card, action)}
                        selected={action === "always" && pref?.always === true}
                      />
                    ))}
                  </View>
                )}
              </View>
            );
          })}
        </View>
      )}
      <View
        accessibilityLabel="Today cards"
        onLayout={(event) => setColumns(event.nativeEvent.layout.width >= 760 ? 2 : 1)}
        style={{ gap: spacing.xl }}
      >
        {rows.map((row, rowNumber) => (
          <View
            key={todayCards[rowNumber]}
            style={{
              flexDirection: "row",
              alignItems: "flex-start",
              gap: spacing.md,
              minHeight: 72,
            }}
          >
            {Array.from({ length: columns }, (_, column) => {
              const card = row[column];
              if (!card)
                return (
                  <View
                    key={"slot-" + todayCards[rowNumber * columns + column]}
                    style={{ flex: 1 }}
                  />
                );
              return (
                <View key={card} style={{ flex: 1, minWidth: 0, gap: spacing.sm }}>
                  {children[card]}
                  {card !== "note" && !!board?.composition.summaries[card] && (
                    <Text style={{ color: t.secondary, lineHeight: 21 }}>
                      {board.composition.summaries[card]}
                    </Text>
                  )}
                </View>
              );
            })}
          </View>
        ))}
      </View>
      {board && !slots.some(Boolean) && (
        <Text style={{ color: t.secondary }}>Choose a card to show in Cards.</Text>
      )}
    </>
  );
}
