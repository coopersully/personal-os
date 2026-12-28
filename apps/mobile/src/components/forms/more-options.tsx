import { type PropsWithChildren, useState } from "react";
import { Pressable, View } from "react-native";
import { spacing } from "../../theme";
import { Chevron } from "../chevron";
import { SettingLabel } from "../settings-row-content";
import { formRow, Group } from "./form-rows";

/**
 * The settings most people leave alone, or the part of a list they rarely need, one tap away. A create screen opens with these closed;
 * pass `open` when one of them already holds a value the person should see.
 */
export function MoreOptions({
  open = false,
  label = "More options",
  children,
}: PropsWithChildren<{ open?: boolean; label?: string }>) {
  const [shown, setShown] = useState(open);
  // A value set from elsewhere, such as a date read from the title, is never left hidden.
  if (open && !shown) setShown(true);
  if (shown) return <>{children}</>;
  return (
    <View style={{ marginBottom: spacing.xl }}>
      <Group>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityState={{ expanded: false }}
          onPress={() => setShown(true)}
          style={formRow}
        >
          <SettingLabel>{label}</SettingLabel>
          <Chevron direction="down" />
        </Pressable>
      </Group>
    </View>
  );
}
