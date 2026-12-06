import type { TaskWorkspaceItem } from "@personal-os/domain";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Platform, Pressable, Text, View } from "react-native";
import { Collapsible } from "../../components/dashboard-ui";
import { Icon } from "../../components/icons";
import { spacing, useTheme } from "../../theme";
import { BriefCard, BriefText } from "./brief-card";
import { checkFeedback } from "./completion-feedback";

const key = (item: TaskWorkspaceItem) => item.kind + item.record.id;
/** How long a checked item takes to leave the open list. */
export const CHECK_LEAVE_MS = 240;

function useReduceMotion() {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled?.()
      .then((value) => {
        if (active) setReduce(value);
      })
      .catch(() => {});
    const listener = AccessibilityInfo.addEventListener?.("reduceMotionChanged", setReduce);
    return () => {
      active = false;
      listener?.remove();
    };
  }, []);
  return reduce;
}

/** Fades and slides a checked row out, then reports that it has gone. */
function LeavingRow({
  leaving,
  reduceMotion,
  onGone,
  children,
}: {
  leaving: boolean;
  reduceMotion: boolean;
  onGone: () => void;
  children: ReactNode;
}) {
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!leaving) {
      progress.setValue(0);
      return;
    }
    if (reduceMotion) return onGone();
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: CHECK_LEAVE_MS,
      useNativeDriver: Platform.OS !== "web",
    });
    animation.start(({ finished }) => {
      if (finished) onGone();
    });
    return () => animation.stop();
  }, [leaving, reduceMotion, onGone, progress]);
  return (
    <Animated.View
      testID={leaving ? "checklist-leaving" : undefined}
      style={{
        opacity: progress.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }),
        transform: [
          { translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [0, 24] }) },
        ],
      }}
    >
      {children}
    </Animated.View>
  );
}

/** A completed item; it opens the Tasks record it belongs to. */
function DoneRow({ item, onOpen }: { item: TaskWorkspaceItem; onOpen: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Open ${item.kind}: ${item.record.title}`}
      onPress={onOpen}
      style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 36 }}
    >
      <Icon name="save" size={14} color={t.secondary} />
      <Text
        numberOfLines={1}
        style={{ flex: 1, color: t.secondary, fontSize: 14, textDecorationLine: "line-through" }}
      >
        {item.record.title}
      </Text>
    </Pressable>
  );
}

/**
 * Today's checklist: the open Tasks and Reminders due today. Checking one confirms with a haptic,
 * a small sound and a short animation, and the item leaves the list. What was checked off stays
 * one tap away in a collapsed "done today" list. Every row is the Tasks record itself.
 */
export function DailyChecklist({
  open,
  done,
  status,
  renderRow,
  complete,
  onOpenDone,
  footer,
}: {
  open: readonly TaskWorkspaceItem[];
  done: readonly TaskWorkspaceItem[];
  status: "loading" | "error" | "ready";
  /** Draws an open row; its checkbox calls `check`. */
  renderRow: (item: TaskWorkspaceItem, check: () => void) => ReactNode;
  complete: (item: TaskWorkspaceItem) => Promise<unknown> | unknown;
  onOpenDone: (item: TaskWorkspaceItem) => void;
  footer?: ReactNode;
}) {
  const t = useTheme();
  const reduceMotion = useReduceMotion();
  const [leaving, setLeaving] = useState<ReadonlySet<string>>(new Set());
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const [showDone, setShowDone] = useState(false);
  const without = (set: ReadonlySet<string>, id: string) =>
    new Set([...set].filter((entry) => entry !== id));
  const goneCallbacks = useRef(new Map<string, () => void>());
  const onGone = (id: string) => {
    let callback = goneCallbacks.current.get(id);
    if (!callback) {
      callback = () => setGone((current) => new Set(current).add(id));
      goneCallbacks.current.set(id, callback);
    }
    return callback;
  };

  function check(item: TaskWorkspaceItem) {
    const id = key(item);
    if (leaving.has(id)) return;
    checkFeedback();
    setLeaving((current) => new Set(current).add(id));
    // Once the write settles, the list itself says whether the item left. A failed check
    // (reported by its Sonner toast) puts the row back.
    void Promise.resolve(complete(item))
      .catch(() => {})
      .finally(() => {
        setLeaving((current) => without(current, id));
        setGone((current) => without(current, id));
      });
  }

  const visible = open.filter((item) => !gone.has(key(item)));
  const row = (item: TaskWorkspaceItem) => (
    <LeavingRow
      key={key(item)}
      leaving={leaving.has(key(item))}
      reduceMotion={reduceMotion}
      onGone={onGone(key(item))}
    >
      {renderRow(item, () => check(item))}
    </LeavingRow>
  );
  const doneList = done.length ? (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Done today, ${done.length}`}
        aria-expanded={showDone}
        accessibilityState={{ expanded: showDone }}
        onPress={() => setShowDone(!showDone)}
        style={{ minHeight: 44, flexDirection: "row", alignItems: "center", gap: 8 }}
      >
        <Text style={{ flex: 1, color: t.secondary, fontSize: 13, fontWeight: "500" }}>
          Done today · {done.length}
        </Text>
        <View style={{ transform: [{ rotate: showDone ? "-90deg" : "90deg" }] }}>
          <Icon name="chevron" size={14} color={t.secondary} />
        </View>
      </Pressable>
      <Collapsible expanded={showDone}>
        <View>
          {done.map((item) => (
            <DoneRow key={key(item)} item={item} onOpen={() => onOpenDone(item)} />
          ))}
        </View>
      </Collapsible>
    </View>
  ) : null;
  return (
    <BriefCard
      title="Tasks & reminders"
      moreCount={Math.max(0, visible.length - 3)}
      details={visible.length > 3 ? <View>{visible.slice(3).map(row)}</View> : undefined}
      footer={
        footer || doneList ? (
          <View>
            {footer}
            {doneList}
          </View>
        ) : undefined
      }
    >
      {visible.length ? (
        visible.slice(0, 3).map(row)
      ) : (
        <BriefText
          text={
            status === "error"
              ? "Tasks unavailable."
              : status === "loading"
                ? "Loading tasks…"
                : "Nothing left for today."
          }
        />
      )}
    </BriefCard>
  );
}
