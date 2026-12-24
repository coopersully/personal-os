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
import { touchTarget, useTheme } from "../theme";
import { icons, menuIcons } from "./icons";
import { RowActionButton, type RowActionsProps } from "./row-action-button";
/** One direct action; multiple actions use the system dropdown. */
export function RowActions({ label, actions, placement, chevron, color }: RowActionsProps) {
  const t = useTheme();
  const ordered = [
    ...actions.filter((a) => !a.destructive),
    ...actions.filter((a) => a.destructive),
  ];
  const [assets] = useAssets([
    icons.more,
    ...ordered.map((a) => {
      const tone = `${a.destructive ? "Destructive" : ""}${t.dark ? "Dark" : "Light"}` as
        | "Light"
        | "Dark"
        | "DestructiveLight"
        | "DestructiveDark";
      return a.icon in menuIcons
        ? menuIcons[a.icon as keyof typeof menuIcons][tone]
        : icons[a.icon];
    }),
  ]);
  const dots = assets?.[0]?.localUri;
  if (!actions.length) return null;
  if (actions.length === 1) return <RowActionButton action={actions[0]} placement={placement} />;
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
            dots ? (
              <Image
                uiImage={dots}
                modifiers={[
                  renderingMode("template"),
                  resizable(),
                  foregroundStyle(color ?? t.ink),
                  frame({ width: 22, height: 22 }),
                  frame({ width: touchTarget, height: touchTarget }),
                ]}
              />
            ) : null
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
            {ordered.map((action, index) =>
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
                    {assets?.[index + 1]?.localUri && (
                      <Image
                        uiImage={assets[index + 1].localUri ?? undefined}
                        modifiers={[
                          // One-color artwork follows the menu's own ink in light and dark.
                          ...(action.icon in menuIcons ? [] : [renderingMode("template")]),
                          frame({ width: 20, height: 20 }),
                        ]}
                      />
                    )}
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
