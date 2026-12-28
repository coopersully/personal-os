import type { WorkspaceDecisionRef } from "@personal-os/domain";
import { type ComponentRef, type ReactNode, type Ref, useState } from "react";
import {
  Animated,
  type GestureResponderHandlers,
  type LayoutChangeEvent,
  Pressable,
  Text,
  View,
} from "react-native";
import { Icon, type IconName } from "../../components/icons";
import type { RowAction } from "../../components/row-action-button";
import { RowActions } from "../../components/row-actions";
import { mixed, spacing, tabular, useTheme, withAlpha } from "../../theme";

export type DecisionWorkspace = WorkspaceDecisionRef["workspace"];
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
  yesLabel?: string | undefined;
  noLabel?: string | undefined;
  /** False while Yes cannot be honored yet; No stays available. */
  canYes?: boolean | undefined;
  /** False when only one answer can be given here. */
  canNo?: boolean | undefined;
};
/** Whose question waits behind the one in front. */
export type WaitingCard = Pick<DecisionFace, "workspace" | "from"> & { key: string };

const workspaceName: Record<DecisionWorkspace, string> = {
  tasks: "Tasks",
  calendar: "Calendar",
  mail: "Mail",
  finances: "Finances",
};

/** Every card is this tall at the usual text size, so the buttons never move between answers. */
export const cardHeight = 300;
const cardRadius = 28;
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
 * question, the reason and two answers, always in that order and at the same height. It never
 * scrolls inside itself; what doesn't fit opens from the picture. It only draws; the stack or the
 * page that owns the question carries out the answer.
 */
export function DecisionCard({
  face,
  place,
  waiting = [],
  drag,
  forward,
  panHandlers,
  onLayout,
  disabled = false,
  onAnswer,
  swipes = false,
  heading,
}: {
  face: DecisionFace;
  /** Where this card is, such as "1 of 4". */
  place?: string | null | undefined;
  waiting?: readonly WaitingCard[];
  drag?: Animated.Value;
  forward?: Animated.Value;
  panHandlers?: GestureResponderHandlers;
  onLayout?: (event: LayoutChangeEvent) => void;
  disabled?: boolean;
  onAnswer: (side: DecisionSide) => void;
  swipes?: boolean;
  /** The question, so VoiceOver can be moved to it. */
  heading?: Ref<ComponentRef<typeof Text>>;
}) {
  const t = useTheme();
  const { fill, onFill, wash } = useCardColors(face);
  const [open, setOpen] = useState(false);
  const yes = face.yesLabel ?? "Yes";
  const no = face.noLabel ?? "No";
  const canYes = face.canYes !== false;
  const canNo = face.canNo !== false;
  const edges = waiting.slice(0, peek);
  // A body that is always in sight leaves nothing more to see.
  const folds = !!face.body && !!face.picture && !face.needsBody;
  const more = face.onMore || folds ? (face.more ?? "See more") : undefined;
  const openMore = more && (face.onMore ?? (() => setOpen((shown) => !shown)));
  const opened = open && !face.onMore && folds;
  const moreLabel = opened ? "Hide the details" : more;
  const actions: RowAction[] = [
    ...(openMore && moreLabel
      ? [{ id: "more", label: moreLabel, icon: "search" as const, onPress: openMore }]
      : []),
    ...(face.onAsk
      ? [{ id: "ask", label: "Ask about this", icon: "comment" as const, onPress: face.onAsk }]
      : []),
    ...(face.actions ?? []),
  ].map((action) => ({ ...action, menuOnly: true }));
  const reveal = (side: DecisionSide) =>
    drag?.interpolate({
      inputRange: side === "yes" ? [24, 72] : [-72, -24],
      outputRange: side === "yes" ? [0, 1] : [1, 0],
      extrapolate: "clamp",
    });
  const under = edges[0] ?? { ...face, key: "" };
  return (
    <View style={{ gap: spacing.md }}>
      <View style={{ paddingBottom: edges.length * step }} onLayout={onLayout}>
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
        {drag && (
          // What a swipe uncovers: the answer it gives, in the button's own words.
          <Animated.View
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              right: 0,
              bottom: edges.length * step,
              borderRadius: cardRadius,
              justifyContent: "center",
              backgroundColor: mixed(t.canvas, under.from ? t.ink : t[under.workspace], 0.22),
              opacity: drag.interpolate({
                inputRange: [-12, 0, 12],
                outputRange: [1, 0, 1],
                extrapolate: "clamp",
              }),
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
                  backgroundColor: fill,
                  opacity: reveal(side),
                }}
              >
                <Animated.Text
                  maxFontSizeMultiplier={1.2}
                  style={{ color: onFill, fontSize: 16, fontWeight: "700" }}
                >
                  {side === "yes" ? yes : no}
                </Animated.Text>
              </Animated.View>
            ))}
          </Animated.View>
        )}
        <Animated.View
          {...panHandlers}
          style={{
            minHeight: cardHeight,
            paddingHorizontal: spacing.lg,
            paddingTop: 14,
            paddingBottom: spacing.lg,
            borderRadius: cardRadius,
            borderCurve: "continuous",
            backgroundColor: wash,
            boxShadow: `0 0 0 2px ${t.canvas}`,
            // A mouse that drags the card must not select its words.
            ...(swipes && { userSelect: "none" as const }),
            transform: [
              ...(drag ? [{ translateX: drag }] : []),
              ...(forward
                ? [
                    {
                      translateY: forward.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }),
                    },
                    { scale: forward.interpolate({ inputRange: [0, 1], outputRange: [0.95, 1] }) },
                  ]
                : []),
            ],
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
              <Icon name={face.from?.icon ?? face.workspace} color={onFill} size={15} />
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
            {!!place && (
              <Text
                maxFontSizeMultiplier={1.6}
                style={{ ...tabular, color: t.secondary, fontSize: 14 }}
              >
                {place}
              </Text>
            )}
            {actions.length > 0 && (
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
                {...(face.onMore ? {} : { accessibilityState: { expanded: opened } })}
                onPress={openMore}
                style={({ pressed }) => ({ marginTop: 10, opacity: pressed ? 0.7 : 1 })}
              >
                {face.picture}
              </Pressable>
            ) : (
              <View
                {...(face.detail ? { accessible: true, accessibilityLabel: face.detail } : {})}
                style={{ marginTop: 10 }}
              >
                {face.picture}
              </View>
            ))}
          <Text
            ref={heading}
            accessibilityRole="header"
            {...(swipes
              ? {
                  accessibilityHint: `Swipe right for ${yes}, left for ${no}. Actions are available.`,
                }
              : {})}
            accessibilityActions={
              disabled
                ? []
                : [
                    ...(canYes ? [{ name: "yes", label: yes }] : []),
                    ...(canNo ? [{ name: "no", label: no }] : []),
                  ]
            }
            onAccessibilityAction={(event) => {
              const name = event.nativeEvent.actionName;
              if (name === "yes" || name === "no") onAnswer(name);
            }}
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
          {[face.picture ? null : face.detail, face.reason].map(
            (words, line) =>
              !!words && (
                <Text
                  key={line === 0 ? "detail" : "reason"}
                  style={{ color: t.secondary, fontSize: 15, lineHeight: 20 }}
                >
                  {words}
                </Text>
              ),
          )}
          {/* The answers rest at the foot of the card, however short the words above are. */}
          <View style={{ flexGrow: 1, minHeight: 14 }} />
          <View style={{ flexDirection: "row", gap: 10 }}>
            {(["no", "yes"] as const)
              .filter((side) => side === "yes" || canNo)
              .map((side) => {
                const label = side === "yes" ? yes : no;
                const off = disabled || (side === "yes" && !canYes);
                return (
                  <Pressable
                    key={side}
                    accessibilityRole="button"
                    accessibilityLabel={`${label}: ${face.question}`}
                    accessibilityState={{ disabled: off }}
                    disabled={off}
                    onPress={() => onAnswer(side)}
                    style={{
                      flex: 1,
                      minHeight: 48,
                      paddingHorizontal: spacing.sm,
                      alignItems: "center",
                      justifyContent: "center",
                      borderRadius: 24,
                      backgroundColor:
                        side === "yes" ? fill : t.dark ? withAlpha(t.white, 0.12) : t.canvas,
                      opacity: side === "yes" && !canYes ? 0.5 : 1,
                    }}
                  >
                    <Text
                      maxFontSizeMultiplier={1.6}
                      style={{
                        color: side === "yes" ? onFill : t.ink,
                        fontSize: 16,
                        fontWeight: "600",
                        textAlign: "center",
                      }}
                    >
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
          </View>
        </Animated.View>
      </View>
      {!!face.body && (opened || !folds) && <View>{face.body}</View>}
    </View>
  );
}
