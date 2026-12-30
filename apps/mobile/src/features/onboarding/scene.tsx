import type { AccountSetupWorkspace } from "@personal-os/domain";
import { LinearGradient } from "expo-linear-gradient";
import {
  createContext,
  type PropsWithChildren,
  type ReactNode,
  useContext,
  useLayoutEffect,
  useMemo,
  useState,
} from "react";
import {
  Animated,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { FormFeedback } from "../../components/feedback-places";
import { HeaderCircle, headerTone } from "../../components/header-circle";
import { Icon } from "../../components/icons";
import { KeyboardScrollView } from "../../components/keyboard-scroll-view";
import { MeterFill } from "../../components/motion";
import { NohmiMark } from "../../components/nohmi-mark";
import { useTheme, withAlpha } from "../../theme";
import { BandArt } from "./band-art";
import { type BandMode, type BandPlace, bandLayout, bandOrder, drawnHeight } from "./band-layout";
import { useGlide } from "./glide";

/** The ground of setup, the same in the light and the dark theme. */
export const graphite = ["#15161c", "#2d3040"] as const;
const white = "#ffffff";
const ink = "#1e1e22";

const looks = {
  mail: { name: "Mail", sky: ["#470423", "#a3064c", "#c42d68"] },
  calendar: { name: "Calendar", sky: ["#08214f", "#0f3f8c", "#2c67b8"] },
  tasks: { name: "Tasks", sky: ["#1e0b4d", "#4318a0", "#6a35cf"] },
  finances: { name: "Finances", sky: ["#0c3626", "#17603f", "#2c8a5c"] },
} as const;
export const workspaceName = (workspace: AccountSetupWorkspace) => looks[workspace].name;
export const workspaceColor = (workspace: AccountSetupWorkspace) => looks[workspace].sky[1];

const SceneContext = createContext<{
  /** Where the words start, under the n. */
  wordsTop: number;
  /** This screen's height against the drawing's. */
  scale: number;
  /** A page says where its light sheet starts, or that it has none, and how tall its words are. */
  settle: (page: { sheet: number | null; words: number }) => void;
  /** The page has no sheet, so its buttons lie on the graphite. */
  dark: boolean;
  /** Puts a page's buttons in the scene's foot, which stays in place under the page. */
  setFoot: (foot: ReactNode) => void;
}>({ wordsTop: 0, scale: 1, settle: () => {}, dark: true, setFoot: () => {} });
export const useScene = () => useContext(SceneContext);

/** The buttons of the page it is in, quiet first and the way on last. */
export function Foot({
  onBack,
  children,
}: PropsWithChildren<{ onBack?: (() => void) | undefined }>) {
  const { setFoot } = useScene();
  // Each render has its own handlers. The scene drawing them again does not draw the page again.
  useLayoutEffect(() => {
    setFoot(
      <>
        {onBack && <BackButton onPress={onBack} />}
        {children}
      </>,
    );
  });
  useLayoutEffect(() => () => setFoot(null), [setFoot]);
  return null;
}

/** A phone fills its screen. A bigger window gets one phone-sized stage in the middle. */
function useStage() {
  const window = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const framed = window.width > 600;
  const width = framed ? 430 : window.width;
  const height = framed ? Math.min(window.height - 48, 860) : window.height;
  return {
    framed,
    width,
    height,
    ground: window.height,
    insets: framed ? { top: 12, bottom: 0 } : insets,
  };
}

export type Bands = {
  mode: BandMode;
  kept: readonly AccountSetupWorkspace[];
  /** The small line under each name. */
  lines?: Partial<Record<AccountSetupWorkspace, string>>;
  onToggle?: (workspace: AccountSetupWorkspace) => void;
};

/**
 * Everything that stays while setup goes from one question to the next: the graphite, the n, the
 * progress, the light sheet and the four workspace headers. Each moves to its next place, so setup
 * reads as one scene. The page inside only brings its words, its drawing and its fields.
 */
export function Scene({
  page: name,
  at,
  total,
  bands,
  close,
  children,
}: PropsWithChildren<{
  /** Which page is inside. */
  page: string;
  /** 0 on the welcome page, then the question's number. */
  at: number;
  total: number;
  bands: Bands;
  /** The way out, at the end of the progress. Only a replay has one. */
  close?: (() => void) | undefined;
}>) {
  const t = useTheme();
  const { framed, width, height, ground, insets } = useStage();
  const scale = height / drawnHeight;
  const [page, setPage] = useState<{ sheet: number | null; words: number }>({
    sheet: null,
    words: 0,
  });
  const [foot, setFoot] = useState<ReactNode>(null);
  const [room, setRoom] = useState(height - 100);
  const [content, setContent] = useState(height);
  const top = Math.max(insets.top, 20) + 8;
  const dark = page.sheet === null;
  const welcome = at === 0;
  const sheet = useGlide({ y: page.sheet ?? height + 40 });
  const mark = useGlide(
    welcome
      ? { y: Math.round(392 * scale), size: 1, bar: 0 }
      : { y: top + 3, size: 34 / 84, bar: 1 },
  );
  const layout = bandLayout({
    mode: bands.mode,
    kept: bands.kept,
    from: page.words,
    room: room - page.words - 12,
    scale,
  });
  const inOrder = bands.mode === "pick" || bands.mode === "ready";
  const context = useMemo(
    () => ({
      wordsTop: top + 54,
      scale,
      dark,
      setFoot,
      settle: (next: { sheet: number | null; words: number }) =>
        setPage((now) => (now.sheet === next.sheet && now.words === next.words ? now : next)),
    }),
    [top, scale, dark],
  );
  const stage = (
    <LinearGradient
      colors={graphite}
      style={
        framed
          ? { width, height, borderRadius: 32, borderCurve: "continuous", overflow: "hidden" }
          : // A browser page is as tall as its content unless told otherwise.
            Platform.OS === "web"
            ? { height }
            : { flex: 1 }
      }
    >
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <KeyboardScrollView
          page={name}
          automaticallyAdjustKeyboardInsets={false}
          alwaysBounceVertical={false}
          bounces={false}
          showsVerticalScrollIndicator={false}
          style={{ flex: 1 }}
          onLayout={({ nativeEvent }) => {
            // The keyboard takes room from the page for a moment. The headers don't move for it.
            if (nativeEvent.layout.height > height * 0.7) setRoom(nativeEvent.layout.height);
          }}
          onContentSizeChange={(_width, next) => setContent(next)}
          contentContainerStyle={{ flexGrow: 1 }}
        >
          <View pointerEvents="box-none" style={{ flex: 1 }}>
            <Backdrop>
              <Animated.View
                style={{
                  position: "absolute",
                  left: 0,
                  right: 0,
                  top: 0,
                  height: Math.max(content, height) + 60,
                  borderTopLeftRadius: 28,
                  borderTopRightRadius: 28,
                  borderCurve: "continuous",
                  backgroundColor: t.canvas,
                  transform: [{ translateY: sheet("y") }],
                }}
              />
            </Backdrop>
            {children}
            {inOrder && <View style={{ height: layout.height + 12 }} />}
            <Backdrop bands>
              {bandOrder.map((workspace) => (
                <Band
                  key={workspace}
                  workspace={workspace}
                  width={width - 36}
                  place={layout.places[workspace]}
                  line={bands.lines?.[workspace]}
                  on={bands.kept.includes(workspace)}
                  hidden={!inOrder || (bands.mode === "ready" && !bands.kept.includes(workspace))}
                  onToggle={bands.mode === "pick" ? () => bands.onToggle?.(workspace) : undefined}
                />
              ))}
            </Backdrop>
            <Animated.View
              pointerEvents="none"
              style={{
                position: "absolute",
                left: 20,
                top: 0,
                transformOrigin: "left top",
                transform: [{ translateY: mark("y") }, { scale: mark("size") }],
              }}
            >
              <NohmiMark size={84} tile={white} ink={ink} />
            </Animated.View>
            {!welcome && (
              <Animated.View
                accessibilityRole="progressbar"
                accessibilityLabel="Setup progress"
                accessibilityValue={{ min: 1, max: total, now: at }}
                aria-valuemin={1}
                aria-valuemax={total}
                aria-valuenow={at}
                aria-valuetext={`Step ${at} of ${total}`}
                style={{
                  position: "absolute",
                  left: 66,
                  right: close ? 74 : 20,
                  top: top + 18,
                  flexDirection: "row",
                  gap: 5,
                  opacity: mark("bar"),
                }}
              >
                {Array.from({ length: total }, (_, index) => (
                  <View
                    // biome-ignore lint/suspicious/noArrayIndexKey: the segments are only counted.
                    key={index}
                    style={{
                      flex: 1,
                      height: 4,
                      borderRadius: 2,
                      overflow: "hidden",
                      backgroundColor: withAlpha(white, 0.24),
                    }}
                  >
                    <MeterFill
                      percent={index < at ? 100 : 0}
                      style={{ height: 4, borderRadius: 2, backgroundColor: white }}
                    />
                  </View>
                ))}
              </Animated.View>
            )}
            {close && (
              <View style={{ position: "absolute", right: 16, top: top - 2 }}>
                <HeaderCircle
                  icon="cancel"
                  label="Close setup"
                  tone={headerTone(t, "dark")}
                  onPress={close}
                />
              </View>
            )}
          </View>
        </KeyboardScrollView>
        <View style={{ overflow: "hidden" }}>
          {/* The same sheet, where it goes on behind the buttons. */}
          <Backdrop>
            <Animated.View
              style={[
                StyleSheet.absoluteFill,
                {
                  backgroundColor: t.canvas,
                  transform: [
                    {
                      translateY: sheet("y").interpolate({
                        inputRange: [0, Math.max(1, room), Math.max(1, room) + 400],
                        outputRange: [0, 0, 400],
                      }),
                    },
                  ],
                },
              ]}
            />
          </Backdrop>
          <View
            style={{
              paddingHorizontal: 18,
              paddingTop: 10,
              paddingBottom: Math.max(insets.bottom, 24),
            }}
          >
            <SceneContext.Provider value={context}>
              <FormFeedback solid>
                <View
                  style={{
                    flexDirection: "row",
                    flexWrap: "wrap",
                    alignItems: "center",
                    justifyContent: "flex-end",
                    gap: 10,
                  }}
                >
                  {foot}
                </View>
              </FormFeedback>
            </SceneContext.Provider>
          </View>
        </View>
      </KeyboardAvoidingView>
    </LinearGradient>
  );
  return (
    <SceneContext.Provider value={context}>
      <StatusBar barStyle="light-content" />
      {framed ? (
        <View
          style={{
            height: ground,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: "#0c0c10",
          }}
        >
          {stage}
        </View>
      ) : (
        stage
      )}
    </SceneContext.Provider>
  );
}

/** Behind or over the page, and never part of its height. */
function Backdrop({ bands = false, children }: PropsWithChildren<{ bands?: boolean }>) {
  return (
    <View
      pointerEvents={bands ? "box-none" : "none"}
      style={[StyleSheet.absoluteFill, { overflow: "hidden" }]}
    >
      {children}
    </View>
  );
}

function BackButton({ onPress }: { onPress: () => void }) {
  const t = useTheme();
  const { dark } = useScene();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Back"
      onPress={onPress}
      style={({ pressed }) => ({
        width: 54,
        height: 54,
        marginRight: "auto",
        borderRadius: 27,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: dark ? withAlpha(white, 0.14) : t.surface,
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <View style={{ transform: [{ rotate: "180deg" }] }}>
        <Icon name="chevron" size={22} color={dark ? white : t.ink} />
      </View>
    </Pressable>
  );
}

function Band({
  workspace,
  width,
  place,
  line,
  on,
  hidden,
  onToggle,
}: {
  workspace: AccountSetupWorkspace;
  width: number;
  place: BandPlace;
  line: string | undefined;
  on: boolean;
  hidden: boolean;
  onToggle: (() => void) | undefined;
}) {
  const { name, sky } = looks[workspace];
  const to = useGlide(place);
  return (
    <Animated.View
      pointerEvents={onToggle ? "auto" : "none"}
      aria-hidden={hidden}
      accessibilityElementsHidden={hidden}
      importantForAccessibility={hidden ? "no-hide-descendants" : "auto"}
      style={{
        position: "absolute",
        left: 18,
        width,
        top: to("top"),
        height: to("height"),
        opacity: to("shown"),
        borderRadius: 26,
        borderCurve: "continuous",
        overflow: "hidden",
        backgroundColor: "#2b2b31",
        transform: [
          { translateX: to("x") },
          { translateY: to("y") },
          {
            rotate: to("turn").interpolate({
              inputRange: [-90, 90],
              outputRange: ["-90deg", "90deg"],
            }),
          },
          { scale: to("scale") },
        ],
      }}
    >
      <Pressable
        accessibilityRole="checkbox"
        accessibilityLabel={line ? `${name}. ${line}` : name}
        accessibilityState={{ checked: on }}
        aria-checked={on}
        disabled={!onToggle}
        onPress={onToggle}
        style={{ flex: 1 }}
      >
        <Animated.View style={[StyleSheet.absoluteFill, { opacity: to("open") }]}>
          <LinearGradient
            colors={sky}
            locations={[0, 0.62, 1]}
            style={[StyleSheet.absoluteFill, { overflow: "hidden" }]}
          >
            <Animated.View
              aria-hidden
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              style={{
                position: "absolute",
                left: 0,
                bottom: 0,
                transform: [
                  {
                    translateY: to("open").interpolate({
                      inputRange: [0, 1],
                      outputRange: [70, 0],
                    }),
                  },
                ],
              }}
            >
              <BandArt workspace={workspace} width={width} />
            </Animated.View>
          </LinearGradient>
        </Animated.View>
        <View style={{ paddingHorizontal: 18, paddingTop: 14, paddingRight: 54 }}>
          <Text
            numberOfLines={1}
            maxFontSizeMultiplier={1.3}
            style={{ color: white, fontSize: 22, fontWeight: "700", letterSpacing: -0.4 }}
          >
            {name}
          </Text>
          {!!line && on && (
            <Text
              numberOfLines={1}
              maxFontSizeMultiplier={1.3}
              style={{ color: white, fontSize: 14, lineHeight: 19 }}
            >
              {line}
            </Text>
          )}
        </View>
        <Animated.View
          style={{
            position: "absolute",
            right: 14,
            top: 14,
            width: 28,
            height: 28,
            borderRadius: 14,
            alignItems: "center",
            justifyContent: "center",
            borderWidth: on ? 0 : 2,
            borderColor: withAlpha(white, 0.55),
            backgroundColor: on ? white : "transparent",
            opacity: to("check"),
          }}
        >
          {on && <Icon name="save" size={18} color="#202024" />}
        </Animated.View>
      </Pressable>
    </Animated.View>
  );
}
