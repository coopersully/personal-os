import { useLayoutEffect, useRef, useState } from "react";
import { Pressable, TextInput, View, type ViewInstance } from "react-native";
import { DropdownSurface } from "../../../components/dropdown";
import { Icon, type IconName } from "../../../components/icons";
import { useTheme, withAlpha } from "../../../theme";
import type { Address, RichPage } from "./controller";

/** Where the selected words should lead. Return keeps it, and Escape leaves them as they were. */
export function AddressField({ page, address }: { page: RichPage; address: Address }) {
  const t = useTheme();
  const box = useRef<ViewInstance>(null);
  const [value, setValue] = useState(address.href.startsWith("nohmi:") ? "" : address.href);
  const [at, setAt] = useState<{ left: number; top: number }>({ left: 0, top: 0 });
  useLayoutEffect(() => {
    const found = page.placeAt(address.from, box.current as unknown as HTMLElement);
    if (found) setAt(found);
  }, [page, address.from]);
  const button = (label: string, icon: IconName, onPress: () => void) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({
        width: 34,
        height: 34,
        alignItems: "center",
        justifyContent: "center",
        opacity: pressed ? 0.5 : 1,
      })}
    >
      <Icon name={icon} size={16} color={t.ink} />
    </Pressable>
  );
  return (
    <View
      ref={box}
      style={{ position: "absolute", left: at.left, top: at.top, zIndex: 3, maxWidth: "100%" }}
    >
      <DropdownSurface
        style={{ flexDirection: "row", alignItems: "center", paddingLeft: 14, paddingRight: 6 }}
      >
        <TextInput
          autoFocus
          selectTextOnFocus
          accessibilityLabel="Address"
          placeholder="Paste or type an address"
          placeholderTextColor={withAlpha(t.ink, 0.4)}
          value={value}
          onChangeText={setValue}
          onKeyPress={(event) => {
            const { key } = event.nativeEvent;
            if (key === "Enter") page.setAddress(value);
            else if (key === "Escape") page.setAddress(null);
            else return;
            event.preventDefault();
            event.stopPropagation();
          }}
          autoCapitalize="none"
          autoCorrect={false}
          style={
            {
              width: 260,
              flexShrink: 1,
              color: t.ink,
              fontSize: 15,
              paddingVertical: 12,
              outlineWidth: 0,
            } as object
          }
        />
        {!!address.href && button("Remove link", "trash", () => page.setAddress(""))}
        {button("Save link", "save", () => page.setAddress(value))}
      </DropdownSurface>
    </View>
  );
}
