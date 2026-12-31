import { type Href, router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { createContext, type ReactNode, use, useCallback, useSyncExternalStore } from "react";
import { Platform, Pressable, useWindowDimensions, View } from "react-native";
import { Icon } from "../../components/icons";
import { leaveTo } from "../../navigation/leave-to";
import { touchTarget, useTheme, withAlpha } from "../../theme";
import { roomForTwo } from "./open";
import { OpenPage } from "./page-screen";
import { type Pane as PaneName, panes } from "./panes";

const besideLabel = "Beside";
/** Which half of the window a page is in. */
export const Pane = createContext<PaneName>("main");
/** Leaves the page: the half it is in closes, or the window goes back. */
export function useLeave() {
  const beside = use(Pane) === "beside";
  return (home: Href) =>
    beside ? router.setParams({ beside: undefined }) : leaveTo(home as never);
}
/** Whether someone is typing on the first page. */
const writing = () => {
  const at = document.activeElement;
  return (
    at instanceof HTMLElement &&
    (at.isContentEditable || at.matches("input, textarea")) &&
    !at.closest(`[aria-label="${besideLabel}"]`)
  );
};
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
      // A page that was just put beside is the one to read, unless the keyboard is still in this one.
      const there = beside && !writing();
      panes.show({ main: id, beside, active: there ? "beside" : "main" });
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
            aria-label={besideLabel}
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
