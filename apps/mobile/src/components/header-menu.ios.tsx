import { Button, Host, Image, Label, Menu, Section, Text } from "@expo/ui/swift-ui";
import {
  accessibilityLabel,
  disabled,
  foregroundStyle,
  frame,
  resizable,
} from "@expo/ui/swift-ui/modifiers";
import { useAssets } from "expo-asset";
import { StyleSheet, View } from "react-native";
import { useTheme } from "../theme";
import type { HeaderMenuItem, HeaderMenuProps } from "./header-menu";
import { Icon } from "./icons";
import { workspaceMenuAssets } from "./workspace-menu-assets";

const names = Object.keys(workspaceMenuAssets);
const images = Object.values(workspaceMenuAssets);
function artKey(item: HeaderMenuItem) {
  const glyph = item.icon === "today" ? "index" : item.icon;
  if (item.badge) return "settings-" + (item.badge === "today" ? "index" : item.badge);
  if (item.selected !== undefined) return glyph + "-" + (item.selected ? "filled" : "outline");
  return glyph;
}

export function HeaderMenu({ label, icon, color, title, items }: HeaderMenuProps) {
  const [assets] = useAssets(images);
  const theme = useTheme();
  function row(item: HeaderMenuItem) {
    const key = `${theme.dark ? "dark" : "light"}-${artKey(item)}`;
    return (
      <Button
        key={item.label}
        role={item.destructive ? "destructive" : "default"}
        modifiers={[disabled(!!item.disabled)]}
        onPress={item.onPress}
      >
        <Label
          title={item.label}
          icon={
            <Image
              uiImage={assets?.[names.indexOf(key)]?.localUri ?? undefined}
              modifiers={[resizable(), frame({ width: 20, height: 20 })]}
            />
          }
        />
      </Button>
    );
  }
  // iOS system menus render section headings even for disabled actions.
  const locked = items.findIndex((item) => item.disabled && item.detail);
  const rest = locked < 0 ? [] : items.slice(locked + 1);
  return (
    <View style={{ width: 48, height: 50, justifyContent: "center", alignItems: "center" }}>
      <View pointerEvents="none" accessible={false}>
        <Icon name={icon} color={color} size={24} />
      </View>
      <Host style={StyleSheet.absoluteFill} ignoreSafeArea="all">
        <Menu
          modifiers={[accessibilityLabel(label)]}
          label={
            <Text modifiers={[foregroundStyle("clear"), frame({ width: 48, height: 50 })]}>
              {label}
            </Text>
          }
        >
          <Section title={title}>{(locked < 0 ? items : items.slice(0, locked)).map(row)}</Section>
          {locked >= 0 && <Section title={items[locked].detail}>{row(items[locked])}</Section>}
          {rest.length > 0 && <Section>{rest.map(row)}</Section>}
        </Menu>
      </Host>
    </View>
  );
}
