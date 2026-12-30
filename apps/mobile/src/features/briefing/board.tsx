import {
  type CardChange,
  saveTodayLayout,
  todayLayout,
  todayLayoutKey,
} from "@personal-os/client-features/navigation";
import { type TodayCard, todayCardLabels } from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useFocusEffect } from "expo-router";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { actionToast, dismissToast } from "../../components/action-toast";
import { CardOptions } from "../../components/dashboard-ui";
import { Icon } from "../../components/icons";
import { useShownInterval } from "../../navigation/shown";
import { radius, spacing, useTheme } from "../../theme";
import { useAuth } from "../auth/context";
import { useTodaySky } from "./sky-context";

function WeatherTile() {
  const { weather, sky } = useTodaySky();
  if (!weather) return null;
  return (
    <View
      accessibilityLabel="Weather"
      style={{
        backgroundColor: sky.topColor,
        padding: spacing.lg,
        gap: spacing.sm,
        borderRadius: radius.panel,
      }}
    >
      <Text style={{ color: sky.secondary, fontSize: 13 }}>
        {weather.location.shortLabel} · {weather.condition}
      </Text>
      <Text style={{ color: sky.ink, fontSize: 48, fontWeight: "500" }}>
        {Math.round(weather.temperatureF)}°
      </Text>
      {weather.usAqi !== null && (
        <Text style={{ color: sky.secondary, fontSize: 13 }}>Air quality · {weather.usAqi}</Text>
      )}
      {weather.alerts.map((alert) => (
        <Text key={alert.label} style={{ color: sky.ink }}>
          {alert.label}
        </Text>
      ))}
    </View>
  );
}

export function BriefingBoard({
  schedule,
  columns = false,
}: {
  schedule: ReactNode;
  /** Set the cards side by side, two to a row, in their saved order. */
  columns?: boolean;
}) {
  const { session, state } = useAuth();
  const api = session.api();
  const owner = state.user?.id;
  const client = useQueryClient();
  const t = useTheme();
  const key = todayLayoutKey(owner ?? "");
  const board = useQuery({
    queryKey: key,
    queryFn: () => api.getTodayDashboard(),
    enabled: !!owner,
    refetchInterval: useShownInterval(30000),
    retry: false,
  });
  const { refetch } = board;
  useFocusEffect(
    useCallback(() => {
      if (owner) void refetch({ cancelRefetch: false });
    }, [owner, refetch]),
  );
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const { slots, pinned, supported } = todayLayout(board.data);
  // The checklist has a fixed place above Needs you, so it is not a card to arrange here.
  const cards = supported.filter((card) => card !== "tasks");
  const visible = slots.flatMap((card, slot) => (card && card !== "tasks" ? [{ card, slot }] : []));
  async function save(change: CardChange) {
    if (!board.data || !owner || saving.current) return;
    saving.current = true;
    setBusy(true);
    const id = actionToast("Saving layout…").loading();
    try {
      await client.cancelQueries({ queryKey: key });
      const updated = await saveTodayLayout(board.data, change, (input) => {
        if (!mounted.current) throw Error("Dashboard closed");
        return api.updateTodayPreference(input);
      });
      if (!mounted.current) return void dismissToast(id);
      await client.cancelQueries({ queryKey: key });
      if (!mounted.current) return void dismissToast(id);
      client.setQueryData(key, updated);
      actionToast("Layout saved").success({ id });
    } catch {
      if (!mounted.current) return void dismissToast(id);
      actionToast(
        "Couldn’t confirm the layout change. Check the latest order and try again.",
      ).error({
        id,
      });
      await refetch();
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  function action(card: TodayCard, label: string, change: CardChange["action"], slot?: number) {
    return (
      <Pressable
        key={label}
        accessibilityRole="button"
        accessibilityLabel={`${label} · ${todayCardLabels[card]}`}
        disabled={busy}
        onPress={() => void save({ card, action: change, slot })}
        style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: spacing.sm }}
      >
        <Text style={{ color: t.ink }}>{label}</Text>
      </Pressable>
    );
  }
  const { weather } = useTodaySky();
  const content = { schedule, weather: <WeatherTile /> };
  return (
    <>
      {board.data && (
        <View style={{ alignItems: "flex-end" }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Cards"
            style={{ minHeight: 44, flexDirection: "row", alignItems: "center", gap: 6 }}
            onPress={() => setOpen(true)}
          >
            <Icon name="grid" size={15} color={t.secondary} />
            <Text style={{ color: t.secondary, fontSize: 13 }}>Cards</Text>
          </Pressable>
          {open && (
            <CardOptions title="Dashboard cards" close={() => setOpen(false)}>
              {cards.map((card) => {
                const slot = slots.indexOf(card);
                const pref = board.data?.preferences[card];
                return (
                  <View key={card} style={{ gap: spacing.xs }}>
                    <Text style={{ color: t.ink, fontWeight: "600" }}>{todayCardLabels[card]}</Text>
                    <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
                      {pref?.pin !== undefined
                        ? action(card, "Unpin", "unpin")
                        : slot >= 0 && action(card, "Pin here", "pin", slot)}
                      {pref?.always || pref?.daily?.date === board.data?.date
                        ? action(card, "Automatic", "auto")
                        : action(
                            card,
                            slot >= 0 ? "Hide today" : "Show today",
                            slot >= 0 ? "hide" : "show",
                          )}
                      {!pref?.always && action(card, "Always hide", "always")}
                      {slot >= 0 &&
                        visible.map(
                          ({ slot: target }, index) =>
                            target !== slot &&
                            !pinned.has(target) &&
                            action(card, `Dock at ${index + 1}`, "pin", target),
                        )}
                    </View>
                  </View>
                );
              })}
            </CardOptions>
          )}
        </View>
      )}
      <View
        style={
          columns
            ? { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-start", gap: spacing.lg }
            : { gap: spacing.lg }
        }
      >
        {visible.map(({ card }) =>
          (card === "weather" && !weather) || (card === "schedule" && !schedule) ? null : (
            <View key={card} style={columns && { flexBasis: "45%", flexGrow: 1, minWidth: 0 }}>
              {card === "schedule" || card === "weather" ? (
                content[card]
              ) : (
                <>
                  <Text style={{ color: t.ink, fontWeight: "600" }}>{todayCardLabels[card]}</Text>
                  <Text style={{ color: t.secondary }}>
                    {board.data?.composition.summaries[card]}
                  </Text>
                </>
              )}
            </View>
          ),
        )}
      </View>
    </>
  );
}
