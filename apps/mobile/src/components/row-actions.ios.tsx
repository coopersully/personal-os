import { Button, Host, HStack, Image, Menu, Section, Text } from "@expo/ui/swift-ui";
import {
  accessibilityLabel,
  disabled,
  font,
  foregroundStyle,
  frame,
  lineLimit,
  renderingMode,
  resizable,
} from "@expo/ui/swift-ui/modifiers";
import { useAssets } from "expo-asset";
import type { ComponentProps } from "react";
import { touchTarget, useTheme } from "../theme";
import { icons, menuIcons } from "./icons";
import { type RowAction, RowActionButton, type RowActionsProps } from "./row-action-button";
/** One direct action; multiple actions use the system dropdown. */
export function RowActions({ label, actions, placement, chevron, color }: RowActionsProps) {
  const t = useTheme();
  const ordered = [
    ...actions.filter((a) => !a.destructive),
    ...actions.filter((a) => a.destructive),
  ];
  if (!actions.length) return null;
  if (actions.length === 1)
    return <RowActionButton action={actions[0]} placement={placement} color={color} />;
  return (
    <Host
      colorScheme={t.dark ? "dark" : "light"}
      style={{ width: touchTarget, height: touchTarget, alignSelf: "flex-start" }}
      ignoreSafeArea="all"
    >
      <Menu
        modifiers={[accessibilityLabel(label)]}
        label={
          placement === "header" ? (
            <MenuImage
              source={icons.more}
              modifiers={[
                renderingMode("template"),
                resizable(),
                foregroundStyle(color ?? t.ink),
                frame({ width: 22, height: 22 }),
                frame({ width: touchTarget, height: touchTarget }),
              ]}
            />
          ) : (
            <Text
              modifiers={[
                font({ size: 26, weight: "semibold" }),
                foregroundStyle(t.ink),
                frame({
                  width: touchTarget,
                  height: touchTarget,
                  alignment: "topTrailing",
                }),
              ]}
            >
              {chevron ? "⌄" : "⋮"}
            </Text>
          )
        }
      >
        {[false, true].map((dangerous) => (
          <Section key={String(dangerous)}>
            {ordered.map((action) =>
              (action.destructive === true) === dangerous ? (
                <Button
                  key={action.id}
                  onPress={action.onPress}
                  role={action.destructive ? "destructive" : "default"}
                  modifiers={[disabled(!!action.disabled)]}
                >
                  <HStack>
                    <Text
                      modifiers={[
                        lineLimit(1),
                        foregroundStyle(action.destructive ? t.destructive : t.ink),
                      ]}
                    >
                      {action.label}
                    </Text>
                    <ActionImage key={`${action.icon}:${t.dark}`} action={action} dark={t.dark} />
                  </HStack>
                </Button>
              ) : null,
            )}
          </Section>
        ))}
      </Menu>
    </Host>
  );
}

function ActionImage({ action, dark }: { action: RowAction; dark: boolean }) {
  const tone = `${action.destructive ? "Destructive" : ""}${dark ? "Dark" : "Light"}` as const;
  const colored = action.icon in menuIcons;
  return (
    <MenuImage
      source={colored ? menuIcons[action.icon as keyof typeof menuIcons][tone] : icons[action.icon]}
      modifiers={[
        // One-color artwork follows the menu's own ink in light and dark.
        ...(colored ? [] : [renderingMode("template")]),
        frame({ width: 20, height: 20 }),
      ]}
    />
  );
}

/**
 * One picture in a menu. `useAssets` reads its sources only when it mounts, and one menu serves
 * every workspace, so each row loads its own picture and a row with another icon is a new one.
 */
function MenuImage({
  source,
  modifiers,
}: {
  source: number;
  modifiers: ComponentProps<typeof Image>["modifiers"];
}) {
  const [assets] = useAssets([source]);
  const uri = assets?.[0]?.localUri;
  return uri ? <Image uiImage={uri} modifiers={modifiers} /> : null;
}
