import { Text, View } from "react-native";
import { KeyboardScrollView } from "../../components/keyboard-scroll-view";
import { Modal } from "../../components/modal";
import { SheetHeader } from "../../components/sheet-header";
import { useTheme } from "../../theme";
import { RowGroup, SectionTitle } from "../tasks/page-parts";
import { drawnKeys, isApple, shortcutGroups } from "./shortcuts";

/** ⌘/: every key, on one page. */
export function ShortcutsSheet({ onClose }: { onClose: () => void }) {
  const t = useTheme();
  const apple = isApple();
  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: t.canvas, paddingTop: 20 }}>
        <SheetHeader title="Shortcuts" onClose={onClose} />
        <KeyboardScrollView
          contentContainerStyle={{ gap: 10, paddingTop: 12, paddingHorizontal: 20 }}
        >
          {shortcutGroups.map(({ title, rows }) => (
            <View key={title} style={{ gap: 6, marginBottom: 14 }}>
              <SectionTitle title={title} />
              <RowGroup plain>
                {rows.map(({ keys, does }) => (
                  <View
                    key={does}
                    style={{ minHeight: 42, flexDirection: "row", alignItems: "center", gap: 16 }}
                  >
                    <Text style={{ flex: 1, color: t.ink, fontSize: 15 }}>{does}</Text>
                    <Text style={{ color: t.secondary, fontSize: 15 }}>
                      {drawnKeys(keys, apple)}
                    </Text>
                  </View>
                ))}
              </RowGroup>
            </View>
          ))}
        </KeyboardScrollView>
      </View>
    </Modal>
  );
}
