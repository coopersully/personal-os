import { Text, View } from "react-native";
import { spacing, useTheme, workspaceColor } from "../theme";
import { DropdownSurface } from "./dropdown";
import { Icon, type IconName } from "./icons";
import { workspaceRow } from "./workspace-row";

/** Every workspace, on the shared menu surface. The header owns the touch that slides over it. */
export function WorkspacePicker({
  selected,
  options,
  statuses = {},
}: {
  selected: string | null;
  options: readonly { id: string; label: string; icon: IconName }[];
  /** One short line per workspace id, drawn under its name. */
  statuses?: Partial<Record<string, string>>;
}) {
  const t = useTheme();
  return (
    <DropdownSurface style={{ paddingVertical: 6 }}>
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {options.map((option) => {
          const on = option.id === selected;
          return (
            <View
              key={option.id}
              testID={`workspace-${option.id}${on ? "-selected" : ""}`}
              style={{
                height: workspaceRow,
                flexDirection: "row",
                alignItems: "center",
                gap: spacing.md,
                paddingHorizontal: spacing.lg,
                backgroundColor: on ? t.pressed : "transparent",
              }}
            >
              <Icon
                name={option.icon}
                size={22}
                filled={on}
                color={on ? workspaceColor(t, option.id) : t.ink}
              />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text
                  numberOfLines={1}
                  maxFontSizeMultiplier={1.2}
                  style={{ color: t.ink, fontSize: 17 }}
                >
                  {option.label}
                </Text>
                {!!statuses[option.id] && (
                  <Text
                    numberOfLines={1}
                    maxFontSizeMultiplier={1.2}
                    style={{ color: t.secondary, fontSize: 13 }}
                  >
                    {statuses[option.id]}
                  </Text>
                )}
              </View>
            </View>
          );
        })}
      </View>
    </DropdownSurface>
  );
}
