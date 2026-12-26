import { use } from "react";
import { Platform } from "react-native";
import { useTheme } from "../theme";
import { HeaderHeight } from "./header-height";
import { PageBarBackdrop } from "./page-bar-backdrop";
import { headerFade } from "./page-bar-fade";

/** The blur behind a header, the same as the one behind the bottom bar. */
export function HeaderBackdrop({ height }: { height: number }) {
  const t = useTheme();
  return (
    <PageBarBackdrop edge="top" color={t.canvas} dark={t.dark} solidFrom={headerFade / height} />
  );
}

function SystemHeaderBackdrop() {
  const height = use(HeaderHeight) ?? 100;
  // A page that hides the bar has nothing to draw behind it.
  return height > 0 ? <HeaderBackdrop height={height} /> : null;
}

/** What each native stack's own bar draws behind itself on iPhone. */
export const systemHeaderBackground =
  Platform.OS === "ios" ? { headerBackground: () => <SystemHeaderBackdrop /> } : {};
