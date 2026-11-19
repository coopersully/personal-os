import { Pressable } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme, workspaceColor } from "../theme";
import { GlassSurface } from "./glass-surface";
import { Icon, type IconName } from "./icons";

/** Primary capture on standalone record pages, clear of the bottom safe area. */
export function FloatingAdd({ label, onPress }: { label: string; onPress: () => void }) {
  return <FloatingAction label={label} icon="add" onPress={onPress} />;
}

export function FloatingAction({
  label,
  icon,
  onPress,
  disabled = false,
}: {
  label: string;
  icon: IconName;
  onPress: () => void;
  disabled?: boolean;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <GlassSurface
      style={{
        position: "absolute",
        right: 20,
        bottom: Math.max(insets.bottom, 16),
        width: 56,
        height: 56,
        borderRadius: 28,
        overflow: "hidden",
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        disabled={disabled}
        accessibilityState={{ disabled }}
        onPress={onPress}
        style={{ flex: 1, alignItems: "center", justifyContent: "center" }}
      >
        <Icon name={icon} size={27} color={disabled ? t.secondary : workspaceColor(t, "tasks")} />
      </Pressable>
    </GlassSurface>
  );
}
