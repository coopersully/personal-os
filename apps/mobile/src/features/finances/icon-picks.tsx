import { type AppearanceIcon, suggestAppearanceIcon } from "@personal-os/domain";
import { Pressable, View } from "react-native";
import { Icon, type IconName } from "../../components/icons";
import { useTheme } from "../../theme";
import type { RecordLook } from "../appearance/data";
import { lookIcon, lookIcons } from "../appearance/record-icon";
import { FieldLabel } from "../tasks/create-page";

const likely: AppearanceIcon[] = [
  "home",
  "briefcase",
  "car",
  "groceries",
  "coffee",
  "exercise",
  "heart",
];

/** One line of likely icons. The preview opens the sheet with every icon and color. */
export function IconPicks({
  record,
  name,
  fallback,
  color,
  disabled,
}: {
  record: RecordLook;
  name: string;
  fallback: IconName;
  color: string;
  disabled: boolean;
}) {
  const t = useTheme();
  const shown = lookIcon(record.look, name, fallback);
  const extra = (record.look.icon ?? suggestAppearanceIcon(name)) as AppearanceIcon | null;
  const icons =
    extra && extra in lookIcons && !likely.includes(extra)
      ? [extra, ...likely.slice(0, -1)]
      : likely;
  return (
    <View style={{ gap: 8 }}>
      <FieldLabel label="Icon" />
      <View style={{ flexDirection: "row", gap: 8 }}>
        {icons.map((icon) => {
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
                backgroundColor: on ? color : t.surface,
              }}
            >
              <Icon name={lookIcons[icon]} size={20} filled={on} color={on ? "#ffffff" : t.ink} />
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
