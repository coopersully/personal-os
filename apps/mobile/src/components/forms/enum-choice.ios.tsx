import { Host, HStack, Image, Menu, Picker, RNHostView, Text } from "@expo/ui/swift-ui";
import {
  accessibilityLabel,
  disabled,
  frame,
  pickerStyle,
  resizable,
  tag,
} from "@expo/ui/swift-ui/modifiers";
import { useAssets } from "expo-asset";
import { useState } from "react";
import { View } from "react-native";
import { useTheme } from "../../theme";
import { enumMenuIcons } from "../enum-menu-icons";
import { useSettingsAccent } from "../settings-accent";
import { EnumChoiceLabel, type EnumChoiceProps } from "./enum-choice-label";

export type { EnumChoiceProps } from "./enum-choice-label";

/** SwiftUI owns popup placement, Liquid Glass, dismissal and platform selection marks. */
export function EnumChoice(props: EnumChoiceProps) {
  const [width, setWidth] = useState(0);
  const t = useTheme();
  const accent = useSettingsAccent();
  const selected =
    props.valueLabel ??
    props.options.find((option) => option.value === props.value)?.label ??
    "None";
  const menu = (
    <Host
      matchContents={{ vertical: true }}
      colorScheme={t.dark ? "dark" : "light"}
      seedColor={accent}
      style={{ width: "100%", opacity: props.disabled ? 0.4 : 1 }}
      ignoreSafeArea="all"
    >
      <Menu
        modifiers={[
          disabled(!!props.disabled),
          accessibilityLabel(`${props.accessibilityLabel ?? props.label}, ${selected}`),
        ]}
        label={
          <RNHostView matchContents={{ vertical: true }}>
            {props.stacked ? (
              <View style={{ width }}>
                <EnumChoiceLabel {...props} />
              </View>
            ) : (
              <EnumChoiceLabel {...props} />
            )}
          </RNHostView>
        }
      >
        <Picker
          label={props.label}
          selection={props.value}
          onSelectionChange={(value: string | null) => {
            if (
              !props.disabled &&
              value !== null &&
              value !== props.value &&
              props.options.some((option) => option.value === value)
            )
              props.onChange(value);
          }}
          modifiers={[pickerStyle("inline"), disabled(!!props.disabled)]}
        >
          {props.options.map((option) => {
            const artwork =
              option.image ??
              (option.icon && enumMenuIcons[option.icon]?.[t.dark ? "dark" : "light"]);
            return (
              <HStack key={option.value} modifiers={[tag(option.value)]}>
                {typeof artwork === "number" && <MenuOptionImage key={artwork} source={artwork} />}
                <Text>{option.label}</Text>
              </HStack>
            );
          })}
        </Picker>
      </Menu>
    </Host>
  );
  // A SwiftUI menu proposes its label's ideal width. Measure the containing form row
  // before hosting multiline React Native text so it wraps inside the actual card.
  return props.stacked ? (
    <View onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>{width > 0 && menu}</View>
  ) : (
    menu
  );
}

// useAssets reads its source on mount. Key this view by source when an option changes.
function MenuOptionImage({ source }: { source: number }) {
  const [assets] = useAssets([source]);
  const uri = assets?.[0]?.localUri;
  return uri ? (
    <Image uiImage={uri} modifiers={[resizable(), frame({ width: 20, height: 20 })]} />
  ) : null;
}
