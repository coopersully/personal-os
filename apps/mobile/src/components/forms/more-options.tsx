import { type PropsWithChildren, useState } from "react";
import { Pressable, View } from "react-native";
import { spacing, useTheme } from "../../theme";
import { Icon } from "../icons";
import { SettingLabel } from "../settings-row-content";
import { formRow, Group } from "./form-rows";

/**
 * The settings most people leave alone, one tap away. A create screen opens with these closed;
 * pass `open` when one of them already holds a value the person should see.
 */
export function MoreOptions({ open = false, children }: PropsWithChildren<{ open?: boolean }>) {
  const t = useTheme();
  const [shown, setShown] = useState(open);
  // A value set from elsewhere, such as a date read from the title, is never left hidden.
  if (open && !shown) setShown(true);
  if (shown) return <>{children}</>;
  return (
    <View style={{ marginBottom: spacing.xl }}>
      <Group>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="More options"
          accessibilityState={{ expanded: false }}
          onPress={() => setShown(true)}
          style={formRow}
        >
          <SettingLabel>More options</SettingLabel>
          <View style={{ transform: [{ rotate: "90deg" }] }}>
            <Icon name="chevron" size={16} color={t.secondary} />
          </View>
        </Pressable>
      </Group>
    </View>
  );
}
