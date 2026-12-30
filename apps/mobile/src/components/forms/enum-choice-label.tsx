import { Image, Text, View } from "react-native";
import { useTheme } from "../../theme";
import { Chevron } from "../chevron";
import type { Tile } from "../color-tile";
import { Icon, type IconName } from "../icons";
import { SettingLabel, SettingValue } from "../settings-row-content";
import { formRow } from "./form-row";

export interface EnumChoiceProps {
  label: string;
  /** Says which record a repeated label belongs to; the row shows only `label`. */
  accessibilityLabel?: string;
  stacked?: boolean;
  value: string | null;
  valueLabel?: string;
  options: readonly {
    value: string;
    label: string;
    icon?: IconName;
    image?: number;
    /** The thing's own color, behind its icon. */
    tile?: Tile;
    /** What picking it means here, in a few words. */
    detail?: string | undefined;
  }[];
  onChange: (value: string) => void;
  disabled?: boolean;
  icon?: IconName;
  /** For two fixed, short values: both show in the row and nothing opens. */
  pair?: boolean;
}
/** Field concepts own their glyph; option wording never changes field identity. */
const fieldIcons: Record<string, IconName> = {
  Priority: "attention",
  "Debt priority": "attention",
  "Item type": "tasks",
  Sort: "views",
  "Sort by": "views",
  "Projects and lists": "views",
  Group: "categoryLayers",
  "Group by": "categoryLayers",
  Theme: "today",
  Actor: "profile",
  "Agent identity": "profile",
  Platform: "disconnected",
  Workspace: "grid",
  "Message detail": "mail",
  "Quiet hours": "clock",
  Country: "location",
  "Default calendar": "calendar",
  "Busy-block privacy": "calendar",
  "Important email": "mail",
  "Inbox style": "inbox",
  "Noise handling": "mail",
  "Income stability": "wallet",
  "Debt account": "finances",
  Goal: "target",
  Status: "check",
  Kind: "categoryLayers",
  Ownership: "people",
  Planning: "wallet",
  "Step type": "tasks",
  Ritual: "today",
  Order: "views",
};
export const fieldIcon = (label: string, icon?: IconName) => icon ?? fieldIcons[label];
export function EnumChoiceLabel({
  label,
  stacked,
  value,
  valueLabel,
  options,
  icon,
}: EnumChoiceProps) {
  const t = useTheme();
  const image = options.find((option) => option.value === value)?.image;
  const glyph = fieldIcon(label, icon);
  if (stacked) {
    return (
      <View style={formRow}>
        <View style={{ flex: 1, minWidth: 0, gap: 5 }}>
          <Text style={{ color: t.ink, fontSize: 17, fontWeight: "500" }}>{label}</Text>
          <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 6 }}>
            {icon && <Icon name={icon} color={t.secondary} size={17} />}
            <Text style={{ flex: 1, color: t.secondary, fontSize: 15 }}>
              {valueLabel ?? options.find((option) => option.value === value)?.label}
            </Text>
          </View>
        </View>
        <Chevron direction="down" />
      </View>
    );
  }
  return (
    <View style={formRow}>
      {image ? (
        <Image
          accessible={false}
          source={image}
          style={{ width: 32, height: 32, borderRadius: 16 }}
        />
      ) : (
        glyph && <Icon name={glyph} color={t.secondary} size={22} />
      )}
      <SettingLabel>{label}</SettingLabel>
      <SettingValue style={{ color: t.secondary }}>
        {valueLabel ?? options.find((option) => option.value === value)?.label ?? "None"}
      </SettingValue>
      <Chevron direction="down" />
    </View>
  );
}
