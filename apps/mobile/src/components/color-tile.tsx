import { LinearGradient } from "expo-linear-gradient";
import { Icon, type IconName } from "./icons";

/** One color, or the two it runs between. */
export type Tile = string | readonly [string, string];

/** A white icon on the color of the thing it stands for: a workspace, a calendar. */
export function ColorTile({
  icon,
  tile,
  size,
  filled = false,
}: {
  icon: IconName;
  tile: Tile;
  size: number;
  filled?: boolean;
}) {
  return (
    <LinearGradient
      colors={typeof tile === "string" ? [tile, tile] : [tile[0], tile[1]]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.3,
        borderCurve: "continuous",
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
      }}
    >
      <Icon name={icon} filled={filled} color="#ffffff" size={Math.round(size * 0.57)} />
    </LinearGradient>
  );
}
