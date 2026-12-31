import type { PropsWithChildren, ReactNode } from "react";
import { Text, View, type ViewStyle } from "react-native";
import { Icon, type IconName } from "../../components/icons";
import { useSettingsAccentColor } from "../../components/settings-accent";
import { mixed, useTheme, withAlpha } from "../../theme";

/**
 * Small drawings of what the choices under them do, redrawn with every change. They show shapes, not
 * anyone's records, and the controls say the same thing in words, so assistive technology skips them.
 */
function usePaint() {
  const t = useTheme();
  const accent = useSettingsAccentColor(t.ink);
  return {
    accent,
    /** On the accent, which is pale in the dark theme. */
    onAccent: t.dark ? "#1c1c1f" : "#ffffff",
    stage: mixed(t.surface, accent, t.dark ? 0.22 : 0.14),
    paper: t.dark ? mixed(t.canvas, "#ffffff", 0.06) : "#ffffff",
    ink: withAlpha(t.ink, t.dark ? 0.82 : 0.78),
    faint: withAlpha(t.ink, t.dark ? 0.26 : 0.18),
    soft: withAlpha(accent, t.dark ? 0.42 : 0.26),
    word: t.ink,
    quiet: t.secondary,
  };
}

export function PreviewStage({ children, height = 152 }: PropsWithChildren<{ height?: number }>) {
  const { stage } = usePaint();
  return (
    <View
      testID="settings-preview"
      aria-hidden
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        minHeight: height,
        padding: 16,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: stage,
        overflow: "hidden",
        pointerEvents: "none",
      }}
    >
      <View style={{ width: "100%", maxWidth: 420 }}>{children}</View>
    </View>
  );
}

function Bar({
  width,
  color,
  height = 6,
  style,
}: {
  width: ViewStyle["width"];
  color: string;
  height?: number;
  style?: ViewStyle;
}) {
  return (
    <View style={[{ width, height, borderRadius: height / 2, backgroundColor: color }, style]} />
  );
}
function Word({
  text,
  color,
  strong = false,
}: {
  text: string | undefined;
  color: string;
  strong?: boolean;
}) {
  return (
    <Text
      numberOfLines={1}
      maxFontSizeMultiplier={1.2}
      style={{ color, fontSize: 12, fontWeight: strong ? "600" : "500" }}
    >
      {text}
    </Text>
  );
}

const swipeLooks: Record<string, { icon: IconName; word: string } | undefined> = {
  archive: { icon: "archive", word: "Archive" },
  unread: { icon: "mail", word: "Read" },
  snooze: { icon: "clock", word: "Snooze" },
  star: { icon: "star", word: "Star" },
};
/** An email held between its two swipes. Swiping left uncovers the right side. */
export function SwipePreview({ left, right }: { left: string; right: string }) {
  const p = usePaint();
  const side = (action: string) => {
    const look = swipeLooks[action];
    return (
      <View style={{ width: 72, alignItems: "center", justifyContent: "center", gap: 4 }}>
        {look && (
          <>
            <Icon name={look.icon} color={p.onAccent} size={20} />
            <Word color={p.onAccent} strong text={look.word} />
          </>
        )}
      </View>
    );
  };
  return (
    <PreviewStage height={116}>
      <View
        style={{
          flexDirection: "row",
          height: 76,
          borderRadius: 20,
          borderCurve: "continuous",
          backgroundColor: p.accent,
        }}
      >
        {side(right)}
        <View
          style={{
            flex: 1,
            flexDirection: "row",
            alignItems: "center",
            gap: 10,
            paddingHorizontal: 12,
            borderRadius: 16,
            borderCurve: "continuous",
            marginVertical: 4,
            // With nothing on a side, the email reaches that edge: it can't be pulled that way.
            marginLeft: swipeLooks[right] ? 0 : -68,
            marginRight: swipeLooks[left] ? 0 : -68,
            backgroundColor: p.paper,
          }}
        >
          <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: p.soft }} />
          <View style={{ flex: 1, gap: 7 }}>
            <Bar width="60%" color={p.ink} />
            <Bar width="90%" color={p.faint} />
          </View>
        </View>
        {side(left)}
      </View>
    </PreviewStage>
  );
}

const rowLooks = {
  compact: { count: 5, lines: 1, avatar: 14, pad: 6 },
  comfortable: { count: 3, lines: 2, avatar: 24, pad: 9 },
  expanded: { count: 2, lines: 3, avatar: 28, pad: 13 },
} as const;
const rowLook = (density: string) =>
  rowLooks[density as keyof typeof rowLooks] ?? rowLooks.comfortable;
function MailRows({ density, picked = false }: { density: string; picked?: boolean }) {
  const p = usePaint();
  const look = rowLook(density);
  return Array.from({ length: look.count }, (_, row) => row).map((row) => (
    <View
      key={row}
      style={{
        flexDirection: "row",
        alignItems: look.lines === 1 ? "center" : "flex-start",
        gap: 8,
        paddingHorizontal: 10,
        paddingVertical: look.pad,
        borderRadius: 10,
        backgroundColor: picked && row === 0 ? p.soft : undefined,
      }}
    >
      <View
        style={{
          width: look.avatar,
          height: look.avatar,
          borderRadius: look.avatar / 2,
          backgroundColor: row === 0 ? p.accent : p.soft,
        }}
      />
      <View style={{ flex: 1, gap: 6, paddingTop: look.lines === 1 ? 0 : 2 }}>
        <Bar width={row % 2 ? "46%" : "62%"} color={p.ink} />
        {look.lines > 1 && <Bar width="92%" color={p.faint} />}
        {look.lines > 2 && <Bar width="74%" color={p.faint} />}
      </View>
    </View>
  ));
}
/** How many emails fit, and how much of each one shows. */
export function MailRowsPreview({ density }: { density: string }) {
  const p = usePaint();
  return (
    <PreviewStage height={168}>
      <View
        style={{
          height: 136,
          padding: 6,
          borderRadius: 16,
          borderCurve: "continuous",
          justifyContent: "center",
          backgroundColor: p.paper,
        }}
      >
        <MailRows density={density} />
      </View>
    </PreviewStage>
  );
}

/** A Mac window, so a choice that only changes the Mac and the web looks like one. */
function DeskWindow({ children, height = 140 }: PropsWithChildren<{ height?: number }>) {
  const p = usePaint();
  return (
    <View
      style={{
        height,
        borderRadius: 12,
        borderCurve: "continuous",
        overflow: "hidden",
        backgroundColor: p.paper,
      }}
    >
      <View style={{ flexDirection: "row", gap: 4, padding: 8 }}>
        {[0, 1, 2].map((dot) => (
          <View
            key={dot}
            style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: p.faint }}
          />
        ))}
      </View>
      <View style={{ flex: 1, flexDirection: "row" }}>{children}</View>
    </View>
  );
}
export function MailWindowPreview({
  layout,
  density,
  listWidth,
}: {
  layout: string;
  density: string;
  listWidth: number;
}) {
  const p = usePaint();
  const split = layout === "split";
  return (
    <PreviewStage height={172}>
      <DeskWindow>
        <View
          style={{
            width: split ? `${Math.min(60, Math.max(20, listWidth))}%` : "100%",
            paddingHorizontal: 4,
            overflow: "hidden",
          }}
        >
          <MailRows density={density} picked={split} />
        </View>
        {split && (
          <View
            style={{
              flex: 1,
              gap: 9,
              padding: 12,
              borderLeftWidth: 1,
              borderColor: p.faint,
            }}
          >
            <Bar width="70%" height={9} color={p.ink} />
            <Bar width="34%" color={p.accent} />
            <Bar width="96%" color={p.faint} />
            <Bar width="88%" color={p.faint} />
            <Bar width="52%" color={p.faint} />
          </View>
        )}
      </DeskWindow>
    </PreviewStage>
  );
}

const weekLetters = ["S", "M", "T", "W", "T", "F", "S"];
/** The week in the order it is drawn: 0 is Sunday. */
export function previewDays(startsOn: string, weekends = true) {
  const first = startsOn === "monday" ? 1 : 0;
  return Array.from({ length: 7 }, (_, at) => (at + first) % 7).filter(
    (day) => weekends || (day !== 0 && day !== 6),
  );
}
const blocks: Record<number, readonly [top: number, height: number][]> = {
  1: [[12, 22]],
  2: [
    [4, 16],
    [44, 20],
  ],
  3: [[26, 28]],
  4: [[10, 18]],
  5: [[38, 18]],
  6: [[20, 30]],
};
function WeekColumns({ days, tasks = false }: { days: readonly number[]; tasks?: boolean }) {
  const p = usePaint();
  return days.map((day) => (
    <View key={day} style={{ flex: 1, alignItems: "center", gap: 5 }}>
      <Word color={p.quiet} strong text={weekLetters[day]} />
      <View
        style={{
          flex: 1,
          alignSelf: "stretch",
          borderRadius: 7,
          backgroundColor: day === 0 || day === 6 ? undefined : p.stage,
        }}
      >
        {(blocks[day] ?? []).map(([top, height]) => (
          <View
            key={top}
            style={{
              position: "absolute",
              top,
              height,
              left: 2,
              right: 2,
              borderRadius: 4,
              backgroundColor: p.accent,
            }}
          />
        ))}
        {tasks && (day === 1 || day === 4) && (
          <View
            style={{
              position: "absolute",
              bottom: 6,
              alignSelf: "center",
              width: 12,
              height: 12,
              borderRadius: 6,
              borderWidth: 2,
              borderColor: p.ink,
            }}
          />
        )}
      </View>
    </View>
  ));
}
/** The week as it reads anywhere: which day comes first, and whether tasks sit beside events. */
export function WeekPreview({ startsOn, tasks }: { startsOn: string; tasks: boolean }) {
  const p = usePaint();
  return (
    <PreviewStage>
      <View
        style={{
          height: 124,
          flexDirection: "row",
          gap: 5,
          padding: 10,
          borderRadius: 16,
          borderCurve: "continuous",
          backgroundColor: p.paper,
        }}
      >
        <WeekColumns days={previewDays(startsOn)} tasks={tasks} />
      </View>
    </PreviewStage>
  );
}
/** Calendar in a Mac window: a day, a week or a month, with or without weekends. */
export function CalendarWindowPreview({
  view,
  weekends,
  startsOn,
  now,
}: {
  view: string;
  weekends: boolean;
  startsOn: string;
  now: boolean;
}) {
  const p = usePaint();
  const days = previewDays(startsOn, view === "day" || weekends);
  return (
    <PreviewStage height={180}>
      <DeskWindow height={148}>
        {view === "month" ? (
          <View style={{ flex: 1, gap: 4, paddingHorizontal: 10, paddingBottom: 10 }}>
            {[0, 1, 2, 3].map((week) => (
              <View key={week} style={{ flex: 1, flexDirection: "row", gap: 4 }}>
                {days.map((day) => (
                  <View
                    key={day}
                    style={{
                      flex: 1,
                      justifyContent: "flex-end",
                      padding: 3,
                      borderRadius: 5,
                      backgroundColor: p.stage,
                    }}
                  >
                    {(week + day) % 3 === 0 && <Bar width="100%" color={p.accent} />}
                  </View>
                ))}
              </View>
            ))}
          </View>
        ) : (
          <View
            style={{
              flex: 1,
              flexDirection: "row",
              gap: 5,
              paddingHorizontal: 10,
              paddingBottom: 10,
            }}
          >
            <WeekColumns days={view === "day" ? [2] : days} />
            {now && (
              <View
                style={{
                  position: "absolute",
                  left: 6,
                  right: 6,
                  top: 58,
                  height: 2,
                  borderRadius: 1,
                  backgroundColor: p.ink,
                }}
              />
            )}
          </View>
        )}
      </DeskWindow>
    </PreviewStage>
  );
}

/** A meeting with the time kept free on both sides of it. */
export function EventGapPreview({ before, after }: { before: number; after: number }) {
  const p = usePaint();
  const gap = (minutes: number, side: string) => {
    const known = Number.isFinite(minutes) && minutes > 0;
    return known ? (
      <View
        key={side}
        style={{
          // An hour or more is as wide as the drawing goes; the words carry the exact time.
          width: 36 + Math.min(60, minutes) * 0.7,
          height: 44,
          alignItems: "center",
          justifyContent: "center",
          borderRadius: 10,
          borderWidth: 1.5,
          borderStyle: "dashed",
          borderColor: p.accent,
        }}
      >
        <Word color={p.word} text={`${minutes}m`} />
      </View>
    ) : null;
  };
  return (
    <PreviewStage height={104}>
      <View
        style={{ flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 4 }}
      >
        {gap(before, "before")}
        <View
          style={{
            width: 110,
            height: 56,
            alignItems: "center",
            justifyContent: "center",
            borderRadius: 12,
            backgroundColor: p.accent,
          }}
        >
          <Word color={p.onAccent} strong text="Event" />
        </View>
        {gap(after, "after")}
      </View>
    </PreviewStage>
  );
}

/** What adds up to "spent": each part that counts is in the bar, and each that doesn't is not. */
export function SpendingCountsPreview({
  whole,
  pending,
  uncategorized,
  refunds,
}: {
  whole: boolean;
  pending: boolean;
  uncategorized: boolean;
  refunds: boolean;
}) {
  const p = usePaint();
  const parts = [
    { id: "mine", word: "Your share", size: 9, color: p.accent, on: true },
    { id: "shared", word: "Others’ share", size: 3.4, color: withAlpha(p.accent, 0.6), on: whole },
    { id: "pending", word: "Pending", size: 2.4, color: "#d79a1e", on: pending },
    { id: "loose", word: "No category", size: 2, color: "#7d8ae0", on: uncategorized },
  ].filter(({ on }) => on);
  const total = 16.8;
  const counted = parts.reduce((sum, { size }) => sum + size, 0) - (refunds ? 1 : 0);
  return (
    <PreviewStage height={116}>
      <View style={{ gap: 12 }}>
        <View
          style={{ height: 34, borderRadius: 10, overflow: "hidden", backgroundColor: p.paper }}
        >
          <View
            style={{
              flexDirection: "row",
              gap: 2,
              height: 34,
              width: `${(counted / total) * 100}%`,
            }}
          >
            {parts.map(({ id, size, color }) => (
              <View key={id} style={{ flex: size, backgroundColor: color }} />
            ))}
          </View>
        </View>
        <Legend parts={parts} />
      </View>
    </PreviewStage>
  );
}
function Legend({ parts }: { parts: readonly { id: string; word: string; color: string }[] }) {
  const p = usePaint();
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 14, rowGap: 6 }}>
      {parts.map(({ id, word, color }) => (
        <View key={id} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <View style={{ width: 9, height: 9, borderRadius: 3, backgroundColor: color }} />
          <Word color={p.word} text={word} />
        </View>
      ))}
    </View>
  );
}

const trend = [30, 44, 38, 58, 50, 72];
const rhythm = [0, 2, 1, 3, 0, 1, 2, 1, 0, 3, 2, 1, 0, 1, 2, 0, 1, 3, 1, 0, 2];
/** The Spending page itself, in the shape it opens in. */
export function SpendingPagePreview({ view }: { view: string }) {
  const p = usePaint();
  let drawing: ReactNode;
  if (view === "trends")
    drawing = (
      <View style={{ flex: 1, flexDirection: "row", alignItems: "flex-end", gap: 10 }}>
        {trend.map((height, at) => (
          <View
            key={height}
            style={{
              flex: 1,
              height,
              borderRadius: 6,
              backgroundColor: at === trend.length - 1 ? p.accent : p.soft,
            }}
          />
        ))}
      </View>
    );
  else if (view === "rhythm")
    drawing = (
      <View style={{ flex: 1, gap: 5 }}>
        {[0, 1, 2].map((week) => (
          <View key={week} style={{ flex: 1, flexDirection: "row", gap: 5 }}>
            {[0, 1, 2, 3, 4, 5, 6].map((day) => (
              <View
                key={day}
                style={{
                  flex: 1,
                  borderRadius: 6,
                  backgroundColor: withAlpha(p.accent, 0.14 + (rhythm[week * 7 + day] ?? 0) * 0.28),
                }}
              />
            ))}
          </View>
        ))}
      </View>
    );
  else
    drawing = (
      <View style={{ flex: 1, justifyContent: "space-evenly" }}>
        {[86, 58, 40].map((width) => (
          <View key={width} style={{ gap: 6 }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
              <Bar width="34%" color={p.ink} />
              <Bar width="12%" color={p.ink} />
            </View>
            <View style={{ borderRadius: 3, backgroundColor: p.stage }}>
              <Bar width={`${width}%`} color={p.accent} />
            </View>
          </View>
        ))}
      </View>
    );
  return (
    <PreviewStage>
      <View
        style={{
          height: 120,
          padding: 14,
          borderRadius: 16,
          borderCurve: "continuous",
          backgroundColor: p.paper,
        }}
      >
        {drawing}
      </View>
    </PreviewStage>
  );
}

/** Where money left at the end of a month goes: it stays in its jar, or moves to the last one. */
export function MonthEndPreview({
  flexible,
  setAsides,
  goals,
  destination,
}: {
  flexible: string;
  setAsides: string;
  goals: string;
  destination: string;
}) {
  const p = usePaint();
  const jars = [
    { id: "flexible", word: "Flexible", level: 40, stays: flexible === "carry_over" },
    { id: "set-asides", word: "Set-asides", level: 62, stays: setAsides === "carry_over" },
    { id: "goals", word: "Goals", level: 52, stays: goals === "carry_over" },
  ];
  const moved = jars.filter(({ stays }) => !stays).length;
  const jar = (id: string, word: string, says: string, level: number, color: string) => (
    <View key={id} style={{ flex: 1, alignItems: "center", gap: 5 }}>
      <Word color={p.word} strong text={word} />
      <View
        style={{
          width: "100%",
          maxWidth: 64,
          height: 70,
          justifyContent: "flex-end",
          borderTopLeftRadius: 8,
          borderTopRightRadius: 8,
          borderBottomLeftRadius: 18,
          borderBottomRightRadius: 18,
          overflow: "hidden",
          backgroundColor: p.paper,
        }}
      >
        <View style={{ height: `${level}%`, backgroundColor: color }} />
      </View>
      <Word color={p.word} text={says} />
    </View>
  );
  return (
    <PreviewStage height={148}>
      <View style={{ flexDirection: "row", gap: 8 }}>
        {jars.map(({ id, word, level, stays }) =>
          jar(id, word, stays ? "Kept" : "Moves →", level, stays ? p.accent : p.soft),
        )}
        {jar(
          "leftover",
          destination,
          moved ? "Fills up" : "Gets the rest",
          24 + moved * 22,
          "#d79a1e",
        )}
      </View>
    </PreviewStage>
  );
}

/** One task with exactly the details that are turned on. */
export function TaskRowPreview({
  estimate,
  tags,
  notes,
}: {
  estimate: boolean;
  tags: boolean;
  notes: boolean;
}) {
  const p = usePaint();
  return (
    <PreviewStage height={132}>
      <View
        style={{
          flexDirection: "row",
          gap: 12,
          padding: 14,
          borderRadius: 16,
          borderCurve: "continuous",
          backgroundColor: p.paper,
        }}
      >
        <View
          style={{ width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: p.accent }}
        />
        <View style={{ flex: 1, gap: 9, paddingTop: 7 }}>
          <Bar width="64%" height={8} color={p.ink} />
          {notes && <Bar width="88%" color={p.faint} />}
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 20 }}>
            <Word color={p.quiet} text="List" />
            {estimate && (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                <Icon name="clock" size={13} color={p.quiet} />
                <Word color={p.quiet} text="10 min" />
              </View>
            )}
            {tags && (
              <View
                style={{
                  paddingHorizontal: 8,
                  paddingVertical: 2,
                  borderRadius: 7,
                  backgroundColor: p.soft,
                }}
              >
                <Word color={p.word} text="tag" />
              </View>
            )}
          </View>
        </View>
      </View>
    </PreviewStage>
  );
}

/** A locked phone with what widgets may show on it. Hidden words stand as counts. */
export function LockScreenPreview({
  titles,
  amounts,
  steps,
  full,
}: {
  titles: boolean;
  amounts: boolean;
  steps: boolean;
  full: boolean;
}) {
  const p = usePaint();
  const widget = (icon: IconName, says: string) => (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        paddingHorizontal: 12,
        paddingVertical: 9,
        borderRadius: 14,
        borderCurve: "continuous",
        backgroundColor: p.paper,
      }}
    >
      <Icon name={icon} color={p.accent} size={16} />
      <View style={{ flex: 1 }}>
        <Word color={p.word} text={says} />
      </View>
    </View>
  );
  return (
    <PreviewStage>
      <View style={{ width: "100%", maxWidth: 280, alignSelf: "center", gap: 6 }}>
        <Text
          maxFontSizeMultiplier={1.2}
          style={{ color: p.word, fontSize: 38, fontWeight: "600", textAlign: "center" }}
        >
          9:41
        </Text>
        {full && widget("tasks", titles ? "Call the dentist" : "2 need you")}
        {widget("finances", amounts ? "You’re okay · $240 left" : "You’re okay")}
        {full && widget("today", steps ? "Next: Make the bed" : "3 steps left")}
      </View>
    </PreviewStage>
  );
}

/** A text the way nohmi writes it, with or without what it is about. */
export function TextPreview({ detail }: { detail: string }) {
  const p = usePaint();
  return (
    <PreviewStage height={104}>
      <View
        style={{
          alignSelf: "flex-start",
          maxWidth: "88%",
          paddingHorizontal: 14,
          paddingVertical: 10,
          borderRadius: 18,
          borderCurve: "continuous",
          borderBottomLeftRadius: 5,
          backgroundColor: p.paper,
        }}
      >
        <Text maxFontSizeMultiplier={1.2} style={{ color: p.word, fontSize: 14, lineHeight: 19 }}>
          {detail === "context"
            ? "nohmi: Review needed: Dinner at Rosa’s (yesterday)."
            : "nohmi: Review needed: Finance item."}
        </Text>
      </View>
    </PreviewStage>
  );
}
