import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { GlassButton } from "../../components/glass-button";
import { useWorkspaceAccess } from "../../navigation/access";
import { spacing, useTheme } from "../../theme";
import { tourPages } from "./tour-pages";
import { TourPicturePhone } from "./tour-picture-phone";

/**
 * The iPhone tour: one page for each workspace the account can open, each with that workspace's
 * own drawing and made-up numbers. It sits in a modal or a stack screen, so it sets no options.
 */
export function PictureTour({ onFinish }: { onFinish: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const pages = tourPages(useWorkspaceAccess());
  const [index, setIndex] = useState(0);
  const announced = useRef(index);
  const page = pages[index];
  const count = pages.length;
  const title = page?.title;
  useEffect(() => {
    if (announced.current === index) return;
    announced.current = index;
    AccessibilityInfo.announceForAccessibility(`${title}, example ${index + 1} of ${count}`);
  }, [index, title, count]);
  // An account with none of these workspaces has nothing to look at.
  const empty = !page;
  useEffect(() => {
    if (empty) onFinish();
  }, [empty, onFinish]);
  if (!page) return null;
  const last = index === count - 1;
  const side = { paddingLeft: 22 + insets.left, paddingRight: 22 + insets.right };
  return (
    <View style={{ flex: 1, backgroundColor: t.canvas, paddingTop: insets.top + spacing.sm }}>
      <View style={[side, { flexDirection: "row", justifyContent: "flex-end" }]}>
        <GlassButton label="Close tour" icon="cancel" onPress={onFinish} />
      </View>
      <ScrollView
        key={page.workspace}
        style={{ flex: 1 }}
        contentContainerStyle={[
          side,
          { paddingTop: spacing.sm, paddingBottom: spacing.lg, gap: spacing.lg },
        ]}
      >
        <View style={{ gap: spacing.sm }}>
          <Text
            accessibilityRole="header"
            style={{
              color: t.ink,
              fontSize: 32,
              lineHeight: 36,
              fontWeight: "700",
              letterSpacing: -0.9,
            }}
          >
            {page.title}
          </Text>
          <Text style={{ color: t.secondary, fontSize: 17, lineHeight: 23 }}>{page.copy}</Text>
        </View>
        <TourPicturePhone page={page} />
        <Text style={{ color: t.secondary, fontSize: 14, textAlign: "center" }}>
          {count > 1
            ? `Example ${index + 1} of ${count}, not your own data`
            : "An example, not your own data"}
        </Text>
      </ScrollView>
      <View
        style={[
          side,
          {
            flexDirection: "row",
            justifyContent: "flex-end",
            gap: spacing.sm,
            paddingTop: spacing.sm,
            paddingBottom: Math.max(insets.bottom, spacing.lg),
          },
        ]}
      >
        {index > 0 && <TourButton label="Back" onPress={() => setIndex(index - 1)} />}
        <TourButton
          primary
          label={last ? "Done" : "Next"}
          onPress={last ? onFinish : () => setIndex(index + 1)}
        />
      </View>
    </View>
  );
}

function TourButton({
  label,
  primary = false,
  onPress,
}: {
  label: string;
  primary?: boolean;
  onPress: () => void;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 50,
        minWidth: 96,
        borderRadius: 25,
        paddingHorizontal: spacing.xl,
        paddingVertical: spacing.sm,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: primary ? t.ink : t.surface,
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <Text style={{ color: primary ? t.canvas : t.ink, fontSize: 17, fontWeight: "600" }}>
        {label}
      </Text>
    </Pressable>
  );
}
