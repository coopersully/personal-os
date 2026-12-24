import { Image } from "expo-image";
import { type ComponentRef, useRef, useState } from "react";
import { Pressable, ScrollView, Text, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { GlassSurface } from "../../components/glass-surface";
import { Icon, type IconName } from "../../components/icons";
import { Modal } from "../../components/modal";
import { useTheme } from "../../theme";

type Choice = {
  id: string;
  name: string;
  icon: IconName;
  photo?: string | null | undefined;
  checked: boolean;
  toggle(): void;
};

export function MailFilterMenu({
  title,
  choices,
  accounts = false,
}: {
  title: string;
  choices: Choice[];
  accounts?: boolean;
}) {
  const theme = useTheme();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const trigger = useRef<ComponentRef<typeof View>>(null);
  const [anchor, setAnchor] = useState<{ x: number; bottom: number } | null>(null);
  const menuWidth = Math.min(width - insets.left - insets.right - 24, accounts ? 420 : 270);
  const top = Math.min(anchor?.bottom ?? 0, height * 0.55);
  return (
    <>
      <Pressable
        ref={trigger}
        accessibilityRole="button"
        accessibilityState={{ expanded: anchor !== null }}
        accessibilityLabel={`${title}, choose ${accounts ? "inboxes" : "conversation view"}`}
        onPress={() =>
          trigger.current?.measureInWindow((x, y, _w, h) => setAnchor({ x, bottom: y + h }))
        }
        style={{ flexShrink: 1, minHeight: 44, flexDirection: "row", alignItems: "center", gap: 3 }}
      >
        <Text
          numberOfLines={1}
          maxFontSizeMultiplier={1.4}
          style={{ flexShrink: 1, color: theme.secondary, fontSize: 14, fontWeight: "600" }}
        >
          {title}
        </Text>
        <View style={{ transform: [{ rotate: "90deg" }] }}>
          <Icon name="chevron" size={12} color={theme.secondary} />
        </View>
      </Pressable>
      {anchor !== null && (
        <Modal visible transparent animationType="fade" onRequestClose={() => setAnchor(null)}>
          <View style={{ flex: 1 }} accessibilityViewIsModal>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={accounts ? "Close inbox menu" : "Close conversation menu"}
              onPress={() => setAnchor(null)}
              style={{ position: "absolute", inset: 0 }}
            />
            <GlassSurface
              style={{
                position: "absolute",
                top,
                left: Math.max(
                  insets.left + 12,
                  Math.min(anchor.x, width - insets.right - 12 - menuWidth),
                ),
                width: menuWidth,
                maxHeight: height - top - insets.bottom - 12,
                borderRadius: 24,
                overflow: "hidden",
              }}
            >
              <ScrollView bounces={false} contentContainerStyle={{ padding: 8 }}>
                {choices.map((choice) => (
                  <Pressable
                    key={choice.id}
                    accessibilityRole={accounts ? "checkbox" : "radio"}
                    accessibilityLabel={choice.name}
                    accessibilityState={{ checked: choice.checked }}
                    onPress={() => {
                      choice.toggle();
                      if (!accounts) setAnchor(null);
                    }}
                    style={{
                      minHeight: 46,
                      alignItems: "center",
                      flexDirection: "row",
                      gap: 12,
                      paddingHorizontal: 10,
                    }}
                  >
                    <View
                      style={{
                        width: 24,
                        height: 24,

                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      {choice.photo ? (
                        <Image
                          source={choice.photo}
                          contentFit="cover"
                          style={{ width: 24, height: 24, borderRadius: 12 }}
                        />
                      ) : (
                        <Icon name={choice.icon} size={24} color={theme.ink} />
                      )}
                    </View>
                    <Text
                      numberOfLines={1}
                      ellipsizeMode="tail"
                      style={{ flex: 1, color: theme.ink, fontSize: 16 }}
                    >
                      {choice.name}
                    </Text>
                    <View style={{ width: 20 }}>
                      {choice.checked && <Icon name="save" size={18} color={theme.ink} />}
                    </View>
                  </Pressable>
                ))}
              </ScrollView>
            </GlassSurface>
          </View>
        </Modal>
      )}
    </>
  );
}
