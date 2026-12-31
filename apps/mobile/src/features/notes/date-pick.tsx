import { View } from "react-native";
import { KeyboardScrollView } from "../../components/keyboard-scroll-view";
import { Modal } from "../../components/modal";
import { SettingsAccentProvider } from "../../components/settings-accent";
import { SheetHeader } from "../../components/sheet-header";
import { useTheme } from "../../theme";
import { DateField } from "../tasks/date-field";

export type DatePickProps = {
  label: string;
  value: string | null;
  onChange: (day: string | null) => void;
  onClose: () => void;
  /** Without its name beside it, for a cell that already has one. */
  bare?: boolean;
};

/** A date where a whole calendar has no room, such as a table's cell. On iPhone it is a sheet. */
export function DatePick({ label, value, onChange, onClose }: DatePickProps) {
  const t = useTheme();
  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: t.canvas, paddingTop: 20 }}>
        <SheetHeader title={label} onClose={onClose} />
        <KeyboardScrollView contentContainerStyle={{ paddingTop: 12 }}>
          <SettingsAccentProvider workspace="notes">
            <DateField
              label={label}
              dateOnly
              open
              value={value}
              onChange={onChange}
              onClose={onClose}
            />
          </SettingsAccentProvider>
        </KeyboardScrollView>
      </View>
    </Modal>
  );
}
