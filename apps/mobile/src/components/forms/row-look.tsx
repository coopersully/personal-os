import { createContext, useContext } from "react";
import { View } from "react-native";
import { useTheme } from "../../theme";
import { Icon, type IconName } from "../icons";
import { useSettingsAccentColor } from "../settings-accent";

/**
 * Whether form and settings rows start with a solid tile, as Settings does on iPhone. Off
 * everywhere else, so a form inside a workspace keeps its quiet line icons.
 */
export const RowTiles = createContext(false);
export const useRowTiles = () => useContext(RowTiles);

/** Tiles that belong to no workspace. White glyphs stay readable on each in light and dark. */
export const rowTone = {
  ink: "#202024",
  gray: "#55555c",
  /** The person's own rules and steps, and the morning. */
  orange: "#b8480b",
  night: "#31416e",
  memory: "#261c5c",
  storage: "#1f6f9f",
  done: "#23784f",
};

/** A row's leading icon: a white glyph on a tile in Settings on iPhone, a line icon elsewhere. */
export function RowIcon({
  name,
  color,
  filled = false,
}: {
  name: IconName;
  color?: string;
  filled?: boolean;
}) {
  const t = useTheme();
  const tiles = useRowTiles();
  const accent = useSettingsAccentColor(rowTone.gray, rowTone.gray);
  return tiles ? (
    <RowTile icon={name} filled={filled} color={color ?? accent} />
  ) : (
    <Icon name={name} filled={filled} color={color ?? t.secondary} size={22} />
  );
}

export function RowTile({
  icon,
  color,
  filled = false,
  size = 36,
}: {
  icon: IconName;
  color: string;
  filled?: boolean;
  size?: number;
}) {
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size > 36 ? 20 : 11,
        borderCurve: "continuous",
        flexShrink: 0,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: color,
      }}
    >
      <Icon name={icon} filled={filled} color="#ffffff" size={size > 36 ? 28 : 20} />
    </View>
  );
}
