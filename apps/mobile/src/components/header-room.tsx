import { createContext, type PropsWithChildren, type ReactElement, use } from "react";
import { Platform, View } from "react-native";
import { HeaderHeight } from "./header-height";
import { useWorkspaceHeaderInset } from "./workspace-header-inset";

/**
 * The height of the header right above a page, which starts below it. A page that scrolls reaches up
 * by this much with `useHeaderRoom`, so what it scrolls passes behind the header and is blurred
 * there. A page that doesn't stays below. Anything placed between the two sets it back to 0.
 */
export const HeaderRoom = createContext(0);

/**
 * `up` pulls the scrolled view under the header, and `top` is the space its content then needs.
 * On iPhone the system adds that space itself, to scroll views that adjust their insets. In a browser
 * `clear` on the scrolled view keeps what the keyboard or the caret reaches out from under the header.
 */
export function useHeaderRoom() {
  const above = use(HeaderRoom);
  // The workspace header already lies over its page.
  const room = useWorkspaceHeaderInset() > 0 ? 0 : above;
  const top = Platform.OS === "ios" ? 0 : room;
  return {
    up: { marginTop: -room },
    top,
    clear: Platform.OS === "web" && top ? ({ scrollPaddingTop: top } as object) : undefined,
  };
}

function BelowSystemHeader({ children }: PropsWithChildren) {
  const height = use(HeaderHeight) ?? 0;
  if (Platform.OS !== "ios") return children;
  return (
    <View style={{ flex: 1, paddingTop: height }}>
      <HeaderRoom value={height}>{children}</HeaderRoom>
    </View>
  );
}

type ScreenLayout<Screen> = (screen: Screen & { children: ReactElement }) => ReactElement;

/** A native stack's `screenLayout` that keeps each iPhone page below the system bar lying over it. */
export const belowSystemHeader =
  <Screen,>(layout: ScreenLayout<Screen>): ScreenLayout<Screen> =>
  ({ children, ...screen }) =>
    layout({
      ...(screen as unknown as Screen),
      children: <BelowSystemHeader>{children}</BelowSystemHeader>,
    });
