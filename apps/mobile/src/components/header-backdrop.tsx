import { use } from "react";
import { Platform } from "react-native";
import { useTheme } from "../theme";
import { HeaderHeight } from "./header-height";
import { PageBarBackdrop } from "./page-bar-backdrop";
import { headerFade } from "./page-bar-fade";
import type { PicturePalette } from "./picture-palette";

/** The blur behind a header, the same as the one behind the bottom bar. */
export function HeaderBackdrop({ height, sky }: { height: number; sky?: HeaderSkyColor }) {
  const t = useTheme();
  const { top, dark } = sky ?? { top: t.canvas, dark: t.dark };
  return <PageBarBackdrop edge="top" color={top} dark={dark} solidFrom={headerFade / height} />;
}

/** The color of a drawing behind the header, in place of the page's. */
type HeaderSkyColor = Pick<PicturePalette, "top" | "dark">;

export function SystemHeaderBackdrop({ sky }: { sky?: HeaderSkyColor }) {
  const height = use(HeaderHeight) ?? 100;
  // A page that hides the bar has nothing to draw behind it.
  return height > 0 ? <HeaderBackdrop height={height} {...(sky && { sky })} /> : null;
}

/** What each native stack's own bar draws behind itself on iPhone. */
export const systemHeaderBackground =
  Platform.OS === "ios" ? { headerBackground: () => <SystemHeaderBackdrop /> } : {};
