import {
  type TodayCard,
  type TodayDashboard,
  type TodayPreference,
  todayCardLabels,
  todayCards,
} from "@personal-os/domain";
import {
  type ComponentRef,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { Platform, Pressable, ScrollView, Text, View } from "react-native";
import { CardHeaderActionsContext } from "../../components/card-header-actions";
import { AgentNote, CardOptions, CardsMenu } from "../../components/dashboard-ui";
import { ToggleRow } from "../../components/forms/form-rows";
import type { IconName } from "../../components/icons";
import { spacing, useTheme } from "../../theme";
import { ManagerPaneVisibility } from "../manager/pane-visibility";
import { SettingsActionRow, SettingsRow } from "../settings/settings-row";
import { cardDragLayout, gridSlots } from "./card-drag-layout";
import { CardMoveHandle } from "./card-move-handle";

function Action({
  label,
  onPress,
  disabled,
  selected,
  accessibilityLabel,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  selected?: boolean;
  accessibilityLabel?: string;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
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
  status,
  badges,
  refreshAction,
  systemCard,
  emptyCards = {},
}: {
  board: TodayDashboard | undefined;
  busy: boolean;
  timezone: string;
  saveWeeklyPreference: (enabled: boolean) => void;
  saveMorningHour: (hour: number) => void;
  save: (card: TodayCard, action: TodayPreference["action"], slot?: number) => void | Promise<void>;
  status?: ReactNode;
  badges?: ReactNode;
  refreshAction?: ReactNode;
  systemCard?: ReactNode;
  emptyCards?: Partial<Record<TodayCard, boolean>>;
  children: Record<TodayCard, ReactNode>;
}) {
  const t = useTheme();
  const [editing, setEditing] = useState<TodayCard | null>(null);
  const chatOpen = useContext(ManagerPaneVisibility)?.open;
  const hidden = chatOpen ? "decisions" : undefined;
  const enabledCards = todayCards.filter((card): boolean => card !== "goals" && card !== "mail");
  const autoHidden = new Set<TodayCard>([
    "goals",
    "mail",
    ...todayCards.filter((card) => {
      const pref = board?.preferences[card];
      return (
        emptyCards[card] &&
        pref?.pin === undefined &&
        !(pref?.daily?.visible && pref.daily.date === board?.date)
      );
    }),
  ]);
  const slots = board?.slots.map((card) => (card && autoHidden.has(card) ? null : card)) ?? [];
  const [twoColumns, setTwoColumns] = useState(false);
  const [moving, setMoving] = useState<{
    card: TodayCard;
    revision: number;
    date: string;
    picking: boolean;
  } | null>(null);
  const grid = useRef<ComponentRef<typeof View>>(null);
  const width = useRef(0);
  const heights = useRef<Partial<Record<TodayCard, number>>>({});
  const gesture = useRef<{
    card: TodayCard;
    revision: number;
    date: string;
    columns: number;
    width: number;
    grabX: number;
    grabY: number;
    geometry: ReturnType<typeof cardDragLayout>;
  } | null>(null);
  const [frame, setFrame] = useState<{ x: number; y: number; slot: number | null } | null>(null);
  const sequence = useRef(0);
  const active =
    moving && board?.revision === moving.revision && board.date === moving.date ? moving : null;
  const columnCount = twoColumns ? 2 : 1;
  const drag = active && frame && gesture.current?.columns === columnCount ? gesture.current : null;
  const preview = drag?.geometry.candidates.find((candidate) => candidate.slot === frame?.slot);
  const cancel = useCallback(() => {
    sequence.current++;
    gesture.current = null;
    setMoving(null);
    setFrame(null);
  }, []);
  useEffect(() => {
    if (moving && !active) cancel();
  }, [moving, active, cancel]);
  function gridOrigin(read: (x: number, y: number) => void) {
    if (Platform.OS === "web") {
      const box = (grid.current as unknown as HTMLElement | null)?.getBoundingClientRect();
      if (box) read(box.left, box.top);
    } else grid.current?.measureInWindow(read);
  }
  function lift(card: TodayCard, x: number, y: number) {
    if (!board || busy || !width.current || !heights.current[card]) return;
    const token = ++sequence.current;
    gridOrigin((left, top) => {
      if (token !== sequence.current) return;
      const geometry = cardDragLayout(
        board,
        card,
        heights.current,
        width.current,
        columnCount,
        spacing.md,
        hidden,
        new Set([...autoHidden, "note"]),
      );
      const box = geometry.original.boxes[card]!;
      gesture.current = {
        card,
        revision: board.revision,
        date: board.date,
        columns: columnCount,
        width: width.current,
        geometry,
        grabX: x - left - box.x,
        grabY: y - top - box.y,
      };
      begin(card, false);
      setFrame({ x: box.x, y: box.y, slot: displayed.indexOf(card) });
    });
  }
  function track(x: number, y: number, release = false) {
    const session = gesture.current;
    if (!session) {
      if (release) cancel();
      return;
    }
    const token = ++sequence.current;
    gridOrigin((left, top) => {
      if (token !== sequence.current || session !== gesture.current) return;
      const px = x - left,
        py = y - top;
      const column = columnCount === 2 && px >= session.width / 2 ? 1 : 0;
      const localY = py - session.grabY;
      let best: (typeof session.geometry.candidates)[number] | undefined;
      let distance = Infinity;
      for (const candidate of session.geometry.candidates) {
        if (candidate.slot % columnCount !== column) continue;
        const delta = Math.abs(candidate.boxes[session.card]!.y - localY);
        if (delta < distance) {
          distance = delta;
          best = candidate;
        }
      }
      const slot =
        px >= 0 &&
        px <= session.width &&
        py >= 0 &&
        py <= Math.max(session.geometry.original.height, best?.height ?? 0) + 48
          ? (best?.slot ?? null)
          : null;
      if (release) {
        if (
          slot !== null &&
          board?.revision === session.revision &&
          board.date === session.date &&
          !busy &&
          best
        ) {
          const landed = best.boxes[session.card]!;
          setFrame({ x: landed.x, y: landed.y, slot });
          void Promise.resolve(save(session.card, "pin", slot)).finally(() => {
            if (gesture.current === session) cancel();
          });
          return;
        }
        cancel();
      } else setFrame({ x: px - session.grabX, y: localY, slot });
    });
  }
  function begin(card: TodayCard, picking: boolean) {
    if (board && !busy) {
      setMoving({ card, revision: board.revision, date: board.date, picking });
    }
  }
  function available(slot: number, card: TodayCard) {
    return !todayCards.some((other) => other !== card && board?.preferences[other]?.pin === slot);
  }
  function place(slot: number | null) {
    if (active && slot !== null && available(slot, active.card) && !busy)
      save(active.card, "pin", slot);
    cancel();
  }
  const displayed = board
    ? gridSlots(board, columnCount, hidden, new Set([...autoHidden, "note"]))
    : [];
  const columns = twoColumns ? [0, 1] : [0];

  return (
    <>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ flexGrow: 0 }}
        contentContainerStyle={{ alignItems: "center", gap: spacing.sm }}
      >
        {badges}
        <CardsMenu
          hour={board?.morningHour ?? 8}
          timezone={timezone}
          weekly={!!board?.weeklyReviewEnabled}
          disabled={!board || busy}
          setHour={saveMorningHour}
          setWeekly={saveWeeklyPreference}
          rows={enabledCards.map((card) => {
            const pref = board?.preferences[card];
            const daily = pref?.daily?.date === board?.date ? pref?.daily : undefined;
            const shown = slots.includes(card);
            const options: [TodayPreference["action"], string][] = [
              ["auto", "Automatic"],
              ["show", "Show today"],
              ["hide", "Hide today"],
              ["always", "Always hide"],
            ];
            if (pref?.pin !== undefined) options.push(["unpin", "Unpin"]);
            else if (shown && card !== "note") options.push(["pin", "Pin here"]);
            return {
              label:
                card === "review"
                  ? "Handled for you"
                  : card === "schedule"
                    ? "Today’s events"
                    : todayCardLabels[card],
              status: pref?.always
                ? "Always hidden"
                : daily && !daily.visible
                  ? "Hidden today"
                  : pref?.pin !== undefined
                    ? "Pinned"
                    : shown && card === hidden
                      ? "In chat"
                      : daily?.visible
                        ? "Shown today"
                        : shown
                          ? "Shown"
                          : autoHidden.has(card)
                            ? "Empty"
                            : "Hidden",
              options: options.map(([value, label]) => ({
                value,
                label,
                disabled: !!pref?.always && (value === "show" || value === "hide"),
              })),
              choose: (value: string) => {
                const option = options.find(([key]) => key === value);
                if (option)
                  void save(
                    card,
                    option[0],
                    option[0] === "pin" ? displayed.indexOf(card) : undefined,
                  );
              },
            };
          })}
        >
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
                    {board.morningHour % 12 || 12} {board.morningHour < 12 ? "AM" : "PM"} ·{" "}
                    {timezone}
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
              <ToggleRow
                label="Sunday check-in"
                icon="calendar"
                disabled={busy}
                value={board.weeklyReviewEnabled}
                onChange={saveWeeklyPreference}
              />
            )}
            {enabledCards.map((card) => {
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
                    : autoHidden.has(card)
                      ? "Hidden while empty"
                      : "Hidden";
              return (
                <View key={card}>
                  <SettingsRow
                    icon={
                      (
                        {
                          decisions: "attention",
                          schedule: "calendar",
                          tasks: "tasks",
                          time: "clock",
                          mail: "mail",
                          weather: "today",
                          money: "wallet",
                          upcomingMoney: "calendar",
                          goals: "tasks",
                          note: "agent",
                          review: "check",
                        } satisfies Record<TodayCard, IconName>
                      )[card]
                    }
                    label={
                      card === "review"
                        ? "Handled for you"
                        : card === "schedule"
                          ? "Today’s events"
                          : todayCardLabels[card]
                    }
                    value={
                      (pref?.pin !== undefined ? "Pinned · " : "") +
                      (shown && card === hidden ? "In agent chat" : visibility)
                    }
                    onPress={() => setEditing(editing === card ? null : card)}
                  />
                  {editing === card && (
                    <CardOptions title={todayCardLabels[card]} close={() => setEditing(null)}>
                      {(
                        Object.entries({
                          auto: "Automatic",
                          show: "Show today",
                          hide: "Hide today",
                          always: "Always hide",
                          ...(pref?.pin !== undefined
                            ? { unpin: "Unpin" }
                            : shown && card !== "note"
                              ? { pin: "Pin here" }
                              : {}),
                        }) as [TodayPreference["action"], string][]
                      ).map(([action, label]) => (
                        <SettingsActionRow
                          key={action}
                          label={label}
                          disabled={
                            !board ||
                            busy ||
                            (!!pref?.always && (action === "hide" || action === "show"))
                          }
                          onPress={() => {
                            if (action === "pin") save(card, action, displayed.indexOf(card));
                            else save(card, action);
                            setEditing(null);
                          }}
                          icon={
                            (action === "always" && pref?.always) ||
                            (action === "show" && daily?.visible) ||
                            (action === "hide" && daily?.visible === false) ||
                            (action === "auto" && !daily && !pref?.always)
                              ? "check"
                              : undefined
                          }
                        />
                      ))}
                    </CardOptions>
                  )}
                </View>
              );
            })}
          </View>
        </CardsMenu>
        {refreshAction}
      </ScrollView>
      {status}
      {systemCard}
      {slots.includes("note") && (
        <View
          style={{
            backgroundColor: t.dark ? "#393321" : "#fff3be",
            borderRadius: 16,
            borderTopRightRadius: 4,
            borderWidth: 1,
            borderColor: t.warning + "40",
          }}
        >
          {children.note}
        </View>
      )}
      <View
        accessibilityLabel="Today cards"
        ref={grid}
        onLayout={(event) => {
          const w = event.nativeEvent.layout.width;
          if (gesture.current && w !== width.current) cancel();
          width.current = w;
          setTwoColumns(w >= 540);
        }}
        style={{
          flexDirection: "row",
          alignItems: "flex-start",
          gap: spacing.md,
          minHeight: preview?.height,
        }}
      >
        {preview && drag && (
          <View
            nativeID="today-card-landing"
            pointerEvents="none"
            accessibilityElementsHidden
            style={{
              position: "absolute",
              left: preview.boxes[drag.card]!.x,
              top: preview.boxes[drag.card]!.y,
              width: preview.boxes[drag.card]!.width,
              height: preview.boxes[drag.card]!.height,
              borderWidth: 2,
              borderStyle: "dashed",
              borderColor: t.information,
              borderRadius: 16,
              backgroundColor: t.information + "0C",
            }}
          />
        )}
        {columns.map((column) => (
          <View
            key={column}
            style={{
              flex: 1,
              minWidth: 0,
              gap: spacing.md,
              zIndex: drag && displayed.indexOf(drag.card) % columnCount === column ? 2 : 1,
            }}
          >
            {displayed.map((card, slot) => {
              if (slot % columns.length !== column || !card || card === hidden || card === "note")
                return null;
              const note = board?.composition.summaries[card];
              const empty = !!emptyCards[card];
              const lifted = !!drag && card === drag.card;
              const from = card && drag?.geometry.original.boxes[card];
              const to = lifted ? frame : card && preview?.boxes[card];
              const offset =
                from && to
                  ? [{ translateX: to.x - from.x }, { translateY: to.y - from.y }]
                  : undefined;
              return (
                <View
                  key={card ?? slot}
                  nativeID={"today-card-slot-" + slot}
                  collapsable={false}
                  onLayout={
                    card
                      ? (e) => {
                          heights.current[card] = e.nativeEvent.layout.height;
                        }
                      : undefined
                  }
                  {...(Platform.OS === "web"
                    ? { dataSet: { dragState: lifted ? "lifted" : drag ? "shifting" : "idle" } }
                    : {})}
                  style={{
                    minWidth: 0,
                    backgroundColor:
                      card === "decisions" ? "transparent" : empty ? t.canvas : t.surface,
                    transform: offset,
                    zIndex: lifted ? 3 : 0,
                    boxShadow: lifted ? "0 8px 24px rgba(0,0,0,0.18)" : undefined,
                    borderRadius: 16,
                    borderWidth: card === "decisions" ? 0 : 1,

                    borderStyle: empty ? "dotted" : "solid",
                    borderColor: empty ? t.surface : lifted ? t.line : "transparent",
                  }}
                >
                  {card && (
                    <CardHeaderActionsContext.Provider
                      value={
                        <View style={{ flexDirection: "row", alignItems: "center" }}>
                          {note && <AgentNote title={todayCardLabels[card]} text={note} />}
                          <CardMoveHandle
                            label={"Move or pin " + todayCardLabels[card]}
                            pinned={board?.preferences[card]?.pin !== undefined}
                            disabled={busy}
                            choose={() => (active?.card === card ? cancel() : begin(card, true))}
                            start={(x, y) => lift(card, x, y)}
                            move={track}
                            drop={(x, y) => track(x, y, true)}
                            cancel={cancel}
                          />
                        </View>
                      }
                    >
                      {children[card]}
                    </CardHeaderActionsContext.Provider>
                  )}
                  {active?.picking && active.card === card && (
                    <CardOptions title={"Pin " + todayCardLabels[card]} close={cancel}>
                      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.xs }}>
                        {slots.map((_, i) => {
                          if (!available(i, card)) return null;
                          const label = twoColumns
                            ? (i % 2 === 0 ? "Left" : "Right") + " · " + (Math.floor(i / 2) + 1)
                            : "Position " + (i + 1);
                          return (
                            <Action
                              key={todayCards[i]}
                              label={twoColumns ? label : String(i + 1)}
                              accessibilityLabel={"Pin here · " + label}
                              selected={slot === i}
                              onPress={() => place(i)}
                            />
                          );
                        })}
                      </View>
                      <View style={{ flexDirection: "row", justifyContent: "flex-end" }}>
                        {board?.preferences[card]?.pin !== undefined && (
                          <Action
                            label="Unpin"
                            onPress={() => {
                              save(card, "unpin");
                              cancel();
                            }}
                          />
                        )}
                      </View>
                    </CardOptions>
                  )}
                </View>
              );
            })}
          </View>
        ))}
      </View>
      {autoHidden.has("decisions") && board?.slots.includes("decisions") && !chatOpen && (
        <View style={{ display: "none" }}>{children.decisions}</View>
      )}
      {board && !slots.some((card) => card && card !== hidden) && (
        <Text style={{ color: t.secondary }}>Choose a card to show in Cards.</Text>
      )}
    </>
  );
}
