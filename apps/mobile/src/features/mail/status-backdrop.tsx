import { StyleSheet, View } from "react-native";
import { useTheme } from "../../theme";
export function StatusBackdrop() {
  const t = useTheme();
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: t.canvas }]} />
  );
}
