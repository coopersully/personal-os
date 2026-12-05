import { Stack } from "expo-router";
import { useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import mark from "../../../assets/icon.png";
import { GlassButton } from "../../components/glass-button";
import { useTheme } from "../../theme";
import { tourTitles, WorkspaceTour } from "./workspace-tour";

export function WorkspaceTourScreen({
  onFinish,
  finishLabel = "Done",
}: {
  onFinish: () => void;
  finishLabel?: string;
}) {
  const t = useTheme(),
    insets = useSafeAreaInsets();
  const [page, setPage] = useState(0);
  const announcedPage = useRef(page);
  const last = page === tourTitles.length - 1;
  useEffect(() => {
    if (announcedPage.current === page) return;
    announcedPage.current = page;
    AccessibilityInfo.announceForAccessibility(
      `${tourTitles[page]}, example ${page + 1} of ${tourTitles.length}`,
    );
  }, [page]);
  return (
    <View style={{ flex: 1, backgroundColor: t.canvas, paddingTop: insets.top }}>
      <Stack.Screen options={{ statusBarStyle: t.dark ? "light" : "dark" }} />
      <View
        testID="tour-header"
        style={[s.header, { paddingLeft: 20 + insets.left, paddingRight: 20 + insets.right }]}
      >
        {page > 0 && (
          <GlassButton
            label="Previous preview"
            icon="chevron"
            style={{ transform: [{ rotate: "180deg" }] }}
            onPress={() => setPage(page - 1)}
          />
        )}
        <View style={{ flex: 1 }}>
          <Text style={[s.brand, { color: t.secondary }]}>nohmi</Text>
          <Text accessibilityRole="header" style={[s.title, { color: t.ink }]}>
            {tourTitles[page]}
          </Text>
        </View>
        <Image accessible={false} source={mark} style={s.mark} />
      </View>
      <View style={[s.panel, { backgroundColor: t.canvas }]}>
        <ScrollView
          key={page}
          testID="tour-content"
          contentContainerStyle={{
            paddingTop: 20,
            paddingBottom: 20,
            paddingLeft: 20 + insets.left,
            paddingRight: 20 + insets.right,
          }}
        >
          <WorkspaceTour page={page} />
        </ScrollView>
        <View
          testID="tour-footer"
          style={[
            s.footer,
            {
              borderTopColor: t.line,
              paddingLeft: 20 + insets.left,
              paddingRight: 20 + insets.right,
              paddingBottom: Math.max(insets.bottom, 14),
            },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            onPress={onFinish}
            style={[s.control, { backgroundColor: t.surface }]}
          >
            <Text style={[s.label, { color: t.ink }]}>Skip tour</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={last ? onFinish : () => setPage(page + 1)}
            style={[s.control, { backgroundColor: t.ink }]}
          >
            <Text style={[s.label, { color: t.canvas }]}>{last ? finishLabel : "Next"}</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}
const s = StyleSheet.create({
  header: {
    paddingVertical: 18,
    paddingHorizontal: 20,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    overflow: "hidden",
  },
  mark: { width: 40, height: 40, borderRadius: 9 },
  brand: { fontSize: 14, fontWeight: "700" },
  title: { fontSize: 26, fontWeight: "700", letterSpacing: -0.8 },
  panel: { flex: 1, borderTopLeftRadius: 28, borderTopRightRadius: 28, overflow: "hidden" },
  footer: {
    paddingHorizontal: 20,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    gap: 12,
  },
  control: {
    flex: 1,
    minHeight: 50,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 26,
    padding: 8,
  },
  label: { fontSize: 16, fontWeight: "600", textAlign: "center" },
});
