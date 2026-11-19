import { useSyncExternalStore } from "react";
import { Modal, Pressable, Text, View } from "react-native";
import { useTheme } from "../../theme";

type Confirmation = { title: string; message: string; accept: () => void; destructive: boolean };
let current: Confirmation | null = null;
const listeners = new Set<() => void>();
const notify = () => {
  for (const listener of listeners) listener();
};
export function requestPrototypeConfirmation(
  title: string,
  message: string,
  accept: () => void,
  destructive = false,
) {
  current = { title, message, accept, destructive };
  notify();
}
function close() {
  current = null;
  notify();
}
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
export function PrototypeConfirmation() {
  const confirmation = useSyncExternalStore(
    subscribe,
    () => current,
    () => null,
  );
  const theme = useTheme();
  if (!confirmation) return null;
  return (
    <Modal transparent visible animationType="fade" onRequestClose={close}>
      <View
        style={{
          flex: 1,
          justifyContent: "center",
          alignItems: "center",
          backgroundColor: "#0008",
          padding: 24,
        }}
      >
        <View
          accessibilityViewIsModal
          style={{
            backgroundColor: theme.canvas,
            borderRadius: 20,
            padding: 24,
            gap: 20,
            width: "100%",
            maxWidth: 340,
          }}
        >
          <Text
            accessibilityRole="header"
            style={{ color: theme.ink, fontWeight: "600", fontSize: 20 }}
          >
            {confirmation.title}
          </Text>
          <Text style={{ color: theme.ink, fontSize: 16, lineHeight: 23 }}>
            {confirmation.message}
          </Text>
          <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 16 }}>
            <Pressable accessibilityRole="button" onPress={close} style={{ padding: 12 }}>
              <Text style={{ color: theme.ink }}>Cancel</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                close();
                confirmation.accept();
              }}
              style={{ padding: 12 }}
            >
              <Text
                style={{
                  color: confirmation.destructive ? theme.warning : theme.ink,
                  fontWeight: "600",
                }}
              >
                Continue
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}
