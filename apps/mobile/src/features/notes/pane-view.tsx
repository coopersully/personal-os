import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { createContext, type ReactNode, useCallback, useSyncExternalStore } from "react";
import { Platform, Pressable, useWindowDimensions, View } from "react-native";
import { Icon } from "../../components/icons";
import { touchTarget, useTheme, withAlpha } from "../../theme";
import { roomForTwo } from "./open";
import { OpenPage } from "./page-screen";
import { type Pane as PaneName, panes } from "./panes";

/** Which half of the window a page is in. */
export const Pane = createContext<PaneName>("main");
const active = () => panes.read()?.active ?? "main";
export const useActivePane = () => useSyncExternalStore(panes.subscribe, active, active);

/** One page, or two side by side in a wide window. The second is in the address, as `beside`. */
export function Panes({ id, children }: { id: string; children: ReactNode }) {
  const t = useTheme();
  const params = useLocalSearchParams<{ beside?: string }>();
  const wide = useWindowDimensions().width >= roomForTwo;
  const beside =
    Platform.OS === "web" && wide && params.beside && params.beside !== id ? params.beside : null;
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== "web") return;
      // A page that was just put beside is the one to read.
      panes.show({ main: id, beside, active: beside ? "beside" : "main" });
      return () => {
        if (panes.read()?.main === id) panes.show(null);
      };
    }, [id, beside]),
  );
  const into = (pane: PaneName) =>
    beside
      ? ({
          onPointerDownCapture: () => panes.enter(pane),
          onFocusCapture: () => panes.enter(pane),
        } as object)
      : {};
  return (
    <View style={{ flex: 1, flexDirection: "row" }}>
      <View style={{ flex: 1, minWidth: 0 }} {...into("main")}>
        {children}
      </View>
      {beside && (
        <>
          <View style={{ width: 1, backgroundColor: withAlpha(t.ink, 0.12) }} />
          <View
            role="region"
            aria-label="Beside"
            style={{ flex: 1, minWidth: 0 }}
            {...into("beside")}
          >
            <Pane value="beside">
              <OpenPage key={beside} id={beside} />
            </Pane>
          </View>
        </>
      )}
    </View>
  );
}

export function CloseBeside() {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Close this page"
      onPress={() => router.setParams({ beside: undefined })}
      style={({ pressed }) => ({
        width: touchTarget,
        height: touchTarget,
        alignItems: "center",
        justifyContent: "center",
        opacity: pressed ? 0.5 : 1,
      })}
    >
      <Icon name="cancel" size={18} color={t.ink} />
    </Pressable>
  );
}
