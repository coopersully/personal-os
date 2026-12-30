import {
  type ConnectionProblem,
  type ConnectionProblemWorkspace,
  connectionProblemReason,
  connectionProblemSince,
  connectionProblemTitle,
} from "@personal-os/domain";
import { router } from "expo-router";
import { useState } from "react";
import { Image, Pressable, Text, useWindowDimensions, View, type ViewStyle } from "react-native";
import { useShownTimeZone } from "../features/calendar/shown-zone";
import { canLinkBank } from "../features/finances/plaid-link";
import { markOnLight } from "../features/settings/provider-mark";
import { leavePage } from "../features/shell/leave-page";
import { mixed, spacing, useTheme, withAlpha } from "../theme";
import { useConnectionProblems } from "./connection-problems";
import { connectionRepair } from "./connection-repair";
import { Icon, type IconName } from "./icons";
import { Arrived } from "./motion";

/** The strong red of the light theme, on both themes: white words stay readable on it. */
const alarm = { ground: "#ba2944", tile: "#ffffff" };
/** The dark theme's warning color. The light one is a brown made for text, dull as a ground. */
const amber = "#efbe6a";
const tileSize = 46;
/** From this width the button stands beside the words. */
const wideCard = 480;

const glyphs: Record<ConnectionProblemWorkspace, IconName> = {
  mail: "mail",
  calendar: "calendar",
  finances: "finances",
};
const marks: Partial<Record<ConnectionProblem["provider"], string>> = {
  google: "google",
  icloud: "apple",
};

function useWords() {
  const zone = useShownTimeZone();
  return (problem: ConnectionProblem) => {
    // Banks sign in through Plaid, which only the iPhone app has.
    const elsewhere = problem.provider === "plaid" && problem.fix === "reconnect" && !canLinkBank();
    return {
      detail: [
        connectionProblemReason(problem),
        connectionProblemSince(problem, zone, new Date()),
        elsewhere && "Reconnect it in nohmi on your iPhone.",
      ]
        .filter(Boolean)
        .join(" "),
      button: problem.fix === "reconnect" && !elsewhere ? "Reconnect" : "See account",
    };
  };
}

function Tile({ problem, size = tileSize }: { problem: ConnectionProblem; size?: number }) {
  const mark = markOnLight(marks[problem.provider] ?? "");
  const glyph = size * 0.54;
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.28,
        borderCurve: "continuous",
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: alarm.tile,
      }}
    >
      {mark ? (
        <Image source={mark} resizeMode="contain" style={{ width: glyph, height: glyph }} />
      ) : (
        <Icon
          name={problem.provider === "plaid" ? "finances" : "mail"}
          size={glyph}
          color="#18181b"
        />
      )}
    </View>
  );
}

/** Dots that run up to the break from one side. */
function Dots({ color, away = false }: { color: string; away?: boolean }) {
  return (
    <View style={{ flexDirection: away ? "row-reverse" : "row", gap: 5 }}>
      {[1, 0.65, 0.3].map((opacity) => (
        <View
          key={opacity}
          style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: color, opacity }}
        />
      ))}
    </View>
  );
}

/** Where things come from, the break, and the workspaces they no longer reach. */
function BrokenLink({
  problem,
  only,
  color,
  mark,
}: {
  problem: ConnectionProblem;
  only: ConnectionProblemWorkspace | undefined;
  /** The dots, and the ground the break sits on. */
  color: string;
  mark: string;
}) {
  const t = useTheme();
  const workspaces = only ? [only] : problem.workspaces;
  return (
    <View
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      aria-hidden
      style={{ flexDirection: "row", alignItems: "center", gap: 9 }}
    >
      <Tile problem={problem} />
      <Dots color={color} />
      <View
        style={{
          width: 34,
          height: 34,
          borderRadius: 17,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: color,
        }}
      >
        <Icon
          name={problem.fix === "reconnect" ? "disconnected" : "refresh"}
          size={19}
          color={mark}
        />
      </View>
      <Dots color={color} away />
      {workspaces.map((workspace) => (
        <View
          key={workspace}
          style={{
            width: tileSize,
            height: tileSize,
            borderRadius: tileSize * 0.28,
            borderCurve: "continuous",
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: t[workspace],
            borderWidth: 2,
            borderColor: withAlpha(alarm.tile, 0.9),
          }}
        >
          <Icon name={glyphs[workspace]} size={24} color={t.white} />
        </View>
      ))}
    </View>
  );
}

function RepairButton({
  problem,
  label,
  fill,
  ink,
  wide,
}: {
  problem: ConnectionProblem;
  label: string;
  /** It stands beside the words, not below them. */
  wide: boolean;
  fill: string;
  ink: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${problem.name}`}
      onPress={() =>
        leavePage(() =>
          router.push(
            connectionRepair({
              provider: problem.provider,
              accountId: problem.financeAccountId ?? problem.id,
              reconnect: label === "Reconnect",
            }),
          ),
        )
      }
      style={({ pressed }) => ({
        minHeight: 46,
        borderRadius: 23,
        paddingHorizontal: 22,
        alignItems: "center",
        justifyContent: "center",
        alignSelf: wide ? "center" : "flex-end",
        backgroundColor: fill,
        opacity: pressed ? 0.75 : 1,
      })}
    >
      <Text style={{ color: ink, fontSize: 16, fontWeight: "700" }}>{label}</Text>
    </Pressable>
  );
}

/**
 * The one alert for a connection that stopped bringing things in. It leaves only when the
 * connection works again, so it has no X: what is missing can't be seen any other way. Red waits
 * for the person; amber is trouble nohmi keeps trying to get past.
 */
export function ConnectionAlert({
  workspace,
  after = 0,
}: {
  workspace?: ConnectionProblemWorkspace;
  /** Room below it, on a page that sets no gap of its own. */
  after?: number;
}) {
  const t = useTheme();
  const words = useWords();
  const { problems } = useConnectionProblems(workspace);
  const window = useWindowDimensions();
  const [width, setWidth] = useState(window.width);
  // Measured, because a wrapping row on iPhone squeezes the words instead of moving the button.
  const wide = width >= wideCard && window.fontScale <= 1.2;
  const beside = (gap: number): ViewStyle =>
    wide ? { flexDirection: "row", alignItems: "center", gap } : { gap };
  const [first] = problems;
  if (!first) return null;
  const urgent = problems.some((problem) => problem.fix === "reconnect");
  const look = urgent
    ? {
        ground: alarm.ground,
        ink: t.white,
        quiet: withAlpha(t.white, 0.88),
        line: withAlpha(t.white, 0.22),
        link: t.white,
        mark: alarm.ground,
        fill: t.white,
        onFill: "#9b1f37",
      }
    : {
        ground: mixed(t.canvas, amber, t.dark ? 0.24 : 0.5),
        ink: t.ink,
        quiet: mixed(t.canvas, t.ink, 0.8),
        line: withAlpha(t.ink, 0.12),
        link: t.warning,
        mark: t.dark ? t.canvas : t.white,
        fill: t.primary,
        onFill: t.onPrimary,
      };
  const title = connectionProblemTitle(problems, workspace);
  const single = problems.length === 1;
  return (
    <Arrived
      accessibilityRole="alert"
      onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
      style={{
        backgroundColor: look.ground,
        borderRadius: 24,
        borderCurve: "continuous",
        padding: 18,
        marginBottom: after,
        gap: spacing.lg,
      }}
    >
      {single && <BrokenLink problem={first} only={workspace} color={look.link} mark={look.mark} />}
      {/* The button joins the words on a wide page, and goes below them on a phone. */}
      <View style={beside(14)}>
        <View style={{ ...(wide && { flex: 1 }), gap: 4 }}>
          <Text
            accessibilityRole="header"
            style={{
              color: look.ink,
              fontSize: 22,
              lineHeight: 27,
              fontWeight: "700",
              letterSpacing: -0.4,
            }}
          >
            {title}
          </Text>
          {single && (
            <Text style={{ color: look.quiet, fontSize: 16, lineHeight: 22 }}>
              {words(first).detail}
            </Text>
          )}
        </View>
        {single && (
          <RepairButton
            problem={first}
            label={words(first).button}
            fill={look.fill}
            ink={look.onFill}
            wide={wide}
          />
        )}
      </View>
      {!single &&
        problems.map((problem) => {
          const { detail, button } = words(problem);
          return (
            <View
              key={problem.id}
              style={{
                ...beside(12),
                paddingTop: spacing.lg,
                borderTopWidth: 1,
                borderTopColor: look.line,
              }}
            >
              <View
                style={{
                  flexDirection: "row",
                  gap: 12,
                  ...(wide && { flex: 1 }),
                }}
              >
                <Tile problem={problem} size={38} />
                <Text style={{ flex: 1, color: look.ink, fontSize: 16, lineHeight: 22 }}>
                  {detail}
                </Text>
              </View>
              <RepairButton
                problem={problem}
                label={button}
                fill={look.fill}
                ink={look.onFill}
                wide={wide}
              />
            </View>
          );
        })}
    </Arrived>
  );
}
