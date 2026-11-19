import {
  Button,
  ContextMenu,
  Host,
  HStack,
  Image,
  Menu,
  RNHostView,
  Section,
  Text,
} from "@expo/ui/swift-ui";
import {
  accessibilityLabel,
  disabled,
  font,
  foregroundStyle,
  frame,
} from "@expo/ui/swift-ui/modifiers";
import { useAssets } from "expo-asset";
import { useState } from "react";
import { View } from "react-native";
import { touchTarget, useTheme } from "../theme";
import { enumMenuIcons } from "./enum-menu-icons";
import { RowActionButton, type RowActionsProps } from "./row-action-button";
/** One direct action; multiple actions use the system dropdown. */
export function RowActions({ label, actions, placement, children }: RowActionsProps) {
  const t = useTheme();
  const [width, setWidth] = useState(0);
  const ordered = [
    ...actions.filter((a) => !a.destructive),
    ...actions.filter((a) => a.destructive),
  ];
  const [assets] = useAssets(
    ordered.map((a) => {
      const tone = a.destructive
        ? t.dark
          ? "destructiveDark"
          : "destructiveLight"
        : t.dark
          ? "dark"
          : "light";
      return enumMenuIcons[a.icon][tone];
    }),
  );
  if (!actions.length) return children?.() ?? null;
  if (!children && actions.length === 1)
    return <RowActionButton action={actions[0]} placement={placement} />;
  const items = (
    <>
      {[false, true].map((dangerous) => (
        <Section key={String(dangerous)}>
          {ordered.map((action, index) =>
            (action.destructive === true) === dangerous ? (
              <Button
                key={action.id}
                onPress={action.onPress}
                role={action.destructive ? "destructive" : "default"}
                modifiers={[disabled(!!action.disabled)]}
              >
                <HStack>
                  <Text modifiers={[foregroundStyle(action.destructive ? t.destructive : t.ink)]}>
                    {action.label}
                  </Text>
                  {assets?.[index]?.localUri && (
                    <Image
                      uiImage={assets[index].localUri ?? undefined}
                      modifiers={[frame({ width: 16, height: 16 })]}
                    />
                  )}
                </HStack>
              </Button>
            ) : null,
          )}
        </Section>
      ))}
    </>
  );
  if (children)
    return (
      <View
        style={{ alignSelf: "stretch" }}
        onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      >
        <Host
          style={{ width: width || "100%" }}
          colorScheme={t.dark ? "dark" : "light"}
          matchContents={{ vertical: true }}
          ignoreSafeArea="all"
        >
          <ContextMenu>
            <ContextMenu.Trigger>
              <RNHostView matchContents boundedByHost>
                <View>
                  <View collapsable={false} style={{ width: width || "100%" }}>
                    {children()}
                  </View>
                </View>
              </RNHostView>
            </ContextMenu.Trigger>
            <ContextMenu.Items>{items}</ContextMenu.Items>
          </ContextMenu>
        </Host>
      </View>
    );
  return (
    <Host
      colorScheme={t.dark ? "dark" : "light"}
      style={{ width: touchTarget, height: touchTarget, alignSelf: "flex-start" }}
      ignoreSafeArea="all"
    >
      <Menu
        modifiers={[accessibilityLabel(label)]}
        label={
          <Text
            modifiers={[
              font({ size: 26, weight: "semibold" }),
              foregroundStyle(t.ink),
              frame({
                width: touchTarget,
                height: touchTarget,
                alignment: placement === "header" ? "center" : "topTrailing",
              }),
            ]}
          >
            ⋮
          </Text>
        }
      >
        {items}
      </Menu>
    </Host>
  );
}
