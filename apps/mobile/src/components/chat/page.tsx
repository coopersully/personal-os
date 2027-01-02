import {
  type ComponentRef,
  createContext,
  type PropsWithChildren,
  type ReactNode,
  type Ref,
  useContext,
} from "react";
import { Platform, ScrollView, type ScrollViewProps, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { spacing, useTheme } from "../../theme";
import { KeyboardAvoidingPage } from "../keyboard-avoiding-page";
import { WorkspaceClearance } from "../workspace-clearance";
import { useWorkspaceHeaderInset } from "../workspace-header-inset";

const phone = Platform.OS !== "web";

/** A chat is the whole page, beside another page, or inside one that brings its own margins. */
export type ChatPlace = "page" | "beside" | "inside";
const Place = createContext<ChatPlace>("page");
/** The same edge as the header's buttons on a phone. */
const sides = { page: phone ? spacing.page : 20, beside: 12, inside: 0 } as const;

/**
 * Every chat's frame, so the message field is in one place and everything keeps one margin. On a
 * phone the page starts behind the header, and ends over the workspace's bar or the home indicator.
 */
export function ChatPage({
  place,
  footer,
  limited = false,
  children,
}: PropsWithChildren<{
  place: ChatPlace;
  /** The message field and what waits over it. */
  footer: ReactNode;
  /** An opened decision leaves the transcript a quarter of the page. */
  limited?: boolean;
}>) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const docked = useContext(WorkspaceClearance) > 0;
  const gap = place === "beside" ? 12 : spacing.sm;
  return (
    <Place value={place}>
      <KeyboardAvoidingPage
        gap={spacing.sm}
        style={{
          flex: 1,
          minWidth: 0,
          backgroundColor: t.canvas,
          // Over a bar the inset is the bar's own height.
          paddingBottom:
            phone && place === "page"
              ? docked
                ? insets.bottom + gap
                : Math.max(insets.bottom, gap)
              : gap,
          // On a wide page the lines stay short enough to read.
          ...(place === "page"
            ? { width: "100%", maxWidth: 944, alignSelf: "center" as const }
            : {}),
          ...(phone ? {} : { containerType: "inline-size" }),
        }}
      >
        {children}
        <View
          style={{
            flexShrink: 1,
            minHeight: 0,
            maxHeight: limited ? "75%" : undefined,
            paddingTop: spacing.sm,
            paddingHorizontal: sides[place],
          }}
        >
          {footer}
        </View>
      </KeyboardAvoidingPage>
    </Place>
  );
}

/** The messages. They scroll away behind the header, and the page opens on the newest. */
export function ChatTranscript({
  children,
  ...props
}: PropsWithChildren<
  Pick<
    ScrollViewProps,
    | "accessibilityLabel"
    | "maintainVisibleContentPosition"
    | "onContentSizeChange"
    | "onLayout"
    | "onScroll"
  > & { ref: Ref<ComponentRef<typeof ScrollView>> }
>) {
  const place = useContext(Place);
  const header = useWorkspaceHeaderInset();
  const top = place === "page" ? header : 0;
  return (
    <ScrollView
      {...props}
      {...(phone ? {} : { dataSet: { fadingScroll: "" } })}
      style={{ flex: 1 }}
      contentInsetAdjustmentBehavior="never"
      keyboardDismissMode="interactive"
      keyboardShouldPersistTaps="handled"
      scrollEventThrottle={32}
      scrollIndicatorInsets={{ top }}
      contentContainerStyle={{
        flexGrow: 1,
        gap: 4,
        paddingTop: top + spacing.sm,
        paddingBottom: spacing.sm,
        paddingHorizontal: sides[place],
      }}
    >
      {children}
    </ScrollView>
  );
}
