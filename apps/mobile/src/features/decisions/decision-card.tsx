import type { WorkspaceDecisionRef } from "@personal-os/domain";
import { type ComponentRef, type ReactNode, type Ref, useRef, useState } from "react";
import { type AccessibilityActionEvent, Animated, Pressable, Text, View } from "react-native";
import { Icon, type IconName } from "../../components/icons";
import type { RowAction } from "../../components/row-action-button";
import { RowActions } from "../../components/row-actions";
import { mixed, spacing, tabular, useTheme, withAlpha } from "../../theme";
import type { CardSwipe } from "./card-swipe";
import { usePointerSwipe } from "./pointer-swipe";

export type DecisionWorkspace = WorkspaceDecisionRef["workspace"] | "notes";
export type DecisionSide = "yes" | "no";
/** Who asks, for a question that no workspace owns. Its card is drawn in ink. */
export type DecisionAsker = { label: string; icon: IconName };

/** What a decision card shows, in the order it shows it. */
export type DecisionFace = {
  workspace: DecisionWorkspace;
  from?: DecisionAsker | undefined;
  /** Follows the workspace's name, for example "with Calendar". */
  helper?: string | undefined;
  /** Takes the workspace's place on a page that is already about it, such as the shop asked about. */
  about?: string | undefined;
  /** A small drawing of the thing being decided, from decision-pictures.tsx. */
  picture?: ReactNode;
  question: string;
  /** One line of what the question is about. A picture shows it, so then it is only spoken. */
  detail?: string | null | undefined;
  /** The owner's short reason for asking. */
  reason?: string | null | undefined;
  /** What an answer changes that its button is too short to say: "It moves to Cancelled." */
  effect?: string | null | undefined;
  /** What more there is, in a few words: "See the charges". Tapping the picture does this too. */
  more?: string | undefined;
  /** Opens the full thing elsewhere. Without it, `more` opens `body` under the card. */
  onMore?: (() => void) | undefined;
  /** Material that lets the person check or correct the proposal. The card itself stays short. */
  body?: ReactNode;
  /** The answer needs `body` first, such as a choice to make, so it shows from the start. */
  needsBody?: boolean | undefined;
  /** Opens a conversation about this question, from "…". */
  onAsk?: (() => void) | undefined;
  /** What else can be done, behind "…", such as "Remind me tomorrow". */
  actions?: readonly RowAction[] | undefined;
  /** What each answer does, named by its result: "Delete task", "Move to Friday". Never "Yes". */
  yesLabel: string;
  /** Null when only one answer can be given here. */
  noLabel: string | null;
  /** The main answer takes something away, so its button is red. */
  destructive?: boolean | undefined;
  /** False while Yes cannot be honored yet; No stays available. */
  canYes?: boolean | undefined;
};
/** Whose question waits behind the one in front. */
export type WaitingCard = Pick<DecisionFace, "workspace" | "from"> & {
  key: string;
  /** What it asks, when that is known, so it is already there as the card in front leaves. */
  face?: DecisionFace | undefined;
};

const workspaceName: Record<DecisionWorkspace, string> = {
  tasks: "Tasks",
  calendar: "Calendar",
  mail: "Mail",
  finances: "Finances",
  notes: "Notes",
};

/** Every card is this tall at the usual text size, so the buttons never move between answers. */
export const cardHeight = 300;
/** How much taller a card may leave the ones after it, so a long letter doesn't empty them out. */
const tallest = cardHeight + 60;
/** How tall the last card was, for what takes its place. */
let lastHeight = cardHeight;
export const lastCardHeight = () => lastHeight;
export const cardRadius = 28;
/** How many waiting cards peek out behind the top one, and how far each does. */
const peek = 2;
const step = 9;

function useCardColors({ workspace, from }: Pick<DecisionFace, "workspace" | "from">) {
  const t = useTheme();
  const fill = from ? t.ink : t[workspace];
  return {
    fill,
    onFill: from ? t.canvas : t.white,
    // Opaque, so the waiting cards never show through it.
    wash: t.dark ? mixed(t.surface, fill, from ? 0.06 : 0.26) : mixed(t.canvas, fill, 0.07),
  };
}
const edgeColor = (t: ReturnType<typeof useTheme>, card: WaitingCard, depth: number) =>
  mixed(t.canvas, card.from ? t.ink : t[card.workspace], 0.34 + depth * 0.14);

/**
 * The one way nohmi asks a yes or no question: whose it is, a small picture of the thing, the
 * question, the reason and two answers, always in that order and at the same height. The next
 * question lies whole under this one, so it shows as soon as this one moves. It never scrolls inside
 * itself; what doesn't fit opens from the picture. It only draws; the stack or the page that owns the
 * question carries out the answer.
 */
export function DecisionCard({
  face,
  place,
  waiting = [],
  swipe,
  forward,
  disabled = false,
  onAnswer,
  onTouch,
  heading,
  pressed = false,
  room,
}: {
  face: DecisionFace;
  /** Where this card is, such as "4 left". */
  place?: string | null | undefined;
  waiting?: readonly WaitingCard[];
  /** How the card follows a finger, from `useCardSwipe`. Every card that asks has it. */
  swipe?: CardSwipe;
  forward?: Animated.Value;
  disabled?: boolean;
  onAnswer: (side: DecisionSide) => void;
  /** A finger came down on an answer. */
  onTouch?: (() => void) | undefined;
  /** The question, so VoiceOver can be moved to it. */
  heading?: Ref<ComponentRef<typeof Text>>;
  /** It leaves because its button was pressed, which already said the answer. */
  pressed?: boolean;
  /** The tallest this stack has been, so its buttons and the page below hold still. */
  room?: { height: number; measured: (height: number) => void };
}) {
  const t = useTheme();
  const { fill, onFill } = useCardColors(face);
  const [open, setOpen] = useState(false);
  const edges = waiting.slice(0, peek);
  const next = waiting[0]?.face;
  // A body that is always in sight leaves nothing more to see.
  const folds = !!face.body && !!face.picture && !face.needsBody;
  const opened = open && !face.onMore && folds;
  const drag = swipe?.drag;
  const exit = swipe?.exit ?? 0;
  const front = useRef<ComponentRef<typeof Animated.View>>(null);
  usePointerSwipe(front, swipe?.gesture);
  // The words come in with the card and go out with it, so they never lie over the next question.
  const reveal = (side: DecisionSide) =>
    drag?.interpolate({
      inputRange: side === "yes" ? [24, 72, exit * 0.7, exit] : [-exit, -exit * 0.7, -72, -24],
      outputRange: side === "yes" ? [0, 1, 1, 0] : [0, 1, 1, 0],
      extrapolate: "clamp",
    });
  const under = edges[0];
  return (
    <View style={{ gap: spacing.md }}>
      <View
        style={{ paddingBottom: edges.length * step }}
        onLayout={(event) => swipe?.onWidth(event.nativeEvent.layout.width)}
      >
        {edges
          .map((card, depth) => ({ card, depth }))
          // The farthest card renders first so the nearer one sits on top of it.
          .reverse()
          .map(({ card, depth }) => (
            <View
              // Waiting cards are only a sense of depth; their count is read out in the header.
              key={card.key}
              pointerEvents="none"
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              style={{
                position: "absolute",
                left: 12 * (depth + 1),
                right: 12 * (depth + 1),
                height: 70,
                bottom: (edges.length - depth - 1) * step,
                borderRadius: cardRadius,
                backgroundColor: edgeColor(t, card, depth),
                boxShadow: `0 0 0 2px ${t.canvas}`,
              }}
            />
          ))}
        {/* The next card and this one lie in one row, each as wide as it, so the taller of the two
            sets the height and the buttons of the next are already in their place. */}
        <View
          style={{ flexDirection: "row", alignItems: "stretch", minHeight: room?.height }}
          onLayout={({ nativeEvent: { layout } }) => {
            lastHeight = Math.max(cardHeight, Math.ceil(layout.height));
            room?.measured(Math.min(tallest, lastHeight));
          }}
        >
          {drag && !next && (
            // Another owner draws the next card, so only its color shows until this one has left.
            // Under the last one lies the sheet that says so.
            <Animated.View
              pointerEvents="none"
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                right: 0,
                bottom: 0,
                borderRadius: cardRadius,
                backgroundColor: under
                  ? mixed(t.canvas, under.from ? t.ink : t[under.workspace], 0.22)
                  : t.surface,
                opacity: drag.interpolate({
                  inputRange: [-12, 0, 12],
                  outputRange: [1, 0, 1],
                  extrapolate: "clamp",
                }),
              }}
            />
          )}
          {next && drag && (
            <Animated.View
              testID="next-decision"
              pointerEvents="none"
              aria-hidden
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              style={{
                width: "100%",
                flexShrink: 0,
                transform: [
                  {
                    scale: drag.interpolate({
                      inputRange: [-160, 0, 160],
                      outputRange: [1, 0.95, 1],
                      extrapolate: "clamp",
                    }),
                  },
                ],
              }}
            >
              <CardFront face={next} />
            </Animated.View>
          )}
          <Animated.View
            ref={front}
            {...swipe?.panHandlers}
            style={{
              width: "100%",
              flexShrink: 0,
              ...(next && drag && { marginLeft: "-100%" as const }),
              // A mouse that drags the card must not select its words.
              ...(swipe && { userSelect: "none" as const }),
              // On a wide page the card is gone before it reaches the side.
              ...(drag && {
                opacity: drag.interpolate({
                  inputRange: [-exit, -exit * 0.6, exit * 0.6, exit],
                  outputRange: [0, 1, 1, 0],
                  extrapolate: "clamp",
                }),
              }),
              transform: [
                ...(drag ? [{ translateX: drag }] : []),
                ...(drag && swipe.tilts
                  ? [
                      {
                        rotate: drag.interpolate({
                          inputRange: [-exit, 0, exit],
                          outputRange: ["-5deg", "0deg", "5deg"],
                          extrapolate: "clamp",
                        }),
                      },
                    ]
                  : []),
                ...(forward
                  ? [
                      {
                        translateY: forward.interpolate({
                          inputRange: [0, 1],
                          outputRange: [8, 0],
                        }),
                      },
                      {
                        scale: forward.interpolate({ inputRange: [0, 1], outputRange: [0.95, 1] }),
                      },
                    ]
                  : []),
              ],
            }}
          >
            <CardFront
              face={face}
              place={place}
              live={{
                disabled,
                onAnswer,
                onTouch,
                swipes: !!swipe,
                heading,
                opened,
                toggle: () => setOpen(!open),
              }}
            />
          </Animated.View>
        </View>
        {drag && !pressed && (
          // What a swipe says: the answer it gives, in the button's own words.
          <View
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              right: 0,
              bottom: edges.length * step,
              justifyContent: "center",
            }}
          >
            {(["yes", "no"] as const).map((side) => (
              <Animated.View
                key={side}
                style={{
                  position: "absolute",
                  ...(side === "yes" ? { left: spacing.lg } : { right: spacing.lg }),
                  height: 36,
                  borderRadius: 18,
                  paddingHorizontal: spacing.lg,
                  justifyContent: "center",
                  backgroundColor: side === "yes" && face.destructive ? t.destructive : fill,
                  boxShadow: `0 0 0 2px ${t.canvas}`,
                  opacity: reveal(side),
                }}
              >
                <Animated.Text
                  maxFontSizeMultiplier={1.2}
                  style={{
                    color:
                      side === "yes" && face.destructive ? (t.dark ? t.canvas : t.white) : onFill,
                    fontSize: 16,
                    fontWeight: "700",
                  }}
                >
                  {side === "yes" ? face.yesLabel : face.noLabel}
                </Animated.Text>
              </Animated.View>
            ))}
          </View>
        )}
      </View>
      {!!face.body && (opened || !folds) && <View>{face.body}</View>}
    </View>
  );
}

/** What makes the front card answer. The one waiting under it is only a picture of itself. */
type LiveCard = {
  disabled: boolean;
  onAnswer: (side: DecisionSide) => void;
  onTouch: (() => void) | undefined;
  swipes: boolean;
  heading: Ref<ComponentRef<typeof Text>> | undefined;
  opened: boolean;
  toggle: () => void;
};

function CardFront({
  face,
  place,
  live,
}: {
  face: DecisionFace;
  place?: string | null | undefined;
  live?: LiveCard;
}) {
  const t = useTheme();
  const { fill, onFill, wash } = useCardColors(face);
  // The dark theme's red is light, so its words are dark.
  const onRed = t.dark ? t.canvas : t.white;
  const { yesLabel: yes, noLabel: no } = face;
  const canYes = face.canYes !== false;
  const folds = !!face.body && !!face.picture && !face.needsBody;
  const more = face.onMore || folds ? (face.more ?? "See more") : undefined;
  const openMore = live && more ? (face.onMore ?? live.toggle) : undefined;
  const moreLabel = live?.opened ? "Hide the details" : more;
  const actions: RowAction[] = [
    ...(openMore && moreLabel
      ? [{ id: "more", label: moreLabel, icon: "search" as const, onPress: openMore }]
      : []),
    ...(face.onAsk
      ? [{ id: "ask", label: "Ask about this", icon: "comment" as const, onPress: face.onAsk }]
      : []),
    ...(face.actions ?? []),
  ].map((action) => ({ ...action, menuOnly: true }));
  return (
    <View
      style={{
        flexGrow: 1,
        minHeight: cardHeight,
        paddingHorizontal: spacing.lg,
        paddingTop: 14,
        paddingBottom: spacing.lg,
        borderRadius: cardRadius,
        borderCurve: "continuous",
        backgroundColor: wash,
        boxShadow: `0 0 0 2px ${t.canvas}`,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 9, minHeight: 28 }}>
        <View
          style={{
            width: 26,
            height: 26,
            borderRadius: 9,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: fill,
          }}
        >
          <Icon
            name={face.from?.icon ?? (face.workspace === "notes" ? "note" : face.workspace)}
            color={onFill}
            size={15}
          />
        </View>
        <Text
          numberOfLines={2}
          maxFontSizeMultiplier={1.6}
          style={{ color: t.ink, fontSize: 14, fontWeight: "600", flex: 1 }}
        >
          {[face.about ?? face.from?.label ?? workspaceName[face.workspace], face.helper]
            .filter(Boolean)
            .join(" · ")}
        </Text>
        {live && !!place && (
          <Text
            maxFontSizeMultiplier={1.6}
            style={{ ...tabular, color: t.secondary, fontSize: 14 }}
          >
            {place}
          </Text>
        )}
        {live && actions.length > 0 && (
          // The dots keep their full touch size without making the header taller.
          <View style={{ marginVertical: -8, marginRight: -8 }}>
            <RowActions placement="header" label="More decision actions" actions={actions} />
          </View>
        )}
      </View>
      {!!face.picture &&
        (openMore ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={[face.detail, moreLabel].filter(Boolean).join(". ")}
            {...(face.onMore ? {} : { accessibilityState: { expanded: !!live?.opened } })}
            onPress={openMore}
            style={({ pressed }) => ({ marginTop: 10, opacity: pressed ? 0.7 : 1 })}
          >
            {face.picture}
          </Pressable>
        ) : (
          <View
            {...(live && face.detail ? { accessible: true, accessibilityLabel: face.detail } : {})}
            style={{ marginTop: 10 }}
          >
            {face.picture}
          </View>
        ))}
      <Text
        {...(live && {
          ref: live.heading,
          accessibilityRole: "header" as const,
          ...(live.swipes && {
            accessibilityHint: `Swipe right for ${yes}${no ? `, left for ${no}` : ""}. Actions are available.`,
          }),
          accessibilityActions: live.disabled
            ? []
            : [
                ...(canYes ? [{ name: "yes", label: yes }] : []),
                ...(no ? [{ name: "no", label: no }] : []),
              ],
          onAccessibilityAction: (event: AccessibilityActionEvent) => {
            const name = event.nativeEvent.actionName;
            if (name === "yes" || name === "no") live.onAnswer(name);
          },
        })}
        maxFontSizeMultiplier={1.8}
        style={{
          color: t.ink,
          fontSize: 22,
          fontWeight: "700",
          lineHeight: 26,
          letterSpacing: -0.45,
          marginTop: spacing.md,
          marginBottom: 3,
        }}
      >
        {face.question}
      </Text>
      {(
        [
          ["detail", face.picture ? null : face.detail],
          ["reason", face.reason],
          ["effect", face.effect],
        ] as const
      ).map(
        ([line, words]) =>
          !!words && (
            <Text key={line} style={{ color: t.secondary, fontSize: 15, lineHeight: 20 }}>
              {words}
            </Text>
          ),
      )}
      {/* The answers rest at the foot of the card, however short the words above are. */}
      <View style={{ flexGrow: 1, minHeight: 14 }} />
      <View style={{ flexDirection: "row", gap: 10 }}>
        {(["no", "yes"] as const).map((side) => {
          const label = side === "yes" ? yes : no;
          if (!label) return null;
          const off = !!live?.disabled || (side === "yes" && !canYes);
          const look = {
            flex: 1,
            minHeight: 48,
            paddingHorizontal: spacing.sm,
            alignItems: "center",
            justifyContent: "center",
            borderRadius: 24,
            backgroundColor:
              side === "no"
                ? t.dark
                  ? withAlpha(t.white, 0.12)
                  : t.canvas
                : face.destructive
                  ? t.destructive
                  : fill,
            opacity: side === "yes" && !canYes ? 0.5 : 1,
          } as const;
          const words = (
            <Text
              key={side}
              maxFontSizeMultiplier={1.6}
              style={{
                color: side === "no" ? t.ink : face.destructive ? onRed : onFill,
                fontSize: 16,
                fontWeight: "600",
                textAlign: "center",
              }}
            >
              {label}
            </Text>
          );
          return live ? (
            <Pressable
              key={side}
              accessibilityRole="button"
              accessibilityLabel={`${label}: ${face.question}`}
              accessibilityState={{ disabled: off }}
              disabled={off}
              {...(live.onTouch && { onPressIn: live.onTouch })}
              onPress={() => live.onAnswer(side)}
              style={look}
            >
              {words}
            </Pressable>
          ) : (
            <View key={side} style={look}>
              {words}
            </View>
          );
        })}
      </View>
    </View>
  );
}
