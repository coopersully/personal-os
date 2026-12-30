import {
  type ConnectionProblem,
  type ConnectionProblemWorkspace,
  connectionProblemGap,
  connectionProblemReason,
} from "@personal-os/domain";
import { router } from "expo-router";
import { Image, Pressable, Text, useWindowDimensions, View } from "react-native";
import { useShownTimeZone } from "../features/calendar/shown-zone";
import { canLinkBank } from "../features/finances/plaid-link";
import { markOnLight } from "../features/settings/provider-mark";
import { leavePage } from "../features/shell/leave-page";
import { mixed, useTheme } from "../theme";
import { useConnectionProblems } from "./connection-problems";
import { connectionRepair } from "./connection-repair";
import { Icon } from "./icons";
import { Arrived } from "./motion";

/** The strong red of the light theme, on both themes: white words stay readable on it. */
const alarm = "#ba2944";
/** The dark theme's warning color. The light one is a brown made for text, dull as a ground. */
const amber = "#efbe6a";
/** From this text size the button goes below the words, which would be cut short beside it. */
const largeText = 1.35;

const marks: Partial<Record<ConnectionProblem["provider"], string>> = {
  google: "google",
  icloud: "apple",
};

/** Who stopped: the provider's mark, with the break in its corner. */
function Tile({
  problem,
  ground,
  ink,
}: {
  problem: ConnectionProblem;
  ground: string;
  ink: string;
}) {
  const mark = markOnLight(marks[problem.provider] ?? "");
  return (
    <View
      style={{
        width: 36,
        height: 36,
        borderRadius: 10,
        borderCurve: "continuous",
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: "#ffffff",
      }}
    >
      {mark ? (
        <Image source={mark} resizeMode="contain" style={{ width: 20, height: 20 }} />
      ) : (
        <Icon name={problem.provider === "plaid" ? "finances" : "mail"} size={20} color="#18181b" />
      )}
      <View
        style={{
          position: "absolute",
          right: -5,
          bottom: -5,
          width: 18,
          height: 18,
          borderRadius: 9,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: ground,
        }}
      >
        <Icon
          name={problem.fix === "reconnect" ? "disconnected" : "refresh"}
          size={13}
          color={ink}
        />
      </View>
    </View>
  );
}

/**
 * The one alert for a connection that stopped bringing things in. It leaves only when the
 * connection works again, so it has no X: what is missing can't be seen any other way. Red waits
 * for the person; amber is trouble nohmi keeps trying to get past. Because it stays, it is one short
 * row, however many connections are broken: the next one takes its place when the first is fixed.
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
  const zone = useShownTimeZone();
  const { problems } = useConnectionProblems(workspace);
  const stacked = useWindowDimensions().fontScale >= largeText;
  const problem = problems.find(({ fix }) => fix === "reconnect") ?? problems[0];
  if (!problem) return null;
  const urgent = problem.fix === "reconnect";
  // Banks sign in through Plaid, which only the iPhone app has.
  const elsewhere = urgent && problem.provider === "plaid" && !canLinkBank();
  const button = urgent && !elsewhere ? "Reconnect" : "See account";
  const look = urgent
    ? { ground: alarm, ink: t.white, quiet: t.white, fill: t.white, onFill: "#9b1f37" }
    : {
        ground: mixed(t.canvas, amber, t.dark ? 0.24 : 0.5),
        ink: t.ink,
        quiet: mixed(t.canvas, t.ink, 0.8),
        fill: t.primary,
        onFill: t.onPrimary,
      };
  const gap = connectionProblemGap(problem, zone, new Date(), workspace);
  const more = problems.length > 1 ? `+${problems.length - 1} more` : "";
  return (
    <Arrived
      accessibilityRole="alert"
      style={{
        flexDirection: stacked ? "column" : "row",
        alignItems: stacked ? "stretch" : "center",
        gap: 12,
        backgroundColor: look.ground,
        borderRadius: 18,
        borderCurve: "continuous",
        paddingVertical: 10,
        paddingHorizontal: 12,
        marginBottom: after,
      }}
    >
      <View
        style={{
          ...(!stacked && { flex: 1 }),
          flexDirection: "row",
          alignItems: "center",
          gap: 13,
        }}
      >
        <Tile problem={problem} ground={look.ground} ink={look.ink} />
        <View
          accessible
          accessibilityLabel={[
            `${gap.missing}.`,
            connectionProblemReason(problem),
            `${gap.since}.`,
            more,
          ]
            .filter(Boolean)
            .join(" ")}
          style={{ flex: 1 }}
        >
          <Text
            numberOfLines={2}
            style={{ color: look.ink, fontSize: 16, lineHeight: 20, fontWeight: "700" }}
          >
            {gap.missing}
          </Text>
          <Text numberOfLines={1} style={{ color: look.quiet, fontSize: 14, lineHeight: 19 }}>
            {elsewhere ? "Fix on your iPhone" : `${gap.since} · ${more || problem.name}`}
          </Text>
        </View>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${button}: ${problem.name}`}
        hitSlop={{ top: 10, bottom: 10, left: 6, right: 12 }}
        onPress={() =>
          leavePage(() =>
            router.push(
              connectionRepair({
                provider: problem.provider,
                accountId: problem.financeAccountId ?? problem.id,
                reconnect: button === "Reconnect",
              }),
            ),
          )
        }
        style={({ pressed }) => ({
          minHeight: 36,
          borderRadius: 18,
          paddingHorizontal: 14,
          alignItems: "center",
          justifyContent: "center",
          alignSelf: stacked ? "flex-end" : "center",
          backgroundColor: look.fill,
          opacity: pressed ? 0.75 : 1,
        })}
      >
        <Text style={{ color: look.onFill, fontSize: 15, fontWeight: "700" }}>{button}</Text>
      </Pressable>
    </Arrived>
  );
}
