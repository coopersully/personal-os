import { colorRoles } from "@personal-os/design-tokens/native";
import { usePathname } from "expo-router";
import {
  cloneElement,
  isValidElement,
  type PropsWithChildren,
  type ReactNode,
  useEffect,
  useState,
} from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  Easing,
  Platform,
  useWindowDimensions,
  View,
  type ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { FullWindowOverlay } from "react-native-screens";
import Svg, { Circle, Path } from "react-native-svg";
import { Toaster, toast } from "sonner-native";
import { spacing, touchTarget, useTheme } from "../theme";
import { dismissToast, type ToastId, useNoticesKept } from "./action-toast";
import { Announcements } from "./feedback-places";
import { formSaveGap, useFormKeyboardOffset } from "./forms/form-save";
import { NoticeLayer } from "./notice-layer";
import { captureGap, captureSize, dockBottomPadding, dockRowHeight } from "./workspace-clearance";

/** Notices stop growing here, so the largest text still leaves room for the page. */
const maxNoticeText = 1.6;
/** How long a notice stays: a plain one, and one with something to press or a failure to read. */
export const noticeMs = { plain: 2500, action: 6000 } as const;
const wordsScale = (fontScale: number) => Math.min(maxNoticeText, Math.max(1, fontScale));
const wordsLine = 20;
const noticeHeight = 48;
/** Room above and below the words. One line with it is as high as a button. */
const wordsInset = 10;
/** The icon row at the bottom of a workspace in a browser. */
const webDockRow = 64;
/** From this width a browser shows the sidebar layout, where a notice rests in the middle. */
const wideWidth = 768;
/** Centers the notice on the round button, which is 56 points high and rests `captureGap` up. */
const buttonRow = captureGap + (captureSize - noticeHeight) / 2;

/**
 * The layer above every sheet. The library's own overlay tells VoiceOver that nothing else is on
 * screen; this one leaves the page beneath it reachable.
 */
export function ToastOverlay({ children }: PropsWithChildren) {
  return (
    <FullWindowOverlay unstable_accessibilityContainerViewIsModal={false}>
      {children}
    </FullWindowOverlay>
  );
}

function useScreenReader() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    // React Native Web can't tell, and always answers that one is on.
    if (Platform.OS === "web") return;
    let live = true;
    void AccessibilityInfo.isScreenReaderEnabled?.().then((value) => {
      if (live) setOn(value);
    });
    const listener = AccessibilityInfo.addEventListener?.("screenReaderChanged", setOn);
    return () => {
      live = false;
      listener?.remove();
    };
  }, []);
  return on;
}

/** `onClick` returns false when it could not act yet, and the notice keeps its button. */
type NoticeAction = { onClick?: () => unknown };
type Shown = {
  variant?: string;
  action?: NoticeAction;
  duration?: number;
  icon?: ReactNode;
  title?: string;
  description?: string;
  styles?: { textContainer?: object; toastContent?: object; title?: object; description?: object };
  actionButtonStyle?: object;
};

/**
 * A notice with more than one line of words puts its button below them, at the bottom right. Its
 * first line and its mark stay where a notice of one line has them.
 */
const stacked = (button: boolean) =>
  ({
    styles: {
      toastContent: { alignItems: "flex-start" },
      textContainer: { flexDirection: "column", alignItems: "stretch" },
      title: { paddingBottom: 0 },
      // The button brings its own room.
      ...(button && { description: { paddingBottom: 0 } }),
    },
    actionButtonStyle: { borderLeftWidth: 0, paddingLeft: spacing.lg, marginLeft: "auto" },
  }) satisfies Partial<Shown>;
/** About as many letters as fit on one line beside a button, at the usual text size. */
const lineLetters = 26;

/**
 * Ends each notice by itself and draws its mark. A notice given its own time keeps it. One with a
 * button waits for a screen reader, and any notice waits under a pointer or keyboard focus.
 */
export function TimedToast({ toastId, children }: PropsWithChildren<{ toastId: ToastId }>) {
  const shown: Shown = isValidElement<Shown>(children) ? children.props : {};
  const { variant, action, title, description, duration = Number.POSITIVE_INFINITY } = shown;
  const own = Number.isFinite(duration);
  const screenReader = useScreenReader();
  const scale = wordsScale(useWindowDimensions().fontScale);
  const [held, setHeld] = useState(false);
  const [used, setUsed] = useState<NoticeAction>();
  const time = own ? duration : action || variant === "error" ? noticeMs.action : noticeMs.plain;
  // Work that is still going stays until its result replaces it.
  const waits = variant === "loading" || held || (screenReader && !!action);
  // An update under the same id is a new notice and gets its whole time.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the words and the button are the update.
  useEffect(() => {
    if (own || waits) return;
    const timer = setTimeout(() => dismissToast(toastId), time);
    return () => clearTimeout(timer);
  }, [own, waits, time, toastId, variant, title, description, action]);
  // The library leaves a notice up after its button was pressed. Its words are out of date by then,
  // unless the press itself gave it new ones.
  const spent = !!used && used === action;
  useEffect(() => {
    if (spent) toast.dismiss(toastId);
  }, [spent, toastId]);
  if (!isValidElement<Shown>(children)) return children;
  const press = action?.onClick;
  const once = press && {
    ...action,
    onClick: () => {
      if (press() !== false) setUsed(action);
    },
  };
  const tall = !!description || (!!action && (title?.length ?? 0) > lineLetters / scale);
  const icon =
    variant === "success" || variant === "error" ? (
      <NoticeMark
        good={variant === "success"}
        top={tall ? wordsInset + (wordsLine * scale - markSize) / 2 : 0}
        {...(variant === "success" && action && !waits ? { ring: time } : {})}
      />
    ) : undefined;
  return (
    <View
      pointerEvents="box-none"
      style={{ width: "100%" }}
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      {cloneElement(children, {
        ...(icon && { icon }),
        ...(once && { action: once }),
        ...(tall && stacked(!!action)),
      })}
    </View>
  );
}

const markSize = 30;
const ringLength = 2 * Math.PI * 13;

/** An outline that empties while Undo is still possible. */
function Ring({ time, color }: { time: number; color: string }) {
  const [AnimatedCircle] = useState(() => Animated.createAnimatedComponent(Circle));
  const [spent] = useState(() => new Animated.Value(0));
  useEffect(() => {
    spent.setValue(0);
    const run = Animated.timing(spent, {
      toValue: ringLength,
      duration: time,
      easing: Easing.linear,
      useNativeDriver: false,
    });
    run.start();
    return () => run.stop();
  }, [time, spent]);
  return (
    <AnimatedCircle
      cx={15}
      cy={15}
      r={13}
      fill="none"
      stroke={color}
      strokeWidth={2}
      strokeDasharray={ringLength}
      strokeDashoffset={spent}
      rotation={-90}
      origin="15, 15"
    />
  );
}

/** A tick or an exclamation mark on a disc, with a ring for as long as `ring` says, `top` down. */
function NoticeMark({ good, ring, top }: { good: boolean; ring?: number; top: number }) {
  const t = useTheme();
  const inverse = colorRoles[t.dark ? "light" : "dark"];
  const color = good ? inverse.success : inverse.destructive;
  return (
    <Svg width={markSize} height={markSize} viewBox="0 0 30 30" style={{ marginTop: top }}>
      {ring !== undefined && <Ring time={ring} color={color} />}
      <Circle cx={15} cy={15} r={ring === undefined ? 12 : 9.5} fill={color} />
      <Path
        d={good ? "M10.8 15.3l3 3 5.6-6.2" : "M15 10v6M15 19.6v.1"}
        fill="none"
        stroke={inverse.canvas}
        strokeWidth={2.3}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

/**
 * In a browser, notices hang from the window: behind the account recovery screen and the web pages
 * the root has no height. The layer is no wider than a notice, so the page beside it takes clicks.
 * React Native's types leave out `fixed`, which React Native Web supports.
 */
const windowPositioner = (left: number, width: number) =>
  ({ position: "fixed", zIndex: 200, left, width }) as unknown as ViewStyle;

/** One active default-channel host, including above native record editor sheets. */
export function AppToaster({ editor = false }: { editor?: boolean }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  const keyboard = useFormKeyboardOffset(Platform.OS !== "web");
  const { height, width, fontScale } = useWindowDimensions();
  // A notice reports; it never takes over the page. Its words keep to a third of the screen.
  const line = wordsLine * wordsScale(fontScale);
  const lines = Math.max(2, Math.floor((height / 3 - (spacing.xs + wordsInset) * 2) / line));
  const kept = useNoticesKept();
  const inEditor =
    pathname === "/task-editor" ||
    pathname === "/task-container" ||
    pathname === "/finance-transaction-edit" ||
    pathname === "/finance-budget-edit";
  if (editor !== inEditor) return null;
  // The notice is drawn in the opposite theme so it stands apart from the screen beneath it.
  const inverse = colorRoles[t.dark ? "light" : "dark"];
  const accent = t.dark ? colorRoles.light.workspaceTasks : colorRoles.dark.workspaceTasks;
  const overlay =
    !editor || pathname === "/finance-transaction-edit" || pathname === "/finance-budget-edit";
  const web = Platform.OS === "web";
  // Beside the round button on a phone; no wider than its words across a window.
  const wide = web && width >= wideWidth;
  const side = spacing.lg;
  const maxWidth = wide
    ? Math.min(480, width - side * 2)
    : width - side * 2 - captureSize - spacing.md;
  const layer = maxWidth + side * 2;
  return (
    <>
      {!editor && <Announcements />}
      <NoticeLayer>
        <Toaster
          fullWindowOverlay={overlay}
          {...(Platform.OS === "ios" && overlay ? { ToasterOverlayWrapper: ToastOverlay } : {})}
          ToastWrapper={TimedToast}
          theme={t.dark ? "light" : "dark"}
          position="bottom-center"
          swipeDirections={["bottom"]}
          // In a browser, notices stay above the account recovery screen, whose only feedback they are.
          positionerStyle={
            web ? windowPositioner(wide ? (width - layer) / 2 : 0, layer) : undefined
          }
          // The same height on every page, with or without a dock. Only an open keyboard moves it, and
          // then it clears the form's button, which rides on the keyboard too.
          offset={
            keyboard
              ? keyboard + formSaveGap + captureSize + spacing.sm
              : (web
                  ? insets.bottom + webDockRow
                  : dockBottomPadding(insets.bottom) + dockRowHeight) + buttonRow
          }
          // One notice at a time: a newer outcome replaces the last instead of piling up.
          // A message waiting to send keeps its Undo, so others show beside it for those seconds.
          visibleToasts={kept ? 20 : 1}
          gap={spacing.sm}
          // `TimedToast` ends them.
          duration={Number.POSITIVE_INFINITY}
          maxFontSizeMultiplier={maxNoticeText}
          closeButton={false}
          autoWiggleOnUpdate="never"
          // Plain news is not a problem, so its words stand alone. The library shows both plain and
          // info notices with this one.
          icons={{
            info: null,
            // As wide as the mark that replaces it, so the words stay put when the work ends.
            loading: (
              <View style={{ width: markSize, height: markSize, justifyContent: "center" }}>
                <ActivityIndicator color={inverse.foregroundSecondary} />
              </View>
            ),
          }}
          toastOptions={{
            style: {
              alignSelf: wide ? "center" : "flex-start",
              maxWidth,
              minHeight: noticeHeight,
              marginHorizontal: side,
              backgroundColor: inverse.canvas,
              borderRadius: noticeHeight / 2,
              paddingVertical: spacing.xs,
              paddingLeft: 9,
              paddingRight: 18,
              shadowColor: "#000000",
              shadowOpacity: 0.18,
              shadowRadius: 16,
              shadowOffset: { width: 0, height: 6 },
            },
            info: { paddingLeft: 18 },
            toastContentStyle: { gap: 10, alignItems: "center" },
            // The title and its button share one line; `stacked` puts them in a column instead.
            textContainerStyle: {
              // The library's `flex: 1` makes an iPhone read an "auto" basis as zero, which leaves the
              // words no width at all. In a browser `flex: 0` would do the same.
              ...(!web && { flex: 0 }),
              flexGrow: 0,
              flexShrink: 1,
              flexBasis: "auto",
              flexDirection: "row",
              alignItems: "center",
            },
            titleStyle: {
              color: inverse.foreground,
              fontSize: 15,
              lineHeight: wordsLine,
              paddingVertical: wordsInset,
              maxHeight: lines * line + wordsInset * 2,
              fontWeight: "600",
              flexShrink: 1,
            },
            descriptionStyle: {
              color: inverse.foregroundSecondary,
              fontSize: 14,
              lineHeight: wordsLine,
              marginTop: 0,
              paddingBottom: wordsInset,
              maxHeight: Math.max(2, lines - 2) * line + wordsInset,
            },
            buttonsStyle: { marginTop: 0, flexDirection: "row" },
            actionButtonStyle: {
              minHeight: 40,
              minWidth: touchTarget,
              alignItems: "center",
              justifyContent: "center",
              borderWidth: 0,
              borderRadius: 0,
              borderLeftWidth: 1,
              borderLeftColor: inverse.separator,
              paddingVertical: 0,
              marginLeft: spacing.md,
              paddingLeft: spacing.md,
              paddingRight: 0,
              backgroundColor: "transparent",
            },
            actionButtonTextStyle: {
              color: accent,
              fontSize: 15,
              fontWeight: "600",
              alignSelf: "center",
              textAlign: "center",
            },
          }}
        />
      </NoticeLayer>
    </>
  );
}
