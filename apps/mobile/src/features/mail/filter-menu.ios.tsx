import { Image } from "expo-image";
import { type ComponentRef, useRef, useState } from "react";
import { Modal, Pressable, ScrollView, Text, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { GlassSurface } from "../../components/glass-surface";
import { Icon, type IconName } from "../../components/icons";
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
  const [anchor, setAnchor] = useState<number | null>(null);
  const top = Math.min(anchor ?? 0, height * 0.55);
  return (
    <>
      <Pressable
        ref={trigger}
        accessibilityRole="button"
        accessibilityLabel={`${title}, choose ${accounts ? "inboxes" : "conversation view"}`}
        onPress={() => trigger.current?.measureInWindow((_x, y, _w, h) => setAnchor(y + h))}
        style={{ flexShrink: 1, minHeight: 40, justifyContent: "center" }}
      >
        <Text numberOfLines={1} style={{ color: theme.secondary, fontSize: 14, fontWeight: "600" }}>
          {title}
        </Text>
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
                left: 12,
                width: Math.min(width - 24, accounts ? 420 : 270),
                maxHeight: height - top - insets.bottom - 12,
                borderRadius: 24,
                overflow: "hidden",
              }}
            >
              <ScrollView bounces={false} contentContainerStyle={{ padding: 8 }}>
                {choices.map((choice) => (
                  <Pressable
                    key={choice.id}
                    accessibilityRole="checkbox"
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
                        borderRadius: 12,
                        overflow: "hidden",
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
