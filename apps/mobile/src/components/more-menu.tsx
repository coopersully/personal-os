import type { ViewStyle } from "react-native";
import { useTheme } from "../theme";
import { glassButtonSize } from "./glass-button";
import { GlassSurface } from "./glass-surface";
import type { RowAction } from "./row-action-button";
import { RowActions } from "./row-actions";

/** A More menu holds at most this many actions; past it, the screen needs a real destination. */
export const moreMenuLimit = 5;

/**
 * The one "…" More menu for a header or a form: a small Liquid Glass circle at the trailing
 * edge, standing apart from every other control so it never joins their glass. It opens the
 * system menu with up to five actions, destructive ones last in their own section. A single
 * action is shown as itself instead of hiding it behind "…". See docs/design/mobile-frontend.md.
 */
export function MoreMenu({
  label,
  actions,
  style,
}: {
  /** What the menu is about, read as "<label>, more actions". */
  label: string;
  actions: readonly RowAction[];
  /** Placement only; the size and shape are fixed. */
  style?: ViewStyle;
}) {
  const t = useTheme();
  if (!actions.length) return null;
  if (process.env.NODE_ENV !== "production" && actions.length > moreMenuLimit)
    console.warn(`${label}: a More menu holds at most ${moreMenuLimit} actions.`);
  const size = glassButtonSize.bar;
  return (
    <GlassSurface
      isInteractive
      colorScheme={t.dark ? "dark" : "light"}
      style={{
        ...style,
        width: size,
        height: size,
        borderRadius: size / 2,
        overflow: "hidden",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <RowActions
        label={`${label}, more actions`}
        actions={actions.slice(0, moreMenuLimit)}
        placement="header"
        more
      />
    </GlassSurface>
  );
}
