import type { AccountSetupWorkspace } from "@personal-os/domain";
import { LinearGradient } from "expo-linear-gradient";
import { useLayoutEffect, useRef, useState } from "react";
import { Animated, Easing, Image, Text, View } from "react-native";
import Svg, { Circle, Path, Rect, Text as SvgText } from "react-native-svg";
import { Icon } from "../../components/icons";
import { motionIsStill, Pop, playMotion } from "../../components/motion";
import { NohmiMark } from "../../components/nohmi-mark";
import { motion, withAlpha } from "../../theme";
import { AppIcon, Enter } from "./parts";
import { workspaceColor, workspaceName } from "./scene";

const white = "#ffffff";
const ink = "#202024";
const codeTitle = "Your nohmi code";

/** The letter nohmi sends: closed until there is a code to type, which shows on it as it is typed. */
export function Letter({ code }: { code?: string | undefined }) {
  const open = code !== undefined;
  return (
    <Enter drop order={1} style={{ alignItems: "center", marginTop: "auto", marginBottom: -22 }}>
      <Svg width={300} height={192} viewBox="0 0 390 250" aria-hidden>
        <Circle cx={195} cy={190} r={188} fill={white} opacity={0.04} />
        <Circle cx={195} cy={190} r={160} fill={white} opacity={0.05} />
        <Circle cx={195} cy={190} r={132} fill={white} opacity={0.07} />
        {open ? (
          <>
            <Path d="M64 138 L195 70 L326 138 V250 H64Z" fill="#0c0c0f" />
            <Rect x={80} y={26} width={230} height={190} rx={16} fill={white} />
            <SvgText
              x={195}
              y={62}
              textAnchor="middle"
              fontSize={15}
              fontWeight="600"
              fill="#5b5b61"
            >
              {codeTitle}
            </SvgText>
            <SvgText
              x={198}
              y={112}
              textAnchor="middle"
              fontSize={40}
              fontWeight="700"
              letterSpacing={5}
              fill={ink}
            >
              {code.padEnd(6, "·")}
            </SvgText>
            <Path d="M64 142 L195 210 L326 142 V250 H64Z" fill="#e9e8e4" />
            <Path d="M64 142 L195 210 L326 142" fill="none" stroke={white} strokeWidth={2} />
          </>
        ) : (
          <>
            <Rect x={64} y={76} width={262} height={200} rx={16} fill="#e9e8e4" />
            <Path d="M68 250 L166 164 M322 250 L224 164" stroke="#cfcdc7" strokeWidth={2} />
            <Path
              d="M66 84 Q71 76 80 76 H310 Q319 76 324 84 L206 172 Q195 180 184 172Z"
              fill="#faf9f7"
              stroke={white}
              strokeWidth={2}
            />
          </>
        )}
      </Svg>
    </Enter>
  );
}

const talk = [
  { words: "Maya asked about lunch on Saturday. Add it?", mine: false },
  { words: "Yes", mine: true },
  { words: "Done. Saturday at noon.", mine: false },
];

/** What texting with nohmi is like. */
export function Texts() {
  return (
    <View style={{ gap: 8, marginTop: 14 }}>
      {talk.map(({ words, mine }, index) => (
        <Enter
          key={words}
          drop
          order={index + 1}
          style={{
            alignSelf: mine ? "flex-end" : "flex-start",
            maxWidth: "82%",
            borderRadius: 20,
            borderCurve: "continuous",
            paddingHorizontal: 16,
            paddingVertical: 10,
            backgroundColor: mine ? white : "#3a3a41",
          }}
        >
          <Text style={{ color: mine ? ink : white, fontSize: 16, lineHeight: 21 }}>{words}</Text>
        </Enter>
      ))}
    </View>
  );
}

/** What each workspace has got so far. `note` is its own words, or none while it waits. */
export type Arrival = { workspace: AccountSetupWorkspace; note: string | null };

/** The workspace icons on the import page: dim until something of theirs has come in. */
export function Tray({ arrivals }: { arrivals: readonly Arrival[] }) {
  return (
    <Enter order={2} style={{ flexDirection: "row", justifyContent: "center", marginTop: 18 }}>
      {arrivals.map(({ workspace, note }) => (
        <View key={workspace} style={{ width: 86, alignItems: "center", gap: 7 }}>
          <Pop
            on={note !== null}
            style={{ opacity: note === null ? 0.36 : 1, borderRadius: 16, overflow: "hidden" }}
          >
            <AppIcon of={workspace} size={60} />
          </Pop>
          <Dots on={note !== null} color={workspaceColor(workspace)} />
          <Text
            numberOfLines={1}
            maxFontSizeMultiplier={1.2}
            style={{ color: withAlpha(white, note === null ? 0.7 : 1), fontSize: 13 }}
          >
            {note ?? workspaceName(workspace)}
          </Text>
        </View>
      ))}
    </Enter>
  );
}

const dots = [0, 1, 2, 3, 4, 5];

/** The things themselves, rising from the list into their icon as it lights up. */
function Dots({ on, color }: { on: boolean; color: string }) {
  const [value, setValue] = useState<Animated.Value | null>(null);
  const was = useRef(on);
  useLayoutEffect(() => {
    const turned = on && !was.current;
    was.current = on;
    if (turned && !motionIsStill()) setValue(new Animated.Value(0));
  }, [on]);
  useLayoutEffect(() => {
    if (!value) return;
    return playMotion(
      Animated.timing(value, {
        toValue: 1,
        duration: motion.draw,
        easing: Easing.linear,
        useNativeDriver: false,
      }),
      () => setValue(null),
    );
  }, [value]);
  if (!value) return null;
  return (
    <View
      pointerEvents="none"
      aria-hidden
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ position: "absolute", top: 24, left: 34, width: 18, height: 12 }}
    >
      {dots.map((dot) => {
        const from = dot * 0.1;
        const range = [from, from + 0.12, from + 0.5];
        return (
          <Animated.View
            key={dot}
            style={{
              position: "absolute",
              width: 18,
              height: 12,
              borderRadius: 4,
              backgroundColor: color,
              borderWidth: 1,
              borderColor: withAlpha(white, 0.5),
              opacity: value.interpolate({
                inputRange: range,
                outputRange: [0, 1, 0],
                extrapolate: "clamp",
              }),
              transform: [
                {
                  translateX: value.interpolate({
                    inputRange: range,
                    outputRange: [(dot - 2.5) * 12, (dot - 2.5) * 9, 0],
                    extrapolate: "clamp",
                  }),
                },
                {
                  translateY: value.interpolate({
                    inputRange: range,
                    outputRange: [170, 130, 0],
                    extrapolate: "clamp",
                  }),
                },
              ],
            }}
          />
        );
      })}
    </View>
  );
}

const needs = {
  title: "Two things need you",
  items: ["Reply to Maya about Saturday", "Dentist at 3:00"],
};

/** Today in small: still gray, or with its sky and its weather. */
export function TodayCard({ hello, weather }: { hello: string; weather: string | null }) {
  const lit = weather !== null;
  const color = lit ? ink : white;
  return (
    <Enter
      order={2}
      style={{ marginTop: 20, borderRadius: 28, borderCurve: "continuous", overflow: "hidden" }}
    >
      <LinearGradient
        colors={lit ? ["#7db4e0", "#d3e7f3"] : ["#343c42", "#66737a"]}
        style={{ padding: 20, gap: 6 }}
      >
        <Text style={{ color, fontSize: 24, fontWeight: "700", letterSpacing: -0.5 }}>{hello}</Text>
        {weather ? (
          <Text style={{ color, fontSize: 16, lineHeight: 21 }}>{weather}</Text>
        ) : (
          <View style={{ flexDirection: "row", gap: 8, paddingVertical: 5 }}>
            {[46, 30].map((share) => (
              <View
                key={share}
                style={{
                  width: `${share}%`,
                  height: 11,
                  borderRadius: 6,
                  backgroundColor: withAlpha(white, 0.28),
                }}
              />
            ))}
          </View>
        )}
        <View
          style={{
            marginTop: 12,
            borderRadius: 20,
            borderCurve: "continuous",
            padding: 14,
            gap: 4,
            backgroundColor: "#faf9f7",
          }}
        >
          <Text style={{ color: ink, fontSize: 16, fontWeight: "600" }}>{needs.title}</Text>
          {needs.items.map((item) => (
            <Text key={item} style={{ color: "#54545e", fontSize: 15 }}>
              {item}
            </Text>
          ))}
        </View>
      </LinearGradient>
    </Enter>
  );
}

const agentMarks = {
  claude: require("../../../assets/providers/claude-large.png"),
  codex: require("../../../assets/providers/codex-large.png"),
};

/** nohmi and the person's own agent, joined. */
export function Joined({ host }: { host: "claude" | "codex" | "other" }) {
  const tile = {
    width: 84,
    height: 84,
    borderRadius: 22,
    borderCurve: "continuous",
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: white,
  } as const;
  return (
    <Enter
      order={2}
      aria-hidden
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 14,
        marginTop: 26,
      }}
    >
      <View style={tile}>
        <NohmiMark size={84} tile={white} ink="#1e1e22" />
      </View>
      <View style={{ flexDirection: "row", gap: 7 }}>
        {[0, 1, 2, 3, 4].map((dot) => (
          <View
            key={dot}
            style={{
              width: 7,
              height: 7,
              borderRadius: 4,
              backgroundColor: withAlpha(white, 0.3 + dot * 0.15),
            }}
          />
        ))}
      </View>
      <Enter key={host} drop style={tile}>
        {host === "other" ? (
          <Icon name="add" size={36} color={ink} />
        ) : (
          <Image source={agentMarks[host]} resizeMode="contain" style={{ width: 48, height: 48 }} />
        )}
      </Enter>
    </Enter>
  );
}
