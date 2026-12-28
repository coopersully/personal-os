import { type AppearanceIcon, suggestAppearanceIcon } from "@personal-os/domain";
import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { Icon, type IconName } from "../../components/icons";
import { useTheme, withAlpha } from "../../theme";
import { listTint } from "../tasks/list-presentation";
import type { RecordLook } from "./data";
import { lookColors } from "./look-colors";
import { lookIcon, lookIcons } from "./record-icon";

/** The likely icons. The preview opens the sheet with all of them and a search. */
const firstIcons: AppearanceIcon[] = [
  "home",
  "briefcase",
  "car",
  "groceries",
  "coffee",
  "exercise",
  "heart",
  "education",
  "travel",
  "music",
  "gift",
  "star",
  "entertainment",
  "people",
];

/** What the record will look like, exactly: its icon, name and description on its own color. */
export function LookPreview({
  icon,
  color,
  children,
}: {
  icon: ReactNode;
  color: string;
  children: ReactNode;
}) {
  const t = useTheme();
  const tint = listTint(color, t.dark, color);
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 14,
        padding: 18,
        borderRadius: 22,
        borderCurve: "continuous",
        backgroundColor: withAlpha(tint, t.dark ? 0.22 : 0.14),
      }}
    >
      {icon}
      <View style={{ flex: 1, minWidth: 0 }}>{children}</View>
    </View>
  );
}

/** The large icon on the preview. */
export function LookPatch({
  icon,
  color,
  round = false,
  size = 64,
}: {
  icon: IconName;
  color: string;
  round?: boolean;
  size?: number;
}) {
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: round ? size / 2 : size * 0.31,
        borderCurve: "continuous",
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: color,
      }}
    >
      <Icon name={icon} size={size / 2} color="#ffffff" />
    </View>
  );
}

/** Icon and color on the form itself, for a record that does not exist yet. */
export function LookChoices({
  record,
  name,
  fallback,
  color,
  disabled = false,
}: {
  record: RecordLook;
  /** What was typed so far: it suggests the icon. */
  name: string;
  fallback: IconName;
  /** The color shown while none is chosen. */
  color: string;
  disabled?: boolean;
}) {
  const t = useTheme();
  const { look } = record;
  const chosen = look.color ?? color;
  const shown = lookIcon(look, name, fallback);
  const suggested = suggestAppearanceIcon(name);
  // A suggested or searched icon that isn't among the first takes the first place.
  const extra = (look.icon ?? suggested) as AppearanceIcon | null;
  const icons =
    extra && extra in lookIcons && !firstIcons.includes(extra)
      ? [extra, ...firstIcons.slice(0, -1)]
      : firstIcons;
  return (
    <>
      <View style={{ gap: 8 }}>
        <Text style={{ color: t.secondary, fontSize: 14, fontWeight: "500" }}>Icon</Text>
        <View style={{ gap: 8 }}>
          {[icons.slice(0, 7), icons.slice(7)].map((row) => (
            <View key={row[0]} style={{ flexDirection: "row", gap: 8 }}>
              {row.map((icon) => {
                const on = lookIcons[icon] === shown;
                return (
                  <Pressable
                    key={icon}
                    accessibilityRole="radio"
                    accessibilityLabel={`${icon[0]?.toUpperCase()}${icon.slice(1)}`}
                    accessibilityState={{ checked: on, disabled }}
                    disabled={disabled}
                    onPress={() => void record.change({ icon })}
                    style={{
                      flex: 1,
                      height: 42,
                      borderRadius: 13,
                      borderCurve: "continuous",
                      alignItems: "center",
                      justifyContent: "center",
                      backgroundColor: on ? chosen : t.surface,
                    }}
                  >
                    <Icon
                      name={lookIcons[icon]}
                      size={20}
                      filled={on}
                      color={on ? "#ffffff" : t.ink}
                    />
                  </Pressable>
                );
              })}
            </View>
          ))}
        </View>
      </View>
      <View style={{ gap: 8 }}>
        <Text style={{ color: t.secondary, fontSize: 14, fontWeight: "500" }}>Color</Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 9 }}>
          {lookColors.map(({ value, label }) => {
            const on = chosen === value;
            return (
              <Pressable
                key={value}
                accessibilityRole="radio"
                accessibilityLabel={label}
                accessibilityState={{ checked: on, disabled }}
                disabled={disabled}
                onPress={() => void record.change({ color: value })}
                hitSlop={5}
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 17,
                  alignItems: "center",
                  justifyContent: "center",
                  // The ring is outside the color, with a little of the page between them.
                  borderWidth: on ? 2.5 : 0,
                  borderColor: t.ink,
                }}
              >
                <View
                  style={{
                    width: on ? 25 : 34,
                    height: on ? 25 : 34,
                    borderRadius: 17,
                    backgroundColor: value,
                  }}
                />
              </Pressable>
            );
          })}
        </View>
      </View>
    </>
  );
}
