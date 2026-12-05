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
import orb from "../../../assets/welcome-orb.png";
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
    <View style={{ flex: 1, backgroundColor: "#56baff", paddingTop: insets.top }}>
      <Stack.Screen options={{ statusBarStyle: "dark" }} />
      <View
        testID="tour-header"
        style={[s.header, { paddingLeft: 20 + insets.left, paddingRight: 20 + insets.right }]}
      >
        <Image accessible={false} source={orb} style={s.orb} />
        {page > 0 && (
          <GlassButton
            label="Previous preview"
            icon="chevron"
            style={{ transform: [{ rotate: "180deg" }] }}
            onPress={() => setPage(page - 1)}
          />
        )}
        <View style={{ flex: 1 }}>
          <Text style={s.brand}>nohmi</Text>
          <Text accessibilityRole="header" style={s.title}>
            {tourTitles[page]}
          </Text>
        </View>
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
            style={[s.control, { backgroundColor: "#005be6" }]}
          >
            <Text style={[s.label, { color: "white" }]}>{last ? finishLabel : "Next"}</Text>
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
  orb: { position: "absolute", right: 0, bottom: -40, width: 110, height: 110 },
  brand: { color: "#244760", fontSize: 14, fontWeight: "700" },
  title: { fontSize: 26, color: "#102d46", fontWeight: "700", letterSpacing: -0.8 },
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
