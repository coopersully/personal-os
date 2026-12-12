import type { TodayGlanceChecklistItem } from "@personal-os/domain";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Platform, Pressable, Text, View } from "react-native";

import { Icon } from "../../components/icons";
import { useTheme } from "../../theme";

import { checkFeedback } from "./completion-feedback";

/** How long a checked item takes to leave the open list. */
export const CHECK_LEAVE_MS = 240;

function useReduceMotion() {
  const reduce = useRef(true);
  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled?.()
      .then((value) => {
        if (active) reduce.current = value;
      })
      .catch(() => {});
    const listener = AccessibilityInfo.addEventListener?.("reduceMotionChanged", (value) => {
      reduce.current = value;
    });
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

/** Both sections use the same write feedback. Only the server can confirm removal. */
export function CompletionRow({
  complete,
  children,
}: {
  complete: () => Promise<unknown> | unknown;
  children: (check: () => void) => ReactNode;
}) {
  const reduceMotion = useReduceMotion();
  const [leaving, setLeaving] = useState(false);
  const [instant, setInstant] = useState(false);
  const [gone, setGone] = useState(false);
  const onGone = useCallback(() => setGone(true), []);
  const running = useRef(false);
  async function check() {
    if (running.current) return;
    running.current = true;
    setInstant(reduceMotion.current);
    setLeaving(true);
    try {
      try {
        checkFeedback();
      } catch {
        /* A missing native capability must never block a check. */
      }
      await complete();
    } finally {
      running.current = false;
      setLeaving(false);
      setGone(false);
    }
  }
  if (gone) return null;
  return (
    <LeavingRow leaving={leaving} reduceMotion={instant} onGone={onGone}>
      {children(() => void check())}
    </LeavingRow>
  );
}

export function DailyChecklist({
  open,
  done,
  cleared,
  renderRow,
  complete,
}: {
  open: readonly TodayGlanceChecklistItem[];
  done: readonly TodayGlanceChecklistItem[];
  cleared: boolean;
  renderRow: (item: TodayGlanceChecklistItem, check: () => void) => ReactNode;
  complete: (item: TodayGlanceChecklistItem) => Promise<unknown> | unknown;
}) {
  const t = useTheme();
  const [showDone, setShowDone] = useState(false);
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
      {showDone &&
        done.map((item) => <View key={item.id}>{renderRow(item, () => void complete(item))}</View>)}
    </View>
  ) : null;
  return (
    <>
      {open.length
        ? open.map((item) => (
            <CompletionRow key={item.id} complete={() => complete(item)}>
              {(check) => renderRow(item, check)}
            </CompletionRow>
          ))
        : cleared && <Text style={{ color: t.secondary }}>Nothing left for today.</Text>}
      {doneList}
    </>
  );
}
